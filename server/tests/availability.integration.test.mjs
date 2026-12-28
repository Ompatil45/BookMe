import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import jwt from "jsonwebtoken";
import { PrismaClient } from "../prisma/generated/index.js";

// Build the server first. Use a disposable database, as the test creates a schema.
test("availability persists and generated slots use the existing guest booking flow", {
  skip: !process.env.BOOKME_TEST_DATABASE_URL,
  timeout: 300_000,
}, async (t) => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const connection = new URL(process.env.BOOKME_TEST_DATABASE_URL);
  connection.searchParams.set("schema", `availability_test_${randomBytes(8).toString("hex")}`);
  if (!connection.searchParams.has("connect_timeout")) {
    connection.searchParams.set("connect_timeout", "30");
  }
  const env = {
    ...process.env,
    DATABASE_URL: connection.href,
    JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
    JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
    CLIENT_ORIGIN: "http://localhost:5173",
    NODE_ENV: "test",
  };
  const migration = spawnSync(process.execPath, [
    "node_modules/prisma/build/index.js", "migrate", "deploy",
    "--schema", "server/prisma/schema.prisma",
  ], { cwd: root, env, encoding: "utf8", timeout: 60_000 });
  assert.equal(migration.status, 0, migration.stderr || "Test schema migrations must succeed");

  const db = new PrismaClient({ datasourceUrl: connection.href });
  t.after(() => db.$disconnect());
  const tenant = await db.tenant.create({ data: { name: "Availability Test", slug: "demo-studio" } });
  const otherTenant = await db.tenant.create({ data: { name: "Other", slug: "other" } });
  const owner = await db.user.create({
    data: { email: "owner@example.com", passwordHash: "unused", tenantId: tenant.id, role: "ADMIN" },
  });
  // Use an old tenant claim to verify that routing uses the user's current row.
  const token = jwt.sign({ tenantId: otherTenant.id }, env.JWT_ACCESS_SECRET, {
    algorithm: "HS256", subject: owner.id, issuer: "bookme", audience: "bookme-api", expiresIn: 900,
  });

  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  env.PORT = String(reservation.address().port);
  await new Promise((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));

  const entry = new URL("../dist/index.js", import.meta.url).href;
  const child = spawn(process.execPath, ["--input-type=module", "--eval",
    `import dotenv from "dotenv"; dotenv.config = () => ({ parsed: {} }); await import(${JSON.stringify(entry)});`,
  ], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  const exited = once(child, "exit");
  t.after(async () => { if (child.exitCode === null) child.kill(); await exited; });
  let stderr = "";
  child.stderr.on("data", chunk => { stderr += chunk; });
  const ready = await Promise.race([
    new Promise(resolve => child.stdout.on("data", chunk => {
      if (chunk.toString().includes("Server listening")) resolve(true);
    })),
    exited.then(() => false),
    new Promise(resolve => setTimeout(() => resolve(false), 10_000).unref()),
  ]);
  assert.equal(ready, true, stderr || "Test API must start");

  const request = async (method, path, status, { body, authenticated = true } = {}) => {
    const headers = {};
    if (authenticated) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`http://127.0.0.1:${env.PORT}/api${path}`, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    });
    const payload = await response.text();
    assert.equal(response.status, status, `${method} ${path} returned ${payload}`);
    return JSON.parse(payload);
  };

  const timezone = "America/New_York";
  const rules = [0, 1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, startMin: 540, endMin: 600 }));
  const availability = { timezone, slotMinutes: 30, rules };

  assert.deepEqual(await request("GET", "/health", 200, { authenticated: false }), {
    ok: true, database: "connected",
  });
  for (const [method, path] of [["GET", "/availability"], ["PUT", "/availability"], ["POST", "/slots/generate"]]) {
    await request(method, path, 401, { authenticated: false });
  }
  assert.deepEqual(await request("GET", "/availability", 200), { timezone: "UTC", slotMinutes: 30, rules: [] });

  for (const invalid of [
    { ...availability, tenantId: otherTenant.id },
    { ...availability, timezone: "Invalid/Zone" },
    { ...availability, timezone: "+05:30" },
    { ...availability, slotMinutes: 20 },
    { ...availability, rules: [rules[0], rules[0]] },
    { ...availability, rules: [{ weekday: 1, startMin: 600, endMin: 540 }] },
    { ...availability, rules: [{ weekday: 1, startMin: 1380, endMin: 1441 }] },
  ]) {
    await request("PUT", "/availability", 400, { body: invalid });
  }
  const saved = await request("PUT", "/availability", 200, {
    body: { ...availability, rules: [...rules].reverse() },
  });
  assert.deepEqual(saved, availability);
  assert.deepEqual(await request("GET", "/availability", 200), availability);
  assert.equal(await db.availabilityRule.count({ where: { tenantId: otherTenant.id } }), 0);

  // Generate across New York's second Sunday in March next year.
  const year = new Date().getUTCFullYear() + 1;
  const marchFirst = new Date(Date.UTC(year, 2, 1));
  const springSunday = 8 + (7 - marchFirst.getUTCDay()) % 7;
  const date = day => `${year}-03-${String(day).padStart(2, "0")}`;
  const range = { from: date(springSunday - 1), to: date(springSunday) };
  // Reuse the same token as permissions change in Postgres.
  await db.user.update({ where: { id: owner.id }, data: { role: "STAFF" } });
  assert.deepEqual(await request("GET", "/me", 200), {
    id: owner.id, email: owner.email, tenantId: tenant.id, role: "STAFF",
    tenant: { name: tenant.name, slug: tenant.slug },
  });
  assert.deepEqual(await request("GET", "/availability", 200), availability);
  await request("PUT", "/availability", 403, { body: { ...availability, rules: [] } });
  await request("POST", "/slots/generate", 403, { body: range });
  assert.deepEqual(await request("GET", "/availability", 200), availability);
  assert.equal(await db.slot.count(), 0);
  await db.user.update({ where: { id: owner.id }, data: { role: "ADMIN" } });
  for (const invalid of [
    { from: range.to, to: range.from },
    { from: `${year}-02-30`, to: range.to },
    { from: date(1), to: date(15) },
  ]) {
    await request("POST", "/slots/generate", 400, { body: invalid });
  }
  assert.deepEqual(await request("POST", "/slots/generate", 201, {
    body: { from: "2000-01-01", to: "2000-01-02" },
  }), { created: 0 });

  const generated = await Promise.all([1, 2].map(() => request("POST", "/slots/generate", 201, { body: range })));
  assert.deepEqual(generated.map(({ created }) => created).sort(), [0, 4]);
  assert.equal(await db.slot.count({ where: { tenantId: tenant.id } }), 4);
  assert.equal(await db.slot.count({ where: { tenantId: otherTenant.id } }), 0);
  const list = () => request("GET", "/slots", 200, { authenticated: false });
  const publicSlots = await list();
  assert.deepEqual(publicSlots.map(({ startsAt }) => startsAt), [
    `${range.from}T14:00:00.000Z`, `${range.from}T14:30:00.000Z`,
    `${range.to}T13:00:00.000Z`, `${range.to}T13:30:00.000Z`,
  ]);
  const [slot] = publicSlots;
  const otherSlot = await db.slot.create({
    data: { tenantId: otherTenant.id, startsAt: slot.startsAt, endsAt: slot.endsAt },
  });
  assert.deepEqual(await list(), publicSlots);
  assert.deepEqual(await request("GET", `/slots?tenantId=${otherTenant.id}&slug=other`, 200), publicSlots);
  const booking = {
    authenticated: false,
    body: { slotId: slot.id, guestName: "Guest", guestEmail: "guest@example.com" },
  };
  const foreignBooking = {
    ...booking, body: { ...booking.body, slotId: otherSlot.id, tenantId: otherTenant.id, slug: "other" },
  };
  assert.deepEqual(await request("POST", "/bookings", 404, foreignBooking), { error: "Slot not found" });
  assert.equal(await db.booking.count({ where: { slotId: otherSlot.id } }), 0);
  const confirmation = await request("POST", "/bookings", 201, booking);
  assert.deepEqual(confirmation, {
    id: confirmation.id, slotId: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt,
  });
  assert.deepEqual(await request("POST", "/bookings", 409, booking), { error: "Slot already booked" });
  assert.deepEqual(await request("POST", "/slots/generate", 201, { body: range }), { created: 0 });
  assert.deepEqual(await list(), publicSlots.slice(1));

  const saturday = { from: range.from, to: range.from };
  await request("PUT", "/availability", 200, {
    body: { timezone, slotMinutes: 15, rules: [{ weekday: 6, startMin: 545, endMin: 560 }] },
  });
  assert.deepEqual(await request("POST", "/slots/generate", 201, { body: saturday }), { created: 0 });

  // Shift Saturday's hours. The first two candidates overlap booked and open slots.
  await request("PUT", "/availability", 200, {
    body: { timezone, slotMinutes: 30, rules: [{ weekday: 6, startMin: 555, endMin: 645 }] },
  });
  assert.deepEqual(await request("POST", "/slots/generate", 201, { body: saturday }), { created: 1 });

  // A slot touching its neighbors at the start and end is still bookable.
  await request("PUT", "/availability", 200, {
    body: { timezone, slotMinutes: 15, rules: [{ weekday: 6, startMin: 600, endMin: 615 }] },
  });
  assert.deepEqual(await request("POST", "/slots/generate", 201, { body: saturday }), { created: 1 });
  assert.deepEqual((await list()).filter(({ startsAt }) => startsAt.startsWith(range.from)).map(({ startsAt }) => startsAt), [
    `${range.from}T14:30:00.000Z`, `${range.from}T15:00:00.000Z`, `${range.from}T15:15:00.000Z`,
  ]);

  const elapsed = await db.slot.create({ data: {
    tenantId: tenant.id,
    startsAt: new Date(Date.now() - 60_000),
    endsAt: new Date(Date.now() + 29 * 60_000),
  } });
  assert.ok(!(await list()).some(({ id }) => id === elapsed.id));
  assert.deepEqual(await request("POST", "/bookings", 409, {
    ...booking, body: { ...booking.body, slotId: elapsed.id },
  }), { error: "Slot has already started" });
  assert.equal(await db.booking.count({ where: { slotId: elapsed.id } }), 0);

  await request("PUT", "/availability", 200, {
    body: { timezone, slotMinutes: 15, rules: [{ weekday: 0, startMin: 90, endMin: 210 }] },
  });
  assert.equal(await db.availabilityRule.count({ where: { tenantId: tenant.id } }), 1);
  assert.deepEqual(await request("POST", "/slots/generate", 201, {
    body: { from: range.to, to: range.to },
  }), { created: 3 });
  const transitionSlots = (await list()).filter(({ startsAt }) => startsAt < `${range.to}T08:00:00.000Z` && startsAt.startsWith(range.to));
  assert.deepEqual(transitionSlots.map(({ startsAt }) => startsAt), [
    `${range.to}T06:30:00.000Z`, `${range.to}T07:00:00.000Z`, `${range.to}T07:15:00.000Z`,
  ]);
  await request("PUT", "/availability", 200, {
    body: { timezone, slotMinutes: 15, rules: [{ weekday: 0, startMin: 60, endMin: 120 }] },
  });
  const novemberFirst = new Date(Date.UTC(year, 10, 1));
  const fallSunday = 1 + (7 - novemberFirst.getUTCDay()) % 7;
  const fallDate = `${year}-11-${String(fallSunday).padStart(2, "0")}`;
  assert.deepEqual(await request("POST", "/slots/generate", 201, {
    body: { from: fallDate, to: fallDate },
  }), { created: 3 });
  assert.deepEqual((await list()).filter(({ startsAt }) => startsAt.startsWith(fallDate)).map(({ startsAt }) => startsAt), [
    `${fallDate}T05:00:00.000Z`, `${fallDate}T05:15:00.000Z`, `${fallDate}T05:30:00.000Z`,
  ]);
  await request("PUT", "/availability", 200, { body: { timezone, slotMinutes: 15, rules: [] } });
  assert.deepEqual(await request("POST", "/slots/generate", 201, {
    body: { from: date(1), to: date(14) },
  }), { created: 0 });
  assert.equal(await db.booking.count({ where: { slotId: slot.id } }), 1);
  const original = await db.slot.findUniqueOrThrow({ where: { id: slot.id } });
  assert.equal(original.startsAt.toISOString(), slot.startsAt);
  assert.equal(original.endsAt.toISOString(), slot.endsAt);

  await db.user.delete({ where: { id: owner.id } });
  await request("GET", "/me", 401);
  await request("GET", "/availability", 401);
  await db.tenant.update({ where: { id: tenant.id }, data: { slug: "former-demo" } });
  assert.deepEqual(await list(), []);
  await request("POST", "/bookings", 404, foreignBooking);
  assert.equal(await db.booking.count({ where: { tenantId: otherTenant.id } }), 0);
});
