const normalize = (type) => type.trim().replace(/\s+/g, ' ');

// Store and distribute money in hundredths, so rounded shares match the invoice.
function parseAmount(value) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ''] = value.trim().split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(amount) ? amount : null;
}

export function calculateBill(orders, prices, deliveryFee = '') {
  const quantities = new Map();
  const people = new Map();
  for (const order of orders) {
    const name = order.name.trim();
    if (!people.has(name)) people.set(name, { name, items: new Map(), totalCents: 0 });
    const person = people.get(name);
    for (const item of order.items) {
      const type = normalize(item.type);
      const quantity = Number(item.count);
      quantities.set(type, (quantities.get(type) || 0) + quantity);
      person.items.set(type, (person.items.get(type) || 0) + quantity);
    }
  }

  const lines = [...quantities].map(([type, quantity]) => {
    const entry = Object.hasOwn(prices, type) ? prices[type] : undefined;
    const value = typeof entry?.total === 'string' ? entry.total : '';
    const amount = parseAmount(value);
    const stale = value !== '' && entry?.quantity !== quantity;
    const invalid = value !== '' && amount === null;
    const invalidQuantity = !Number.isSafeInteger(quantity) || quantity < 1
      || [...people.values()].some(person => person.items.has(type)
        && (!Number.isSafeInteger(person.items.get(type)) || person.items.get(type) < 1));
    const totalCents = !stale && !invalid && !invalidQuantity ? amount : null;
    const shares = new Map();

    if (totalCents !== null) {
      const allocations = [...people.values()]
        .filter(person => person.items.has(type))
        .map(person => {
          const numerator = BigInt(totalCents) * BigInt(person.items.get(type));
          return { name: person.name, cents: Number(numerator / BigInt(quantity)), remainder: numerator % BigInt(quantity) };
        });
      const remainder = totalCents - allocations.reduce((sum, share) => sum + share.cents, 0);
      allocations.sort((a, b) => a.remainder === b.remainder ? 0 : a.remainder > b.remainder ? -1 : 1);
      allocations.forEach((share, index) => {
        const cents = share.cents + (index < remainder ? 1 : 0);
        shares.set(share.name, cents);
        people.get(share.name).totalCents += cents;
      });
    }

    return { type, quantity, value, stale, invalid, invalidQuantity, totalCents, shares };
  });

  const deliveryCents = deliveryFee.trim() === '' ? 0 : parseAmount(deliveryFee);
  const deliveryInvalid = deliveryCents === null;
  const subtotalCents = lines.reduce((sum, line) => sum + (line.totalCents ?? 0), 0);
  const deliveryShare = people.size && !deliveryInvalid ? Math.floor(deliveryCents / people.size) : 0;
  const deliveryRemainder = people.size && !deliveryInvalid ? deliveryCents % people.size : 0;

  return {
    lines,
    complete: !deliveryInvalid && lines.length > 0 && lines.every(line => line.totalCents !== null),
    subtotalCents,
    deliveryCents,
    deliveryInvalid,
    totalCents: subtotalCents + (deliveryCents ?? 0),
    people: [...people.values()].map((person, index) => ({
      ...person,
      subtotalCents: person.totalCents,
      deliveryCents: deliveryInvalid ? null : deliveryShare + (index < deliveryRemainder ? 1 : 0),
      totalCents: deliveryInvalid ? null : person.totalCents + deliveryShare + (index < deliveryRemainder ? 1 : 0),
      complete: !deliveryInvalid && lines.filter(line => person.items.has(line.type)).every(line => line.totalCents !== null),
      items: [...person.items].map(([type, quantity]) => ({
        type, quantity, amountCents: lines.find(line => line.type === type).shares.get(person.name) ?? null,
      })),
    })),
  };
}
