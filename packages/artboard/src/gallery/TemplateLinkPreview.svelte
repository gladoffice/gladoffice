<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { ensureDocumentFonts } from '../fonts/loader'
  import { locale } from '../i18n'
  import type { Snippet } from 'svelte'
  import { untrack } from 'svelte'
  import type { Page, Template, TemplateMeta, UseNames } from '../types'
  import type { GalleryFilters } from './galleryUrl'
  import type { StylePickerService } from '../stylepicker/types'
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
    stylePicker,
    page = $bindable(0),
    stagePage,
    stageSize,
    head,
    actions,
    pageActions,
    onLink,
    address,
    onTemplate,
    initialLang,
  }: {
    meta: TemplateMeta
    library: TemplateLibrary
    /** `lang`: the language chosen in the preview (its code, or the template's own) */
    onOpen: (meta: TemplateMeta, lang: string) => void | Promise<void>
    onClose: () => void
    /**
     * names the template's styles as the Style filter does, from its small names file (not
     * the browse data); the host starts loading it early (shell.md, Preview facts)
     */
    stylePicker?: StylePickerService
    // in an editor (design.md, Template library in the editor): as TemplatePreview's
    page?: number
    stagePage?: Page
    stageSize?: { width: number; height: number }
    head?: Snippet
    actions?: Snippet
    pageActions?: Snippet<[number]>
    onLink?: (filters: Partial<GalleryFilters>) => void
    /** as TemplatePreview's */
    address?: (href: string) => string
    /** the template as the preview shows it (null until it loads), and its language */
    onTemplate?: (template: Template | null, lang: string) => void
    /** where the Language list starts (a template the shell's preview sent in its language) */
    initialLang?: string
  } = $props()

  let template = $state.raw<Template | null>(null)

  /**
   * style id → name in the interface language: null until the names file arrives (or
   * while the host has no picker yet), false when they cannot be loaded
   */
  let styleNames = $state.raw<Map<string, string> | null | false>(null)
  $effect(() => {
    const lang = locale.current
    styleNames = null
    if (!stylePicker) return
    let alive = true
    stylePicker.styleNames(lang).then(
      (names) => alive && (styleNames = new Map(Object.entries(names))),
      () => alive && (styleNames = false),
    )
    return () => {
      alive = false
    }
  })
  /**
   * the template's styles (a Home card carries none: the template's, once loaded). A name
   * is undefined while the names load, which keeps the row's place; a style without a
   * name is left out, and no id is ever shown
   */
  const styles = $derived.by(() => {
    const ids = meta.styles ?? template?.styles ?? []
    const names = styleNames
    if (names === false) return []
    if (names === null) return ids.map((id) => ({ id, name: undefined }))
    return ids.flatMap((id) => {
      const name = names.get(id)
      return name ? [{ id, name }] : []
    })
  })

  /**
   * use id → name in the interface language, as the Use filter names them: null while
   * they load, false when they cannot be loaded (docs/spec/shell.md, Preview facts)
   */
  let useNames = $state.raw<UseNames | null | false>(null)
  const wantsUses = $derived(!!(meta.uses ?? template?.uses)?.length)
  $effect(() => {
    const load = library.loadUseNames
    const lang = locale.current
    useNames = null
    if (!load || !wantsUses) return
    let alive = true
    load(lang).then(
      (names) => alive && (useNames = names),
      () => alive && (useNames = false),
    )
    return () => {
      alive = false
    }
  })
  /**
   * the template's first four named uses, in its order; a name is undefined while the
   * names load; a use without a name is left out, and no id is ever shown
   */
  const uses = $derived.by(() => {
    const ids = meta.uses ?? template?.uses ?? []
    const names = useNames
    if (!library.loadUseNames || names === false) return []
    if (names === null) return ids.slice(0, 4).map((id) => ({ id, name: undefined }))
    return ids
      .flatMap((id) => {
        const name = names.uses[id]?.[0]
        return name ? [{ id, name }] : []
      })
      .slice(0, 4)
  })

  // opening a template that failed to load says it could not open (docs/spec/shell.md, Cards)
  let failed = $state(false)
  let busy = $state(false)
  /**
   * the language chosen in the list; until then the interface language when the template
   * has it, else its own (docs/spec/shell.md, Home › Templates › Preview language)
   */
  let picked = $state<string | undefined>(untrack(() => initialLang))
  const lang = $derived(picked ?? defaultTemplateLanguage(meta, locale.current))
  /** the language `template` was loaded in: until the chosen one's text is in, none is used */
  let loadedIn = $state<string | undefined>()
  /** Retry after a failed load */
  let attempt = $state(0)
  $effect(() => onTemplate?.(loadedIn === templateLang(meta, lang) ? template : null, lang))

  $effect(() => {
    // an entry another editor opens has no template: the preview shows its file
    if (meta.artwork) return
    void attempt
    const wanted = templateLang(meta, lang)
    let alive = true
    failed = false
    void fetchTemplate(meta.id, wanted, (...args) => library.load(...args))
      .then(async (loaded) => {
        await ensureDocumentFonts(loaded).catch(() => undefined)
        if (!alive) return
        template = loaded
        loadedIn = wanted
      })
      .catch(() => {
        if (!alive) return
        // the page drawn before (another language) gives way to the error and its Retry
        failed = true
        template = null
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
    onRetry={() => attempt++}
    {busy}
    {lang}
    {styles}
    {uses}
    onLang={(code) => (picked = code)}
    categoryLabel={library.categoryLabel}
    onUse={() => void use()}
    {onClose}
    bind:page
    {stagePage}
    {stageSize}
    {onLink}
    {address}
    {head}
    {actions}
    {pageActions}
  />
</div>
