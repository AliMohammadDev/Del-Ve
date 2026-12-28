import { calculateBill } from './billing';

const formatNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const currency = 'ليرة سورية جديدة';
const money = (cents) => formatNumber.format(cents / 100);

export default function Billing({ orders, prices, onPriceChange, deliveryFee, onDeliveryChange, darkMode, onBack }) {
  const bill = calculateBill(orders, prices, deliveryFee);
  const surface = darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-200';
  const muted = darkMode ? 'text-slate-400' : 'text-slate-500';
  const pending = bill.lines.filter(line => line.totalCents === null).length;

  if (!orders.length) {
    return (
      <section className={`p-8 rounded-2xl border text-center ${surface}`}>
        <span className="text-4xl" aria-hidden="true">🧾</span>
        <h2 className="mt-4 text-xl font-black">خلّينا نسجّل الطلبات أولاً</h2>
        <p className={`mt-2 text-sm ${muted}`}>بعدها بتدخل إجمالي كل صنف من الفاتورة، والحساب علينا.</p>
        <button onClick={onBack} className="mt-5 px-5 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold cursor-pointer">تسجيل الطلبات</button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className={`rounded-2xl border p-4 sm:p-6 shadow-sm print-container ${surface}`}>
        <div className="flex items-start gap-3 mb-5">
          <span aria-hidden="true" className={`p-3 rounded-xl text-2xl ${darkMode ? 'bg-indigo-950' : 'bg-indigo-50'}`}>🧾</span>
          <div>
            <h2 className="text-lg sm:text-xl font-black">قدّيش طلع كل صنف؟</h2>
            <p className={`mt-1 text-sm leading-6 ${muted}`}>اكتب إجمالي الصنف من الفاتورة، مو سعر القطعة. الباقي بينحسب لحاله.</p>
            <p className={`mt-2 text-xs font-bold ${darkMode ? 'text-indigo-300' : 'text-indigo-600'}`}>كل الأسعار بالليرة السورية الجديدة</p>
          </div>
        </div>

        <div className="space-y-3">
          {bill.lines.map((line, index) => (
            <div key={line.type} className={`p-4 rounded-xl border ${darkMode ? 'bg-slate-900/50 border-slate-700' : 'bg-slate-50 border-slate-100'}`}>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
                <div className="sm:flex-1 min-w-0">
                  <h3 className="font-bold break-words">{line.type}</h3>
                  <p className={`mt-1 text-sm ${muted}`}>{formatNumber.format(line.quantity)} قطعة بالطلبات</p>
                </div>
                <div className="sm:w-56">
                  <label htmlFor={`invoice-price-${index}`} className="block text-xs font-bold mb-2">إجمالي سعر {line.type}</label>
                  <input
                    id={`invoice-price-${index}`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    disabled={line.invalidQuantity}
                    placeholder="مثلاً: 10000"
                    value={line.value}
                    onChange={event => onPriceChange(line.type, event.target.value, line.quantity)}
                    aria-invalid={line.invalid || line.stale || line.invalidQuantity}
                    aria-describedby={`invoice-help-${index}`}
                    className={`w-full px-3 py-3 border rounded-xl text-lg font-bold outline-none focus:ring-2 focus:ring-indigo-500 ${darkMode ? 'bg-slate-900 border-slate-600' : 'bg-white border-slate-300'}`}
                  />
                </div>
              </div>
              <p id={`invoice-help-${index}`} className={`mt-3 text-xs leading-6 ${line.stale || line.invalid || line.invalidQuantity ? (darkMode ? 'text-amber-300' : 'text-amber-800') : muted}`}>
                {line.invalidQuantity ? 'راجع طلبات هذا الصنف: الكميات لازم تكون أعداداً صحيحة أكبر من صفر.'
                  : line.stale ? 'تغيّرت الكمية. راجع إجمالي هذا الصنف وأكّده قبل اعتماد الحساب.'
                  : line.invalid ? 'أدخل مبلغاً موجباً أو صفراً، وبحد أقصى منزلتين عشريتين.'
                    : line.totalCents === null ? 'سعر القطعة بيظهر هون بعد إدخال الإجمالي.'
                      : `سعر القطعة ≈ ${money(line.totalCents / line.quantity)}`}
              </p>
              {line.stale && !line.invalid && !line.invalidQuantity && (
                <button onClick={() => onPriceChange(line.type, line.value, line.quantity)} className="mt-2 text-sm font-bold text-indigo-500 underline cursor-pointer no-print">تأكيد نفس الإجمالي للكمية الجديدة</button>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className={`rounded-2xl border p-4 sm:p-6 shadow-sm print-container ${surface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
          <div className="flex-1">
            <h2 className="text-lg font-black">🛵 أجرة التوصيل</h2>
            <p className={`mt-2 text-sm leading-6 ${muted}`}>بتتوزّع بالتساوي على الأشخاص، وبتنضاف لحساب كل واحد.</p>
          </div>
          <div className="sm:w-56">
            <label htmlFor="delivery-fee" className="block text-xs font-bold mb-2">إجمالي سعر التوصيل</label>
            <input id="delivery-fee" type="number" inputMode="decimal" min="0" step="0.01"
              placeholder="0" value={deliveryFee} onChange={event => onDeliveryChange(event.target.value)}
              aria-invalid={bill.deliveryInvalid} aria-describedby="delivery-help"
              className={`w-full px-3 py-3 border rounded-xl text-lg font-bold outline-none focus:ring-2 focus:ring-indigo-500 ${darkMode ? 'bg-slate-900 border-slate-600' : 'bg-white border-slate-300'}`} />
          </div>
        </div>
        <p id="delivery-help" className={`mt-3 text-xs leading-6 ${bill.deliveryInvalid ? darkMode ? 'text-amber-300' : 'text-amber-800' : muted}`}>
          {bill.deliveryInvalid ? 'أدخل مبلغاً موجباً أو صفراً، وبحد أقصى منزلتين عشريتين.'
            : bill.deliveryCents > 0 ? `حصة الشخص من التوصيل ≈ ${money(bill.deliveryCents / bill.people.length)} · ${bill.people.length} أشخاص`
              : 'إذا ما في أجرة توصيل، اترك الحقل فاضي أو اكتب 0.'}
        </p>
      </section>

      <section className={`rounded-2xl p-5 sm:p-6 print-container ${bill.complete ? 'bg-emerald-700 text-white' : darkMode ? 'bg-indigo-950 text-indigo-100' : 'bg-indigo-50 text-indigo-900'}`} aria-live="polite">
        <div className="flex flex-wrap justify-between items-center gap-4">
          <div>
            <h2 className="font-bold">{bill.complete ? 'الفاتورة جاهزة ✓' : 'باقي خطوة صغيرة'}</h2>
            <p className="text-sm mt-1 opacity-80">{bill.complete ? `${bill.people.length} أشخاص · ${bill.lines.length} أصناف` : bill.deliveryInvalid ? 'صحّح أجرة التوصيل ليكتمل الحساب.' : `كمّل أسعار الأصناف المتبقية (${pending}) ليكتمل الحساب.`}</p>
            {bill.complete && bill.deliveryCents > 0 && <p className="mt-2 text-xs opacity-80">الطلبات {money(bill.subtotalCents)} + التوصيل {money(bill.deliveryCents)}</p>}
          </div>
          {bill.complete && <div><p className="text-xs opacity-80 mb-1">إجمالي الفاتورة ({currency})</p><p className="text-3xl font-black tabular-nums">{money(bill.totalCents)}</p></div>}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-lg font-black">حساب كل شخص</h2>
          <button onClick={() => window.print()} className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer no-print">طباعة الحسابات</button>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {bill.people.map(person => (
            <article key={person.name} className={`rounded-2xl border p-4 sm:p-5 shadow-sm break-inside-avoid print-container ${surface}`}>
              <h3 className="font-black text-lg break-words">{person.name}</h3>
              <ul className="mt-3 space-y-2">
                {person.items.map(item => (
                  <li key={item.type} className="flex justify-between gap-3 text-sm">
                    <span className={`break-words ${muted}`}>{item.type} × {formatNumber.format(item.quantity)}</span>
                    <span className="shrink-0 max-w-[65%] text-left tabular-nums">{item.amountCents === null ? 'بانتظار السعر' : money(item.amountCents)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-3 text-sm">
                  <span className={muted}>حصة التوصيل</span>
                  <span className="shrink-0 max-w-[65%] text-left tabular-nums">{person.deliveryCents === null ? 'بانتظار التصحيح' : money(person.deliveryCents)}</span>
                </li>
              </ul>
              <div className={`flex flex-wrap justify-between items-center gap-2 mt-4 pt-3 border-t ${darkMode ? 'border-slate-700' : 'border-slate-100'}`}>
                <span className={`text-sm ${muted}`}>المطلوب</span>
                <span className={`font-black text-xl ${person.complete ? darkMode ? 'text-emerald-400' : 'text-emerald-700' : muted}`}>{person.complete ? money(person.totalCents) : 'الحساب غير مكتمل'}</span>
              </div>
            </article>
          ))}
        </div>
        <p className={`text-xs mt-4 leading-6 ${muted}`}>الأسعار بتنحفظ تلقائياً. الحسابات موزّعة لأقرب جزء من مئة، ومجموعها يطابق إجمالي الفاتورة.</p>
      </section>
    </div>
  );
}
