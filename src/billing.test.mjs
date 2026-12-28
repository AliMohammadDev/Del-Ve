import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBill } from './billing.js';

const order = (name, type, count) => ({ name, items: [{ type, count }] });
const price = (type, quantity, total) => ({ [type]: { quantity, total } });

test('splits the invoice total by quantity and combines all types for each person', () => {
  const bill = calculateBill([
    order('علي', 'جبنة', 3), order('أحمد', 'جبنة', 7), order('علي', 'زعتر', 2),
  ], { ...price('جبنة', 10, '10000'), ...price('زعتر', 2, '4000') });
  assert.equal(bill.complete, true);
  assert.equal(bill.totalCents, 1400000);
  assert.equal(bill.people.find(person => person.name === 'علي').totalCents, 700000);
  assert.equal(bill.people.find(person => person.name === 'أحمد').totalCents, 700000);
});

test('normalizes type whitespace and groups multiple orders for the same person', () => {
  const bill = calculateBill([
    order('علي', ' جبنة   بيضاء ', '2'), order('علي ', 'جبنة بيضاء', 1), order('نور', 'جبنة بيضاء', 1),
  ], price('جبنة بيضاء', 4, '10000'));
  assert.equal(bill.lines.length, 1);
  assert.equal(bill.people.length, 2);
  assert.equal(bill.people[0].totalCents, 750000);
  assert.equal(bill.people[0].items[0].quantity, 3);
});

test('keeps missing and invalid prices incomplete while accepting an explicit zero', () => {
  const orders = [order('علي', 'جبنة', 1)];
  for (const total of ['', '-1', 'abc', 'Infinity', '1e3', '1.001', '9007199254740992']) {
    const bill = calculateBill(orders, price('جبنة', 1, total));
    assert.equal(bill.complete, false, total);
    assert.equal(bill.people[0].complete, false, total);
    assert.equal(bill.people[0].items[0].amountCents, null, total);
  }
  assert.equal(calculateBill(orders, {}).complete, false);
  const free = calculateBill(orders, price('جبنة', 1, '0'));
  assert.equal(free.complete, true);
  assert.equal(free.totalCents, 0);
});

test('requires price confirmation when quantities change and ignores obsolete types', () => {
  const bill = calculateBill([order('علي', 'جبنة', 2)], {
    ...price('جبنة', 1, '1000'), ...price('زعتر', 3, '6000'),
  });
  assert.equal(bill.complete, false);
  assert.equal(bill.lines[0].stale, true);
  assert.equal(bill.lines.length, 1);
  assert.equal(bill.totalCents, 0);
});

test('keeps rounded shares exact, including tiny amounts and repeated items', () => {
  for (const total of ['10000', '0.01', '0.02', '17.35']) {
    const bill = calculateBill([
      order('علي', 'جبنة', 1), order('نور', 'جبنة', 1), order('أحمد', 'جبنة', 1),
    ], price('جبنة', 3, total));
    assert.equal(bill.people.reduce((sum, person) => sum + person.totalCents, 0), bill.totalCents);
    const shares = bill.people.map(person => person.totalCents);
    assert.ok(Math.max(...shares) - Math.min(...shares) <= 1);
  }
});

test('supports reserved property names and handles old invalid quantities without crashing', () => {
  assert.equal(calculateBill([order('علي', '__proto__', 2)], price('__proto__', 2, '10')).complete, true);
  const invalid = calculateBill([order('علي', 'جبنة', 1.5)], price('جبنة', 1.5, '1000'));
  assert.equal(invalid.complete, false);
  assert.equal(invalid.lines[0].invalidQuantity, true);
  assert.equal(calculateBill([], {}).complete, false);
});

test('splits delivery equally between people, regardless of quantity or repeated orders', () => {
  const bill = calculateBill([
    order('علي', 'جبنة', 1), order('علي', 'جبنة', 2), order('أحمد', 'جبنة', 7),
  ], price('جبنة', 10, '10000'), '2000');
  assert.equal(bill.people.length, 2);
  assert.equal(bill.subtotalCents, 1000000);
  assert.equal(bill.deliveryCents, 200000);
  assert.equal(bill.totalCents, 1200000);
  assert.equal(bill.people[0].deliveryCents, 100000);
  assert.equal(bill.people[1].deliveryCents, 100000);
  assert.equal(bill.people[0].totalCents, 400000);
  assert.equal(bill.people[1].totalCents, 800000);
});

test('distributes delivery rounding exactly and recalculates when people change', () => {
  const orders = ['علي', 'نور', 'أحمد'].map(name => order(name, 'جبنة', 1));
  for (const delivery of ['0.01', '0.02', '1000']) {
    const bill = calculateBill(orders, price('جبنة', 3, '3000'), delivery);
    assert.equal(bill.people.reduce((sum, person) => sum + person.deliveryCents, 0), bill.deliveryCents);
    assert.equal(bill.people.reduce((sum, person) => sum + person.totalCents, 0), bill.totalCents);
    const shares = bill.people.map(person => person.deliveryCents);
    assert.ok(Math.max(...shares) - Math.min(...shares) <= 1);
  }
  const single = calculateBill(orders.slice(0, 1), price('جبنة', 1, '1000'), '500');
  assert.equal(single.people[0].deliveryCents, 50000);
});

test('delivery is optional, accepts zero and blocks invalid amounts', () => {
  const orders = [order('علي', 'جبنة', 1)];
  for (const delivery of ['', '0', ' ']) {
    const bill = calculateBill(orders, price('جبنة', 1, '1000'), delivery);
    assert.equal(bill.complete, true);
    assert.equal(bill.deliveryCents, 0);
    assert.equal(bill.totalCents, 100000);
  }
  for (const delivery of ['-1', 'abc', '1.001', '1e3']) {
    const bill = calculateBill(orders, price('جبنة', 1, '1000'), delivery);
    assert.equal(bill.complete, false);
    assert.equal(bill.deliveryInvalid, true);
    assert.equal(bill.people[0].complete, false);
    assert.equal(bill.people[0].deliveryCents, null);
  }
  assert.equal(calculateBill([], {}, '1000').complete, false);
});

test('1000 generated invoices reconcile item shares, delivery and each person’s total exactly', () => {
  let seed = 123456;
  const next = limit => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % limit; };
  for (let run = 0; run < 1000; run++) {
    const people = 1 + next(20);
    const types = 1 + next(8);
    const orders = [];
    const prices = {};
    for (let t = 0; t < types; t++) {
      let quantity = 0;
      for (let p = 0; p < people; p++) {
        const count = 1 + next(20);
        quantity += count;
        orders.push(order(`person${p}`, `type${t}`, count));
      }
      prices[`type${t}`] = { quantity, total: (next(10000000) / 100).toFixed(2) };
    }
    const bill = calculateBill(orders, prices, (next(1000000) / 100).toFixed(2));
    assert.ok(bill.complete);
    assert.equal(bill.people.reduce((sum, person) => sum + person.totalCents, 0), bill.totalCents);
    assert.equal(bill.people.reduce((sum, person) => sum + person.deliveryCents, 0), bill.deliveryCents);
    for (const line of bill.lines) assert.equal([...line.shares.values()].reduce((a, b) => a + b, 0), line.totalCents);
  }
});
