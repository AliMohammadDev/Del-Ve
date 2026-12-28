function read(key, fallback, validate, json, storage) {
  let raw;
  try {
    raw = storage.getItem(key);
    if (raw === null) return { value: fallback, warning: '' };
    const value = json ? JSON.parse(raw) : raw;
    if (!validate(value)) throw new Error('Invalid stored data');
    return { value, warning: '' };
  } catch {
    if (raw !== undefined && raw !== null) {
      try {
        // Keep the original value before the app saves a fresh, valid value.
        storage.setItem(`${key}-recovery`, raw);
        return { value: fallback, warning: 'تعذر قراءة بعض البيانات المحفوظة. احتفظنا بنسختها الأصلية داخل المتصفح للاسترجاع.' };
      } catch {
        // A disabled or full storage must not prevent the app from opening.
      }
    }
    return { value: fallback, warning: 'تعذر الوصول للتخزين المحلي. قد لا تبقى التغييرات بعد إغلاق الصفحة.' };
  }
}

const isStringList = value => Array.isArray(value) && value.every(item => typeof item === 'string');
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isOrders = value => Array.isArray(value) && value.every(order => isRecord(order)
  && ['string', 'number'].includes(typeof order.id)
  && typeof order.name === 'string' && order.name.trim()
  && Array.isArray(order.items) && order.items.length > 0
  && order.items.every(item => isRecord(item) && typeof item.type === 'string' && item.type.trim()
    && ['number', 'string'].includes(typeof item.count) && Number.isFinite(Number(item.count)) && Number(item.count) > 0));

export function loadAppData(storage = localStorage) {
  const fields = {
    orders: read('fataer-pro', [], isOrders, true, storage),
    savedNames: read('fataer-names', [], isStringList, true, storage),
    savedTypes: read('fataer-types', [], isStringList, true, storage),
    invoicePrices: read('fataer-invoice', {}, isRecord, true, storage),
    deliveryFee: read('fataer-delivery', '', value => typeof value === 'string', false, storage),
    theme: read('fataer-theme', 'light', value => ['light', 'dark'].includes(value), false, storage),
  };
  return {
    ...Object.fromEntries(Object.entries(fields).map(([key, result]) => [key, result.value])),
    warning: [...new Set(Object.values(fields).map(result => result.warning).filter(Boolean))].join(' '),
  };
}

export function saveStoredValue(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    window.dispatchEvent(new Event('delve-storage-error'));
    return false;
  }
}
