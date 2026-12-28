import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const baseUrl = process.env.QA_BASE_URL || 'http://localhost:5173';
const outputDir = process.env.QA_ARTIFACT_DIR || '/tmp/delve-qa';
const pages = await (await fetch(`http://127.0.0.1:${process.env.QA_BROWSER_PORT || 9334}/json/list`)).json();
const socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
await mkdir(outputDir, { recursive: true });
const pending = new Map();
let sequence = 0;
let acceptDialog = true;
const errors = [];
const dialogs = [];
const results = [];
const failedRequests = [];
const pausedRequests = [];
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request.reject(message.error);
    else request.resolve(message.result);
  }
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  if (message.method === 'Fetch.requestPaused') pausedRequests.push(message.params);
  if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) failedRequests.push(message.params.response.url);
  if (message.method === 'Page.javascriptDialogOpening') {
    dialogs.push(message.params);
    void send('Page.handleJavaScriptDialog', { accept: acceptDialog });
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
const pause = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(expression, attempts = 80) {
  for (let i = 0; i < attempts; i++) {
    if (await evaluate(expression)) return;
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
  await Promise.race([loaded, pause(8000)]);
  await pause(150);
}
async function click(text, scope = 'document') {
  await evaluate(`(() => { const button = [...${scope}.querySelectorAll('button')].find(el => el.textContent.trim().startsWith(${JSON.stringify(text)})); if (!button) throw new Error('Missing button: ' + ${JSON.stringify(text)}); button.click(); })()`);
  await pause();
}
async function fill(selector, value) {
  await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('Missing input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await pause();
}
const text = () => evaluate('document.body.innerText');
const storedOrders = () => evaluate(`JSON.parse(localStorage.getItem('fataer-pro'))`);
async function test(name, fn) {
  try { await fn(); results.push({ name, pass: true }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, pass: false, error: error.message }); console.log(`FAIL ${name}: ${error.message}`); }
}
async function screenshot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(`${outputDir}/${name}.png`, Buffer.from(data, 'base64'));
}
async function seed(orders, prices = {}, delivery = '') {
  await evaluate(`localStorage.clear(); localStorage.setItem('fataer-pro', ${JSON.stringify(JSON.stringify(orders))}); localStorage.setItem('fataer-invoice', ${JSON.stringify(JSON.stringify(prices))}); localStorage.setItem('fataer-delivery', ${JSON.stringify(delivery)});`);
  await reload();
  await waitFor(`document.querySelector('nav') !== null`);
}
await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
if (process.env.QA_STARTUP === '1') {
  await send('Network.setBypassServiceWorker', { bypass: true });
  await send('Fetch.enable', { patterns: [{ urlPattern: '*assets/index-*.js', requestStage: 'Request' }] });
}
await send('Page.navigate', { url: baseUrl });
if (process.env.QA_STARTUP === '1') {
  await waitFor(`document.querySelector('#startup-loader') !== null`);
  await test('startup spinner is visible before the app bundle loads', async () => {
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('#startup-loader')).visibility`), 'visible');
    assert.equal(await evaluate(`document.querySelector('#startup-loader').innerText.trim()`), '🌯');
    assert.equal(await evaluate(`document.querySelector('nav')`), null);
    await screenshot('startup-loader');
  });
  await test('startup spinner respects reduced-motion preference', async () => {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.boot-icon')).animationName`), 'none');
    await send('Emulation.setEmulatedMedia', { features: [] });
  });
  await test('offline startup keeps only the spinner visible', async () => {
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    assert.equal(await evaluate(`document.querySelector('#startup-loader').innerText.trim()`), '🌯');
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  });
  await test('failed startup offers retry, then removes the loader when ready', async () => {
    for (let attempt = 0; pausedRequests.length === 0 && attempt < 80; attempt++) await pause();
    assert.ok(pausedRequests.length > 0);
    await send('Fetch.failRequest', { requestId: pausedRequests[0].requestId, errorReason: 'Failed' });
    await send('Fetch.disable');
    await waitFor(`document.querySelector('#startup-retry').hidden === false`);
    await evaluate(`document.querySelector('#startup-retry').click()`);
    await waitFor(`document.querySelector('nav') !== null`);
    await waitFor(`document.querySelector('#startup-loader') === null`);
    await send('Network.setBypassServiceWorker', { bypass: false });
  });
}
await waitFor(`document.querySelector('nav') !== null`);

