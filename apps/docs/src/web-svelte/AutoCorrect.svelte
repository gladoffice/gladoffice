<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    AUTOCORRECT_RULES,
    autocorrectPrefs,
    resetAutocorrectPrefs,
    setAutocorrectPref,
    type AutocorrectRule,
  } from '@gladoffice/docs-core/autocorrect-pref'
  import {
    defaultPasteMode,
    setDefaultPasteMode,
    type PasteMode,
  } from '@gladoffice/docs-core/editor/paste-options'
  import Dialog from './Dialog.svelte'
  let { lang, onClose }: { lang: Lang; onClose(): void } = $props()
  const id = $props.id()
  let prefs = $state(autocorrectPrefs())
  let pasteMode = $state(defaultPasteMode())
  const t = (key: StringKey) => translate(lang, key)
  const modes: Array<[PasteMode, StringKey]> = [
    ['source', 'appPasteKeepSource'],
    ['merge', 'appPasteMergeFormat'],
    ['text', 'appPasteTextOnly'],
  ]
  const labels: Record<AutocorrectRule, StringKey> = {
    smartQuotes: 'appAcSmartQuotes',
    dashes: 'appAcDashes',
    autoLists: 'appAcAutoLists',
    symbols: 'appAcSymbols',
    ordinals: 'appAcOrdinals',
    capitalize: 'appAcCapitalize',
    latexMath: 'appAcLatexMath',
  }
  function toggle(rule: AutocorrectRule, on: boolean) {
    setAutocorrectPref(rule, on)
    prefs = autocorrectPrefs()
  }
  function pick(mode: PasteMode) {
    setDefaultPasteMode(mode)
    pasteMode = mode
  }
  function restore() {
    resetAutocorrectPrefs()
    prefs = autocorrectPrefs()
    pick('source')
  }
</script>

<Dialog {lang} label={t('appAcTitle')} class="protect-dialog" {onClose}>
  <p class="modal-desc">{t('appAcIntro')}</p>
  {#each AUTOCORRECT_RULES as rule (rule)}
    <label class="protect-check"
      ><input
        type="checkbox"
        checked={prefs[rule]}
        onchange={(event) => toggle(rule, event.currentTarget.checked)}
      /><span class="ctl" aria-hidden="true"></span>{t(labels[rule])}</label
    >
  {/each}
  <p class="fld-hint">{t('appAcUndoHint')}</p>
  <h3 class="protect-section-title">{t('appAcPasteHeading')}</h3>
  <p class="modal-desc">{t('appAcPasteFromOther')}</p>
  {#each modes as [mode, key] (mode)}
    <label class="protect-check"
      ><input
        type="radio"
        data-command="dialog.autocorrect-paste-default"
        data-value={mode}
        name="{id}-default-paste-mode"
        checked={pasteMode === mode}
        onchange={() => pick(mode)}
      /><span class="ctl" aria-hidden="true"></span>{t(key)}</label
    >
  {/each}
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={restore}>{t('appAcRestore')}</button><button
      type="button"
      class="gladoffice-dialog-primary"
      onclick={onClose}>{t('appClose')}</button
    >
  </div>
</Dialog>
