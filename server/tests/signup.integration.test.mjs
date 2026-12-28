import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { PrismaClient } from "../prisma/generated/index.js";

// Run after building, with BOOKME_TEST_DATABASE_URL pointing at a disposable
// database branch. Each run creates its own schema; existing rows are untouched.
test("business signup is validated and atomic", {
  skip: !process.env.BOOKME_TEST_DATABASE_URL,
  timeout: 300_000,
}, async (t) => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const connection = new URL(process.env.BOOKME_TEST_DATABASE_URL);
  connection.searchParams.set("schema", `signup_test_${randomBytes(8).toString("hex")}`);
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

  const portReservation = createServer();
  portReservation.listen(0, "127.0.0.1");
  await once(portReservation, "listening");
  env.PORT = String(portReservation.address().port);
  await new Promise((resolve, reject) => portReservation.close(error => error ? reject(error) : resolve()));

  // Keep the application code intact while preventing its dotenv calls from
  // overriding the isolated connection and test secrets in this child process.
  const entry = new URL("../dist/index.js", import.meta.url).href;
  const child = spawn(process.execPath, ["--input-type=module", "--eval",
    `import dotenv from "dotenv"; dotenv.config = () => ({ parsed: {} }); await import(${JSON.stringify(entry)});`,
  ], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  const exit = once(child, "exit");
  t.after(async () => { if (child.exitCode === null) child.kill(); await exit; });
  child.stderr.resume();
  const ready = await Promise.race([
    new Promise(resolve => child.stdout.on("data", chunk => {
      if (chunk.toString().includes("Server listening")) resolve(true);
    })),
    exit.then(() => false),
    new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), 10_000);
      timer.unref();
    }),
  ]);
  assert.equal(ready, true, "Test API must start");

  const authUrl = `http://127.0.0.1:${env.PORT}/api/auth`;
  const setup = await fetch(`${authUrl}/setup`, { signal: AbortSignal.timeout(10_000) });
  assert.equal(setup.status, 404);
  const password = randomBytes(18).toString("hex");
  const post = (route, body) => fetch(`${authUrl}/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const signup = (slug, email, overrides = {}) => post("signup", {
    businessName: " Test Studio ", slug, email, password, ...overrides,
  });
  const counts = () => Promise.all([db.tenant.count(), db.user.count(), db.refreshToken.count()]);

  await t.test("validates every field and reserves demo-studio without a seed", async () => {
    for (const slug of ["Studio", "-studio", "studio-", "studio--one", "studio_one", "studio one", "studio\n", "a".repeat(64)]) {
      const result = await signup(slug, "test@example.com");
      assert.equal(result.status, 400, JSON.stringify(slug));
      assert.equal(result.headers.get("set-cookie"), null);
    }
    for (const overrides of [{ businessName: undefined }, { businessName: " " }, { slug: undefined }, { email: "invalid" }, { password: "short" }]) {
      assert.equal((await signup("test-studio", "test@example.com", overrides)).status, 400);
    }
    const reserved = await signup("demo-studio", "test@example.com");
    assert.equal(reserved.status, 409);
    assert.equal(reserved.headers.get("set-cookie"), null);
    assert.deepEqual(await counts(), [0, 0, 0]);
  });

  await t.test("distinct businesses can sign up concurrently and receive usable sessions", async () => {
    const studioSlugs = ["studio-1", "studio-2"];
    const sessions = [];
    const responses = await Promise.all(studioSlugs.map((slug) =>
      signup(slug, `${slug.toUpperCase()}@example.com`, { role: "STAFF" }),
    ));
    for (const [index, response] of responses.entries()) {
      assert.equal(response.status, 201);
      assert.match(response.headers.get("set-cookie") ?? "", /refreshToken=.*HttpOnly/i);
      const { user, accessToken } = await response.json();
      sessions.push({
        Authorization: `Bearer ${accessToken}`,
        Cookie: response.headers.get("set-cookie").split(";")[0],
      });
      const row = await db.user.findUniqueOrThrow({
        where: { id: user.id }, include: { tenant: true, refreshTokens: true },
      });
      assert.deepEqual(user, { id: row.id, email: `${studioSlugs[index]}@example.com` });
      assert.equal(row.role, "ADMIN");
      assert.equal(row.tenant.slug, studioSlugs[index]);
      assert.equal(row.tenant.name, "Test Studio");
      assert.equal(row.refreshTokens.length, 1);

      const me = await fetch(`http://127.0.0.1:${env.PORT}/api/me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(30_000),
      });
      assert.equal(me.status, 200);
      assert.deepEqual(await me.json(), {
        ...user, tenantId: row.tenantId, role: "ADMIN",
        tenant: { name: "Test Studio", slug: studioSlugs[index] },
      });
    }
    assert.deepEqual(await counts(), [2, 2, 2]);

    const api = `http://127.0.0.1:${env.PORT}/api`;
    const schedule = async (headers, path, method = "GET", body) => {
      const response = await fetch(`${api}/${path}`, {
        method, headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
      });
      assert.equal(response.status, method === "POST" ? 201 : 200);
      return response.json();
    };
    const [first, second] = sessions;
    const original = await schedule(second, "availability");
    const tomorrow = new Date(Date.now() + 86_400_000);
    const date = tomorrow.toISOString().slice(0, 10);
    const hours = {
      timezone: "UTC", slotMinutes: 30,
      rules: [{ weekday: tomorrow.getUTCDay(), startMin: 540, endMin: 570 }],
    };
    await schedule(first, "availability", "PUT", hours);
    assert.deepEqual(await schedule(first, "slots/generate", "POST", { from: date, to: date }), { created: 1 });
    assert.deepEqual(await schedule(second, "availability"), original);
    assert.equal(await db.slot.count({ where: { tenant: { slug: studioSlugs[1] } } }), 0);
    assert.deepEqual(await schedule({}, "slots"), []);

    const rejected = await Promise.all([
      post("login", { email: "missing@example.com", password }),
      post("login", { email: "studio-1@example.com", password: "incorrect-password" }),
    ]);
    for (const response of rejected) {
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: "Invalid email or password" });
      assert.equal(response.headers.get("set-cookie"), null);
    }
    const accepted = await post("login", { email: "studio-1@example.com", password });
    assert.equal(accepted.status, 200);
    assert.match(accepted.headers.get("set-cookie") ?? "", /refreshToken=/);
  });

  await t.test("signup and login enforce bcrypt's 72-byte UTF-8 boundary", async () => {
    for (const [index, password] of ["a".repeat(72), "é".repeat(36)].entries()) {
      const slug = `boundary-${index}`;
      const email = `${slug}@example.com`;
      const before = await counts();
      assert.equal((await signup(slug, email, { password: password + "x" })).status, 400);
      assert.deepEqual(await counts(), before);
      assert.equal((await signup(slug, email, { password })).status, 201);
      assert.equal((await post("login", { email, password })).status, 200);
      const rejected = await post("login", { email, password: password + "x" });
      assert.equal(rejected.status, 400);
      assert.equal(rejected.headers.get("set-cookie"), null);
    }
  });

  for (const conflict of ["email", "slug"]) {
    await t.test(`concurrent ${conflict} conflict leaves one business and one session`, async () => {
      const before = await counts();
      const slugs = conflict === "slug" ? ["shared-slug", "shared-slug"] : ["email-a", "email-b"];
      const emails = conflict === "email"
        ? ["SHARED@example.com", "shared@example.com"]
        : ["slug-a@example.com", "slug-b@example.com"];
      const responses = await Promise.all(slugs.map((slug, index) => signup(slug, emails[index])));
      assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);

      const loserIndex = responses.findIndex(({ status }) => status === 409);
      const loser = responses[loserIndex];
      assert.equal(loser.headers.get("set-cookie"), null);
      assert.deepEqual(await loser.json(), { error: "Email or business slug is already in use" });
      assert.match(responses[1 - loserIndex].headers.get("set-cookie") ?? "", /refreshToken=/);
      assert.deepEqual(await counts(), before.map((count) => count + 1));

      const retry = await signup(slugs[loserIndex], emails[loserIndex]);
      assert.equal(retry.status, 409);
      assert.equal(retry.headers.get("set-cookie"), null);
      assert.deepEqual(await counts(), before.map((count) => count + 1));
    });
  }

  await t.test("session record failure rolls back the tenant and admin", async () => {
    const before = await counts();
    // The generated schema name is fixed text plus random hex. Only this test's table is affected.
    await db.$executeRawUnsafe(
      `ALTER TABLE "${connection.searchParams.get("schema")}"."RefreshToken" ADD CONSTRAINT "test_reject_refresh" CHECK (false) NOT VALID`,
    );
    const response = await signup("failed-session", "failed-session@example.com");
    assert.equal(response.status, 500);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.deepEqual(await counts(), before);
    assert.equal(await db.tenant.findUnique({ where: { slug: "failed-session" } }), null);
    assert.equal(await db.user.findUnique({ where: { email: "failed-session@example.com" } }), null);
  });
});
