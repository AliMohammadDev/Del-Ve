import { useEffect, useState } from 'react';

export default function InstallApp({ darkMode }) {
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [message, setMessage] = useState('');
  const isAppleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  useEffect(() => {
    const display = window.matchMedia('(display-mode: standalone)');
    const onPrompt = event => {
      event.preventDefault();
      setInstallPrompt(event);
      setShowHelp(false);
      setMessage('');
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    const onDisplayChange = event => setInstalled(event.matches || navigator.standalone === true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    display.addEventListener('change', onDisplayChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      display.removeEventListener('change', onDisplayChange);
    };
  }, []);

  const install = async () => {
    if (!installPrompt) {
      setShowHelp(true);
      return;
    }
    setBusy(true);
    setInstallPrompt(null);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setMessage(choice.outcome === 'accepted'
        ? 'تمت الموافقة. تابع التثبيت من نافذة المتصفح.'
        : 'فيك تثبّت التطبيق لاحقاً بنفس الزر أو من قائمة المتصفح.');
    } catch {
      setShowHelp(true);
    } finally {
      setBusy(false);
    }
  };

  if (installed) return null;

  return (
    <section aria-label="تثبيت التطبيق" className={`max-w-3xl mx-auto mb-6 p-4 sm:p-5 rounded-2xl border text-right ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-indigo-100'}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-black text-base">خلي Del-ve عندك كتطبيق 📲</h2>
          <p className={`mt-1 text-xs leading-6 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>افتحه من الشاشة الرئيسية، حتى بدون نت.</p>
        </div>
        <button type="button" onClick={install} disabled={busy}
          className="inline-flex items-center justify-center gap-2 shrink-0 px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-wait text-white font-bold text-sm cursor-pointer transition-colors">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></svg>
          {busy ? 'جاري فتح التثبيت…' : 'تثبيت كتطبيق'}
        </button>
      </div>
      <div role="status" aria-live="polite" className="text-sm leading-7">
        {message && <p className="mt-3">{message}</p>}
        {showHelp && <p className={`mt-3 p-3 rounded-xl ${darkMode ? 'bg-slate-900 text-slate-200' : 'bg-indigo-50 text-indigo-900'}`}>
          {isAppleMobile
            ? 'افتح الموقع في Safari، واضغط مشاركة ⬆ ثم «إضافة إلى الشاشة الرئيسية».'
            : 'من قائمة المتصفح ⋮ اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».'}
        </p>}
      </div>
    </section>
  );
}
