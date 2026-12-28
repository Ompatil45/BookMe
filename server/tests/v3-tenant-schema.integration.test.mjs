import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Prisma, PrismaClient } from "../prisma/generated/index.js";

const databaseUrl = process.env.BOOKME_TEST_DATABASE_URL;
const baselinePath = process.env.BOOKME_V2_BASELINE_PATH;
const root = fileURLToPath(new URL("../../", import.meta.url));

function connect(t, schema) {
  const url = new URL(databaseUrl);
  url.searchParams.set("schema", schema);
  const db = new PrismaClient({ datasourceUrl: url.href });
  t.after(() => db.$disconnect());
  return { db, url };
}

function migrate(url) {
  const result = spawnSync(process.execPath, [
    "node_modules/prisma/build/index.js", "migrate", "deploy",
    "--schema", "server/prisma/schema.prisma",
  ], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url.href },
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
}

test("v3 fresh migration enforces tenant and booking constraints", {
  skip: !databaseUrl,
  timeout: 180_000,
}, async (t) => {
  const { db, url } = connect(t, `v3_schema_${randomBytes(8).toString("hex")}`);
  migrate(url);
  const studioA = await db.tenant.create({ data: { slug: "studio-a", name: "Studio A" } });
  const studioB = await db.tenant.create({ data: { slug: "studio-b", name: "Studio B" } });
  const window = { startsAt: new Date("2030-01-02T09:00:00Z"), endsAt: new Date("2030-01-02T09:30:00Z") };
  const slotA = await db.slot.create({ data: { tenantId: studioA.id, ...window } });
  const slotB = await db.slot.create({ data: { tenantId: studioB.id, ...window } });
  await assert.rejects(db.slot.create({ data: { tenantId: studioA.id, ...window } }), { code: "P2002" });

  const guest = { guestName: "Test Guest", guestEmail: "guest@example.com" };
  await assert.rejects(db.booking.create({ data: { tenantId: studioB.id, slotId: slotA.id, ...guest } }), { code: "P2003" });
  const sameSlot = { tenantId: studioA.id, slotId: slotA.id, ...guest };
  const results = await Promise.allSettled([
    db.booking.create({ data: sameSlot }),
    db.booking.create({ data: sameSlot }),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.find(({ status }) => status === "rejected")?.reason.code, "P2002");
  await db.booking.create({ data: { tenantId: studioB.id, slotId: slotB.id, ...guest } });
  assert.equal(await db.booking.count(), 2);

  const [roleColumn] = await db.$queryRaw`
    SELECT column_default, is_nullable FROM information_schema.columns
    WHERE table_schema = ${url.searchParams.get("schema")} AND table_name = 'User' AND column_name = 'role'
  `;
  assert.deepEqual(roleColumn, { column_default: null, is_nullable: "NO" });
  const admin = await db.user.create({ data: { tenantId: studioA.id, email: "admin@example.com", passwordHash: "fixture", role: "ADMIN" } });
  assert.equal(admin.role, "ADMIN");
  const staff = await db.user.create({ data: { tenantId: studioA.id, email: "staff@example.com", passwordHash: "fixture", role: "STAFF" } });
  assert.equal(staff.role, "STAFF");
  const invitation = {
    tenantId: studioA.id, email: "invitee@example.com", role: "STAFF", tokenHash: "fixture-token-hash",
    expiresAt: new Date("2030-01-01T00:00:00Z"), createdById: admin.id,
  };
  const created = await db.invitation.create({ data: invitation });
  assert.equal(created.acceptedAt, null);
  assert.equal(created.revokedAt, null);
  await assert.rejects(db.invitation.create({ data: invitation }), { code: "P2002" });
  assert.equal(await db.invitation.count({ where: { tenantId: studioA.id } }), 1);
  assert.equal(await db.invitation.count({ where: { tenantId: studioB.id } }), 0);
});

// Point the test URL at a disposable copy of the branch containing the baseline schema.
test("v3 upgrade preserves the saved v2 baseline", {
  skip: !databaseUrl || !baselinePath,
  timeout: 180_000,
}, async (t) => {
  const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
  assert.match(baseline.schema, /^e2e_[a-f0-9]{16}$/);
  const { db, url } = connect(t, baseline.schema);
  const table = (name) => Prisma.raw(`"${baseline.schema}"."${name}"`);

  const storedRows = () => Promise.all([
    db.$queryRaw`SELECT id, email, "passwordHash", "tenantId" FROM ${table("User")} ORDER BY id`,
    db.$queryRaw`SELECT * FROM ${table("RefreshToken")} ORDER BY id`,
    db.$queryRaw`SELECT * FROM ${table("Tenant")} ORDER BY id`,
    db.$queryRaw`SELECT * FROM ${table("Slot")} ORDER BY id`,
    db.$queryRaw`SELECT * FROM ${table("Booking")} ORDER BY id`,
    db.$queryRaw`SELECT * FROM ${table("AvailabilityRule")} ORDER BY id`,
  ]);
  const before = await storedRows();
  migrate(url);
  assert.deepEqual(await storedRows(), before);

  const tenant = await db.tenant.findUniqueOrThrow({
    where: { id: baseline.tenant.id }, select: { id: true, slug: true, timezone: true, slotMinutes: true },
  });
  assert.deepEqual(tenant, baseline.tenant);
  const owner = await db.user.findUniqueOrThrow({
    where: { id: baseline.owner.id }, select: { id: true, tenantId: true, role: true },
  });
  assert.deepEqual(owner, { ...baseline.owner, role: "ADMIN" });
  assert.deepEqual(await db.availabilityRule.findMany({ where: { tenantId: tenant.id }, orderBy: { weekday: "asc" } }), baseline.rules);
  const slots = await db.slot.findMany({ where: { id: { in: [baseline.openSlot.id, baseline.bookedSlot.id] } } });
  const slotById = new Map(slots.map((slot) => [slot.id, JSON.parse(JSON.stringify(slot))]));
  assert.deepEqual(slotById.get(baseline.openSlot.id), baseline.openSlot);
  assert.deepEqual(slotById.get(baseline.bookedSlot.id), baseline.bookedSlot);
  assert.equal(await db.booking.count({ where: { slotId: baseline.openSlot.id } }), 0);
  assert.equal(await db.booking.count({ where: baseline.booking }), 1);
  assert.equal(await db.invitation.count(), 0);
});
