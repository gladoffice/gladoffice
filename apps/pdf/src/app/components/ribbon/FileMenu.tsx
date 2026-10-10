import { useTranslation } from 'react-i18next';
import { useSyncExternalStore } from 'react';
import { isLang } from '@gladoffice/i18n';
import { canCreateNewPdf, useFileActions } from '@/app/hooks/useFileActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import PdfFileMenu from '@/web-svelte/PdfFileMenu.svelte';
import { getCjkPreferences } from '@/app/preferences/cjk-region';

/** The suite's shared File menu (Open, Save, Save As) plus Print and Properties. */
export function FileMenu() {
  const { i18n } = useTranslation();
  const actions = useFileActions();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const loading = useDocumentStore((s) => s.loading);
  const openDialog = useUiStore((s) => s.openDialog);
  const preferences = getCjkPreferences();
  const preference = useSyncExternalStore(
    preferences.subscribe,
    preferences.getSnapshot,
    preferences.getSnapshot,
  );
  return (
    <SvelteFeature
      component={PdfFileMenu}
      props={{
        lang: isLang(i18n.language) ? i18n.language : 'en',
        hasDoc,
        canNew: !loading && canCreateNewPdf(),
        onNew: () => {
          void actions.newBlank();
        },
        onOpen: actions.open,
        onSave: actions.save,
        onSaveAs: actions.saveAs,
        onPrint: () => openDialog('print'),
        onProperties: () => openDialog('properties'),
        preference,
        onPreference: preferences.set,
      }}
    />
  );
}
