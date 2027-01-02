<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import { joinList } from '@gladoffice/i18n'
  import {
    Check,
    ChevronDown,
    ChevronRight,
    FileUp,
    Image,
    LayoutTemplate,
    Moon,
    Sun,
    Undo2,
    X,
  } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import { DESIGN_ITEMS, SCHEME_ROLES, type DesignItem, type SchemeName } from '../../types'
  import { ITEM_LABELS, ROLE_LABELS } from './design-labels'
  import type { StylePreviewService } from '../../stylepicker/previews'
  import StylePreview from '../../stylepicker/StylePreview.svelte'
  import type { StyleBrowse } from '../../stylepicker/types'
  import { getEditorConfig } from '../config'
  import { errorToast } from '../overlays.svelte'
  import { pickPicture } from '../picture'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { restoreDesign } from './templates'
  import { openTemplateLibrary } from './tabs'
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
      : id.startsWith('brand:')
        ? t('From the logo')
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
      parts: joinList(parts, locale.current),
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

  /** a brand kit of the picked logo: its colours, and the logo in the design's own places */
  async function useLogo(src: string) {
    if (busy || editor.masterView) return
    busy = true
    result = ''
    try {
      const placed = (await editor.importDesignMd({ src }))?.brand
      if (!placed) return
      result = [
        placed.logos || placed.unreadable
          ? t('The design has the logo’s colors. Logos placed: {count}.', { count: placed.logos })
          : t('The design has the logo’s colors. It has no place for a logo: add it from Uploads.'),
        ...(placed.unreadable
          ? [
              t('Places left as they were, because the logo would not show there: {count}.', {
                count: placed.unreadable,
              }),
            ]
          : []),
      ].join(' ')
    } catch (error) {
      errorToast(t('The logo could not be applied.'), error)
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
  class="design-panel"
  data-design-panel
  role="region"
  aria-label={t('Design')}
  ondragover={dragOver}
  ondrop={drop}
>
  <button
    type="button"
    class="back-to-template"
    aria-disabled={backUnavailable || busy || editor.masterView ? 'true' : undefined}
    aria-busy={busy ? 'true' : undefined}
    title={backUnavailable}
    onclick={backToTemplate}
    data-back-to-template
    data-command="panel.design.Back to the template’s design"
  >
    <Icon icon={Undo2} size={14} />
    {t('Back to the template’s design')}
  </button>

  <ul class="design-items" data-design-items>
    {#each DESIGN_ITEMS as item (item)}
      {@const expanded = open === item}
      <li class="item" data-design-item={item}>
        <button
          type="button"
          class="item-toggle"
          aria-expanded={expanded}
          aria-label={t(ITEM_LABELS[item])}
          aria-describedby="design-option-{item}"
          data-command="panel.design.item.{item}"
          onclick={() => toggle(item)}
        >
          <Icon icon={expanded ? ChevronDown : ChevronRight} size={13} class="chevron" mirrors />
          <span class="item-head">
            <span class="item-title">{t(ITEM_LABELS[item])}</span>
            <span class="option" id="design-option-{item}" data-option
              >{chosen[item] ? optionName(item, chosen[item]) : t('As designed')}</span
            >
          </span>
        </button>
        {#if expanded && browse}
          {@const live = picker?.previews && !editor.masterView ? previewService() : undefined}
          <div class="design-options" data-design-options>
            {#each options.slice(0, shown) as option (option)}
              {@const current = chosen[item] === option}
              <button
                type="button"
                class="design-option"
                class:current
                aria-pressed={current}
                disabled={busy || !!editor.masterView}
                onclick={() => choose(item, option)}
                data-design-option={option}
                data-command="panel.design.option"
              >
                {#if live}
                  <div class="option-preview">
                    <StylePreview
                      doc={editor.doc}
                      page={editor.pageIndex}
                      style={{ design: { [item]: option } }}
                      previews={live}
                      width={124}
                    />
                  </div>
                {/if}
                <span class="option-caption">
                  <span class="option-name">{optionName(item, option)}</span>
                  {#if current}<Icon icon={Check} size={12} class="check" />{/if}
                </span>
              </button>
            {/each}
          </div>
          {#if options.length > shown}
            <button
              type="button"
              class="show-more"
              onclick={() => (shown += PAGE)}
              data-show-more
              data-command="panel.design.Show more"
            >
              {t('Show more')}
            </button>
          {/if}
        {/if}
      </li>
    {/each}
    {#if canImport}
      <li class="section-item" data-design-item="designmd">
        <button
          type="button"
          class="import-designmd"
          disabled={busy || !!editor.masterView}
          onclick={() => fileInput?.click()}
          data-import-designmd
          data-command="panel.design.Import DESIGN.md…"
        >
          <Icon icon={FileUp} size={14} />
          {t('Import DESIGN.md…')}
        </button>
        <input
          bind:this={fileInput}
          type="file"
          accept=".md,.markdown,text/markdown,text/plain"
          class="designmd-file"
          onchange={picked}
          data-designmd-file
        />
        <button
          type="button"
          class="import-designmd"
          disabled={busy || !!editor.masterView}
          title={t(
            'Gives the design the colors of a logo and puts the logo in place of the brand’s name',
          )}
          onclick={() => pickPicture((src) => void useLogo(src))}
          data-use-logo
          data-command="panel.design.Use a logo…"
        >
          <Icon icon={Image} size={14} />
          {t('Use a logo…')}
        </button>
        {#if result}
          <p class="designmd-result" role="status" data-designmd-result>{result}</p>
        {/if}
      </li>
    {/if}
    {#if scheme}
      <li class="section-item" data-design-item="scheme">
        <span class="item-title">{t('Light and dark')}</span>
        <div class="preview-row">
          <span class="preview-label">{t('Preview')}</span>
          <div class="scheme-preview" data-scheme-preview>
            {#each SETS as set (set)}
              <button
                type="button"
                class="scheme-set"
                class:on={previewed === set}
                aria-pressed={previewed === set}
                disabled={!!editor.masterView}
                onclick={() => editor.previewScheme(set)}
                data-scheme={set}
                data-command="panel.design.scheme.{set}"
              >
                <Icon icon={set === 'light' ? Sun : Moon} size={12} />
                {t(set === 'light' ? 'Light|color scheme' : 'Dark|color scheme')}
              </button>
            {/each}
          </div>
        </div>
        <div class="scheme-swatches" data-scheme-swatches={previewed}>
          {#each SCHEME_ROLES as role (role)}
            <div class="role" title={t(ROLE_LABELS[role])}>
              <ColorDropdown
                label={t(ROLE_LABELS[role])}
                value={scheme[previewed][role]}
                disabled={!!editor.masterView}
                live={false}
                onPick={(hex) => {
                  if (hex) editor.setSchemeColour(previewed, role, hex)
                }}
                data-scheme-role={role}
                data-command="panel.design.colour.{role}"
              />
              <span class="role-name">{t(ROLE_LABELS[role])}</span>
            </div>
          {/each}
        </div>
        {#if previewed !== editor.shownScheme}
          <button
            type="button"
            class="use-scheme"
            disabled={!!editor.masterView}
            onclick={() => editor.useColorScheme(previewed)}
            data-use-scheme
            data-command="panel.design.Use these colors"
          >
            {t('Use these colors')}
          </button>
        {/if}
        {#if webExport}
          <p class="scheme-note">
            {t(
              'Exported websites and apps switch between light and dark with the visitor’s setting.',
            )}
          </p>
        {/if}
      </li>
    {/if}
    <li class="section-item" data-design-item="shades">
      <span class="item-title">{t('Shades')}</span>
      {#each ramps as ramp (ramp.base)}
        <div class="ramp" data-ramp={ramp.base}>
          <div class="ramp-shades">
            {#each ramp.colors as c, i (i)}
              <button
                type="button"
                title={c}
                aria-label={c}
                disabled={!editor.selection.length}
                class="shade"
                data-command="panel.design.shade"
                style:background={c}
                onclick={() => colourSelection(c)}
              ></button>
            {/each}
          </div>
          <button
            type="button"
            title={t('Remove shades')}
            aria-label={t('Remove shades')}
            data-command="panel.design.Remove shades"
            class="remove-ramp"
            onclick={() => editor.removeRamp(ramp.base)}
          >
            <Icon icon={X} size={12} />
          </button>
        </div>
      {/each}
      <button
        type="button"
        data-make-shades
        data-command="panel.design.Make shades from the selection"
        class="make-shades"
        disabled={!selectionColour}
        onclick={() => selectionColour && editor.addRamp(selectionColour)}
      >
        {#if selectionColour}<span class="chip" style:background={selectionColour}></span>{/if}
        {t('Make shades from the selection')}
      </button>
    </li>
    <li class="layout-item" data-design-item="layout">
      <span class="item-title">{t('Layout')}</span>
      <span class="layout-note">{t('Another template’s layout; your content stays.')}</span>
      <button
        type="button"
        class="change-layout"
        disabled={!!editor.masterView}
        onclick={openTemplateLibrary}
        data-change-layout
        data-command="panel.design.Change layout"
      >
        <Icon icon={LayoutTemplate} size={14} />
        {t('Change layout')}
      </button>
    </li>
  </ul>
</div>

<style>
  .design-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
  }

  .back-to-template {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .back-to-template:hover {
      background-color: var(--color-ink-50);
    }
  }

  .design-items {
    display: flex;
    flex-direction: column;
  }

  .item {
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
  }

  .item-toggle {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.5rem;
    padding-block: 0.5rem;
    text-align: start;
  }

  .item-toggle :global(.chevron) {
    flex-shrink: 0;
    color: var(--color-ink-400);
  }

  .item-head {
    min-width: 0;
    flex: 1;
  }

  .item-title {
    display: block;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .option {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--color-ink-500);
  }

  .design-options {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 0.5rem;
    padding-bottom: 0.75rem;
  }

  .design-option {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.25rem;
    text-align: start;
  }

  .design-option.current {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 1px var(--color-brand-500);
  }

  @media (hover: hover) {
    .design-option:hover {
      border-color: var(--color-brand-300);
    }
  }

  .option-preview {
    overflow: hidden;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
  }

  .option-caption {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding-inline: 0.125rem;
  }

  .option-caption :global(.check) {
    flex-shrink: 0;
    color: var(--color-brand-600);
  }

  .option-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .show-more {
    margin-bottom: 0.75rem;
    width: 100%;
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .show-more:hover {
      background-color: var(--color-ink-50);
    }
  }

  .section-item {
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding-block: 0.5rem;
  }

  .import-designmd {
    display: flex;
    width: 100%;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  .import-designmd ~ .import-designmd {
    margin-top: 0.5rem;
  }

  @media (hover: hover) {
    .import-designmd:hover {
      background-color: var(--color-ink-50);
    }
  }

  .designmd-file {
    display: none;
  }

  .designmd-result {
    margin-top: 0.375rem;
    font-size: 11px;
    color: var(--color-ink-500);
  }

  .preview-row {
    margin-top: 0.375rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .preview-label {
    font-size: 11px;
    color: var(--color-ink-500);
  }

  .scheme-preview {
    display: flex;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding: 0.125rem;
  }

  .scheme-set {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.375rem;
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 11px;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .scheme-set.on {
    background-color: var(--color-ink-100);
    color: var(--color-ink-900);
  }

  @media (hover: hover) {
    .scheme-set:hover {
      background-color: var(--color-ink-50);
    }
  }

  .scheme-swatches {
    margin-top: 0.5rem;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .role {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.125rem;
  }

  .role :global(.color-well) {
    width: 100%;
    height: 1.75rem;
    border-color: var(--color-ink-200);
  }

  .role-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10px;
    color: var(--color-ink-500);
  }

  .use-scheme {
    margin-top: 0.5rem;
    display: flex;
    width: 100%;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .use-scheme:hover {
      background-color: var(--color-ink-50);
    }
  }

  .scheme-note {
    margin-top: 0.5rem;
    font-size: 11px;
    color: var(--color-ink-500);
  }

  .ramp {
    margin-top: 0.375rem;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .ramp-shades {
    display: flex;
    min-width: 0;
    flex: 1;
    gap: 1px;
  }

  .shade {
    height: 1.5rem;
    min-width: 0;
    flex: 1;
    border-style: solid;
    border-width: 1px;
    border-color: color-mix(in oklab, var(--color-ink-200) 70%, transparent);
  }

  .shade:first-child {
    border-top-left-radius: 0.375rem;
    border-bottom-left-radius: 0.375rem;
  }

  .shade:last-child {
    border-top-right-radius: 0.375rem;
    border-bottom-right-radius: 0.375rem;
  }

  .remove-ramp {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .remove-ramp:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-50);
    }
  }

  .make-shades {
    margin-top: 0.5rem;
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .make-shades:hover {
      background-color: var(--color-ink-50);
    }
  }

  .chip {
    height: 0.75rem;
    width: 0.75rem;
    flex-shrink: 0;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .layout-item {
    padding-block: 0.5rem;
  }

  .layout-note {
    margin-bottom: 0.5rem;
    display: block;
    font-size: 11px;
    color: var(--color-ink-500);
  }

  .change-layout {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .change-layout:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
