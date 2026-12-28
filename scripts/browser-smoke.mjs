import { chromium } from 'playwright';
import { createDemoCatalog, parseRosterImport } from '../src/roster.js';
import { mkdir, writeFile, readFile } from 'node:fs/promises';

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
const screenshot = async (name, { timeout = 6500, fallbackSelector = null } = {}) => {
  const path = new URL(name, out).pathname;
  try {
    await page.screenshot({ path, timeout, animations: 'disabled' });
    return true;
  } catch (error) {
    // On SwiftShader, a full-page screenshot can miss its deadline even with
    // a fully functional modal. Crop the actual editor as a second attempt.
    if (fallbackSelector) {
      try {
        await page.locator(fallbackSelector).screenshot({
          path, timeout: 18000, animations: 'disabled',
        });
        return true;
      } catch (fallbackError) {
        console.warn('Editor screenshot fallback unavailable: ' + name + ': ' + fallbackError.message);
      }
    }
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
  // Do not regress the welcome actions when the optional second-human
  // selector adds vertical content above the Start button.
  const verifyMenuActions = async mode => {
    const start = await page.locator('#start-button').boundingBox();
    const squad = await page.locator('#squad-button').boundingBox();
    check(Boolean(start && squad), mode + ': welcome actions must be visible');
    const overlapX = start.x < squad.x + squad.width && squad.x < start.x + start.width;
    const overlapY = start.y < squad.y + squad.height && squad.y < start.y + start.height;
    check(!(overlapX && overlapY), mode + ': Team Management button overlaps the Start button');
    check(start.y >= 0 && start.y + start.height <= 768,
      mode + ': Start action must fit within desktop viewport');
  };
  await verifyMenuActions('single');
  await screenshot('01-menu.png');

  // Phase B: the compact console MUST use the validated Worker data endpoint,
  // not require navigating to the dense legacy import/editor screen first.
  const sourceFixture = parseRosterImport({
    get: 'players/squads', errors: [], results: 1, paging: { current: 1, total: 1 },
    response: [{
      team: {id: 9001, name:'Browser API Club'},
      players:['Goalkeeper','Defender','Midfielder','Midfielder','Attacker','Attacker']
        .map((position, index) => ({
          id:900100+index, name:'Verified Player '+index,
          number:index+1,position,age:25,
        })),
    }],
  }, { now: '2026-12-26T00:00:00.000Z' });
  const sourcedClub={
    ...sourceFixture.clubs[0],country:'England',
    teamDetails:{founded:1878,venue:{name:'Fixture Training Arena',city:'Manchester',
      capacity:74310},retrievedAt:'2026-12-26T00:00:00.000Z',stale:false},
  };
  const sourcedCatalog={...sourceFixture,clubs:[sourcedClub]};
  const sourceRoute = route => route.fulfill({
    status:200,
    contentType:'application/json',
    body:JSON.stringify({ status:'ready', catalog:sourcedCatalog, message:'API source available', refreshIntervalDays:7 }),
  });
  await page.route('**/api/squads', sourceRoute);
  // B0.2: select positions from the pitch, substitute from the bench and
  // exchange outfield players without changing the five-slot match contract.
  await page.locator('#fc-nav-squad').click();
  await page.waitForFunction(() => !document.querySelector('#squad-modal')?.classList.contains('hidden'));
  await page.waitForFunction(() => document.querySelector('.fc-source-badge')?.dataset.status === 'ready', null, {timeout:15000});
  check((await page.locator('.fc-source-badge').innerText()).includes('1 KLUB'),
    'Compact FC management must identify the actual imported API club count');
  check(await page.locator('.fc-club-select[data-side="home"] option[value="api-football:team:9001"]').count() === 1,
    'Source-backed club must become selectable without opening Advanced settings');
  const demoChoice = await page.locator('.fc-club-select[data-side="home"]').inputValue();
  await page.locator('.fc-club-select[data-side="home"]').selectOption('api-football:team:9001');
  check((await page.locator('.fc-team-profile').first().innerText())
    .includes('Stadion Fixture Training Arena'),
    '5v5 Team Management shows validated club metadata without an extra API request');
  check(await page.locator('.fc-player[data-side="home"]').count() === 5
    && (await page.locator('.fc-player-rating').allTextContents()).every(text => text === '—'),
    'Real players show position-based starters but must never invent official FIFA ratings');
  await page.locator('.fc-club-select[data-side="home"]').selectOption(demoChoice);
  await page.unroute('**/api/squads', sourceRoute);
  await page.locator('.fc-source-badge').click();
  await page.waitForFunction(() => document.querySelector('.fc-source-badge')?.dataset.status === 'unavailable', null, {timeout:15000});
  check(await page.locator('.fc-club-select[data-side="home"] option[value="api-football:team:9001"]').count() === 1,
    'Transient API outage must keep already loaded roster choices intact');
  check(await page.locator('.fc-tabs .fc-tab').count() === 3
    && await page.locator('.fc-tab.active').innerText() === 'SQUAD',
    'Simplified console UI must expose exactly Squad, Tactics and Assignments tabs');
  check(await page.locator('.fc-team').count() === 1
    && await page.locator('.fc-player[data-side="home"]').count() === 5,
    'Single-player menu must show one team with 5 starters on the pitch');
  check(await page.locator('.fc-reserve[data-side="home"]').count() >= 4
    && await page.locator('.fc-reserve[data-side="away"]').count() === 0,
    'FC-inspired menu must keep reserves separate from all five pitch starters');
  const compactPitch = await page.locator('.fc-pitch').first().boundingBox();
  const compactBench = await page.locator('.fc-bench').first().boundingBox();
  check(Boolean(compactPitch && compactBench)
    &&compactBench.x>=compactPitch.x+compactPitch.width-3
    &&Math.abs(compactBench.y-compactPitch.y)<22,
    'Compact solo bench must sit RIGHT of the pitch, never below the starters');
  await screenshot('01-new-console-solo-1366x768.png', { fallbackSelector: '#squad-modal' });
  await page.locator('.fc-tab[data-tab="tactics"]').click();
  check(await page.locator('.fc-option-tile').count() >= 6,
    'Tactics tab should show compact styles and formation choices');
  await page.locator('.fc-tab[data-tab="assignments"]').click();
  check(await page.locator('.fc-assign-select').count() === 3,
    'Assignments must have only captain and two available set-piece choices');
  await page.locator('.fc-tab[data-tab="squad"]').click();
  const firstField = page.locator('.fc-player[data-side="home"][data-slot="ST"]');
  const pressPitchAt = async locator => {
    const bounds = await locator.boundingBox();
    check(Boolean(bounds), 'Pitch marker is not measurable');
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  };
  await pressPitchAt(firstField);
  check(await firstField.getAttribute('aria-pressed') === 'true',
    'Pitch starter selection did not work');
  await pressPitchAt(firstField);
  await page.locator('.fc-footer-actions .fc-secondary').first().click();
  check(await page.locator('.squad-team-home').isVisible(),
    'Optional advanced editor must remain accessible without cluttering the default UI');
  const compositor = await page.evaluate(() => ({
    editor: document.body.classList.contains('is-managing-squad'),
    canvas: getComputedStyle(document.querySelector('#game')).visibility,
    blur: getComputedStyle(document.querySelector('.modal-backdrop')).backdropFilter,
  }));
  check(compositor.editor && compositor.canvas === 'hidden' && compositor.blur === 'none',
    'Full-screen team editor must suspend WebGL compositing and background blur');
  const home = page.locator('.squad-team-home');
  const away = page.locator('.squad-team-away');
  check(await page.locator('#squad-title').innerText() === 'TEAM MANAGEMENT',
    'Console Team Management title not rendered');
  // Single Player is the playable default: one visible human team's pitch
  // and right-hand bench, plus a small CPU opponent selector (not an editor).
  check(await home.isVisible() && !await away.isVisible(),
    'One human must see exactly one editable Team Management workspace');
  check(await page.locator('#squad-content').getAttribute('data-editor-mode') === 'single'
    && await page.locator('.squad-team:visible').count() === 1,
    'Default game mode must remain one human against CPU');
  check(await page.locator('#squad-team-tab-away').isHidden()
    && await page.locator('.squad-solo-opponent').isVisible(),
    'CPU team should be selectable without a second tactical editor');
  check(await page.locator('.squad-opponent-select').inputValue() !== '',
    'Single Player CPU opponent must remain selected');
  const soloField = await home.locator('.squad-pitch').boundingBox();
  const soloBench = await home.locator('.squad-candidates').boundingBox();
  check(Boolean(soloField && soloBench) && soloBench.x > soloField.x + soloField.width - 2,
    'Single Player reserves must appear beside, not below, the only pitch');
  await page.locator('.squad-mode-option[data-menu="tactics"]').click();
  check(await page.locator('.squad-tactic-team').count() === 1
    && await page.locator('.squad-instruction-select').count() === 8,
    'CPU tactical controls must not appear in Single Player');
  await page.locator('.squad-mode-option[data-menu="clubs"]').click();
  check(await page.locator('.squad-directory-team').count() === 1,
    'Single Player club directory must edit only the human team');
  await page.locator('.squad-mode-option[data-menu="lineup"]').click();
  const editorViewport = await page.locator('.squad-editor-viewport').boundingBox();
  const soloGoalkeeper = await home.locator('.squad-pitch-player[data-slot="GK"]').boundingBox();
  check(Boolean(editorViewport && soloGoalkeeper)
    && soloGoalkeeper.y + soloGoalkeeper.height <= editorViewport.y + editorViewport.height + 4,
    'Solo starting goalkeeper must fit above the fixed footer at 1366x768');
  check(await screenshot('02-solo-editor-1366x768.png', {
    timeout: 14000, fallbackSelector: '#squad-modal',
  }), 'Solo Team Management screenshot must be captured for layout review');

  // Local multiplayer is now an actual MATCH MODE, picked on the welcome
  // screen before opening Team Management. The editor cannot quietly change
  // the number of humans during a pending match.
  await page.locator('.squad-close').click();
  await page.waitForFunction(() => document.querySelector('#squad-modal')?.classList.contains('hidden'));
  check(await page.locator('.human-mode-button[data-player-mode="single"]').getAttribute('aria-pressed') === 'true',
    'Existing one-human match must stay the default');
  await page.locator('.human-mode-button[data-player-mode="local"]').click();
  check(await page.locator('.human-mode-button[data-player-mode="local"]').getAttribute('aria-pressed') === 'true',
    'Explicit local multiplayer mode must be selected');
  check(await page.locator('#local-controls-note').isVisible()
    && await page.locator('#away-mode-label').innerText() === 'PEMAIN 2',
    'Welcome must show the two-player keyboard contract and second human team');
  await verifyMenuActions('local');
  await screenshot('01-local-menu.png');
  await page.locator('#fc-nav-squad').click();
  await page.waitForFunction(() => !document.querySelector('#squad-modal')?.classList.contains('hidden'));
  check(await page.locator('.fc-team').count() === 2
    && await page.locator('.fc-player').count() === 10
    && await page.locator('.fc-bench').count() === 2,
    'Local 2P must display both compact FC-style squads with separate reserves');
  for(const side of ['home','away']){
    const team=page.locator('.fc-team[data-side="'+side+'"]');
    const pitch=await team.locator('.fc-pitch').boundingBox();
    const bench=await team.locator('.fc-bench').boundingBox();
    check(Boolean(pitch&&bench)&&bench.x>=pitch.x+pitch.width-3
      &&Math.abs(bench.y-pitch.y)<22,
      'Local 2P must place each team bench to the right of its own pitch: '+side);
    check(await team.locator('.fc-player').count()===5
      &&await team.locator('.fc-reserve').count()>0
      &&await team.locator('.fc-bench .fc-player').count()===0,
      'Starters must live on pitch, while only substitutes live in each bench: '+side);
  }
  await screenshot('01-new-console-local-1366x768.png', { fallbackSelector: '#squad-modal' });
  await page.setViewportSize({width:560,height:900});
  for(const side of ['home','away']){
    const team=page.locator('.fc-team[data-side="'+side+'"]');
    const pitch=await team.locator('.fc-pitch').boundingBox();
    const bench=await team.locator('.fc-bench').boundingBox();
    check(Boolean(pitch&&bench)&&bench.x>=pitch.x+pitch.width-3,
      'Responsive 560px local team still places the bench on the pitch RIGHT: '+side);
  }
  await screenshot('01-new-console-local-560x900.png',{fallbackSelector:'#squad-modal'});
  await page.setViewportSize({width:1366,height:768});
  await page.locator('.fc-footer-actions .fc-secondary').first().click();
  check(await page.locator('#squad-content').getAttribute('data-editor-mode') === 'local',
    'Playable multiplayer must directly select the two-team editor layout');
  check(await home.isVisible() && await away.isVisible()
    && await page.locator('.squad-editor-mode-title').innerText() === '2 PEMAIN · MULTIPLAYER LOKAL',
    'Two local humans must have independent, simultaneously visible team editors');
  check(await page.locator('.squad-solo-opponent').isHidden()
    && await page.locator('#squad-team-tab-away').isVisible(),
    'Two-human mode must hide the CPU-only opponent selector');
  for (const team of [home, away]) {
    const gk = await team.locator('.squad-pitch-player[data-slot="GK"]').boundingBox();
    const frame = await page.locator('.squad-editor-viewport').boundingBox();
    check(Boolean(gk && frame) && gk.y + gk.height <= frame.y + frame.height + 4,
      'Both 5v5 formations must fit above the fixed footer at 1366x768');
  }
  check(await home.locator('.squad-club-crest').count() === 1
    && await away.locator('.squad-club-crest').count() === 1,
    'Both clubs must show an original crest in the team header');
  check(await page.locator('.squad-pad-status').innerText() === 'KEYBOARD / MOUSE',
    'Keyboard and mouse must remain the PC default');
  check(await page.locator('.squad-pad-shortcuts').isHidden(),
    'Console-only L1/R1 and symbol shortcuts must be hidden without a controller');
  await screenshot('02-management-open.png');
  // The FIFA/PES-inspired tactical lens is read-only and shared by BOTH
  // pitches; it never creates starter rows in either substitutes panel.
  check(await page.locator('.squad-phase-toolbar').count() === 1,
    'Both teams must share a clear attacking/defensive preview switcher');
  check(await page.locator('.squad-phase-option[data-phase="attack"]').getAttribute('aria-pressed') === 'true',
    'Attacking lens must be the default');
  check(await home.locator('.squad-pitch-player[data-preview-phase="attack"]').count() === 5
    && await away.locator('.squad-pitch-player[data-preview-phase="attack"]').count() === 5,
    'Both visible formations must show the same tactical phase');
  check(await home.locator('.squad-phase-instruction').count() === 0,
    'Default balanced instructions must not fabricate player behaviors');
  check(await page.locator('#squad-team-tab-home').getAttribute('aria-pressed') === 'true',
    'Home shortcut should be initially active');
  const homeBounds = await home.boundingBox();
  const awayBounds = await away.boundingBox();
  check(homeBounds && awayBounds && awayBounds.x > homeBounds.x + homeBounds.width,
    'Desktop must show both team-management areas side by side');
  await page.locator('#squad-team-tab-away').click();
  check(await home.isVisible() && await away.isVisible(),
    'Choosing a team must not hide either pitch');
  check(await page.locator('#squad-team-tab-away').getAttribute('aria-pressed') === 'true',
    'Away team shortcut did not activate');
  await page.locator('#squad-team-tab-away').press('ArrowLeft');
  check(await page.locator('#squad-team-tab-home').getAttribute('aria-pressed') === 'true'
    && await away.isVisible(), 'Keyboard side navigation must keep both visible');
  await page.locator('#squad-team-tab-home').focus();
  await page.keyboard.press('e');
  check(await page.locator('#squad-team-tab-away').getAttribute('aria-pressed') === 'true',
    'E hotkey must focus the opponent without hiding the home pitch');
  await page.keyboard.press('q');
  check(await page.locator('#squad-team-tab-home').getAttribute('aria-pressed') === 'true',
    'Q hotkey must restore team focus');
  await page.keyboard.press('3');
  check(await page.locator('.squad-mode-option[data-menu="formation"]').getAttribute('aria-pressed') === 'true',
    'Numeric menu shortcut must open formation screen');
  // Standard Gamepad API smoke: shoulder tab cycling and Circle back.
  await page.evaluate(() => {
    window.__testPad = { connected: true, mapping: 'standard',
      buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true, value: () => [window.__testPad],
    });
  });
  await page.waitForFunction(() => document.querySelector('.squad-pad-status')?.classList.contains('connected'));
  check(await page.locator('.squad-pad-status').innerText() === 'CONTROLLER TERHUBUNG',
    'Gamepad connection indicator missing');
  check(await page.locator('.squad-pad-shortcuts').isVisible(),
    'Console-only prompts should appear with a connected controller');
  const padPress = async (index, expectedMenu) => {
    await page.evaluate(i => { window.__testPad.buttons[i].pressed = true; }, index);
    await page.waitForFunction(menu => document.querySelector(
      '.squad-mode-option[data-menu="' + menu + '"]')?.getAttribute('aria-pressed') === 'true',
      expectedMenu, { timeout: 8000 });
    await page.evaluate(i => { window.__testPad.buttons[i].pressed = false; }, index);
    // Software WebGL can run below 10 FPS. Wait for multiple actual browser
    // animation frames so the application sees the release before next press.
    await page.evaluate(() => new Promise(resolve => {
      let remaining = 3;
      const step = () => --remaining ? requestAnimationFrame(step) : resolve();
      requestAnimationFrame(step);
    }));
  };
  await padPress(5, 'tactics'); // R1: formation -> tactics
  await padPress(4, 'formation'); // L1: tactics -> formation
  await padPress(1, 'lineup'); // Circle: back to lineup, without closing modal
  check(await page.locator('.squad-mode-option[data-menu="lineup"]').getAttribute('aria-pressed') === 'true'
    && await page.locator('#squad-modal').isVisible(),
    'Circle should return to lineup first');
  await page.evaluate(() => { window.__testPad.connected = false; });
  await page.waitForFunction(() => !document.querySelector('.squad-pad-status')?.classList.contains('connected'));
  await page.keyboard.press('3');
  await page.keyboard.press('Escape');
  check(await page.locator('#squad-modal').isVisible()
    && await page.locator('.squad-mode-option[data-menu="lineup"]').getAttribute('aria-pressed') === 'true',
    'Escape must return to squad without closing the entire management screen');

  const fieldBox = await home.locator('.squad-pitch').boundingBox();
  const benchBox = await home.locator('.squad-candidates').boundingBox();
  const awayField = await away.locator('.squad-pitch').boundingBox();
  const awayBench = await away.locator('.squad-candidates').boundingBox();
  check(Boolean(fieldBox && benchBox && awayField && awayBench)
    && benchBox.x > fieldBox.x + fieldBox.width - 2
    && awayBench.x > awayField.x + awayField.width - 2,
    'Both player lists must be NEXT TO their own pitch, never below');
  check(await home.locator('.squad-manual').evaluate(node => !node.open),
    'Manual selectors should be collapsed by default');
  for (const menu of ['clubs','lineup','formation','tactics','roles','players','data']) {
    check(await page.locator('.squad-mode-option[data-menu="' + menu + '"]').count() === 1,
      'Missing full Team Management menu: ' + menu);
  }

  // Keyboard first: arrows navigate between markers and the bench without
  // making an accidental substitution. Enter continues to activate a marker.
  const originalKeyboardCb = await page.locator('#squad-home-cb').inputValue();
  await home.locator('.squad-pitch-player[data-slot="CB"]').focus();
  await page.keyboard.press('ArrowDown');
  check(await home.locator('.squad-pitch-player:focus').count() === 1,
    'ArrowDown must move keyboard focus to another pitch marker');
  await page.keyboard.press('ArrowRight');
  check(await home.locator('.squad-candidate:focus').count() === 1,
    'ArrowRight must navigate from pitch to bench on PC');
  await page.keyboard.press('ArrowLeft');
  check(await home.locator('.squad-pitch-player:focus').count() === 1,
    'ArrowLeft must navigate back to the pitch on PC');
  check(await page.locator('#squad-home-cb').inputValue() === originalKeyboardCb,
    'Keyboard navigation may not make an unconfirmed substitution');

  await page.locator('.squad-mode-option[data-menu="clubs"]').click();
  check(await page.locator('.squad-directory-team').count() === 2,
    'Club menu must show independent directories for both teams');
  await page.locator('.squad-directory-team[data-side="home"] .squad-club-search').fill('NUSA');
  check(await page.locator('.squad-directory-team[data-side="home"] .squad-club-choice').count() === 1,
    'Home club search did not filter its list');
  check(await page.locator('.squad-directory-team[data-side="away"] .squad-club-choice').count() >= 2,
    'Searching home clubs must not unexpectedly filter opponent choices');
  // Existing demo squads have no official country/league metadata. Do not
  // assign fictitious competition labels by inference.
  check(await page.locator('.squad-country-filter[data-side="home"]').isDisabled()
    && await page.locator('.squad-league-filter[data-side="away"]').isDisabled(),
    'Unknown competition data must not become invented filter choices');
  await screenshot('02-club-picker.png');

  // Import a catalog with explicitly supplied competition labels; verify
  // country/league metadata survives validation and the two sides filter
  // independently. This fixture has fictional teams and fictional leagues.
  const fixture = structuredClone(createDemoCatalog());
  fixture.clubs[0].country = 'Indonesia';
  fixture.clubs[0].league = 'Liga Uji Nusantara';
  fixture.clubs[1].country = 'Saudi Arabia';
  fixture.clubs[1].league = 'Liga Uji Arabia';
  await page.locator('#squad-modal input[type="file"]').setInputFiles({
    name:'fictional-club-categories.json', mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(fixture)),
  });
  await page.waitForFunction(() => document.querySelector(
    '.squad-country-filter[data-side="home"]')?.options?.length === 3,
    null, {timeout:12000});
  check(await page.locator('.squad-club-choice').count() >= 2,
    'Club picker disappeared after importing category metadata');
  const homeCountry = page.locator('.squad-country-filter[data-side="home"]');
  const awayCountry = page.locator('.squad-country-filter[data-side="away"]');
  await page.locator('.squad-directory-team[data-side="home"] .squad-club-search').fill('');
  await homeCountry.selectOption('Indonesia');
  check(await page.locator('.squad-directory-team[data-side="home"] .squad-club-choice').count() === 1,
    'Home country filter did not restrict club choices');
  check(await awayCountry.inputValue() === '',
    'Selecting a home country must not modify away club filters');
  await page.locator('.squad-league-filter[data-side="home"]').selectOption('Liga Uji Nusantara');
  check(await page.locator('.squad-directory-team[data-side="home"] .squad-club-choice').count() === 1,
    'Home league filtering returned an incorrect club');
  await page.locator('.squad-directory-team[data-side="away"] .squad-club-search').fill('Arabia');
  check(await page.locator('.squad-directory-team[data-side="away"] .squad-club-choice').count() === 1,
    'Away search did not recognize explicit league metadata');
  await awayCountry.selectOption('Saudi Arabia');
  check(await page.locator('.squad-league-filter[data-side="away"] option').count() === 2,
    'Away league options should be derived from selected country');
  await homeCountry.selectOption('Saudi Arabia');
  check(await page.locator('.squad-league-filter[data-side="home"]').inputValue() === '',
    'Changing country must reset a stale league filter');
  check(await page.locator('.squad-directory-team[data-side="home"] .squad-club-choice').count() === 1,
    'New country selection did not update home results');
  await page.locator('.squad-directory-team[data-side="home"] .squad-filter-reset').click();
  await page.locator('.squad-directory-team[data-side="away"] .squad-filter-reset').click();
  check(await page.locator('.squad-directory-team[data-side="home"] .squad-club-choice').count() === 2
    && await page.locator('.squad-directory-team[data-side="away"] .squad-club-choice').count() === 2,
    'Resetting filters must restore both independent club catalogs');

  await screenshot('02-competition-filters.png');
  await page.locator('.squad-mode-option[data-menu="formation"]').click();
  check((await page.locator('.squad-menu-context').innerText()).includes('1–2–1'),
    'Formation menu does not describe the playable layout');
  check(await page.locator('.squad-context-action').count() === 2,
    'Formation menu must allow independent reset of both teams');
  check(await page.locator('.squad-formation-preset').count() === 6,
    'Both clubs must have three actually playable 5v5 formations');
  await page.locator('.squad-formation-preset[data-side="home"][data-formation="shield"]').click();
  check(await home.locator('.squad-pitch').getAttribute('data-formation') === 'shield'
    && await home.locator('.squad-pitch-player[data-slot="LM"] .squad-pitch-position').innerText() === 'LB',
    'Two-back shape was not previewed on home pitch');
  await page.locator('.squad-formation-preset[data-side="away"][data-formation="spear"]').click();
  check(await away.locator('.squad-pitch').getAttribute('data-formation') === 'spear'
    && await away.locator('.squad-pitch-player[data-slot="RM"] .squad-pitch-position').innerText() === 'RF',
    'Two-forward shape was not previewed on away pitch');
  await screenshot('02-formation-presets.png');
  await page.locator('.squad-formation-preset[data-side="home"][data-formation="diamond"]').click();
  await page.locator('.squad-formation-preset[data-side="away"][data-formation="diamond"]').click();

  await page.locator('.squad-mode-option[data-menu="tactics"]').click();
  await page.locator('.squad-tactic-option[data-side="home"][data-style="attacking"]').click();
  await page.locator('.squad-tactic-option[data-side="away"][data-style="defensive"]').click();
  check(await page.locator('.squad-tactic-option[data-side="home"][data-style="attacking"]').getAttribute('aria-pressed') === 'true',
    'Home attacking style was not selected');
  check(await page.locator('.squad-instruction-select').count() === 16,
    'Each team must offer attack/defense instructions for four outfield slots');
  await page.locator('.squad-instruction-select[data-side="home"][data-slot="CB"][data-phase="attack"]').selectOption('forward');
  await page.locator('.squad-instruction-select[data-side="home"][data-slot="CB"][data-phase="defense"]').selectOption('hold');
  await page.locator('.squad-instruction-select[data-side="away"][data-slot="RM"][data-phase="defense"]').selectOption('press');
  check(await page.locator('.squad-instruction-select[data-side="home"][data-slot="CB"][data-phase="attack"]').inputValue() === 'forward',
    'Position-specific attacking instruction did not persist');

  check(await home.locator('.squad-pitch-player[data-slot="CB"] .squad-phase-instruction').innerText() === 'MAJU',
    'The active attacking lens must reflect the configured real AI instruction');
  check(await away.locator('.squad-phase-instruction').count() === 0,
    'Opponent should not get fabricated attacking instructions');
  await page.locator('.squad-phase-option[data-phase="defense"]').click();
  check(await home.locator('.squad-pitch-player[data-slot="CB"] .squad-phase-instruction').innerText() === 'JAGA',
    'The defensive lens must show the home CB hold-shape instruction');
  check(await away.locator('.squad-pitch-player[data-slot="RM"] .squad-phase-instruction').innerText() === 'TEKAN',
    'The opponent defensive lens must show the RM pressing instruction');
  check(await home.locator('.squad-pitch-player[data-slot="GK"] .squad-phase-instruction').count() === 0,
    'No outfield instruction may be invented for keeper AI');
  check(await home.locator('.squad-pitch-player[data-preview-phase="defense"]').count() === 5
    && await away.locator('.squad-pitch-player[data-preview-phase="defense"]').count() === 5,
    'Defense lens must switch both teams simultaneously');
  await page.keyboard.press('v');
  check(await page.locator('.squad-phase-option[data-phase="attack"]').getAttribute('aria-pressed') === 'true'
    && await home.locator('.squad-pitch-player[data-slot="CB"] .squad-phase-instruction').innerText() === 'MAJU',
    'V keyboard shortcut must toggle attacking preview without editing the lineup');

  await page.locator('.squad-mode-option[data-menu="roles"]').click();
  const roleDrawer = await page.locator('.squad-menu-context').evaluate(element => ({
    position:getComputedStyle(element).position,
    scrollParent:element.parentElement.className,
  }));
  check(roleDrawer.position === 'absolute' && roleDrawer.scrollParent === 'squad-editor-viewport',
    'Roles menu must be an overlaid scrolling sheet, not push both pitches downward');
  const roleGK = await home.locator('.squad-pitch-player[data-slot="GK"]').boundingBox();
  const roleViewport = await page.locator('.squad-editor-viewport').boundingBox();
  check(Boolean(roleGK && roleViewport)
    && roleGK.y + roleGK.height <= roleViewport.y + roleViewport.height + 4,
    'Pitches must remain in the viewport when editing captain and set-piece roles');
  await page.locator('.squad-role-team').first().locator('.squad-role-option').nth(1).click();
  check(await home.locator('.squad-captain-badge').count() === 1,
    'Captain selection should mark exactly one on-pitch player');
  check(await page.locator('.squad-setpiece-select').count() === 4,
    'Both teams must have real corner and kick-in taker controls');
  const chosenHomeCorner = await page.locator('#squad-home-lm').inputValue();
  const chosenHomeKickin = await page.locator('#squad-home-rm').inputValue();
  await page.locator('.squad-setpiece-select[data-side="home"][data-kind="CornerTakerId"]').selectOption(chosenHomeCorner);
  await page.locator('.squad-setpiece-select[data-side="home"][data-kind="KickinTakerId"]').selectOption(chosenHomeKickin);
  check(await page.locator('.squad-setpiece-select[data-side="home"][data-kind="CornerTakerId"]').inputValue() === chosenHomeCorner,
    'Assigned corner taker did not remain selected');
  await screenshot('02-instructions-and-roles.png');
  await page.locator('.squad-mode-option[data-menu="players"]').click();
  check(await page.locator('.squad-profile-team').count() === 2,
    'Player details must cover both teams');
  await page.locator('.squad-mode-option[data-menu="data"]').click();
  check(await page.locator('.squad-utilities').evaluate(element => element.open),
    'Data menu must open the existing import/export controls');
  await page.locator('.squad-mode-option[data-menu="lineup"]').click();
  await screenshot('02-both-teams-desktop.png');
  await page.setViewportSize({ width:1920, height:1080 });
  const widescreenBounds = {
    home: await home.boundingBox(), away: await away.boundingBox(),
  };
  check(widescreenBounds.home && widescreenBounds.away
    && widescreenBounds.away.x >= widescreenBounds.home.x + widescreenBounds.home.width - 2,
    'At 1920x1080 both teams must remain visibly side by side');
  await screenshot('02-management-1920x1080.png');
  await page.setViewportSize({ width:1366, height:768 });

  check(await home.locator('.squad-starter-row').count() === 0
    && await away.locator('.squad-starter-row').count() === 0,
    'Starting players must appear ONLY on the pitch, never in the side panel');
  check(await home.locator('.squad-pitch-player').count() === 5
    && await away.locator('.squad-pitch-player').count() === 5,
    'Both teams must display their starting five on their own formation pitch');
  check(await home.locator('.squad-candidate[data-kind="field"]').count() === 0
    && await away.locator('.squad-candidate[data-kind="field"]').count() === 0,
    'Right-hand panels must contain substitutes, not duplicated field players');
  check(await home.locator('.squad-focus-card').count() === 0
    && await away.locator('.squad-focus-card').count() === 0,
    'Starter details must not be duplicated inside either right-hand bench panel');
  check(await home.locator('.squad-candidate[data-kind="bench"]').count() >= 4,
    'Bench should display non-selected players before a slot is chosen');
  const benchFits = await home.locator('.squad-candidate[data-kind="bench"]').last().evaluate(node => {
    const panel = node.closest('.squad-candidates').getBoundingClientRect();
    const last = node.getBoundingClientRect();
    return last.bottom <= panel.bottom + 2 && last.top >= panel.top - 2;
  });
  check(benchFits, 'At standard desktop size the default bench must be visible alongside the pitch');
  // Reverse selection flow: reserve first, then choose its on-field position.
  const awayReserve = away.locator('.squad-candidate[data-kind="bench"]').last();
  const reserveId = await awayReserve.getAttribute('data-player-id');
  await awayReserve.click();
  check(await away.locator('.squad-candidate[data-kind="bench"][data-player-id="' + reserveId + '"]')
    .getAttribute('aria-pressed') === 'true', 'Reserve-first selection was not highlighted');
  await away.locator('.squad-pitch-player[data-slot="ST"]').focus();
  await away.locator('.squad-pitch-player[data-slot="ST"]').press('Enter');
  check(await page.locator('#squad-away-st').inputValue() === reserveId,
    'Reserve-first substitution did not update the opponent XI');
  await home.locator('.squad-pitch-player[data-slot="ST"]').focus();
  await home.locator('.squad-pitch-player[data-slot="ST"]').press('Enter');
  check(await home.locator('.squad-pitch-player[data-slot="ST"]').getAttribute('aria-pressed') === 'true',
    'Clicking a player on the pitch must select their position directly');
  check(await home.locator('.squad-pitch-player').count() === 5, 'Home pitch needs five roles');
  check(await page.locator('.squad-team-away .squad-pitch-player').count() === 5, 'Away pitch needs five roles');
  const originalLm = await page.locator('#squad-home-lm').inputValue();
  const originalRm = await page.locator('#squad-home-rm').inputValue();
  const originalGk = await page.locator('#squad-home-gk').inputValue();
  check(originalLm !== originalRm, 'LM/RM should have distinct identities');
  const stMarker = home.locator('.squad-pitch-player[data-slot="ST"]');
  await stMarker.focus();
  await stMarker.press('Enter');
  check(await stMarker.getAttribute('aria-pressed') === 'true', 'Keyboard selection failed to activate ST');
  check(await home.locator('.squad-candidate[data-kind="bench"]:not([disabled])').count() === 3,
    'ST should allow three compatible outfield reserves without hiding others');
  const reserveSt = home.locator('.squad-candidate[data-kind="bench"][data-player-id="demo:player:ilham"]');
  await reserveSt.click({ timeout: 12000 });
  check(await page.locator('#squad-home-st').inputValue() === 'demo:player:ilham',
    'Reserve did not enter the ST slot');
  check(await home.locator('.squad-candidate[data-kind="bench"][data-player-id="demo:player:ardi"]').count() === 1,
    'Displaced starter was not returned to the bench');

  const lmMarker = home.locator('.squad-pitch-player[data-slot="LM"]');
  await lmMarker.focus();
  await lmMarker.press('Enter');
  check(await lmMarker.getAttribute('aria-pressed') === 'true', 'Selecting LM did not update the active slot');
  // Two directly selected field markers swap existing starters. They must
  // never be duplicated as actionable options beside the pitch.
  const rmMarker = home.locator('.squad-pitch-player[data-slot="RM"]');
  await rmMarker.focus();
  await rmMarker.press('Enter');
  check(await page.locator('#squad-home-lm').inputValue() === originalRm,
    'Field swap did not place RM in LM');
  check(await page.locator('#squad-home-rm').inputValue() === originalLm,
    'Field swap did not move the previous LM to RM');

  // The original native position picker remains a keyboard-accessible fallback.
  await home.locator('.squad-manual > summary').click();
  await page.locator('#squad-home-lm').selectOption(originalLm);
  await home.locator('.squad-manual > summary').click();
  check(await page.locator('#squad-home-rm').inputValue() === originalRm,
    'Native select fallback broke the formation exchange');

  const keeperMarker = home.locator('.squad-pitch-player[data-slot="GK"]');
  await keeperMarker.focus();
  await keeperMarker.press('Enter');
  const keeperBench = home.locator('.squad-candidate[data-kind="bench"]');
  check(await keeperBench.count() >= 4, 'Full bench must remain visible when choosing GK');
  check(await home.locator('.squad-candidate[data-kind="bench"]:not([disabled])').count() === 1,
    'GK may only activate the reserve goalkeeper');
  check(await home.locator('.squad-candidate[data-kind="field"]').count() === 0,
    'Goalkeeper may not swap into an outfield position');
  await home.locator('.squad-candidate[data-kind="bench"]:not([disabled])').first().click({ timeout: 12000 });
  check(await page.locator('#squad-home-gk').inputValue() !== originalGk,
    'Goalkeeper substitution did not update the selected lineup');
  check(await home.locator('.squad-pitch-player[data-slot="GK"]').getAttribute('aria-label')
    !== null, 'Pitch cards were not refreshed after keeper substitution');

  // Actual pointer input must activate a field slot as reliably as Enter.
  await home.locator('.squad-board').evaluate(element =>
    element.scrollIntoView({ block: 'start', behavior: 'instant' }));
  const rmBox = await home.locator('.squad-pitch-player[data-slot="RM"]').boundingBox();
  check(Boolean(rmBox), 'RM field card is not measurable');
  await page.mouse.click(rmBox.x + rmBox.width / 2, rmBox.y + rmBox.height / 2);
  check(await home.locator('.squad-pitch-player[data-slot="RM"]').getAttribute('aria-pressed') === 'true',
    'Mouse press did not activate the RM field position');
  await screenshot('02-formation-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await home.locator('.squad-board').evaluate(element =>
    element.scrollIntoView({ block: 'start', behavior: 'instant' }));
  const mobile = await page.locator('#squad-modal').evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, width: bounds.width };
  });
  check(mobile.left >= -1 && mobile.right <= 391, 'Formation modal overflows mobile viewport');
  check(await home.locator('.squad-pitch-player').count() === 5, 'Mobile formation lost a pitch player');
  const mobilePitch = await home.locator('.squad-pitch').boundingBox();
  const mobileBench = await home.locator('.squad-candidates').boundingBox();
  check(Boolean(mobilePitch && mobileBench) && mobileBench.x > mobilePitch.x + mobilePitch.width - 2,
    'Mobile roster must remain BESIDE the formation in a horizontally scrollable team panel');
  check(await away.isVisible(), 'Mobile must retain the opponent team, not hide it');
  const mobileColumns = page.locator('.squad-columns');
  check(await page.locator('.squad-mobile-pane').count() === 2
    && await page.locator('.squad-mobile-panes').isVisible(),
    'Mobile must provide clear pitch and adjacent-roster navigation');
  const maxPan = await mobileColumns.evaluate(node => node.scrollWidth - node.clientWidth);
  check(maxPan > 20, 'Both team formations should be horizontally navigable on narrow phones');
  await page.locator('.squad-mobile-pane[data-view="roster"]').click();
  check(await mobileColumns.evaluate(node => node.scrollLeft > 20),
    'Roster jump did not reveal the beside-pitch player list');
  check(await page.locator('.squad-mobile-pane[data-view="roster"]').getAttribute('aria-pressed') === 'true',
    'Mobile navigation did not announce active roster view');
  await screenshot('02-mobile-roster.png');
  await page.locator('.squad-mobile-pane[data-view="pitch"]').click();
  check(await mobileColumns.evaluate(node => node.scrollLeft < 2),
    'Pitch button did not return the field into view');
  await screenshot('02-formation-mobile.png');
  await page.setViewportSize({ width: 1366, height: 768 });

  await page.locator('.squad-apply').click();
  await page.waitForFunction(() => document.querySelector('#squad-modal')?.classList.contains('hidden'));
  check(await page.evaluate(() => !document.body.classList.contains('is-managing-squad')
    && getComputedStyle(document.querySelector('#game')).visibility === 'visible'),
    'Closing team editor must restore live WebGL canvas visibility');
    await page.locator('#start-button').click();
  await page.waitForFunction(() => document.body.classList.contains('is-playing'));
  check(await page.locator('#welcome').evaluate(element => element.classList.contains('hidden')), 'Start did not hide the menu');
  const clockStart = await page.locator('#match-clock').innerText();
  await page.waitForFunction(previous => document.querySelector('#match-clock')?.textContent !== previous, clockStart, { timeout: 25000 });
  check(await page.locator('#player-two-card').isVisible()
    && await page.locator('#player-two-name').innerText() !== '',
    'Actual match should show Player 2 selected away footballer');
  check(await page.locator('#local-controls-help').isVisible()
    && await page.locator('#solo-controls-help').isHidden(),
    'Local match must display both keyboard bindings instead of the solo legend');
  await screenshot('02-match.png');
  // Verify actual game input events do not crash the render loop.
  await page.locator('#game').focus();
  await page.keyboard.down('w');
  await page.waitForTimeout(350);
  await page.keyboard.up('w');
  await page.keyboard.press('j');
  await page.keyboard.press('q');
  const awayNameBefore = await page.locator('#player-two-name').innerText();
  await page.keyboard.press('o'); // Player Two: select another AWAY outfielder
  await page.waitForFunction(previous => document.querySelector('#player-two-name')?.textContent !== previous,
    awayNameBefore, { timeout: 8000 });
  check(await page.locator('#player-two-name').innerText() !== awayNameBefore,
    'Player Two switch input should select a different opponent-team athlete');
  await page.keyboard.down('ArrowRight'); // Player Two: separate movement
  await page.keyboard.down('ShiftRight');
  await page.waitForTimeout(350);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ShiftRight');
  await page.waitForTimeout(350);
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
  check(await page.locator('#player-mode-selector').isHidden(),
    'Two-player selector must not affect training controls');
  await page.locator('#start-button').click();
  await page.waitForFunction(() => document.body.classList.contains('is-playing')
    && !document.body.classList.contains('is-match'), null, { timeout: 10000 });
  await screenshot('05-training.png');

  // CORE-11: a CSS-only canvas resize must update the genuine WebGL drawing
  // buffer without requiring a window resize event or reconstructing the game.
  const originalCanvasSize = await page.evaluate(() => {
    const canvas = document.querySelector('#game');
    return { width: canvas.width, height: canvas.height };
  });
  await page.evaluate(() => {
    const canvas = document.querySelector('#game');
    canvas.style.width = '640px';
    canvas.style.height = '360px';
  });
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#game');
    return canvas.clientWidth === 640 && canvas.clientHeight === 360
      && canvas.width === 640 && canvas.height === 360;
  }, null, { timeout: 15000 });
  await page.evaluate(() => {
    const canvas = document.querySelector('#game');
    canvas.style.removeProperty('width');
    canvas.style.removeProperty('height');
  });
  await page.waitForFunction(expected => {
    const canvas = document.querySelector('#game');
    return canvas.width === expected.width && canvas.height === expected.height;
  }, originalCanvasSize, { timeout: 15000 });

  // CORE-09: the actual game canvas must publish meaningful device-local
  // diagnostic counters while WebGL is drawing, not fabricated placeholder
  // values or an isolated benchmark's statistics.
  await page.evaluate(() => {
    const toggle = document.querySelector('#show-performance');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => {
    const number = id => Number(document.getElementById(id)?.textContent?.replace(/[^0-9.]/g, ''));
    return !document.querySelector('#performance-meter')?.classList.contains('hidden')
      && number('fps-value') > 0
      && number('frame-p95-value') > 0
      && number('draw-calls-value') > 0
      && number('triangles-value') > 0;
  }, null, { timeout: 30000 });
  const telemetry = await page.evaluate(() => ({
    fps: document.getElementById('fps-value').textContent,
    frameP95Ms: document.getElementById('frame-p95-value').textContent,
    calls: document.getElementById('draw-calls-value').textContent,
    triangles: document.getElementById('triangles-value').textContent,
  }));
  await writeFile(new URL('game-render-metrics.json', out), JSON.stringify(telemetry, null, 2));

  // CORE-13: explicit user-exported measurements are browser-local JSON.
  // Verify the output is genuine sampled WebGL telemetry without credentials,
  // rosters or identifiable user metadata.
  await page.locator('#settings-button').click();
  await page.waitForFunction(() => !document.querySelector('#settings-modal')?.classList.contains('hidden'));
  check(await page.locator('#export-diagnostics').isEnabled(), 'performance export should unlock after measured samples');
  const downloadPromise = page.waitForEvent('download', { timeout: 15000 });
  await page.locator('#export-diagnostics').click();
  const download = await downloadPromise;
  check(download.suggestedFilename() === 'hyperfootball-performance.json', 'diagnostic download needs a clear filename');
  const report = JSON.parse(await readFile(await download.path(), 'utf8'));
  check(report.schemaVersion === 1 && report.source === 'local-browser-webgl'
    && report.gpuTimingMeasured === false && report.sampleCount > 0
    && report.samples.some(sample => sample.fps > 0 && sample.drawCalls > 0 && sample.triangles > 0),
    'the exported JSON must contain actual measured browser and WebGL samples');
  check(!JSON.stringify(report).includes('api-football') && !JSON.stringify(report).includes('API_FOOTBALL_KEY'),
    'local performance export must never include provider credentials or roster identities');
  await writeFile(new URL('downloaded-performance-report.json', out), JSON.stringify(report, null, 2));
  await page.locator('#settings-modal [data-close]').last().click();
  await page.waitForFunction(() => document.querySelector('#settings-modal')?.classList.contains('hidden'));

  // CORE-06: exercise an actual WebGL driver loss during an active match.
  // Losing the context must suspend rendering/input and provide an explicit
  // recovery action rather than silently continuing a broken scene.
  const contextLossAvailable = await page.evaluate(() => {
    const gl = document.querySelector('#game')?.getContext('webgl2');
    return Boolean(gl?.getExtension('WEBGL_lose_context'));
  });
  check(contextLossAvailable, 'WebGL context-loss extension missing in the Chromium test environment');
  await page.evaluate(() => {
    document.querySelector('#game').getContext('webgl2')
      .getExtension('WEBGL_lose_context').loseContext();
  });
  await page.waitForFunction(() => document.querySelector('#loading-screen')?.classList.contains('error'),
    null, { timeout: 10000 });
  check((await page.locator('#loading-screen h2').innerText()) === 'Koneksi grafis terhenti.',
    'WebGL loss must explicitly report that rendering has stopped');
  check(await page.locator('#retry-button').isVisible(),
    'WebGL loss must show a reload recovery action');
  check((await page.locator('#fps-value').innerText()) === '—',
    'WebGL loss must clear stale FPS rather than reporting callbacks as rendered frames');
  await page.waitForTimeout(250);
  check(pageErrors.length === 0, 'WebGL loss produced an uncaught page exception: ' + pageErrors.join(' | '));

  // E2 isolated 11v11 laboratory: 5v5 remains the normal Kick Off route.
  await page.goto('http://127.0.0.1:4173/full-match-lab.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__E11_DIAG__?.roster()?.active === 22);
  const fixtureBinding=await page.evaluate(() => window.__E11_DIAG__.fixture());
  check(Boolean(fixtureBinding?.id)&&fixtureBinding.home.id!==fixtureBinding.away.id,
    'The 11v11 lab must bind its starting teams to the actual pending league fixture');
  check(await page.locator('#fixture-status').innerText().then(x=>x.includes('RONDE 1')),
    'The bound league round must be visible before kickoff');
  check(await page.locator('#record-result').isDisabled()
    && await page.locator('#clear-season').isDisabled(),
    'A match cannot be recorded before full-time or skip an unfinished season');
  // DATA-03 acceptance: API data is opt-in and a mocked server response
  // can produce actual 11v11 players without changing the offline career.
  check(await page.locator('#api-friendly').isDisabled(),
    'API friendlies must remain disabled until a validated provider roster loads');
  const source={provider:'api-football',label:'Fixture API-Football',
    retrievedAt:'2026-12-27T00:00:00.000Z',sourceUpdatedAt:null};
  const fakeClub=(team,name)=>({
    id:'api-football:team:'+team,name,shortName:name,identityKind:'real',
    country:team===810?'England':'Spain',
    teamDetails:{founded:1878,venue:{name:team===810?'Fixture Arena':'Second Arena',
      city:'Example City',capacity:74310},
      retrievedAt:'2026-12-27T00:00:00.000Z',stale:false},
    source,players:Array.from({length:12},(_,index)=>({
      id:'api-football:player:'+(team*100+index+1),
      name:name+' Player '+(index+1),number:index+1,age:25,
      primaryPosition:null,
      positionGroup:index===0?'goalkeeper':index<5?'defender'
        :index<9?'midfielder':'attacker',
      profile:{identityKind:'real',appearance:{status:'placeholder'}},
    })),
  });
  const fixtureCatalog={
    schemaVersion:1,revision:1,source,
    clubs:[fakeClub(810,'Mock Real United'),fakeClub(820,'Mock Real City')],
  };
  await page.route('**/api/squads',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({status:'ready',catalog:fixtureCatalog,
      message:'Mock provider roster for browser test'}),
  }));
  await page.locator('#api-load').click();
  await page.waitForFunction(() => !document.getElementById('api-friendly').disabled);
  await page.locator('#api-friendly').check();
  const friendly=await page.evaluate(()=>({
    teams:window.__E11_DIAG__.snapshot().teams,
    fixture:window.__E11_DIAG__.fixture(),
    roster:window.__E11_DIAG__.roster(),
  }));
  check(friendly.teams.home.id==='api-football:team:810'
    && friendly.teams.away.id==='api-football:team:820'
    && friendly.fixture===null && friendly.roster.active===22,
    'API mock must build a 22-athlete real-club friendly without touching career');
  check(await page.locator('#record-result').isDisabled(),
    'API friendly results must never be added to the offline career league');
  await page.locator('#api-friendly').uncheck();
  check(await page.evaluate(() => {
    const fixture=window.__E11_DIAG__.fixture();
    const teams=window.__E11_DIAG__.snapshot().teams;
    return Boolean(fixture?.id)&&teams.home.id===fixture.home.id
      &&teams.away.id===fixture.away.id;
  }), 'Disabling an API friendly must restore the unchanged offline career fixture');
  await page.unroute('**/api/squads');
  const initialEleven = await page.evaluate(() => window.__E11_DIAG__.roster());
  check(initialEleven.active === 22 && initialEleven.bench === 12,
    'E2 browser laboratory must render 22 on-field athletes plus 12 reserves');
  await page.locator('#home-formation').selectOption('4-2-2-2');
  check(await page.evaluate(() => window.__E11_DIAG__.snapshot().teams.home.formation) === '4-2-2-2',
    'Eleven-a-side formation must change without affecting the five-a-side menu');
  await page.locator('#two-player').check();
  check(await page.locator('#add-time').isDisabled(),
    'Added time cannot be announced before the match begins');
  await page.locator('#start').click();
  check(await page.locator('#add-time').isEnabled(),
    'The referee must be able to announce additional time while play continues');
  await page.locator('#add-time').click();
  check(await page.evaluate(() => {
    const s=window.__E11_DIAG__.snapshot();
    return s.match.addedTime.first>0 && s.match.addedTime.second===0;
  }), 'Lab referee must add first-half time without changing second-half minimum');
  const eBefore = await page.evaluate(() => {
    const s = window.__E11_DIAG__.snapshot();
    return { phase:s.phase,home:s.players.find(p => p.id === s.controlledId).x,
      away:s.players.find(p => p.id === s.awayControlledId).x };
  });
  check(eBefore.phase === 'playing', 'Local two-human 11v11 must enter playing phase');
  await page.keyboard.down('a');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(350);
  await page.keyboard.up('a');
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(150);
  const eAfter = await page.evaluate(() => {
    const s = window.__E11_DIAG__.snapshot();
    return {home:s.players.find(p => p.id === s.controlledId).x,
      away:s.players.find(p => p.id === s.awayControlledId).x };
  });
  check(eAfter.home < eBefore.home && eAfter.away > eBefore.away,
    'Player One and Player Two must move separate eleven-a-side footballers');
  check(await page.locator('#substitute').isDisabled(),
    'Eleven-a-side substitutions may not occur while ball is in play');
  await screenshot('06-eleven-a-side-lab.png');
  await page.locator('#reset').click();
  check(await page.locator('#substitute').isEnabled(),
    'Eleven-a-side stoppage should allow a legal substitution');
  const startingKeeper=await page.locator('#sub-out option').filter({hasText:'GK'}).first().getAttribute('value');
  const reserveKeeper=await page.locator('#sub-in option').filter({hasText:'GK'}).first().getAttribute('value');
  check(Boolean(startingKeeper&&reserveKeeper&&startingKeeper!==reserveKeeper),
    '11v11 management must expose both starting and backup goalkeepers');
  await page.locator('#sub-out').selectOption(startingKeeper);
  check(await page.locator('#sub-in option').count()>=1
    &&await page.locator('#sub-in option').evaluateAll(options=>
      options.every(option=>option.textContent.includes('GK'))),
    'Starting goalkeeper must only list reserve goalkeepers as legal replacements');
  await page.locator('#sub-in').selectOption(reserveKeeper);
  await page.locator('#substitute').click();
  check(await page.evaluate(() => window.__E11_DIAG__.roster().active) === 22,
    'A goalkeeper substitution must preserve exactly 11 starters per team');
  check(await page.evaluate(id=>window.__E11_DIAG__.snapshot().players
    .some(player=>player.id===id&&player.active&&player.role==='keeper'),reserveKeeper),
    'Starting goalkeeper can be legally replaced by a reserve goalkeeper');

  // E3 reload acceptance: the career save is authoritative even if a
  // separate older league-only backup disagrees. Also verify legacy import.
  await page.evaluate(() => {
    const career=window.__E11_DIAG__.career();
    career.league.fixtures[0].result={home:2,away:1};
    career.history.push({type:'match',season:1,fixtureId:career.league.fixtures[0].id,
      homeGoals:2,awayGoals:1});
    localStorage.setItem('hyperfootball.e3.career.v1',JSON.stringify(career));
    const stale=window.__E11_DIAG__.competition();
    localStorage.setItem('hyperfootball.e3.league.v1',JSON.stringify(stale));
  });
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.__E11_DIAG__?.fixture()?.id === 'L-R-0');
  const reloaded=await page.evaluate(() => ({
    fixture:window.__E11_DIAG__.fixture(),
    career:window.__E11_DIAG__.career(),
    league:window.__E11_DIAG__.competition(),
  }));
  check(reloaded.fixture.home.id === reloaded.career.clubs[1].id
    && reloaded.fixture.away.id === reloaded.career.clubs[0].id,
    'Career reload must restore reversed clubs for the return fixture');
  check(reloaded.league.fixtures[0].result.home === 2
    && reloaded.league.fixtures[0].result.away === 1,
    'A stale separate league backup must not erase authoritative career progress');
  await page.evaluate(() => {
    const validLeague=window.__E11_DIAG__.competition();
    localStorage.removeItem('hyperfootball.e3.career.v1');
    localStorage.setItem('hyperfootball.e3.league.v1',JSON.stringify(validLeague));
  });
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.__E11_DIAG__?.fixture()?.id === 'L-R-0');
  check(await page.evaluate(() =>
    window.__E11_DIAG__.career().league.fixtures[0].result.home === 2),
    'Legacy league-only results must migrate to the single career save without disappearing');

  // Direct 5v5 practice: real API-club data is fetched by the same-origin
  // Worker, but not persisted just by visiting the training shortcut.
  // Quota telemetry comes from a public, cache-only Worker diagnostic.
  const freeStatus={status:'configured',liveVerified:false,
    clubsConfigured:2,selectionMode:'allowlisted-ids',
    cache:{cachedClubs:2,freshClubs:2,staleClubs:0},
    quota:{workerRequestsToday:4,workerDailyLimit:80,
      workerRemainingToday:76,workerRequestsThisMinute:2,
      workerMinuteLimit:8,workerRemainingThisMinute:6,
      providerNearLimit:false,source:'worker-local-reservations',
      nextDailyResetAt:'2026-12-28T00:00:00.000Z'},
  };
  await page.route('**/api/roster-status',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify(freeStatus),
  }));
  await page.route('**/api/squads', sourceRoute);
  await page.goto('http://127.0.0.1:4173/?practice=5v5', {
    waitUntil:'domcontentloaded',
  });
  await page.waitForFunction(()=>document.getElementById('practice-api-status')
    ?.textContent?.includes('KLUB API:'),null,{timeout:15000});
  check(await page.locator('#practice-api').isVisible(),
    'Direct 5v5 practice must surface verified API data and a fallback status');
  await page.waitForFunction(()=>document.getElementById('practice-api-quota')
    ?.textContent?.includes('Worker 4/80'),null,{timeout:15000});
  check((await page.locator('#practice-api-quota').innerText()).includes('BUKAN sisa kuota total akun'),
    '5v5 shows local Worker quota, not an invented API-Football provider balance');
  check((await page.locator('#menu-home-team').innerText()).toUpperCase().includes('BROWSER'),
    'API training must show the real club identity from the mock');
  check((await page.locator('#start-button-label').innerText())==='MULAI LATIHAN 5V5',
    'Direct 5v5 shortcut must use the complete 5v5 sparring match engine');
  await page.locator('#start-button').click();
  check(await page.evaluate(()=>document.body.classList.contains('is-playing')
    &&document.body.classList.contains('is-match')),
    '5v5 practice must start the full match, not the focused 2v1 drill');
  await page.unroute('**/api/squads',sourceRoute);
  await page.unroute('**/api/roster-status');

  // Direct 11v11 practice: real clubs automatically select a non-career
  // friendly, and the competition ledger cannot be updated.
  await page.route('**/api/squads',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({status:'ready',catalog:fixtureCatalog,
      message:'Verified training fixture'}),
  }));
  await page.goto('http://127.0.0.1:4173/full-match-lab.html?practice=11v11',
    {waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.getElementById('api-friendly')?.checked,
    null,{timeout:15000});
  check(await page.locator('#lab-heading').innerText()==='LATIHAN 11V11',
    '11v11 practice deep link must be visibly labeled as training');
  check(await page.locator('#lab-competition').isHidden()
    &&await page.locator('#record-result').isDisabled(),
    '11v11 training must hide career controls and cannot record a season result');
  const practiceBefore=await page.evaluate(()=>({
    roster:window.__E11_DIAG__.roster(),
    fixture:window.__E11_DIAG__.fixture(),
    career:window.__E11_DIAG__.career(),
    teams:window.__E11_DIAG__.snapshot().teams,
  }));
  check(practiceBefore.roster.active===22 && practiceBefore.fixture===null
    &&practiceBefore.teams.home.id==='api-football:team:810'
    &&practiceBefore.teams.away.id==='api-football:team:820',
    'Direct 11v11 training must use two verified real clubs with 22 players');
  await page.locator('#start').click();
  check(await page.evaluate(()=>window.__E11_DIAG__.snapshot().phase)==='playing',
    'Full 11v11 practice must kick off successfully');
  check(JSON.stringify(await page.evaluate(()=>window.__E11_DIAG__.career()))
    ===JSON.stringify(practiceBefore.career),
    'Playing an API practice must not update the offline career');
  await page.unroute('**/api/squads');

  // Even when the deployed Site has no key, the 11v11 shortcut should remain
  // immediately playable with honest demo teams and no fixture binding.
  await page.goto('http://127.0.0.1:4173/full-match-lab.html?practice=11v11',
    {waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__E11_DIAG__?.roster()?.active===22);
  check(await page.evaluate(()=>window.__E11_DIAG__.fixture())===null
    &&(await page.locator('#fixture-status').innerText()).includes('TIM DEMO'),
    'No-API 11v11 practice must use demo teams and remain outside career');
  await page.locator('#start').click();
  check(await page.evaluate(()=>window.__E11_DIAG__.snapshot().phase)==='playing',
    'Offline demo fallback 11v11 practice must be playable');

  // A server with no API key must explicitly explain which secret is missing.
  // It must not call the provider or turn the demo preview into a real match.
  await page.route('**/api/roster-status',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({status:'unconfigured'}),
  }));
  // User-approved destination: MAIN 11v11 with two genuine API clubs.
  // The game must never silently fall back to a demo opponent while calling
  // the match real. A separate demo link is offered instead.
  await page.goto('http://127.0.0.1:4173/full-match-lab.html?mode=real',
    {waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__E11_DIAG__?.realMatch()===true);
  check(await page.locator('#start').isDisabled()
    && await page.locator('#real-match-gate').isVisible()
    && await page.locator('#lab-competition').isHidden(),
    'Unconfigured API must lock the REAL 11v11 mode and hide demo-career controls');
  check(await page.evaluate(()=>window.__E11_DIAG__.realReady())===false,
    'Demo preview must never become a false real match');
  await page.waitForFunction(()=>document.getElementById('api-status')
    ?.textContent?.includes('API_FOOTBALL_KEY'),null,{timeout:15000});
  await page.waitForFunction(()=>document.getElementById('api-quota-status')
    ?.textContent?.includes('API-Football belum dikonfigurasi'),null,{timeout:15000});
  check(await page.locator('#api-quota-progress').isHidden(),
    'An unconfigured provider must never show a fabricated remaining balance');
  await page.unroute('**/api/roster-status');
  let quotaStatusRequests=0;
  await page.route('**/api/roster-status',route=>{
    quotaStatusRequests++;
    return route.fulfill({
      status:200,contentType:'application/json',
      body:JSON.stringify(freeStatus),
    });
  });
  await page.locator('#lab-heading').click();
  await page.keyboard.press('Enter');
  check(await page.evaluate(()=>window.__E11_DIAG__.snapshot().phase)==='ready',
    'Keyboard Enter must not bypass the real-data validation lock');

  await page.route('**/api/squads',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({status:'ready',catalog:sourceFixture,
      message:'Only one provider team'}),
  }));
  await page.goto('http://127.0.0.1:4173/full-match-lab.html?mode=real',
    {waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.getElementById('api-status')
    ?.textContent?.includes('dua klub'),null,{timeout:15000});
  check(await page.locator('#start').isDisabled()
    &&await page.locator('#real-match-gate').isVisible(),
    'A single real club must not be pitted against an invented opponent in main 11v11');
  await page.locator('#lab-heading').click();
  await page.keyboard.press('Enter');
  check(await page.evaluate(()=>window.__E11_DIAG__.snapshot().phase)==='ready',
    'One-club API response must also fail closed for keyboard kickoff');
  await page.unroute('**/api/squads');

  await page.route('**/api/squads',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({status:'ready',catalog:fixtureCatalog,
      message:'Two provider-club roster fixtures'}),
  }));
  await page.goto('http://127.0.0.1:4173/full-match-lab.html?mode=real',
    {waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__E11_DIAG__?.realReady()===true,
    null,{timeout:15000});
  check(await page.locator('#start').isEnabled()
    && await page.locator('#real-match-gate').isHidden()
    && (await page.locator('#lab-heading').innerText()).includes('PERTANDINGAN 11V11'),
    'Two valid API teams unlock the main real 11v11 kickoff');
  check((await page.locator('#api-home-info').innerText()).includes('Fixture Arena')
    &&(await page.locator('#api-away-info').innerText()).includes('Second Arena'),
    '11v11 real-club picker renders both sourced stadium profiles');
  await page.waitForFunction(()=>document.getElementById('api-quota-status')
    ?.textContent?.includes('Worker 4/80'),null,{timeout:15000});
  check(await page.locator('#api-quota-progress').isVisible()
    && Number(await page.locator('#api-quota-progress').getAttribute('value'))===4,
    'Main 11v11 shows real numeric Worker-local quota');
  const priorQuotaCalls=quotaStatusRequests;
  await page.locator('#api-quota-refresh').click();
  await page.waitForFunction(expected=>document.getElementById('api-quota-refresh')
    &&window.__E11_DIAG__?.realReady()===true
    &&document.getElementById('api-quota-refresh').disabled===false,
    priorQuotaCalls,{timeout:15000});
  check(quotaStatusRequests>priorQuotaCalls,
    'Manual quota refresh must read the same-origin status without touching provider quota');
  // Optional season stats are NEVER loaded merely by opening a 11v11 match.
  // The player explicitly opens a Free-plan page and may request page 2.
  let statsRequests=0;
  await page.route('**/api/player-stats?*',route=>{
    statsRequests++;
    const url=new URL(route.request().url());
    const page=Number(url.searchParams.get('page'));
    const team=Number(url.searchParams.get('team'));
    check(team===810&&page>=1&&page<=2,
      'Statistics must only use selected provider club and Free pages');
    return route.fulfill({
      status:200,contentType:'application/json',
      body:JSON.stringify({
        status:'ready',teamId:team,season:2024,page,totalPages:2,
        availablePages:2,limited:false,
        players:[{
          playerId:'api-football:player:'+(team*100+1),
          name:'Season Player '+page,
          competitions:[{leagueId:39,league:'Fixture League',
            appearances:18,minutes:1600,goals:page+2,assists:1,
            yellowCards:0,redCards:0}],
        }],
      }),
    });
  });
  check(statsRequests===0&&await page.locator('#stats-load').isEnabled(),
    'No player-stat requests may happen before explicit click');
  await page.locator('#stats-load').click();
  await page.waitForFunction(()=>document.getElementById('stats-status')
    ?.textContent?.includes('halaman 1'),null,{timeout:15000});
  check(statsRequests===1&&(await page.locator('#stats-results').innerText())
    .includes('Fixture League'), 'Selected 11v11 team can read its published stats');
  await page.locator('#stats-next').click();
  await page.waitForFunction(()=>document.getElementById('stats-status')
    ?.textContent?.includes('halaman 2'),null,{timeout:15000});
  check(statsRequests===2&&await page.locator('#stats-next').isDisabled(),
    'Player stats stop after the bounded provider-available final page');
  await page.unroute('**/api/player-stats?*');

  const mainEleven=await page.evaluate(()=>({
    roster:window.__E11_DIAG__.roster(),
    teams:window.__E11_DIAG__.snapshot().teams,
    fixture:window.__E11_DIAG__.fixture(),
    career:window.__E11_DIAG__.career(),
  }));
  check(mainEleven.roster.active===22
    &&mainEleven.teams.home.id==='api-football:team:810'
    &&mainEleven.teams.away.id==='api-football:team:820'
    &&mainEleven.fixture===null,
    'Main 11v11 must field 22 verified real-club players without binding a demo career');
  await page.locator('#start').click();
  check(await page.evaluate(()=>window.__E11_DIAG__.snapshot().phase)==='playing',
    'The main 11v11 real-club match must start correctly');
  check(JSON.stringify(await page.evaluate(()=>window.__E11_DIAG__.career()))
    ===JSON.stringify(mainEleven.career),
    'A real friendly fixture cannot corrupt the offline demo career');
  await page.unroute('**/api/squads');
  await page.unroute('**/api/roster-status');

  check(pageErrors.length === 0, 'Browser exception(s): ' + pageErrors.join(' | '));
  await writeFile(new URL('result.json', out), JSON.stringify({
    passed: true, webgl, matchClockStart: clockStart, pageErrors, userAgent: await page.evaluate(() => navigator.userAgent),
  }, null, 2));
  console.log('PHASE-1 BROWSER SMOKE PASSED: WebGL2, two-human match, input isolation, pause, reset and training');
} catch (error) {
  failed = true;
  await writeFile(new URL('failure.txt', out), error.stack ?? String(error));
  await screenshot('failure.png').catch(() => {});
  console.error('PHASE-1 BROWSER SMOKE FAILED:', error.stack ?? error);
} finally {
  await browser.close();
}
if (failed) process.exitCode = 1;
