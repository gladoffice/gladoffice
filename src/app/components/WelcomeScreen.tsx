import { useTranslation } from 'react-i18next';
import { Clock, FilePlus2, FolderOpen } from 'lucide-react';
import { useRecents } from '@/app/hooks/useRecents';
import { useFileActions } from '@/app/hooks/useFileActions';
import { Logo } from './Logo';

export function WelcomeScreen() {
  const { t } = useTranslation();
  const actions = useFileActions();
  const recents = useRecents();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 bg-slate-200/60 text-slate-700">
      <Logo size={72} />
      <div className="text-center">
        <h1 className="text-2xl font-semibold text-slate-900">{t('app.name')}</h1>
        <p className="mt-1 text-sm text-slate-600">{t('app.tagline')}</p>
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          data-testid="welcome-open"
          onClick={() => void actions.open()}
          className="flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow hover:bg-blue-700"
        >
          <FolderOpen size={16} /> {t('welcome.open')}
        </button>
        <button
          type="button"
          data-testid="welcome-new"
          onClick={() => void actions.newBlank()}
          className="flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50"
        >
          <FilePlus2 size={16} /> {t('welcome.new')}
        </button>
      </div>
      <p className="text-xs text-slate-500">{t('welcome.dropHint')}</p>
      {recents.length > 0 && (
        <div className="w-[360px] rounded-md border border-slate-200 bg-white/80 p-2 text-[13px]" data-testid="welcome-recents">
          <div className="mb-1 flex items-center gap-1.5 px-1 text-[12px] font-medium text-slate-500">
            <Clock size={13} /> {t('welcome.recent')}
          </div>
          {recents.some((r) => r.snapshot) && <p className="px-1 pb-2 text-xs text-slate-500">{t('welcome.recentCopies')}</p>}
          {recents.slice(0, 6).map((r, i) => (
            <button key={`${r.path ?? r.name}-${i}`} type="button" onClick={() => void actions.openRecent(r)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-slate-800 hover:bg-blue-50" title={r.path}>
              <span className="truncate">{r.name}</span>
              {r.path && <span className="ml-auto max-w-[45%] truncate text-[11px] text-slate-400">{r.path}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
