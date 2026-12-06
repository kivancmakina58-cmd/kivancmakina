import { useState } from 'react';
import { HardHat, ShieldCheck, ArrowRight } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';

export function AuthGate() {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleLogin() {
    setBusy(true);
    setErrorMsg('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? 'Google ile giriş tamamlanamadı. Lütfen açılır pencereye izin verip tekrar deneyin.'
          : 'Giriş sırasında bir hata oluştu.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-6 py-12">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-700">
            <HardHat className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Kıvanç Makina &amp; Ortaklık
            </h1>
            <p className="text-xs text-slate-500">
              İş Makinası Kiralama Muhasebe Defteri
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          Her iş makinanızın gelir-giderini, gayri resmi ortaklık hisselerini,
          KDV ve geçici vergi hesaplarınızı, kasa-banka bakiyelerinizi,
          çek-senet ve vadeli kredi taksitlerinizi tek panelden güvenle yönetin.
        </p>

        <div className="border-t border-slate-100 pt-5 mb-6 space-y-2.5 text-xs text-slate-600">
          <div className="flex items-center justify-between">
            <span>Araç Bazlı Gelir, Gider ve Ortak Hak Edişi</span>
            <span className="font-mono text-slate-900 font-medium">% Hisse</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Resmi (KDV / Geçici Vergi) ve Faturasız Akış Ayrımı</span>
            <span className="font-mono text-slate-900 font-medium">KDV %1·10·20</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Kasa, Banka, Çek-Senet ve Kredi Taksit Planı</span>
            <span className="font-mono text-slate-900 font-medium">Anlık Bakiye</span>
          </div>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          onClick={handleLogin}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
        >
          <span>{busy ? 'Giriş yapılıyor...' : 'Google Hesabı ile Giriş Yap'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>

        <div className="mt-5 flex items-center gap-2 text-xs text-slate-500 justify-center">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Verileriniz yalnızca kendi hesabınıza özel olarak şifreli saklanır.</span>
        </div>
      </div>
    </div>
  );
}
