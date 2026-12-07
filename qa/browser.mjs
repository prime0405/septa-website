import assert from 'node:assert/strict';
import { compareInteractions } from './interactions.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base = process.argv[2] ?? 'http://127.0.0.1:19358/public/';
const reference = 'http://127.0.0.1:19358/qa/results/reference.html';
const debuggerPort = process.env.SEPTA_DEBUG_PORT ?? '19357';
const target = await fetch(`http://127.0.0.1:${debuggerPort}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json());
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
const pending = new Map();
const issues = [];
let sequence = 0;
let label;
ws.addEventListener('message', ({ data }) => {
  const event = JSON.parse(data);
  if (event.id) {
    const { resolve, reject } = pending.get(event.id);
    pending.delete(event.id);
    if (event.error) reject(new Error(event.error.message));
    else resolve(event.result);
  }
  if (event.method === 'Runtime.exceptionThrown') {
    const detail = event.params.exceptionDetails;
    issues.push({ label, type: 'exception', detail: detail.exception?.description ?? detail.text });
  }
  if (event.method === 'Network.loadingFailed' && !event.params.canceled) {
    issues.push({ label, type: event.params.type, detail: event.params.errorText });
  }
});
function send(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}
const results = [];
const fullPages = Boolean(process.env.SEPTA_FULL_ONLY);
const output = 'qa/results/' + (process.argv[2] ? 'production' : 'local') + (fullPages ? '-full' : '');
await mkdir(output, { recursive: true });
const html = await readFile('public/index.html', 'utf8');
const pages = JSON.parse(html.match(/<script[^>]+id="pages"[^>]*>([\s\S]*?)<\/script>/)[1]);
const desktop = [1440, 900];
const tablet = [768, 1024];
const mobile = [390, 844];
const widths = [[1920, 1080], [1366, 768], [1280, 800], [1080, 800], [1024, 768],
  [900, 768], [720, 900], [640, 900], [430, 932], [375, 812], [320, 568],
  ...[1080, 900, 720, 640].flatMap(width => [[width - 1, 900], [width + 1, 900]])];

async function open(url, route, width, height, name) {
  label = `${name} ${route} ${width}x${height}`;
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: url + (route === '/' ? '' : '#!' + route) });
  let ready = false;
  for (let attempt = 0; attempt < 100 && !ready; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 50));
    ready = await evaluate(`document.readyState === 'complete' && location.hash === ${JSON.stringify(route === '/' ? '' : '#!' + route)} && !!document.querySelector('main h1')`);
  }
  assert(ready, label);
  await evaluate(`Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 6000))]).then(() => true)`);
  await evaluate(`Promise.race([new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))), new Promise(resolve => setTimeout(resolve, 300))])`);
  await new Promise(resolve => setTimeout(resolve, 100));
  const state = await evaluate(`({
    title: document.title,
    heading: document.querySelector('main h1').textContent.trim(),
    description: document.querySelector('meta[name=description]').content,
    viewportWidth: innerWidth, documentWidth: document.documentElement.scrollWidth,
    fonts: [...document.fonts].filter(font => font.status === 'loaded').map(font => font.family),
    invalidImages: [...document.images].filter(img => img.complete && !img.naturalWidth).length
  })`);
  assert.equal(state.title, pages[route].t);
  assert.equal(state.description, pages[route].d);
  assert.equal(state.invalidImages, 0, label);
  return state;
}
try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (!process.env.SEPTA_INTERACTIONS_ONLY) {
    for (const [route, sizes] of Object.keys(pages).map(route => [route, fullPages ? [desktop] : route === '/' ? [desktop, tablet, mobile, ...widths] : [desktop, tablet, mobile]])) {
      for (const [width, height] of sizes) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        const states = [];
        const files = [];
        for (const [name, url] of [['reference', reference], ['site', base]]) {
          states.push(await open(url, route, width, height, name));
          const options = { format: 'png', fromSurface: true };
          if (fullPages) {
            await evaluate(`(async () => {
              const imgs = [...document.images];
              imgs.forEach(img => { img.loading = 'eager'; });
              await Promise.all(imgs.map(img => img.decode().catch(() => {})));
              return true;
            })()`);
            const { cssContentSize } = await send('Page.getLayoutMetrics');
            options.captureBeyondViewport = true;
            options.clip = {x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1};
          }
          const { data } = await send('Page.captureScreenshot', options);
          const file = `${output}/${route.slice(1).replaceAll('/', '__') || 'home'}-${width}x${height}-${name}.png`;
          await writeFile(file, Buffer.from(data, 'base64'));
          files.push(file);
        }
        assert.deepEqual(states[0], states[1], label);
        results.push({ route, width, height, state: states[0], files });
      }
    }
    await writeFile(output + '/browser.json', JSON.stringify({ results, issues }, null, 2));
  }
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  if (!fullPages) {
    const interactions = await compareInteractions({ base, reference, evaluate, open, send });
    await writeFile(output + '/interactions.json', JSON.stringify(interactions, null, 2));
    assert(interactions.every(item => item.passed), 'One or more interaction checks failed');
  }
} finally {
  ws.close();
  await fetch(`http://127.0.0.1:${debuggerPort}/json/close/${target.id}`).catch(() => {});
}
