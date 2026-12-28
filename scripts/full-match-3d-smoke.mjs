import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const out = new URL('../browser-artifacts/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--use-gl=angle',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox'],
});
const page = await browser.newPage({
  viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1,
});
const errors = [];
page.on('pageerror', error => errors.push(error.message));
try {
  await page.goto('http://127.0.0.1:4173/full-match-lab.html', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForFunction(() => window.__E11_DIAG__?.roster()?.active === 22,
    null, { timeout: 25000 });
  if (await page.locator('#field-3d').count() !== 1)
    throw new Error('11v11 WebGL canvas not mounted');
  await page.locator('#view-3d').click();
  await page.waitForFunction(() => {
    const visual = window.__E11_DIAG__?.visual();
    return visual?.webgl && visual.actors === 22;
  }, null, { timeout: 65000 });
  const before = await page.evaluate(() => window.__E11_DIAG__.snapshot());
  if (before.players.filter(p => p.active && !p.discipline.red).length !== 22)
    throw new Error('3D renderer must display 22 authoritative 11v11 players');
  if (await page.locator('#field-3d').isHidden())
    throw new Error('3D canvas is hidden in WebGL mode');
  await page.locator('#camera-3d').selectOption('tactical');
  await page.waitForFunction(() => window.__E11_DIAG__?.visual()?.mode === 'tactical');
  await page.locator('#start').click();
  await page.waitForFunction(() => window.__E11_DIAG__?.snapshot()?.phase === 'playing');
  await page.waitForTimeout(900);
  const active = await page.evaluate(() => window.__E11_DIAG__.visual().actors);
  if (active !== 22) throw new Error('Not all active 3D actors persisted after kickoff');
  await page.screenshot({ path: new URL('11v11-3d-webgl.png', out).pathname, timeout: 20000 });
  await page.locator('#view-2d').click();
  if (await page.locator('#field').isHidden())
    throw new Error('2D fallback not restored');
  await page.locator('#view-3d').click();
  await page.waitForFunction(() => window.__E11_DIAG__?.visual()?.webgl
    && window.__E11_DIAG__.visual().actors === 22, null, { timeout: 25000 });
  if (errors.length) throw new Error('Browser script errors: ' + errors.join(' | '));
  console.log('11v11 WebGL smoke passed: 22 actors, cameras, kickoff, 2D fallback, screenshots');
} finally {
  await browser.close();
}
