import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const out = new URL('../browser-artifacts/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--use-gl=angle',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
// Software WebGL in CI should validate behavior, not benchmark full grass detail.
await page.addInitScript(() => localStorage.setItem('hyperfootball.preferences.v1', JSON.stringify({ quality: 'low' })));
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));
const check = (value, message) => { if (!value) throw new Error(message); };
const screenshot = async name => {
  try {
    await page.screenshot({ path: new URL(name, out).pathname, timeout: 12000, animations: 'disabled' });
    return true;
  } catch (error) {
    console.warn('Optional screenshot unavailable: ' + name + ': ' + error.message);
    return false;
  }
};
let failed = false;
try {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.querySelector('#loading-screen');
    return loading?.classList.contains('done') || loading?.classList.contains('error');
  }, null, { timeout: 45000 });
  const loading = await page.locator('#loading-screen').getAttribute('class');
  check(loading.includes('done') && !loading.includes('error'), '3D renderer initialization failed: ' + loading);
  const webgl = await page.evaluate(() => {
    const canvas = document.querySelector('#game');
    return Boolean(canvas?.getContext('webgl2'));
  });
  check(webgl, 'Game canvas did not provide a real WebGL2 context');
  await screenshot('01-menu.png');

  // B0.1: field-based lineup editor must display actual five-a-side slots
  // and remain wired to the proven selectable XI and its validation.
  await page.locator('#squad-button').click();
  await page.waitForFunction(() => !document.querySelector('#squad-modal')?.classList.contains('hidden'));
  check(await page.locator('.squad-team-home .squad-pitch-player').count() === 5, 'Home board does not show five players');
  check(await page.locator('.squad-team-away .squad-pitch-player').count() === 5, 'Away board does not show five players');
  const originalLm = await page.locator('#squad-home-lm').inputValue();
  const originalRm = await page.locator('#squad-home-rm').inputValue();
  check(originalLm !== originalRm, 'Fixture must have distinct LM and RM players');
  // The dialog has fixed header/footer with a scrolling middle section.
  // Align the board inside the middle viewport before hitting its top row.
  await page.locator('.squad-team-home .squad-board').evaluate(element =>
    element.scrollIntoView({ block: 'start', behavior: 'instant' }));
    const markerHit = await page.evaluate(() => {
    const button = document.querySelector('.squad-team-home .squad-pitch-player[data-slot="ST"]');
    const pitch = button.closest('.squad-pitch');
    const rect = button.getBoundingClientRect();
    const parent = pitch.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const target = document.elementFromPoint(cx, cy);
    return { button: rect.toJSON(), pitch: parent.toJSON(), target: target?.outerHTML?.slice(0, 180),
      hitMarker: button.contains(target), position: getComputedStyle(button).position, pointerEvents: getComputedStyle(button).pointerEvents,
      overflow: getComputedStyle(pitch).overflow };
  });
  console.log('FIELD MARKER HIT TEST: ' + JSON.stringify(markerHit));
  check(markerHit.hitMarker, 'Pitch marker is not hit-testable by mouse');
  // Use genuine pointer input at the verified centre. locator.click can scroll
  // the nested modal again and move the target under the fixed header.
  await page.evaluate(() => {
    window.__formationClicks = 0;
    document.querySelector('.squad-team-home .squad-pitch-player[data-slot="ST"]')
      .addEventListener('click', () => { window.__formationClicks += 1; });
  });
  await page.mouse.click(markerHit.button.x + markerHit.button.width / 2,
    markerHit.button.y + markerHit.button.height / 2);
  const pitchClick = await page.evaluate(() => ({
    hits: window.__formationClicks,
    focused: document.activeElement?.id,
    hit: document.elementFromPoint(412, 270)?.closest('button')?.dataset.slot || null,
  }));
  console.log('FORMATION CLICK DIAGNOSTIC: ' + JSON.stringify(pitchClick));
  // Pointerdown intentionally prevents a follow-up click because moving
  // focus during pointerdown would otherwise scroll this nested modal.
  check(pitchClick.focused === 'squad-home-st',
    'Pitch player did not focus its replacement selector');
  await page.locator('#squad-home-lm').selectOption(originalRm);
  check(await page.locator('#squad-home-rm').inputValue() === originalLm, 'UI did not swap existing field positions');
  check((await page.locator('.squad-team-home .squad-pitch-player[data-slot="LM"]').getAttribute('aria-label')).includes('OVR '),
    'Pitch preview did not refresh player details');
  await screenshot('02-formation.png');
  await page.locator('.squad-apply').click();
  await page.waitForFunction(() => document.querySelector('#squad-modal')?.classList.contains('hidden'));
    await page.locator('#start-button').click();
  await page.waitForFunction(() => document.body.classList.contains('is-playing'));
  check(await page.locator('#welcome').evaluate(element => element.classList.contains('hidden')), 'Start did not hide the menu');
  const clockStart = await page.locator('#match-clock').innerText();
  await page.waitForFunction(previous => document.querySelector('#match-clock')?.textContent !== previous, clockStart, { timeout: 25000 });
  await screenshot('02-match.png');
  // Verify actual game input events do not crash the render loop.
  await page.locator('#game').focus();
  await page.keyboard.down('w');
  await page.waitForTimeout(350);
  await page.keyboard.up('w');
  await page.keyboard.press('j');
  await page.keyboard.press('q');
  await page.waitForTimeout(700);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#pause-modal')?.classList.contains('hidden'), null, { timeout: 5000 });
  await screenshot('03-pause.png');
  const pauseClock = await page.locator('#match-clock').innerText();
  await page.waitForTimeout(400);
  check(await page.locator('#match-clock').innerText() === pauseClock, 'Match clock advanced while paused');
  await page.locator('#resume-button').click();
  await page.waitForFunction(() => document.querySelector('#pause-modal')?.classList.contains('hidden'));
  await page.locator('#game').focus();
  await page.keyboard.press('r');
  await page.waitForTimeout(250);
  check((await page.locator('#match-home-score').innerText()) === '0', 'Match reset did not reset home score');
  check((await page.locator('#match-away-score').innerText()) === '0', 'Match reset did not reset away score');
  await screenshot('04-reset.png');

  // Switch to training via the game's own UI.
  await page.locator('#home-button').click();
  await page.waitForFunction(() => !document.querySelector('#welcome')?.classList.contains('hidden'));
  await page.locator('.mode-button[data-mode="training"]').click();
  await page.locator('#start-button').click();
  await page.waitForFunction(() => document.body.classList.contains('is-playing')
    && !document.body.classList.contains('is-match'), null, { timeout: 10000 });
  await screenshot('05-training.png');

  check(pageErrors.length === 0, 'Browser exception(s): ' + pageErrors.join(' | '));
  await writeFile(new URL('result.json', out), JSON.stringify({
    passed: true, webgl, matchClockStart: clockStart, pageErrors, userAgent: await page.evaluate(() => navigator.userAgent),
  }, null, 2));
  console.log('PHASE-1 BROWSER SMOKE PASSED: WebGL2, match, input, pause, reset and training');
} catch (error) {
  failed = true;
  await writeFile(new URL('failure.txt', out), error.stack ?? String(error));
  await screenshot('failure.png').catch(() => {});
  console.error('PHASE-1 BROWSER SMOKE FAILED:', error.stack ?? error);
} finally {
  await browser.close();
}
if (failed) process.exitCode = 1;
