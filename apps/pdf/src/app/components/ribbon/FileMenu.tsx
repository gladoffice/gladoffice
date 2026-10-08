import { useTranslation } from 'react-i18next';
import { FileMenu as GladOfficeFileMenu } from '@gladoffice/ui';
import { isLang } from '@gladoffice/i18n';
import { useFileActions } from '@/app/hooks/useFileActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';

/** The suite's shared File menu (Open, Save, Save As) plus Print and Properties. */
export function FileMenu() {
  const { t, i18n } = useTranslation();
  const actions = useFileActions();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const openDialog = useUiStore((s) => s.openDialog);
  return (
    <GladOfficeFileMenu
      lang={isLang(i18n.language) ? i18n.language : 'en'}
      onOpen={actions.open}
      onSave={actions.save}
      onSaveAs={actions.saveAs}
      canSave={hasDoc}
      canSaveAs={hasDoc}
      className="h-full"
      triggerClassName="pdf-file-menu-trigger"
      extraItems={[
        {
          label: t('file.print'),
          shortcut: '⌘P',
          disabled: !hasDoc,
          separatorBefore: true,
          onSelect: () => openDialog('print'),
        },
        {
          label: t('file.properties'),
          disabled: !hasDoc,
          onSelect: () => openDialog('properties'),
        },
      ]}
    />
  );
}
