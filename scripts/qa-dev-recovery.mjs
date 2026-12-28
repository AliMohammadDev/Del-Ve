import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createServer as createViteServer } from 'vite';

const origin = 'http://127.0.0.1:5186';
const legacyHtml = '<!doctype html><html><body><div id="old-loading">جار التحميل...</div><script type="module" src="/src/main.tsx"></script></body></html>';
const legacyWorker = `
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', event => {
    if (event.request.mode === 'navigate') event.respondWith(Promise.resolve(new Response(${JSON.stringify(legacyHtml)}, { headers: { 'Content-Type': 'text/html' } })));
  });
`;
const oldServer = createHttpServer((request, response) => {
  if (request.url === '/sw.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    response.end(legacyWorker);
  } else if (request.url === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end('<!doctype html><html><body>Legacy project setup</body></html>');
  } else { response.writeHead(404); response.end('Not found'); }
});
await new Promise(resolve => oldServer.listen(5186, '127.0.0.1', resolve));

const pages = await (await fetch('http://127.0.0.1:9334/json/list')).json();
const socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
let sequence = 0;
const pending = new Map();
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request.reject(message.error);
    else request.resolve(message.result);
  }
});
function send(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
const pause = () => new Promise(resolve => setTimeout(resolve, 120));
async function waitFor(expression) {
  for (let attempt = 0; attempt < 160; attempt++) {
    try { if (await evaluate(expression)) return; }
    catch (error) { if (!String(error.message).includes('context') && !String(error.message).includes('navigat')) throw error; }
    await pause();
  }
  throw new Error(`Timeout: ${expression}`);
}
async function reload() {
  const loaded = new Promise(resolve => {
    const listener = event => {
      if (JSON.parse(event.data).method === 'Page.loadEventFired') {
        socket.removeEventListener('message', listener);
        resolve();
      }
    };
    socket.addEventListener('message', listener);
  });
  await send('Page.reload');
  await Promise.race([loaded, new Promise(resolve => setTimeout(resolve, 10000))]);
}
let vite;
try {
  await send('Page.enable');
  await send('Page.navigate', { url: origin });
  await waitFor(`document.body?.innerText.includes('Legacy project setup')`);
  const orders = [{ id: 'qa-order', name: 'علي', items: [{ type: 'جبنة', count: 2 }] }];
  await evaluate(`(async () => {
    localStorage.setItem('fataer-pro', ${JSON.stringify(JSON.stringify(orders))});
    localStorage.setItem('qa-other-data', 'keep');
    const cache = await caches.open('qa-preserved-cache');
    await cache.put('/qa-marker', new Response('keep-cache'));
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  })()`);
  await waitFor(`navigator.serviceWorker.controller !== null`);
  await reload();
  await waitFor(`document.querySelector('#old-loading') !== null`);
  assert.equal((await fetch(`${origin}/src/main.tsx`)).status, 404);
  console.log('PASS reproduced stale worker HTML and missing main.tsx on refresh.');

  await new Promise(resolve => { oldServer.close(resolve); oldServer.closeAllConnections(); });
  vite = await createViteServer({ server: { host: '127.0.0.1', port: 5186, strictPort: true } });
  await vite.listen();
  await reload();
  await waitFor(`document.querySelector('nav') !== null && document.querySelector('#old-loading') === null`);
  await waitFor(`navigator.serviceWorker.getRegistrations().then(registrations => registrations.length === 0)`);
  assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('fataer-pro'))`), orders);
  assert.equal(await evaluate(`localStorage.getItem('qa-other-data')`), 'keep');
  assert.equal(await evaluate(`caches.open('qa-preserved-cache').then(cache => cache.match('/qa-marker')).then(response => response.text())`), 'keep-cache');
  console.log('PASS automatic recovery loads the current app without deleting orders, other storage or caches.');

  for (let attempt = 0; attempt < 3; attempt++) {
    await reload();
    await waitFor(`document.querySelector('nav') !== null`);
    assert.equal(await evaluate(`navigator.serviceWorker.controller`), null);
    assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('fataer-pro'))`), orders);
  }
  console.log('PASS three further refreshes remain on the correct version with saved orders.');

  const response = await fetch(`${origin}/another-old-worker.js`, { headers: { 'Service-Worker': 'script' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.ok((await response.text()).includes('self.registration.unregister()'));
  assert.ok(!readFileSync('dist/index.html', 'utf8').includes('Development worker recovery'));
  console.log('PASS cleanup handles arbitrary old worker paths and is absent from production HTML.');
} finally {
  if (vite) await vite.close();
  if (oldServer.listening) await new Promise(resolve => { oldServer.close(resolve); oldServer.closeAllConnections(); });
  socket.close();
}
