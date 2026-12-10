import { Temporal } from "@js-temporal/polyfill";
import { Router } from "express";
import { z } from "zod";
import { Prisma, type PrismaClient, type Slot } from "../prisma/generated/index.js";
import { requireAuth, type AuthenticatedRequest } from "./auth.js";
import { serializableOptions } from "./transaction.js";

const MINUTES_PER_DAY = 24 * 60;
const MAX_GENERATION_DAYS = 14;
const MAX_TRANSACTION_RETRIES = 3;

function isNamedTimeZone(value: string): boolean {
  if (/^[+-]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const ruleSchema = z.strictObject({
  weekday: z.number().int().min(0).max(6),
  startMin: z.number().int().min(0).max(MINUTES_PER_DAY - 1),
  endMin: z.number().int().min(1).max(MINUTES_PER_DAY),
}).refine(({ startMin, endMin }) => startMin < endMin);

const slotDurationSchema = z.literal([15, 30, 45, 60]);

const availabilitySchema = z.strictObject({
  timezone: z.string().refine(isNamedTimeZone),
  slotMinutes: slotDurationSchema,
  rules: z.array(ruleSchema).max(7).refine((rules) =>
    new Set(rules.map(({ weekday }) => weekday)).size === rules.length,
  ),
});

const generationSchema = z.strictObject({ from: z.iso.date(), to: z.iso.date() })
  .transform(({ from, to }, ctx) => {
    const start = Temporal.PlainDate.from(from);
    const end = Temporal.PlainDate.from(to);
    const days = start.until(end).days;
    if (days < 0 || days >= MAX_GENERATION_DAYS) {
      ctx.addIssue({ code: "custom", message: "Date range must cover 1 to 14 days" });
      return z.NEVER;
    }
    return { from: start, to: end };
  });

const availabilitySelect = {
  id: true,
  timezone: true,
  slotMinutes: true,
  availabilityRules: {
    orderBy: { weekday: "asc" },
    select: { weekday: true, startMin: true, endMin: true },
  },
} satisfies Prisma.TenantSelect;

type TenantAvailability = Prisma.TenantGetPayload<{ select: typeof availabilitySelect }>;

function readOwnerAvailability(db: Pick<PrismaClient, "user">, userId: string) {
  return db.user.findUnique({
    where: { id: userId },
    select: { tenant: { select: availabilitySelect } },
  });
}

async function serializable<T>(
  prisma: PrismaClient,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let retries = 0; ; retries++) {
    try {
      return await prisma.$transaction(run, serializableOptions);
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2034" ||
        retries >= MAX_TRANSACTION_RETRIES
      ) {
        throw error;
      }
    }
  }
}

function slotCandidates(
  tenant: TenantAvailability,
  { from, to }: z.output<typeof generationSchema>,
  now: number,
) {
  const rules = new Map(tenant.availabilityRules.map((rule) => [rule.weekday, rule]));
  const slots = new Map<number, Pick<Slot, "tenantId" | "startsAt" | "endsAt">>();
  const slotMinutes = slotDurationSchema.parse(tenant.slotMinutes);
  const durationMs = slotMinutes * 60_000;

  for (let day = from; Temporal.PlainDate.compare(day, to) <= 0; day = day.add({ days: 1 })) {
    const rule = rules.get(day.dayOfWeek % 7);
    if (!rule) continue;

    const midnight = day.toPlainDateTime();
    for (let minute = rule.startMin; minute + slotMinutes <= rule.endMin; minute += slotMinutes) {
      const localStart = midnight.add({ minutes: minute });
      const localEnd = localStart.add({ minutes: slotMinutes });
      const start = localStart.toZonedDateTime(tenant.timezone, { disambiguation: "earlier" });
      const end = localEnd.toZonedDateTime(tenant.timezone, { disambiguation: "earlier" });

      // Use the first occurrence of a repeated time. Skip nonexistent wall times
      // and windows where an offset change would alter the appointment duration.
      if (start.epochMilliseconds <= now ||
          end.epochMilliseconds - start.epochMilliseconds !== durationMs ||
          !start.toPlainDateTime().equals(localStart) ||
          !end.toPlainDateTime().equals(localEnd)) continue;

      slots.set(start.epochMilliseconds, {
        tenantId: tenant.id,
        startsAt: new Date(start.epochMilliseconds),
        endsAt: new Date(end.epochMilliseconds),
      });
    }
  }
  return slots;
}

export function createAvailabilityRouter(prisma: PrismaClient) {
  const router = Router();

  router.get("/availability", requireAuth, async (req: AuthenticatedRequest, res) => {
    const [user] = await prisma.$transaction(
      [readOwnerAvailability(prisma, req.authUser!.id)],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const tenant = user?.tenant;
    if (!tenant) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const { timezone, slotMinutes, availabilityRules: rules } = tenant;
    res.json({ timezone, slotMinutes, rules });
  });

  router.put("/availability", requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = availabilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body" });
      return;
    }

    const { timezone, slotMinutes, rules } = parsed.data;
    rules.sort((a, b) => a.weekday - b.weekday);
    const saved = await serializable(prisma, async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: req.authUser!.id },
        select: { tenantId: true },
      });
      if (!user) return null;

      await tx.tenant.update({ where: { id: user.tenantId }, data: { timezone, slotMinutes } });
      await tx.availabilityRule.deleteMany({ where: { tenantId: user.tenantId } });
      if (rules.length > 0) {
        await tx.availabilityRule.createMany({
          data: rules.map((rule) => ({ ...rule, tenantId: user.tenantId })),
        });
      }
      return { timezone, slotMinutes, rules };
    });
    if (!saved) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    res.json(saved);
  });

  router.post("/slots/generate", requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = generationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body" });
      return;
    }

    const created = await serializable(prisma, async (tx) => {
      const tenant = (await readOwnerAvailability(tx, req.authUser!.id))?.tenant;
      if (!tenant) return null;

      const slots = slotCandidates(tenant, parsed.data, Date.now());
      if (slots.size === 0) return 0;

      const candidates = [...slots.values()];
      const earliestStart = new Date(Math.min(...slots.keys()));
      const latestEnd = new Date(Math.max(...candidates.map(({ endsAt }) => endsAt.getTime())));

      // Keep the overlap check and insert together so concurrent generation
      // retries against the winning transaction's committed slots.
      const existing = await tx.slot.findMany({
        where: {
          tenantId: tenant.id,
          startsAt: { lt: latestEnd },
          endsAt: { gt: earliestStart },
        },
        select: { startsAt: true, endsAt: true },
      });
      const available = candidates.filter(({ startsAt, endsAt }) =>
        !existing.some((slot) => slot.startsAt < endsAt && slot.endsAt > startsAt),
      );
      if (available.length === 0) return 0;

      const result = await tx.slot.createMany({ data: available });
      return result.count;
    });
    if (created === null) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    res.status(201).json({ created });
  });

  return router;
}
