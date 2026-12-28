import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppData } from './storage.js';

function storage(values = {}) {
  const saved = new Map(Object.entries(values));
  return {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  };
}
const orders = [{ id: 'a', name: 'علي', items: [{ type: 'جبنة', count: '2' }] }];

test('loads existing orders, suggestions, invoice, delivery and theme unchanged', () => {
  const prices = { 'جبنة': { total: '2000', quantity: 2 } };
  const loaded = loadAppData(storage({
    'fataer-pro': JSON.stringify(orders), 'fataer-names': '["علي"]', 'fataer-types': '["جبنة"]',
    'fataer-invoice': JSON.stringify(prices), 'fataer-delivery': '1000', 'fataer-theme': 'dark',
  }));
  assert.deepEqual(loaded.orders, orders);
  assert.deepEqual(loaded.invoicePrices, prices);
  assert.deepEqual(loaded.savedNames, ['علي']);
  assert.deepEqual(loaded.savedTypes, ['جبنة']);
  assert.equal(loaded.deliveryFee, '1000');
  assert.equal(loaded.theme, 'dark');
  assert.equal(loaded.warning, '');
});

test('starts with defaults when nothing is saved', () => {
  const loaded = loadAppData(storage());
  assert.deepEqual(loaded.orders, []);
  assert.deepEqual(loaded.invoicePrices, {});
  assert.equal(loaded.deliveryFee, '');
  assert.equal(loaded.warning, '');
});

test('preserves corrupt JSON for recovery and keeps other valid data', () => {
  const saved = storage({ 'fataer-pro': JSON.stringify(orders), 'fataer-names': '{broken' });
  const loaded = loadAppData(saved);
  assert.deepEqual(loaded.orders, orders);
  assert.deepEqual(loaded.savedNames, []);
  assert.ok(loaded.warning);
  assert.equal(saved.getItem('fataer-names-recovery'), '{broken');
});

test('rejects malformed schemas without crashing or deleting original values', () => {
  for (const raw of ['null', '{}', '[{}]', '[{"id":1,"name":"علي","items":[{"type":null,"count":1}]}]']) {
    const saved = storage({ 'fataer-pro': raw });
    assert.deepEqual(loadAppData(saved).orders, []);
    assert.equal(saved.getItem('fataer-pro-recovery'), raw);
  }
  for (const key of ['fataer-names', 'fataer-types', 'fataer-invoice']) {
    const saved = storage({ [key]: 'null' });
    assert.ok(loadAppData(saved).warning);
  }
});

test('disabled and full storage do not prevent opening the app', () => {
  const disabled = { getItem() { throw new Error('Denied'); }, setItem() { throw new Error('Denied'); } };
  const full = { getItem() { return '{broken'; }, setItem() { throw new Error('Full'); } };
  assert.deepEqual(loadAppData(disabled).orders, []);
  assert.ok(loadAppData(disabled).warning);
  assert.deepEqual(loadAppData(full).orders, []);
  assert.ok(loadAppData(full).warning);
});
