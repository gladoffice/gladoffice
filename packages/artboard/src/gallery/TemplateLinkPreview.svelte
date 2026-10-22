<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { ensureDocumentFonts } from '../fonts/loader'
  import { locale } from '../i18n'
  import type { Template, TemplateMeta } from '../types'
  import { fetchTemplate, templateLang } from './templateCache'
  import { defaultTemplateLanguage } from './templateLangs'
  import TemplatePreview from './TemplatePreview.svelte'

  /**
   * One template's preview, loading the template itself: the one preview the shell shows,
   * for a card chosen on Home or in the gallery and for a link (`#/templates/<id>`) alike.
   */
  let {
    meta,
    library,
    onOpen,
    onClose,
    actions,
  }: {
    meta: TemplateMeta
    library: TemplateLibrary
    /** `lang`: the language chosen in the preview (its code, or the template's own) */
    onOpen: (meta: TemplateMeta, lang: string) => void | Promise<void>
    onClose: () => void
    actions?: Snippet<[TemplateMeta]>
  } = $props()

  let template = $state.raw<Template | null>(null)
  // opening a template that failed to load says it could not open (docs/spec/shell.md, Cards)
  let failed = $state(false)
  let busy = $state(false)
  /**
   * the language chosen in the list; until then the interface language when the template
   * has it, else its own (docs/spec/shell.md, Home › Templates › Preview language)
   */
  let picked = $state<string>()
  const lang = $derived(picked ?? defaultTemplateLanguage(meta, locale.current))

  $effect(() => {
    const wanted = templateLang(meta, lang)
    let alive = true
    failed = false
    void fetchTemplate(meta.id, wanted, (...args) => library.load(...args))
      .then(async (loaded) => {
        await ensureDocumentFonts(loaded).catch(() => undefined)
        if (alive) template = loaded
      })
      .catch(() => {
        if (alive) failed = true
      })
    return () => {
      alive = false
    }
  })

  const use = async () => {
    if (busy) return
    busy = true
    try {
      await onOpen(meta, lang)
    } finally {
      busy = false
    }
  }
</script>

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <TemplatePreview
    {meta}
    {template}
    {failed}
    {busy}
    {lang}
    onLang={(code) => (picked = code)}
    categoryLabel={library.categoryLabel}
    onUse={() => void use()}
    {onClose}
    {actions}
  />
</div>
