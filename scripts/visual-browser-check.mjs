import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const out = new URL('../visual-artifacts/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: [
    '--no-sandbox',
    '--enable-webgl',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
let failed = false;
try {
  await page.goto('http://127.0.0.1:4173/visual-benchmark.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const status = await page.locator('#status').innerText();
  if (/WebGL tidak tersedia|gagal|error/i.test(status)) throw new Error('Renderer failed: ' + status);
  const gpu = await page.evaluate(() => {
    const canvas = document.querySelector('#stage');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return null;
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      version: gl.getParameter(gl.VERSION),
      vendor: gl.getParameter(gl.VENDOR),
      renderer: gl.getParameter(gl.RENDERER),
      unmaskedRenderer: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : null,
    };
  });
  if (!gpu) throw new Error('No genuine WebGL context on actual athlete canvas');
  await writeFile(new URL('gpu.json', out), JSON.stringify(gpu, null, 2));
  const measurements = [];
  for (const quality of ['low', 'high']) for (const athletes of [1, 4, 10, 22]) {
    // Atomically configure, warm up, collect, and return this exact scenario.
    // The former click -> poll "all buttons enabled" was racy on SwiftShader:
    // it occasionally read the previous 10-player sample for high/22.
    const completed = await page.evaluate(async ({ quality, athletes }) =>
      window.__VISUAL01_DIAG__.scenario({ quality, count: athletes, pose: 'sprint', camera: 'front' }),
    { quality, athletes });
    const metric = completed.measurement;
    const observed = await page.evaluate(() => window.__VISUAL01_DIAG__.getState());
    if (!metric || completed.configuredAthletes !== athletes || observed.count !== athletes
      || metric.actualAthletes !== athletes || metric.athletes !== athletes || metric.quality !== quality
      || metric.verifiedRigs !== athletes || metric.auditedVertices <= 0 || metric.likenessVerified !== false
      || metric.frames < 10 || metric.drawCalls <= 0 || metric.triangles <= 0 || metric.fps <= 0) {
      throw new Error('Invalid or stale benchmark: ' + quality + '/' + athletes
        + ': ' + JSON.stringify({metric, observed}));
    }
    measurements.push(metric);
    await page.evaluate(() => window.__VISUAL01_DIAG__.freeze(0.75));
    await page.waitForTimeout(150);
    await page.screenshot({ path: new URL('visual-' + quality + '-' + athletes + '-front.png', out).pathname });
    if (athletes === 1) {
      for (const angle of ['side', 'back']) {
        await page.selectOption('#camera', angle);
        await page.waitForTimeout(220);
        await page.screenshot({ path: new URL('visual-' + quality + '-1-' + angle + '.png', out).pathname });
      }
    }
  }
  await page.selectOption('#count', '1');
  await page.selectOption('#quality', 'high');
  await page.selectOption('#camera', 'side');
  await page.evaluate(() => window.__VISUAL01_DIAG__.freeze(0.75));
  for (const pose of ['idle', 'walk', 'sprint', 'dribble', 'pass', 'shot', 'turn', 'receive']) {
    await page.selectOption('#pose', pose);
    await page.waitForTimeout(200);
    await page.screenshot({ path: new URL('pose-' + pose + '.png', out).pathname });
  }
  if (measurements.length !== 8
    || new Set(measurements.map(row => row.quality + '/' + row.actualAthletes)).size !== 8)
    throw new Error('Expected eight distinct real athlete/quality measurements');
  await writeFile(new URL('measurements.json', out), JSON.stringify(measurements, null, 2));
  const columns = ['quality', 'athletes', 'actualAthletes', 'fps', 'fpsLow1Percent', 'frameMsP50', 'frameMsP95', 'drawCalls', 'triangles', 'verifiedRigs', 'auditedVertices', 'likenessVerified', 'viewport', 'dpr', 'webglVersion', 'webglRenderer', 'timestamp'];
  await writeFile(new URL('measurements.csv', out),
    columns.join(',') + '\n' + measurements.map(item => columns.map(key => JSON.stringify(item[key] ?? '')).join(',')).join('\n') + '\n');
  const pixelEvidence = await page.evaluate(async () => {
    const src = document.querySelector('#stage').toDataURL('image/png');
    const picture = new Image();
    picture.src = src;
    await picture.decode();
    const sample = document.createElement('canvas');
    sample.width = 64; sample.height = 64;
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(picture, 0, 0, sample.width, sample.height);
    const data = ctx.getImageData(0, 0, 64, 64).data;
    const colors = new Set();
    for (let i = 0; i < data.length; i += 4) colors.add(data[i] + ',' + data[i + 1] + ',' + data[i + 2]);
    return colors.size;
  });
  if (pixelEvidence < 20) throw new Error('Visual canvas appears blank/uniform; colors=' + pixelEvidence);
  if (errors.length) throw new Error('Page exceptions: ' + errors.join(' | '));
  console.log('WEBGL ACCEPTANCE DIAGNOSTICS PASSED: ' + JSON.stringify({ gpu, scenarios: measurements.length, pixelColors: pixelEvidence }));
} catch (error) {
  failed = true;
  console.error('WEBGL ACCEPTANCE DIAGNOSTICS FAILED: ' + error.stack);
  await writeFile(new URL('failure.txt', out), error.stack || String(error));
  await page.screenshot({ path: new URL('failure.png', out).pathname }).catch(() => {});
} finally {
  await browser.close();
}
if (failed) process.exitCode = 1;
