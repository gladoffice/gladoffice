<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The style picker the dock's Style button opens (docs/spec/ai-panel-runtime-ui.md,
     Style and Review before finishing): the gallery's own picker, without template
     counts. Loaded on demand with the artboard styles. -->
<script lang="ts">
  // before the picker draws a page (docs/spec/architecture.md, Artboard capabilities)
  import '../artboard-capabilities'
  import '@gladoffice/artboard/styles.css'
  import {
    StylePicker,
    setLang,
    setTheme,
    type StyleChoice,
    type StylePickerService,
  } from '@gladoffice/artboard/style-picker'
  import { currentLang } from '../i18n/runtime.svelte'
  import { theme } from '../lib/theme.svelte'

  let {
    service,
    docKind,
    current,
    onPick,
    onClose,
  }: {
    service: StylePickerService
    /** the document kind the recommendations are for: deck, site, app or design */
    docKind: string
    current?: StyleChoice
    onPick: (choice: StyleChoice | undefined) => void
    onClose: () => void
  } = $props()

  const language = $derived(setLang(currentLang()))
  $effect(() => setTheme(theme.effective))
</script>

{#await language then}
  <StylePicker {service} locale={currentLang()} {docKind} {current} {onPick} {onClose} />
{/await}
