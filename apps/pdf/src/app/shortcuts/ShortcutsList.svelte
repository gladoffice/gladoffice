<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The PDF Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): the
     shared list with the keys the PDF editor handles, loaded when the status bar's button is
     first pressed. -->
<script lang="ts">
  import { uiLang } from '@gladoffice/i18n/lazy-strings';
  import ShortcutsDialog, { shortcutGroups } from '@gladoffice/ui/svelte/ShortcutsDialog.svelte';
  import { lang, t } from '@/web-svelte/reactive';
  import { GROUPS, PDF_SHORTCUT_ROWS, type PdfShortcutRow } from './rows';
  import { shortcutStrings } from './strings';
  import { en } from './locales/en';

  let { onClose }: { onClose: () => void } = $props();

  const code = $derived(uiLang(lang()));
  const name = (label: PdfShortcutRow['label']) =>
    label in en ? shortcutStrings.text(code, label as keyof typeof en) : t(label);
  const groups = $derived(shortcutGroups(GROUPS, PDF_SHORTCUT_ROWS, name, code));
</script>

<ShortcutsDialog title={t('status.shortcuts')} closeLabel={t('common.close')} {groups} {onClose} />
