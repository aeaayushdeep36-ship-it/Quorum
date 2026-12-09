// End-to-end smoke test of the integrated app. Needs `npm run build` and `npm run dev` running.
// Usage: node e2e/smoke.mjs [baseUrl]   (uses the local Chrome or Edge install)
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://localhost:8788';
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!CHROME) throw new Error('No Chrome or Edge found');
mkdirSync('e2e/shots', { recursive: true });

const results = [];
let currentPage = null;
const page = () => currentPage;
const problems = [];
const step = async (name, fn) => {
  const started = Date.now();
  try {
    await fn();
    results.push(`PASS ${name} (${Date.now() - started}ms)`);
  } catch (err) {
    results.push(`FAIL ${name}: ${String(err.message).split('\n')[0]}`);
    await page().screenshot({ path: `e2e/shots/FAIL-${results.length}.png` }).catch(() => undefined);
  }
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const watch = (page, label) => {
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) {
      const text = m.text();
      if (!/favicon/i.test(text)) problems.push(`[${label}] console.${m.type()}: ${text.slice(0, 200)}`);
    }
  });
  page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${String(e).slice(0, 200)}`));
  page.on('requestfailed', (r) => problems.push(`[${label}] requestfailed: ${r.url()}`));
};

const ctxA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const a = await ctxA.newPage();
currentPage = a;
watch(a, 'A');
let planUrl = '';
let recoveryLink = '';

await step('home loads with provisional handle and no errors', async () => {
  await a.goto(BASE, { waitUntil: 'networkidle' });
  await a.getByRole('button', { name: /Open account settings for/ }).waitFor();
  await a.screenshot({ path: 'e2e/shots/01-home.png' });
});

await step('demo replay runs and shows a Verified Demo Replay dashboard', async () => {
  await a.getByText('Watch Live Audit Demo').first().click();
  await a.getByText('Verified Demo Replay').first().waitFor({ timeout: 30000 });
  await a.screenshot({ path: 'e2e/shots/02-demo-dashboard.png' });
});

await step('demo plan share explains it is device-only', async () => {
  await a.getByRole('button', { name: /^Private$/ }).first().click();
  await a.getByText(/Demo replays live only on this device/).waitFor({ timeout: 5000 });
});

await step('live run: Cultural Fest with sample data streams and saves', async () => {
  await a.getByRole('button', { name: /Cultural Fest/ }).first().click();
  await a.getByRole('button', { name: /Launch War Room/ }).waitFor({ timeout: 10000 });
  await a.getByRole('button', { name: /Launch War Room/ }).click();
  await a.getByText(/Mastermind Task Dependency Graph/).waitFor({ timeout: 60000 });
  await a.screenshot({ path: 'e2e/shots/03-war-room-live.png' });
  await a.getByText('Live Run').first().waitFor({ timeout: 150000 });
  await a.screenshot({ path: 'e2e/shots/04-live-dashboard.png', fullPage: false });
});

await step('live dashboard has budget, schedule and checklist content', async () => {
  await a.getByText(/^Schedule \(\d+\)/).first().click();
  await a.getByText(/Planned by/).first().waitFor();
  await a.getByText(/^Checklist \(\d+\/\d+\)/).first().click();
  await a.screenshot({ path: 'e2e/shots/05-live-checklist.png' });
});

await step('identity now comes from the server (generated handle, plan listed)', async () => {
  await a.reload({ waitUntil: 'networkidle' });
  await a.getByText(/Welcome back, @/).first().waitFor({ timeout: 10000 });
  await a.getByText(/Cultural Fest/).first().waitFor();
});

await step('opening a saved server plan loads it', async () => {
  await a.getByRole('button', { name: /Open Plan/ }).first().click();
  await a.getByText('Live Run').first().waitFor({ timeout: 15000 });
});

await step('sharing: toggle on, link works read-only for a stranger', async () => {
  await a.getByRole('button', { name: /^Private$/ }).first().click();
  await a.getByRole('button', { name: /^Shared$/ }).first().waitFor({ timeout: 10000 });
  const id = await a.evaluate(async () => {
    const r = await fetch('/api/my-plans');
    return (await r.json()).plans[0].id;
  });
  planUrl = `${BASE}/plan/${id}`;
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const b = await ctxB.newPage();
  watch(b, 'B');
  await b.goto(planUrl, { waitUntil: 'networkidle' });
  await b.getByText(/Shared read-only preview/).waitFor({ timeout: 15000 });
  const exitBtn = await b.getByRole('button', { name: 'Exit Preview' }).count();
  if (exitBtn !== 0) throw new Error('stranger can exit read-only preview');
  await b.screenshot({ path: 'e2e/shots/06-shared-view.png' });
  await ctxB.close();
});

await step('unsharing makes the link 404 for strangers', async () => {
  await a.getByRole('button', { name: /^Shared$/ }).first().click();
  await a.getByRole('button', { name: /^Private$/ }).first().waitFor({ timeout: 10000 });
  const ctxC = await browser.newContext();
  const c = await ctxC.newPage();
  await c.goto(planUrl, { waitUntil: 'networkidle' });
  await c.getByText(/private or no longer exists/).waitFor({ timeout: 15000 });
  await ctxC.close();
});

await step('username claim, recovery link, restore in a fresh browser (once)', async () => {
  await a.getByRole('button', { name: /Open account settings for/ }).click();
  const handle = `e2e_${Date.now().toString(36).slice(-8)}`;
  await a.getByLabel('Public Display Handle').fill(handle);
  await a.getByRole('button', { name: 'Save Handle' }).click();
  await a.getByRole('button', { name: `Open account settings for ${handle}` }).waitFor({ timeout: 10000 });
  await a.getByRole('button', { name: 'Generate Single-Use Link' }).click();
  recoveryLink = await a.getByLabel('Generated recovery link').inputValue();
  if (!/\/recover#[A-Za-z0-9_-]{43}$/.test(recoveryLink)) throw new Error(`bad link ${recoveryLink}`);
  await a.screenshot({ path: 'e2e/shots/07-account.png' });

  const ctxD = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const d = await ctxD.newPage();
  watch(d, 'D');
  await d.goto(recoveryLink.replace(/^https?:\/\/[^/]+/, BASE), { waitUntil: 'networkidle' });
  await d.getByText(new RegExp(`Session restored for @${handle}`)).waitFor({ timeout: 15000 });
  if (d.url().includes('#')) throw new Error('recovery code left in the URL');
  await d.getByText(/Cultural Fest/).first().waitFor({ timeout: 10000 });
  await ctxD.close();

  const ctxE = await browser.newContext();
  const e = await ctxE.newPage();
  await e.goto(recoveryLink.replace(/^https?:\/\/[^/]+/, BASE), { waitUntil: 'networkidle' });
  await e.getByText(/invalid or has already been used/).waitFor({ timeout: 15000 });
  await ctxE.close();
});

await step('re-plan runs live and records lineage', async () => {
  await a.keyboard.press('Escape');
  await a.getByRole('button', { name: /Open Plan/ }).first().click();
  await a.getByRole('button', { name: /^Re-plan$/ }).click();
  await a.getByText(/Guests \+50/).first().click();
  await a.getByText(/Re-planned from/).first().waitFor({ timeout: 150000 });
  await a.screenshot({ path: 'e2e/shots/08-replan.png' });
});

await step('delete a plan removes it from the server', async () => {
  const before = await a.evaluate(async () => (await (await fetch('/api/my-plans')).json()).plans.length);
  await a.getByRole('button', { name: /^Delete / }).first().click();
  await a.waitForTimeout(1500);
  const after = await a.evaluate(async () => (await (await fetch('/api/my-plans')).json()).plans.length);
  if (after !== before - 1) throw new Error(`expected ${before - 1} plans, got ${after}`);
});

await step('delete all my data wipes the account', async () => {
  const handle = await a.evaluate(async () => (await (await fetch('/api/me')).json()).user.username);
  await a.getByRole('button', { name: /Open account settings for/ }).click();
  await a.getByRole('button', { name: /Delete all my data/ }).click();
  await a.getByLabel('Confirm username to delete all data').fill(handle);
  await a.getByRole('button', { name: 'Permanently Delete' }).click();
  await a.waitForTimeout(1500);
  const me = await a.evaluate(async () => (await (await fetch('/api/me')).json()).user);
  if (me !== null) throw new Error('account still exists');
});

await browser.close();
console.log(results.join('\n'));
console.log(`\nBrowser problems (${problems.length}):`);
for (const p of [...new Set(problems)].slice(0, 25)) console.log(` - ${p}`);
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
