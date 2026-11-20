<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The PDF Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): the
     shared list with the keys the PDF editor handles, loaded when the status bar's button is
     first pressed. -->
<script lang="ts">
  import { platformShortcuts } from '@gladoffice/i18n';
  import { uiLang } from '@gladoffice/i18n/lazy-strings';
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte';
  import { lang, t } from '@/web-svelte/reactive';
  import { GROUPS, PDF_SHORTCUT_ROWS, type PdfShortcutRow } from './rows';
  import { shortcutStrings, type ShortcutStrings } from './strings';
  import { en } from './locales/en';

  let { onClose }: { onClose: () => void } = $props();

  const code = $derived(uiLang(lang()));
  let own = $state.raw<ShortcutStrings>(en);
  $effect(() => {
    const wanted = code;
    void shortcutStrings.stringsFor(wanted).then((strings) => {
      if (wanted === code) own = strings;
    });
  });
  const name = (label: PdfShortcutRow['label']) =>
    label in en ? shortcutStrings.text(own, code, label as keyof typeof en) : t(label);
  const groups = $derived(
    GROUPS.map((group) => ({
      title: name(group),
      rows: PDF_SHORTCUT_ROWS.filter((row) => row.group === group).map((row) => ({
        id: row.id,
        label: name(row.label),
        keys: row.keys.map((keys) => platformShortcuts(keys, code)),
      })),
    })),
  );
</script>

<ShortcutsDialog title={t('status.shortcuts')} closeLabel={t('common.close')} {groups} {onClose} />
