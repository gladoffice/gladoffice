import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlatform } from '@/platform';

/** Web only: registers the service worker and offers a reload when a new build is waiting. */
export function UpdatePrompt() {
  const { t } = useTranslation();
  const [update, setUpdate] = useState<(() => Promise<void>) | null>(null);
  useEffect(() => {
    if (getPlatform().isDesktop() || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let cancelled = false;
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        const apply = registerSW({
          immediate: true,
          onNeedRefresh() {
            if (!cancelled) setUpdate(() => () => apply(true));
          },
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  if (!update) return null;
  return (
    <div className="fixed bottom-10 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-md bg-slate-900 px-4 py-2 text-[13px] text-white shadow-lg" role="status">
      <span>{t('app.updateReady')}</span>
      <button type="button" className="rounded bg-white/15 px-2 py-0.5 font-medium hover:bg-white/25" onClick={() => void update()}>
        {t('app.reload')}
      </button>
    </div>
  );
}
