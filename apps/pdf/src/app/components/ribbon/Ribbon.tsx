// Modified by GladOffice: provider-gated shared agent launch controls.
// Modified by GladOffice: scroll narrow tab labels independently of File and exit controls.
// Modified by GladOffice: the tab strip row itself carries the themed chrome background.
// Modified by GladOffice: keyboard focus scrolls a partly visible tab or command into view.
import type { FocusEvent } from 'react';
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
import { EditTab } from './tabs/EditTab';
import { SvelteFeature } from '../SvelteFeature';
import RibbonToggle from '@/web-svelte/RibbonToggle.svelte';
import { PdfRibbonAiHost } from '../ai/PdfAgentEntryHost';

const TABS: RibbonTab[] = ['home', 'convert', 'review', 'forms', 'protect', 'layout'];
/** Contextual tabs only show while their mode is active (like Nitro's Edit tab). */
const CONTEXTUAL: RibbonTab[] = ['edit'];

const CONTENT: Record<RibbonTab, () => React.JSX.Element> = {
  home: HomeTab,
  convert: ConvertTab,
  review: ReviewTab,
  forms: FormsTab,
  protect: ProtectTab,
  layout: LayoutTab,
  edit: EditTab,
};

export function Ribbon() {
  const { t, i18n } = useTranslation();
  const tab = useViewStore((s) => s.tab);
  const setTab = useViewStore((s) => s.setTab);
  const collapsed = useViewStore((s) => s.ribbonCollapsed);
  const setCollapsed = useViewStore((s) => s.setRibbonCollapsed);
  const tool = useViewStore((s) => s.tool);
  // Browsers leave a partly visible focused control in place; on a phone the tab strip
  // and the command band must bring all of it into view (docs/spec/pdf-reading-ui.md).
  // Only keyboard focus: scrolling under a pressed mouse button would move the target
  // away from the click. Portalled menus bubble here too but are not DOM children.
  const revealFocused = (event: FocusEvent<HTMLElement>) => {
    const target = event.target;
    if (event.currentTarget.contains(target) && target.matches(':focus-visible'))
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const editing = tool === 'edit' || tool === 'addText';
  const visibleTabs = editing ? [...TABS, ...CONTEXTUAL] : TABS;
  const Content = CONTENT[tab] ?? HomeTab;

  return (
    <div className="flex shrink-0 flex-col border-b border-slate-300" onFocus={revealFocused}>
      <div className="flex h-8 min-w-0 items-end gap-0.5 bg-slate-100 px-1">
        <div className="h-full shrink-0">
          <FileMenu />
        </div>
        <div
          className="flex h-full min-w-0 flex-1 items-end gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
        >
          {visibleTabs.map((id) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={tab === id}
              data-testid={`tab-${id}`}
              onClick={() => (id === tab ? setCollapsed(!collapsed) : setTab(id))}
              className={clsx(
                'h-7 shrink-0 whitespace-nowrap rounded-t px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
                tab === id
                  ? 'border border-b-0 border-slate-300 bg-slate-50 font-medium text-slate-900'
                  : 'text-slate-700 hover:bg-slate-200',
                CONTEXTUAL.includes(id) &&
                  (tab === id ? 'text-blue-700' : 'bg-blue-50 text-blue-700'),
              )}
            >
              {t(`ribbon.tabs.${id}`)}
            </button>
          ))}
        </div>
        <div className="shrink-0">
          <PdfRibbonAiHost />
        </div>
        <div className="shrink-0">
          <SvelteFeature
            component={RibbonToggle}
            props={{ lang: i18n.language, collapsed, onToggle: () => setCollapsed(!collapsed) }}
          />
        </div>
      </div>
      <div
        id="pdf-ribbon-panel"
        hidden={collapsed}
        style={{ display: collapsed ? 'none' : undefined }}
        className="flex h-[92px] items-stretch overflow-x-auto bg-slate-50 px-1"
        role="tabpanel"
      >
        <Content />
      </div>
    </div>
  );
}
