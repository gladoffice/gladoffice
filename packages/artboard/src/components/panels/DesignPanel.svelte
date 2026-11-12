<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import {
    Check,
    ChevronDown,
    ChevronRight,
    FileUp,
    LayoutTemplate,
    Moon,
    Sun,
    Undo2,
    X,
  } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import {
    DESIGN_ITEMS,
    SCHEME_ROLES,
    type DesignItem,
    type SchemeName,
    type SchemeRole,
  } from '../../types'
  import type { StylePreviewService } from '../../stylepicker/previews'
  import StylePreview from '../../stylepicker/StylePreview.svelte'
  import type { StyleBrowse } from '../../stylepicker/types'
  import { getEditorConfig } from '../config'
  import { errorToast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import { restoreDesign } from './templates'
  import { setShapeFill } from '../../utils/fills'
  import { styleWhole } from '../../text/runs'
  import { noTokens } from '../../restyle/designmd'
  import type { DesignMdReport } from '../../restyle/service'

  /**
   * The Design panel (docs/spec/editors.md, Design panel): one design item at a time.
   * Each item lists its options, each previewed on the current page with just that
   * option; choosing one changes that item in the whole document, one undo step. Layout is
   * the Templates panel's Change layout; Back to the template's design re-applies the
   * source template.
   */
  const ITEM_LABELS: Record<DesignItem, string> = {
    colour: 'Color',
    fonts: 'Font pairing',
    lines: 'Lines and borders',
    shapes: 'Shapes and frames',
    icons: 'Icon style',
    charts: 'Chart style',
    photos: 'Photo treatment',
    motion: 'Motion',
  }
  /** options shown at first, and added by each Show more */
  const PAGE = 24

  const picker = $derived(editor.stylePicker)
  const chosen = $derived(editor.doc.design?.items ?? {})
  const library = getEditorConfig().templates

  let browse = $state.raw<StyleBrowse | null>(null)
  $effect(() => {
    const service = picker
    const lang = locale.current
    if (!service) return
    let alive = true
    service.browse(lang).then(
      (data) => alive && (browse = data),
      () => undefined,
    )
    return () => {
      alive = false
    }
  })

  let open = $state<DesignItem | null>(null)
  let shown = $state(PAGE)
  let busy = $state(false)

  const optionName = (item: DesignItem, id: string) =>
    id.startsWith('designmd:')
      ? t('From DESIGN.md')
      : (browse?.optionName(item, id) ?? id.replace(/[-_:~]+/g, ' '))

  // the open item's options, current first; the order stays while it is open, so a choice
  // never moves the option under the pointer
  const options = $derived.by(() => {
    const item = open
    if (!item || !browse) return []
    const current = untrack(() => chosen)
    return browse.optionsFor(item, { items: current })
  })

  function toggle(item: DesignItem) {
    open = open === item ? null : item
    shown = PAGE
  }

  // previews of the options on the current page, from the host's worker
  let previews: StylePreviewService | undefined
  const previewService = () => (previews ??= editor.stylePicker?.previews?.())
  $effect(() => () => previews?.dispose())

  async function choose(item: DesignItem, option: string) {
    if (busy || chosen[item] === option) return
    busy = true
    try {
      await editor.applyDesign({ [item]: option })
    } catch (error) {
      errorToast(t('The design could not be changed.'), error)
    } finally {
      busy = false
    }
  }

  /** Back to the template's design: the source template again, keeping the content */
  async function backToTemplate() {
    if (busy || backUnavailable || editor.masterView) return
    busy = true
    try {
      await restoreDesign(library)
    } catch (error) {
      errorToast(t('Could not load template'), error)
    } finally {
      busy = false
    }
  }
  /** why going back is not offered: the document does not know its template */
  const backUnavailable = $derived(
    editor.doc.template && library
      ? undefined
      : t(
          'This document was not made from a template, so there is no original design to go back to.',
        ),
  )

  // ── Import DESIGN.md (docs/spec/stylepick.md 8.1): one button, a dropped DESIGN.md, one result line
  const canImport = $derived(!!editor.designService?.importDesignMd)
  let fileInput = $state<HTMLInputElement | null>(null)
  let result = $state('')

  /** the result line: "Applied Acme: colors, fonts (X not available: kept Y), corners" */
  function resultLine(report: DesignMdReport): string {
    const missing = report.missing.map((m) =>
      t('{family} not available: kept {current}', { family: m.family, current: m.kept }),
    )
    const parts = report.applied.map((part) =>
      part === 'colours'
        ? t('colors|DESIGN.md import') +
          (report.contrastFixed
            ? ` (${t('text color adjusted for contrast|DESIGN.md import')})`
            : '')
        : part === 'fonts'
          ? t('fonts|DESIGN.md import') + (missing.length ? ` (${missing.join('; ')})` : '')
          : t('corners|DESIGN.md import'),
    )
    if (!report.applied.includes('fonts') && missing.length) parts.push(`(${missing.join('; ')})`)
    return t('Applied {name}: {parts}', {
      name: report.name ?? 'DESIGN.md',
      parts: parts.join(', '),
    })
  }

  async function importFile(file: File) {
    if (busy || editor.masterView) return
    busy = true
    result = ''
    try {
      const report = await editor.importDesignMd(await file.text())
      if (report) result = resultLine(report)
    } catch (error) {
      if (noTokens(error)) result = t('This DESIGN.md has no color tokens.')
      else errorToast(t('The DESIGN.md could not be applied.'), error)
    } finally {
      busy = false
    }
  }

  function picked(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0]
    e.currentTarget.value = ''
    if (file) void importFile(file)
  }

  /** a file named DESIGN.md dropped on the panel */
  const designMdOf = (e: DragEvent) =>
    [...(e.dataTransfer?.files ?? [])].find((f) => f.name.toLowerCase() === 'design.md')

  function dragOver(e: DragEvent) {
    if (!canImport || ![...(e.dataTransfer?.types ?? [])].includes('Files')) return
    e.preventDefault()
  }

  function drop(e: DragEvent) {
    if (!canImport) return
    const file = designMdOf(e)
    if (!file) return
    e.preventDefault()
    e.stopPropagation()
    void importFile(file)
  }

  // ── Light and dark (docs/spec/editors.md, Light and dark colours)
  const ROLE_LABELS = {
    ground: 'Background',
    surface: 'Cards and panels',
    text: 'Text',
    muted: 'Muted text',
    primary: 'Main color',
    accent: 'Accent color',
    accent2: 'Second accent color',
    line: 'Lines',
  } as const satisfies Record<SchemeRole, string>
  const SETS: SchemeName[] = ['light', 'dark']
  const scheme = $derived(editor.colorScheme)
  /** the set the swatches show and edit: the previewed one, else the document's */
  const previewed = $derived<SchemeName>(editor.schemePreview ?? editor.shownScheme)
  const webExport = $derived(editor.doc.kind === 'site' || editor.doc.kind === 'app')
  // a document that records no scheme gets one worked out once
  $effect(() => {
    if (scheme || !editor.designService?.scheme) return
    untrack(() =>
      editor
        .loadScheme()
        .catch((error: unknown) => errorToast(t('The colors could not be worked out.'), error)),
    )
  })
  // leaving the panel ends the preview
  $effect(() => () => editor.previewScheme(null))

  // ── Shades (docs/spec/editors.md, Shades and procedural textures)
  const ramps = $derived(editor.doc.ramps ?? [])
  /** the selection's colour: a shape's solid fill, a text's colour, a line's colour */
  const selectionColour = $derived.by(() => {
    for (const el of editor.selectedElements) {
      const c =
        el.type === 'shape'
          ? el.fill
          : el.type === 'text'
            ? el.color
            : el.type === 'line'
              ? el.stroke
              : null
      if (typeof c === 'string' && !/^(transparent|none)$/i.test(c)) return c
    }
    return null
  })
  /** a shade colours the selection: a shape's fill, a text's colour, a line's colour */
  const colourSelection = (c: string) =>
    editor.updateElements(editor.selection, (el) => {
      if (el.type === 'shape') setShapeFill(el, c)
      else if (el.type === 'text') styleWhole(el, { color: c })
      else if (el.type === 'line') el.stroke = c
    })
