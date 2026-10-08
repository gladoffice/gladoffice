import { useTranslation } from 'react-i18next';
import { FilePlus2, FileText, FolderOpen } from 'lucide-react';
import { useFileActions } from '@/app/hooks/useFileActions';

/** Shown while no document is open (a new PDF tab before it has content). */
export function WelcomeScreen() {
  const { t } = useTranslation();
  const actions = useFileActions();
  return (
    <div
      className="flex h-full flex-col items-center justify-center gap-6 bg-slate-200/60 text-slate-700"
      data-testid="welcome"
    >
      <FileText size={56} strokeWidth={1.25} className="text-slate-400" aria-hidden />
      <div className="flex gap-3">
        <button
          type="button"
          data-testid="welcome-new"
          onClick={() => void actions.newBlank()}
          className="flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow hover:bg-blue-700"
        >
          <FilePlus2 size={16} /> {t('welcome.new')}
        </button>
        <button
          type="button"
          data-testid="welcome-open"
          onClick={actions.open}
          className="flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50"
        >
          <FolderOpen size={16} /> {t('welcome.open')}
        </button>
      </div>
      <p className="text-xs text-slate-500">{t('welcome.dropHint')}</p>
    </div>
  );
}
