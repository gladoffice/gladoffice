import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { useViewStore, type RibbonTab } from '@/app/stores/viewStore';
import { FileMenu } from './FileMenu';
import { HomeTab } from './tabs/HomeTab';
import { ConvertTab } from './tabs/ConvertTab';
import { ReviewTab } from './tabs/ReviewTab';
import { FormsTab } from './tabs/FormsTab';
import { ProtectTab } from './tabs/ProtectTab';
import { LayoutTab } from './tabs/LayoutTab';

const TABS: RibbonTab[] = ['home', 'convert', 'review', 'forms', 'protect', 'layout'];

const CONTENT: Record<RibbonTab, () => React.JSX.Element> = {
  home: HomeTab,
  convert: ConvertTab,
  review: ReviewTab,
  forms: FormsTab,
  protect: ProtectTab,
  layout: LayoutTab,
};

export function Ribbon() {
  const { t } = useTranslation();
  const tab = useViewStore((s) => s.tab);
  const setTab = useViewStore((s) => s.setTab);
  const Content = CONTENT[tab];

  return (
    <div className="flex shrink-0 flex-col border-b border-slate-300 bg-slate-100">
      <div className="flex h-8 items-end gap-0.5 px-1" role="tablist">
        <FileMenu />
        {TABS.map((id) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            data-testid={`tab-${id}`}
            onClick={() => setTab(id)}
            className={clsx(
              'h-7 rounded-t px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
              tab === id
                ? 'border border-b-0 border-slate-300 bg-slate-50 font-medium text-slate-900'
                : 'text-slate-700 hover:bg-slate-200',
            )}
          >
            {t(`ribbon.tabs.${id}`)}
          </button>
        ))}
      </div>
      <div className="flex h-[92px] items-stretch overflow-x-auto bg-slate-50 px-1" role="tabpanel">
        <Content />
      </div>
    </div>
  );
}
