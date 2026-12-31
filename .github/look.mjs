/* global process, console, URL */
// Opens the public page in three browser engines, as a visitor without any account.
import { chromium, firefox, webkit } from '@playwright/test';

const address = process.env.ADDRESS;
const engines = Object.entries({ chromium, firefox, webkit }).filter(([name]) => (process.env.ENGINES ?? 'chromium firefox webkit').includes(name));
let bad = 0;
for (const [name, engine] of engines) {
  const browser = await engine.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const trouble = [];
  const asked = new Map();
  let bytes = 0;
  page.on('console', (message) => message.type() === 'error' && trouble.push(message.text()));
  page.on('pageerror', (error) => trouble.push(error.message));
  page.on('request', (request) => asked.set(request.url(), (asked.get(request.url()) ?? 0) + 1));
  page.on('requestfailed', (request) => trouble.push(`${request.url()} failed: ${request.failure()?.errorText}`));
  page.on('requestfinished', async (request) => { bytes += (await request.sizes().catch(() => ({ responseBodySize: 0 }))).responseBodySize; });
  try {
    const began = Date.now();
    await page.goto(address);
    const search = page.getByRole('searchbox');
    await page.getByPlaceholder(/^Search [\d,]+ packages…$/).waitFor();
    console.log(`${name}: ready after ${Date.now() - began} ms, "${await search.getAttribute('placeholder')}"`);
    await page.waitForLoadState('networkidle');
    console.log(`  first visit: ${asked.size} files, ${(bytes / 1e6).toFixed(2)} MB, twice: ${[...asked].filter(([, times]) => times > 1).map(([url]) => url).join(' ') || 'none'}`);
    const setup = page.getByRole('region', { name: 'Your setup' });
    for (const tool of ['Node.js', 'Git']) await page.getByRole('button', { name: new RegExp(`^${tool.replace('.', '\\.')} [\\d.]+`) }).and(page.locator('[aria-pressed]')).first().click();
    if (name === 'chromium') for (const part of (await page.screenshot({ type: 'jpeg', quality: 60 })).toString('base64').match(/.{1,3000}/g)) console.log(`PICTURE ${part}`);
    for (const system of ['Windows', 'macOS', 'Linux']) {
      await setup.getByRole('radio', { name: system }).check({ force: true });
      console.log(`  ${system}: ${(await setup.locator('code').allTextContents()).join(' ⏎ ')}`);
    }
    await search.fill('ripgrep-all');
    const result = page.getByRole('region', { name: 'Search results' }).getByRole('button').and(page.locator('[aria-pressed]')).first();
    await result.waitFor();
    console.log(`  search: ${(await result.textContent()).trim().slice(0, 90)}`);
    await result.click();
    const link = page.url();
    console.log(`  address now: ${link}`);
    await page.waitForLoadState('networkidle');
    console.log(`  after a search: ${(bytes / 1e6).toFixed(2)} MB`);
    const other = await browser.newContext();
    const shared = await other.newPage();
    await shared.goto(link);
    await shared.getByRole('region', { name: 'Your setup' }).getByRole('button', { name: /^Remove ripgrep/i }).waitFor();
    console.log('  the link opens with the same tools for somebody else');
    console.log(`  hosts asked: ${[...new Set([...asked.keys()].filter((url) => url.startsWith('http')).map((url) => new URL(url).host))].join(' ')}`);
  } catch (error) {
    trouble.push(error.message);
  }
  console.log(`  trouble: ${trouble.join(' | ') || 'none'}`);
  bad += trouble.length;
  await browser.close();
}
process.exitCode = bad ? 1 : 0;
