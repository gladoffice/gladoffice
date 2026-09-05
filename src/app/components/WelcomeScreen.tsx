import { useTranslation } from 'react-i18next';
import { FilePlus2, FolderOpen } from 'lucide-react';
import { useFileActions } from '@/app/hooks/useFileActions';
import { Logo } from './Logo';

export function WelcomeScreen() {
  const { t } = useTranslation();
  const actions = useFileActions();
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
    </div>
  );
}