await test('empty orders and billing screens', async () => {
  await seed([]);
  assert.ok((await text()).includes('لسه ما أضفت طلبات'));
  await click('🧾 حساب الفاتورة');
  assert.ok((await text()).includes('خلّينا نسجّل الطلبات أولاً'));
  await click('تسجيل الطلبات');
});
await test('reject missing name, whitespace type and invalid quantities', async () => {
  await click('حفظ الطلب النهائي');
  await fill('input[list="saved-names-list"]', 'علي');
  await fill('input[list="saved-types-list"]', '   ');
  await click('حفظ الطلب النهائي');
  await fill('input[list="saved-types-list"]', 'جبنة');
  for (const quantity of ['', '0', '-1', '1.5']) {
    await fill('input[type="number"]', quantity);
    await click('حفظ الطلب النهائي');
    assert.equal((await storedOrders()).length, 0);
  }
  assert.ok(dialogs.filter(dialog => dialog.type === 'alert').length >= 6);
});
await test('create multi-item order, remove item row and normalize whitespace', async () => {
  await fill('input[list="saved-names-list"]', ' علي ');
  await fill('input[list="saved-types-list"]', ' جبنة   بيضاء ');
  await fill('input[type="number"]', '3');
  await click('+ إضافة صنف آخر');
  await click('✕');
  assert.equal(await evaluate(`document.querySelectorAll('input[list="saved-types-list"]').length`), 1);
  await fill('input[list="saved-types-list"]', ' جبنة   بيضاء ');
  await fill('input[type="number"]', '3');
  await click('+ إضافة صنف آخر');
  await evaluate(`(() => { const el = document.querySelectorAll('input[list="saved-types-list"]')[1]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'زعتر'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await pause();
  await click('حفظ الطلب النهائي');
  assert.deepEqual((await storedOrders())[0].items, [{ type: 'جبنة بيضاء', count: 3 }, { type: 'زعتر', count: 1 }]);
  assert.equal((await storedOrders())[0].name, 'علي');
});
await test('suggestions and saved orders survive refresh', async () => {
  await reload();
  assert.equal((await storedOrders()).length, 1);
  assert.ok(await evaluate(`!!document.querySelector('#saved-names-list option[value="علي"]')`));
  assert.ok(await evaluate(`!!document.querySelector('#saved-types-list option[value="جبنة بيضاء"]')`));
});
await test('cancel edit leaves the saved order unchanged', async () => {
  await click('تعديل');
  await fill('input[list="saved-names-list"]', 'تغيير مؤقت');
  await click('إلغاء التعديل');
  assert.equal((await storedOrders())[0].name, 'علي');
  assert.equal(await evaluate(`document.querySelector('input[list="saved-names-list"]').value`), '');
});
await test('editing saves all items', async () => {
  await click('تعديل');
  await fill('input[type="number"]', '4');
  await click('تحديث الطلب الكامل');
  assert.equal((await storedOrders())[0].items[0].count, 4);
});
await test('delete edited order resets the form; undo restores it', async () => {
  await click('تعديل');
  await click('حذف', 'document.querySelector("tbody")');
  assert.equal((await storedOrders()).length, 0);
  assert.ok(!(await text()).includes('إلغاء التعديل'));
  await click('تراجع');
  assert.equal((await storedOrders()).length, 1);
});
await test('undo deletion preserves newly created orders and expires after 8 seconds', async () => {
  await click('حذف', 'document.querySelector("tbody")');
  await fill('input[list="saved-names-list"]', 'نور');
  await fill('input[list="saved-types-list"]', 'زعتر');
  await click('حفظ الطلب النهائي');
  await click('تراجع');
  assert.equal((await storedOrders()).length, 2);
  await click('حذف', 'document.querySelector("tbody")');
  await pause(8200);
  assert.ok(!(await text()).includes('يمكنك التراجع'));
});

const fixture = [
  { id: 'a', name: 'علي', items: [{ type: 'جبنة', count: 3 }, { type: 'زعتر', count: 2 }] },
  { id: 'b', name: 'أحمد', items: [{ type: 'جبنة', count: 7 }] },
];
const prices = { 'جبنة': { total: '10000', quantity: 10 }, 'زعتر': { total: '4000', quantity: 2 } };
await test('totals aggregate saved quantities', async () => {
  await seed(fixture);
  await evaluate(`window.__copied = ''; navigator.clipboard.writeText = async value => { window.__copied = value; };`);
  await click('نسخ الإحصائيات');
  assert.equal(await evaluate('window.__copied'), 'جبنة: 10\nزعتر: 2');
});
await test('WhatsApp constructs the right message without sending it', async () => {
  await evaluate(`window.open = (url) => { window.__shareUrl = url; };`);
  await click('واتساب');
  const url = new URL(await evaluate('window.__shareUrl'));
  assert.equal(url.origin, 'https://wa.me');
  assert.ok(url.searchParams.get('text').includes('جبنة: *10*'));
  assert.ok(url.searchParams.get('text').includes('زعتر: *2*'));
});
await test('incomplete invoice, invalid price and zero price are handled', async () => {
  await click('🧾 حساب الفاتورة');
  assert.ok((await text()).includes('الحساب غير مكتمل'));
  await fill('#invoice-price-0', '-1');
  assert.equal(await evaluate(`document.querySelector('#invoice-price-0').getAttribute('aria-invalid')`), 'true');
  await fill('#invoice-price-0', '0');
  await fill('#invoice-price-1', '4000');
  assert.ok((await text()).includes('الفاتورة جاهزة'));
});
await test('invoice and delivery totals match each person’s account', async () => {
  await fill('#invoice-price-0', '10000');
  await fill('#delivery-fee', '2000');
  const accounts = await evaluate(`[...document.querySelectorAll('article')].map(el => el.innerText)`);
  assert.ok(accounts.every(account => account.includes('8,000')));
  assert.ok((await text()).includes('16,000'));
  assert.ok(accounts.every(account => account.includes('1,000')));
});
await test('English digits and currency notice appear without repeating the currency on every amount', async () => {
  assert.ok(!/[٠-٩]/.test(await text()));
  assert.equal((await text()).match(/ليرة سورية جديدة/g)?.length, 1);
  assert.ok((await text()).includes('كل الأسعار بالليرة السورية الجديدة'));
});
await test('invalid delivery blocks final totals; blank delivery is zero', async () => {
  await fill('#delivery-fee', '-10');
  assert.ok((await text()).includes('صحّح أجرة التوصيل'));
  assert.ok(!(await text()).includes('الفاتورة جاهزة'));
  await fill('#delivery-fee', '');
  assert.ok((await text()).includes('14,000'));
  await fill('#delivery-fee', '2000');
});
await test('invoice prices, delivery and dark mode survive refresh', async () => {
  await evaluate(`document.querySelector('button[title="تبديل الوضع"]').click()`);
  await pause();
  await reload();
  assert.ok(await evaluate(`localStorage.getItem('fataer-theme') === 'dark'`));
  await click('🧾 حساب الفاتورة');
  assert.equal(await evaluate(`document.querySelector('#invoice-price-0').value`), '10000');
  assert.equal(await evaluate(`document.querySelector('#delivery-fee').value`), '2000');
  assert.ok((await text()).includes('16,000'));
});
await test('changing quantities requires price reconfirmation', async () => {
  await click('📝 الطلبات');
  await click('تعديل');
  await fill('input[type="number"]', '4');
  await click('تحديث الطلب الكامل');
  await click('🧾 حساب الفاتورة');
  assert.ok((await text()).includes('تغيّرت الكمية'));
  assert.ok(!(await text()).includes('الفاتورة جاهزة'));
  await click('تأكيد نفس الإجمالي');
  assert.ok((await text()).includes('الفاتورة جاهزة'));
});
await test('clear-all cancel preserves data, clear-all and undo restore prices plus delivery', async () => {
  await click('📝 الطلبات');
  acceptDialog = false;
  await click('مسح الكل');
  assert.equal((await storedOrders()).length, 2);
  acceptDialog = true;
  await click('مسح الكل');
  assert.equal((await storedOrders()).length, 0);
  assert.equal(await evaluate(`localStorage.getItem('fataer-delivery')`), '');
  await click('تراجع');
  await click('🧾 حساب الفاتورة');
  assert.equal(await evaluate(`document.querySelector('#delivery-fee').value`), '2000');
  assert.ok((await text()).includes('الفاتورة جاهزة'));
});
await test('mobile and desktop layouts in both themes have no horizontal overflow', async () => {
  for (const width of [320, 390, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    for (const view of ['📝 الطلبات', '🧾 حساب الفاتورة']) {
      await click(view);
      for (let theme = 0; theme < 2; theme++) {
        assert.ok(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth`), `${width} ${view}`);
        await evaluate(`document.querySelector('button[title="تبديل الوضع"]').click()`);
        await pause();
      }
    }
  }
  await screenshot('billing-desktop');
});
await test('print buttons trigger print; controls are hidden in print mode', async () => {
  await evaluate('window.print = () => { window.__printCalled = true; };');
  await click('طباعة الحسابات');
  assert.equal(await evaluate('window.__printCalled'), true);
  await click('📝 الطلبات');
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  assert.ok(await evaluate(`getComputedStyle(document.querySelector('button[title="تصدير النتائج إلى PDF"]')).display === 'none'`));
  assert.ok(await evaluate(`getComputedStyle(document.querySelector('.print-container span')).color === 'rgb(0, 0, 0)'`));
  await send('Emulation.setEmulatedMedia', { media: '' });
  await click('🧾 حساب الفاتورة');
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  assert.ok(await evaluate(`[...document.querySelectorAll('article span')].every(el => getComputedStyle(el).color === 'rgb(0, 0, 0)')`));
  const pdf = await send('Page.printToPDF', { printBackground: false, paperWidth: 8.27, paperHeight: 11.69 });
  await writeFile(`${outputDir}/invoice.pdf`, Buffer.from(pdf.data, 'base64'));
  await send('Emulation.setEmulatedMedia', { media: '' });
});
await send('Emulation.setEmulatedMedia', { media: '' });
await test('corrupt saved suggestions do not crash the app or lose orders', async () => {
  await seed(fixture, prices, '2000');
  await evaluate(`localStorage.setItem('fataer-names', '{broken');`);
  await reload();
  assert.ok(await evaluate(`document.querySelector('nav') !== null`));
  assert.equal((await storedOrders()).length, 2);
  assert.equal(await evaluate(`localStorage.getItem('fataer-names-recovery')`), '{broken');
});
await test('malformed order storage does not leave a blank screen', async () => {
  await evaluate(`localStorage.setItem('fataer-pro', '{broken'); localStorage.setItem('fataer-names', '[]');`);
  await reload();
  assert.ok(await evaluate(`document.querySelector('nav') !== null`));
  assert.equal(await evaluate(`localStorage.getItem('fataer-pro-recovery')`), '{broken');
});
await test('storage write failures show a warning while the app stays usable', async () => {
  await seed(fixture, prices, '2000');
  await evaluate(`window.__storageWrite = Storage.prototype.setItem; Storage.prototype.setItem = function() { throw new Error('Test: storage is full'); };`);
  await evaluate(`document.querySelector('button[title="تبديل الوضع"]').click()`);
  await pause();
  assert.ok((await text()).includes('تعذر حفظ التغييرات'));
  assert.ok(await evaluate(`document.querySelector('nav') !== null`));
  await evaluate(`Storage.prototype.setItem = window.__storageWrite;`);
});
if (process.env.QA_PRODUCTION === '1') {
  await test('production manifest parses and its assets are available', async () => {
    const manifest = await evaluate(`fetch('/manifest.webmanifest').then(response => response.json())`);
    assert.equal(manifest.name, 'del-ve');
    assert.equal(manifest.display, 'standalone');
    assert.ok(manifest.icons.length > 0);
    for (const icon of manifest.icons) {
      assert.equal(await evaluate(`fetch(${JSON.stringify(icon.src)}).then(response => response.status)`), 200);
    }
    const result = await send('Page.getAppManifest');
    assert.deepEqual(result.errors, []);
  });
  await test('production loads stored orders and billing offline through its service worker', async () => {
    await seed(fixture, prices, '2000');
    await waitFor(`navigator.serviceWorker.controller !== null`);
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    try {
      await reload();
      await waitFor(`document.querySelector('nav') !== null`);
      await waitFor(`document.querySelector('#startup-loader') === null`);
      assert.ok((await text()).includes('أنت بدون إنترنت'));
      assert.equal((await storedOrders()).length, 2);
      await click('🧾 حساب الفاتورة');
      assert.ok((await text()).includes('16,000'));
      assert.ok((await text()).includes('الفاتورة جاهزة'));
      await screenshot('billing-offline');
    } finally {
      await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    }
    await waitFor(`!document.body.innerText.includes('أنت بدون إنترنت')`);
  });
}
await test('no application exceptions or missing local assets', async () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(failedRequests.filter(url => url.startsWith(baseUrl)), []);
});
await seed(fixture, prices, '2000');
await click('🧾 حساب الفاتورة');
await screenshot('billing-final');
const summary = { baseUrl, passed: results.filter(result => result.pass).length, total: results.length, results, errors, failedRequests };
await writeFile(`${outputDir}/results.json`, JSON.stringify(summary, null, 2));
console.log(`RESULT ${summary.passed}/${summary.total}; report ${outputDir}/results.json`);
socket.close();
if (summary.passed !== summary.total) process.exitCode = 1;
