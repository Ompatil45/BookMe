import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import { z } from "zod";
import { Prisma, PrismaClient } from "../prisma/generated/index.js";
import cookieParser from "cookie-parser";
import { createAvailabilityRouter } from "./availability.js";
import { serializableOptions } from "./transaction.js";
import {
  hashPassword,
  comparePassword,
  createSession,
  stageSession,
  clearRefreshCookie,
  rotateRefreshSession,
  revokeRefreshSession,
  requireAuth,
  type AuthenticatedRequest,
} from "./auth.js";

const serverDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(serverDir, "../.env") });
dotenv.config({ path: path.join(serverDir, "../../.env.local"), override: true });

const env = z
  .object({
    PORT: z.string().optional(),
    CLIENT_ORIGIN: z.string().optional(),
    JWT_ACCESS_SECRET: z.string().min(1),
    JWT_REFRESH_SECRET: z.string().min(1),
  })
  .parse(process.env);

const app = express();
const prisma = new PrismaClient();
const port = env.PORT ?? "5000";

const INVALID_CREDENTIALS = "Invalid email or password";
const SIGNUP_CONFLICT = "Email or business slug is already in use";
const DEMO_SLUG = "demo-studio";

app.use(
  cors({
    origin: env.CLIENT_ORIGIN ?? "http://localhost:5173",
    credentials: true,
  }),
);
app.use(express.json());
app.use(cookieParser());

const createBookingSchema = z.object({
  slotId: z.union([z.cuid(), z.cuid2(), z.uuid()]),
  guestName: z.string().trim().min(1),
  guestEmail: z.email(),
});

// bcrypt ignores bytes after the first 72, including partial UTF-8 characters.
const passwordSchema = z.string().min(1).refine(value => Buffer.byteLength(value, "utf8") <= 72);

const signupSchema = z.object({
  businessName: z.string().trim().min(1),
  slug: z.string().max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  email: z.email(),
  password: passwordSchema.min(8),
});

const loginSchema = z.object({
  email: z.email(),
  password: passwordSchema,
});

app.get("/api/slots", async (_req, res) => {
  const slots = await prisma.slot.findMany({
    where: {
      tenant: { slug: DEMO_SLUG },
      startsAt: { gt: new Date() },
      booking: { is: null },
    },
    orderBy: { startsAt: "asc" },
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      tenant: { select: { name: true } },
    },
  });

  res.json(
    slots.map((slot) => ({
      id: slot.id,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      tenantName: slot.tenant.name,
    })),
  );
});

app.post("/api/bookings", async (req, res) => {
  const parsed = createBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }

  const { slotId, guestName, guestEmail } = parsed.data;

  const slot = await prisma.slot.findUnique({
    where: { id: slotId, tenant: { slug: DEMO_SLUG } },
    select: { id: true, tenantId: true, startsAt: true, endsAt: true },
  });
  if (!slot) {
    res.status(404).json({ error: "Slot not found" });
    return;
  }
  if (slot.startsAt.getTime() <= Date.now()) {
    res.status(409).json({ error: "Slot has already started" });
    return;
  }

  try {
    const booking = await prisma.booking.create({
      data: {
        tenantId: slot.tenantId,
        slotId: slot.id,
        guestName,
        guestEmail,
      },
    });

    res.status(201).json({
      id: booking.id,
      slotId: booking.slotId,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      res.status(409).json({ error: "Slot already booked" });
      return;
    }

    throw error;
  }
});

app.post("/api/auth/signup", async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }

  const { businessName, slug, email: submittedEmail, password } = parsed.data;
  if (slug === DEMO_SLUG) {
    res.status(409).json({ error: SIGNUP_CONFLICT });
    return;
  }
  const email = submittedEmail.toLowerCase();

  // Hash before opening the transaction so bcrypt does not hold a DB connection.
  const passwordHash = await hashPassword(password);
  let signup;
  try {
    signup = await prisma.$transaction(
      async (tx) => {
        const tenant = await tx.tenant.create({
          data: { name: businessName, slug },
          select: { id: true },
        });
        const user = await tx.user.create({
          data: { email, passwordHash, tenantId: tenant.id, role: "ADMIN" },
          select: { id: true, email: true, tenantId: true },
        });
        const publish = await stageSession(user, tx);
        return { user, publish };
      },
      // The unique indexes settle signup conflicts without serializing unrelated signups.
      { ...serializableOptions, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002" &&
      Array.isArray(error.meta?.target) &&
      (error.meta.target.includes("email") || error.meta.target.includes("slug"))
    ) {
      res.status(409).json({ error: SIGNUP_CONFLICT });
      return;
    }
    throw error;
  }
  const { user, publish } = signup;
  const { accessToken } = publish(res);
  res
    .status(201)
    .json({ accessToken, user: { id: user.id, email: user.email } });
});

app.post("/api/auth/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  const ok =
    user && (await comparePassword(parsed.data.password, user.passwordHash));
  if (!ok) {
    res.status(401).json({ error: INVALID_CREDENTIALS });
    return;
  }

  const { accessToken } = await createSession(res, user, prisma);
  res.json({ accessToken });
});

app.post("/api/auth/refresh", async (req, res) => {
  const raw = req.cookies.refreshToken;
  if (!raw || typeof raw !== "string") {
    clearRefreshCookie(res);
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const result = await rotateRefreshSession(res, raw, prisma);
  if (!result) {
    clearRefreshCookie(res);
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  res.json({ accessToken: result.accessToken });
});

app.post("/api/auth/logout", async (req, res) => {
  const raw = req.cookies.refreshToken;
  if (raw && typeof raw === "string") {
    await revokeRefreshSession(res, raw, prisma);
  } else {
    clearRefreshCookie(res);
  }
  res.status(204).send();
});

app.get("/api/me", requireAuth(prisma), async (req: AuthenticatedRequest, res) => {
  const { id, email, tenantId, role } = req.authUser!;
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, slug: true },
  });
  if (!tenant) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.json({ id, email, tenantId, role, tenant });
});

app.use("/api", createAvailabilityRouter(prisma));

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, database: "connected" });
  } catch {
    res.status(503).json({ ok: false, database: "disconnected" });
  }
});

const temporaryDatabaseErrors = new Set(["P1001", "P1002", "P1008", "P1017", "P2024", "P2028", "P2034"]);
const apiError: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) return next(error);
  const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code
    : error instanceof Prisma.PrismaClientInitializationError ? error.errorCode : undefined;
  if (code && temporaryDatabaseErrors.has(code)) {
    console.warn(`Database temporarily unavailable (${code}) for ${req.method} ${req.path}`);
    res.status(503).json({ error: "The database is temporarily unavailable. Try again shortly." });
    return;
  }
  next(error);
};
app.use("/api", apiError);

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
