import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createServer as netServer } from 'node:net';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { PrismaClient } from '../prisma/generated/index.js';

test('Phase 5: browser booking, session restoration and API restart', { timeout: 300000, skip: !process.env.BOOKME_TEST_DATABASE_URL }, async t => {
  const url = new URL(process.env.BOOKME_TEST_DATABASE_URL);
  url.searchParams.set('schema', `e2e_${randomBytes(8).toString('hex')}`);
  url.searchParams.set('connect_timeout', '30');
  const env = { ...process.env, DATABASE_URL: url.href, JWT_ACCESS_SECRET: randomBytes(32).toString('hex'), JWT_REFRESH_SECRET: randomBytes(32).toString('hex'), NODE_ENV: 'test' };
  const migration = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', 'server/prisma/schema.prisma'], { env, encoding: 'utf8', timeout: 60000 });
  assert.equal(migration.status, 0, migration.stderr);
  const db = new PrismaClient({ datasourceUrl: url.href });
  t.after(() => db.$disconnect());
  const reservation = netServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  env.PORT = String(reservation.address().port);
  await new Promise(resolve => reservation.close(resolve));
  let child, exited;
  async function start() {
    child = spawn(process.execPath, ['--input-type=module', '--eval', `import dotenv from 'dotenv'; dotenv.config=()=>({}); await import('./server/dist/index.js');`], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    exited = once(child, 'exit');
    child.stderr.resume();
    await Promise.race([new Promise(resolve => child.stdout.on('data', c => { if(c.toString().includes('Server listening')) resolve(); })), exited.then(() => { throw Error('API exited'); }), new Promise((_, reject) => setTimeout(() => reject(Error('API startup timeout')), 10000).unref())]);
  }
  async function stop() { child.kill(); await exited; }
  t.after(async () => { if(child?.exitCode === null) await stop(); });
  await start();
  const vite = await createServer({ root: 'client', server: { host: '127.0.0.1', port: 0, proxy: { '/api': `http://127.0.0.1:${env.PORT}` } } });
  await vite.listen();
  t.after(() => vite.close());
  const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const email = 'phase5@example.com', password = randomBytes(20).toString('hex');
  // Until the v3 signup screen ships, use the API and make this fixture the legacy demo.
  const signup = await context.request.post(`${base}/api/auth/signup`, {
    data: { businessName: 'Phase 5', slug: 'phase-five', email, password },
  });
  assert.equal(signup.status(), 201);
  const { accessToken } = await signup.json();
  await db.tenant.update({ where: { slug: 'phase-five' }, data: { slug: 'demo-studio' } });
  await page.goto(`${base}/login`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.locator('#owner-password').fill(password);
  await page.locator('button[type=submit]').click();
  await page.waitForURL('**/dashboard');
  await page.getByLabel('Business timezone').fill('Asia/Kolkata');
  for(const day of ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']) {
    await page.getByRole('switch', { name: `${day} open`, exact:true }).check();
    await page.getByLabel(`${day} start time`).fill('09:00');
    await page.getByLabel(`${day} end time`).fill('10:00');
  }
  // Simulate an expired access token. Same-account refresh must retry once.
  await page.route('**/api/availability', route => route.fulfill({ status: 401 }), { times: 1 });
  await page.getByRole('button', { name: 'Save changes', exact:true }).click();
  await page.locator('#weekly-hours').getByText('Weekly hours saved.', { exact:true }).waitFor();
  const generate = async () => {
    const response=page.waitForResponse(r=>r.url().endsWith('/slots/generate'));
    await page.getByRole('button', { name:'Create bookable times', exact:true }).click();
    const r=await response; assert.equal(r.status(),201); return r.json();
  };
  assert.ok((await generate()).created>0);
  assert.equal((await generate()).created,0);
  await page.reload();
  await page.getByLabel('Business timezone').waitFor();
  assert.equal(await page.getByLabel('Business timezone').inputValue(),'Asia/Kolkata');
  const guest = await browser.newContext();
  const tabs = await Promise.all([guest.newPage(),guest.newPage()]);
  for(const [i,tab] of tabs.entries()) {
    await tab.goto(`${base}/book`);
    await tab.locator('.slot-button').first().click();
    await tab.locator('#guest-name').fill(`Guest ${i}`);
    await tab.locator('#guest-email').fill(`guest${i}@example.com`);
  }
  for(const [i,tab] of tabs.entries()) {
    const response=tab.waitForResponse(r=>r.url().endsWith('/bookings'));
    await tab.getByRole('button',{name:'Confirm booking',exact:true}).click();
    assert.equal((await response).status(), i===0?201:409);
  }
  const booking=await db.booking.findFirst();
  const slot=await db.slot.findUnique({where:{id:booking.slotId}});
  assert.equal((await generate()).created,0);
  const snapshot = { users:await db.user.count(), rules:await db.availabilityRule.findMany(), slots:await db.slot.findMany() };
  await stop(); await start();
  const api=async(path,options={})=>fetch(`${base}/api${path}`,options);
  assert.equal((await api('/health')).status,200);
  assert.equal((await api('/me',{headers:{Authorization:`Bearer ${accessToken}`}})).status,200);
  assert.deepEqual({users:await db.user.count(),rules:await db.availabilityRule.findMany(),slots:await db.slot.findMany()},snapshot);
  assert.deepEqual(await db.slot.findUnique({where:{id:booking.slotId}}),slot);
  assert.ok(!(await (await api('/slots')).json()).some(s=>s.id===slot.id));
  await page.reload();
  await page.getByLabel('Business timezone').waitFor();
  await page.getByLabel('Owner account', {exact:true}).click();
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.waitForURL('**/login');
  await page.goto(`${base}/dashboard`);
  await page.waitForURL('**/login');
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.locator('#owner-password').fill('wrong-password');
  const rejected=page.waitForResponse(r=>r.url().endsWith('/auth/login'));
  await page.locator('button[type=submit]').click();
  assert.equal((await rejected).status(),401);
  assert.equal((await context.cookies()).filter(c=>c.name==='refreshToken').length,0);
  assert.equal((await api('/auth/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({businessName:'Second',slug:'demo-studio',email:'second@example.com',password})})).status,409);
  if (process.env.BOOKME_CAPTURE_V2_BASELINE === '1') {
    const tenant = await db.tenant.findUniqueOrThrow({ where: { slug: 'demo-studio' }, select: { id: true, slug: true, timezone: true, slotMinutes: true } });
    const owner = await db.user.findFirstOrThrow({ where: { tenantId: tenant.id }, select: { id: true, tenantId: true } });
    const openSlot = await db.slot.findFirstOrThrow({ where: { tenantId: tenant.id, startsAt: { gt: new Date() }, booking: null }, orderBy: { startsAt: 'asc' } });
    const rules = await db.availabilityRule.findMany({ where: { tenantId: tenant.id }, orderBy: { weekday: 'asc' } });
    assert.ok(rules.length > 0);
    assert.equal(booking.tenantId, tenant.id);
    assert.equal(slot.tenantId, tenant.id);
    console.log('V2 migration baseline', JSON.stringify({ schema: url.searchParams.get('schema'), tenant, owner, rules, openSlot, bookedSlot: slot, booking: { id: booking.id, tenantId: booking.tenantId, slotId: booking.slotId } }));
  }
  await page.locator('#owner-password').fill(password);
  await page.locator('button[type=submit]').click();
  await page.getByLabel('Business timezone').fill('Europe/Paris');
  const other = await context.newPage();
  await other.goto(`${base}/login`);
  const second = await other.evaluate(async password => {
    const response = await fetch('/api/auth/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ businessName: 'Second', slug: 'second', email: 'second@example.com', password }),
    });
    return response.status;
  }, password);
  assert.equal(second, 201);
  const before = await db.tenant.findUniqueOrThrow({ where: { slug: 'second' } });
  let writes = 0;
  page.on('request', request => { if (request.method() === 'PUT') writes++; });
  await page.route('**/api/availability', route => route.fulfill({ status: 401 }), { times: 1 });
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.waitForURL('**/login');
  assert.equal(writes, 1);
  assert.deepEqual(await db.tenant.findUniqueOrThrow({ where: { slug: 'second' } }), before);
  assert.equal(await db.availabilityRule.count({ where: { tenantId: before.id } }), 0);
  await other.goto(`${base}/dashboard`);
  await other.getByLabel('Business timezone').waitFor();
  assert.equal(await other.locator('.owner-email').textContent(), 'second@example.com');
});
