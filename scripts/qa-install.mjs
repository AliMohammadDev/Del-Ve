import assert from 'node:assert/strict';

const pages = await (await fetch('http://127.0.0.1:9334/json/list')).json();
const socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
const errors = [];
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id) {
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request.reject(message.error);
    else request.resolve(message.result);
  }
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
});
function send(method, params = {}) {
  const sequence = ++id;
  return new Promise((resolve, reject) => {
    pending.set(sequence, { resolve, reject });
    socket.send(JSON.stringify({ id: sequence, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
const pause = () => new Promise(resolve => setTimeout(resolve, 120));
async function waitFor(expression) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate(expression)) return;
    await pause();
  }
  throw new Error(`Timeout: ${expression}`);
}
async function prompt(outcome, reject = false) {
  await evaluate(`(() => {
    window.__promptCalls = 0;
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = async () => { window.__promptCalls++; ${reject ? "throw new Error('Test: prompt unavailable');" : ''} };
    event.userChoice = Promise.resolve({ outcome: ${JSON.stringify(outcome)} });
    window.dispatchEvent(event);
    window.__defaultPrevented = event.defaultPrevented;
  })()`);
  await pause();
}
async function click() {
  await evaluate(`document.querySelector('section[aria-label="تثبيت التطبيق"] button').click()`);
  await pause();
}
const text = () => evaluate('document.body.innerText');

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:4174/' });
await waitFor(`document.querySelector('section[aria-label="تثبيت التطبيق"]') !== null`);
// Keep Chrome's real eligibility event from replacing the deterministic test event.
await evaluate(`window.addEventListener('beforeinstallprompt', event => { if (event.isTrusted) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);`);

await prompt('dismissed');
assert.equal(await evaluate('window.__defaultPrevented'), true);
await click();
assert.equal(await evaluate('window.__promptCalls'), 1);
assert.ok((await text()).includes('فيك تثبّت التطبيق لاحقاً'));
await click();
assert.ok((await text()).includes('من قائمة المتصفح'));
console.log('PASS dismissed prompt is used once, then shows manual installation help.');

await prompt('accepted');
await click();
assert.ok((await text()).includes('تمت الموافقة'));
assert.ok(await evaluate(`!!document.querySelector('section[aria-label="تثبيت التطبيق"]')`));
console.log('PASS acceptance waits for appinstalled before hiding the card.');

await prompt('dismissed', true);
await click();
assert.ok((await text()).includes('من قائمة المتصفح'));
assert.equal(await evaluate(`document.querySelector('section[aria-label="تثبيت التطبيق"] button').disabled`), false);
console.log('PASS unavailable prompt offers help and restores the button.');

await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
await prompt('dismissed');
await click();
await click();
assert.ok((await text()).includes('افتح الموقع في Safari'));
console.log('PASS iPhone fallback explains Add to Home Screen.');

for (const width of [320, 390, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
  await pause();
  assert.ok(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth`));
}
console.log('PASS installation card fits mobile and desktop.');

await evaluate(`window.dispatchEvent(new Event('appinstalled'))`);
await pause();
assert.equal(await evaluate(`document.querySelector('section[aria-label="تثبيت التطبيق"]')`), null);
assert.deepEqual(errors, []);
console.log('PASS installed event hides the card; no application exceptions.');
console.log('RESULT: installation UI behavior verified with simulated prompt outcomes; no OS installation performed.');
socket.close();