</script>

<div
  class="flex flex-col gap-3 px-3 pb-4"
  data-design-panel
  role="region"
  aria-label={t('Design')}
  ondragover={dragOver}
  ondrop={drop}
>
  <button
    type="button"
    class="flex items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50 aria-disabled:cursor-not-allowed"
    aria-disabled={backUnavailable || busy || editor.masterView ? 'true' : undefined}
    title={backUnavailable}
    onclick={backToTemplate}
    data-back-to-template
  >
    <Icon icon={Undo2} size={14} />
    {t('Back to the template’s design')}
  </button>

  <ul class="flex flex-col" data-design-items>
    {#each DESIGN_ITEMS as item (item)}
      {@const expanded = open === item}
      <li class="border-b border-ink-100" data-design-item={item}>
        <button
          type="button"
          class="flex w-full items-center gap-2 py-2 text-left"
          aria-expanded={expanded}
          onclick={() => toggle(item)}
        >
          <Icon
            icon={expanded ? ChevronDown : ChevronRight}
            size={13}
            class="shrink-0 text-ink-400"
          />
          <span class="min-w-0 flex-1">
            <span class="block text-xs font-semibold text-ink-800">{t(ITEM_LABELS[item])}</span>
            <span class="block truncate text-[11px] text-ink-500" data-option
              >{chosen[item] ? optionName(item, chosen[item]) : t('As designed')}</span
            >
          </span>
        </button>
        {#if expanded && browse}
          {@const live = picker?.previews && !editor.masterView ? previewService() : undefined}
          <div
            class="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2 pb-3"
            data-design-options
          >
            {#each options.slice(0, shown) as option (option)}
              {@const current = chosen[item] === option}
              <button
                type="button"
                class="flex flex-col gap-1 rounded-lg border p-1 text-left hover:border-brand-300 {current
                  ? 'border-brand-500 ring-1 ring-brand-500'
                  : 'border-ink-100'}"
                aria-pressed={current}
                disabled={busy || !!editor.masterView}
                onclick={() => choose(item, option)}
                data-design-option={option}
              >
                {#if live}
                  <div class="overflow-hidden rounded border border-ink-100">
                    <StylePreview
                      doc={editor.doc}
                      page={editor.pageIndex}
                      style={{ design: { [item]: option } }}
                      previews={live}
                      width={124}
                    />
                  </div>
                {/if}
                <span class="flex items-center gap-1 px-0.5">
                  <span class="min-w-0 flex-1 truncate text-[11px] font-medium text-ink-700"
                    >{optionName(item, option)}</span
                  >
                  {#if current}<Icon icon={Check} size={12} class="shrink-0 text-brand-600" />{/if}
                </span>
              </button>
            {/each}
          </div>
          {#if options.length > shown}
            <button
              type="button"
              class="mb-3 w-full rounded-lg px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-ink-50"
              onclick={() => (shown += PAGE)}
              data-show-more
            >
              {t('Show more')}
            </button>
          {/if}
        {/if}
      </li>
    {/each}
    {#if canImport}
      <li class="border-b border-ink-100 py-2" data-design-item="designmd">
        <button
          type="button"
          class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50 disabled:cursor-not-allowed"
          disabled={busy || !!editor.masterView}
          onclick={() => fileInput?.click()}
          data-import-designmd
        >
          <Icon icon={FileUp} size={14} />
          {t('Import DESIGN.md…')}
        </button>
        <input
          bind:this={fileInput}
          type="file"
          accept=".md,.markdown,text/markdown,text/plain"
          class="hidden"
          onchange={picked}
          data-designmd-file
        />
        {#if result}
          <p class="mt-1.5 text-[11px] text-ink-500" role="status" data-designmd-result>{result}</p>
        {/if}
      </li>
    {/if}
    {#if scheme}
      <li class="border-b border-ink-100 py-2" data-design-item="scheme">
        <span class="block text-xs font-semibold text-ink-800">{t('Light and dark')}</span>
        <div class="mt-1.5 flex items-center gap-2">
          <span class="text-[11px] text-ink-500">{t('Preview')}</span>
          <div class="flex rounded-lg border border-ink-200 p-0.5" data-scheme-preview>
            {#each SETS as set (set)}
              <button
                type="button"
                class="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-ink-700 hover:bg-ink-50 disabled:cursor-not-allowed {previewed ===
                set
                  ? 'bg-ink-100 text-ink-900'
                  : ''}"
                aria-pressed={previewed === set}
                disabled={!!editor.masterView}
                onclick={() => editor.previewScheme(set)}
                data-scheme={set}
              >
                <Icon icon={set === 'light' ? Sun : Moon} size={12} />
                {t(set === 'light' ? 'Light|color scheme' : 'Dark|color scheme')}
              </button>
            {/each}
          </div>
        </div>
        <div class="mt-2 grid grid-cols-4 gap-1.5" data-scheme-swatches={previewed}>
          {#each SCHEME_ROLES as role (role)}
            <label
              class="flex min-w-0 cursor-pointer flex-col gap-0.5"
              title={t(ROLE_LABELS[role])}
            >
              <input
                type="color"
                class="h-7 w-full cursor-pointer rounded border border-ink-200 bg-transparent p-0 disabled:cursor-not-allowed"
                value={scheme[previewed][role]}
                disabled={!!editor.masterView}
                aria-label={t(ROLE_LABELS[role])}
                onchange={(e) => editor.setSchemeColour(previewed, role, e.currentTarget.value)}
                data-scheme-role={role}
              />
              <span class="truncate text-[10px] text-ink-500">{t(ROLE_LABELS[role])}</span>
            </label>
          {/each}
        </div>
        {#if previewed !== editor.shownScheme}
          <button
            type="button"
            class="mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50 disabled:cursor-not-allowed"
            disabled={!!editor.masterView}
            onclick={() => editor.useColorScheme(previewed)}
            data-use-scheme
          >
            {t('Use these colors')}
          </button>
        {/if}
        {#if webExport}
          <p class="mt-2 text-[11px] text-ink-500">
            {t(
              'Exported websites and apps switch between light and dark with the visitor’s setting.',
            )}
          </p>
        {/if}
      </li>
    {/if}
    <li class="border-b border-ink-100 py-2" data-design-item="shades">
      <span class="block text-xs font-semibold text-ink-800">{t('Shades')}</span>
      {#each ramps as ramp (ramp.base)}
        <div class="mt-1.5 flex items-center gap-1" data-ramp={ramp.base}>
          <div class="flex min-w-0 flex-1 gap-px">
            {#each ramp.colors as c, i (i)}
              <button
                type="button"
                title={c}
                aria-label={c}
                disabled={!editor.selection.length}
                class="h-6 min-w-0 flex-1 border border-ink-200/70 first:rounded-l-md last:rounded-r-md"
                style:background={c}
                onclick={() => colourSelection(c)}
              ></button>
            {/each}
          </div>
          <button
            type="button"
            title={t('Remove shades')}
            aria-label={t('Remove shades')}
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-400 hover:bg-ink-50 hover:text-ink-700"
            onclick={() => editor.removeRamp(ramp.base)}
          >
            <Icon icon={X} size={12} />
          </button>
        </div>
      {/each}
      <button
        type="button"
        data-make-shades
        class="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50"
        disabled={!selectionColour}
        onclick={() => selectionColour && editor.addRamp(selectionColour)}
      >
        {#if selectionColour}<span
            class="h-3 w-3 shrink-0 rounded-sm border border-ink-200"
            style:background={selectionColour}
          ></span>{/if}
        {t('Make shades from the selection')}
      </button>
    </li>
    <li class="py-2" data-design-item="layout">
      <span class="block text-xs font-semibold text-ink-800">{t('Layout')}</span>
      <span class="mb-2 block text-[11px] text-ink-500"
        >{t('Another template’s layout; your content stays.')}</span
      >
      <button
        type="button"
        class="flex w-full items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50"
        disabled={!!editor.masterView}
        onclick={() => (editor.activePanel = 'templates')}
        data-change-layout
      >
        <Icon icon={LayoutTemplate} size={14} />
        {t('Change layout')}
      </button>
    </li>
  </ul>
</div>
