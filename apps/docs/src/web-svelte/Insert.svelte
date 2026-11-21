<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { closeMenuOnEscape } from '../renderer/ribbon-focus'
  import { onMount, tick } from 'svelte'
  import type { PickImageResult } from '@gladoffice/docs-core/shared/ipc'
  import type { Editor } from '@tiptap/core'
  import { closeHistory } from '@tiptap/pm/history'
  import type { HeaderFooter } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { hfHasPageField, hfWithoutPageMarks } from '@gladoffice/docs-core/editor/hf-dom'
  import {
    COVER_PRESETS,
    coverPageRange,
    insertCoverPage,
    removeCoverPage,
  } from '@gladoffice/docs-core/editor/cover-pages'
  import { startShapeDrawMode } from '@gladoffice/docs-core/editor/shape-draw'
  import {
    getActiveSubEditor,
    subscribeSubEditorState,
  } from '@gladoffice/docs-core/editor/active-editor'
  import { runUiOps } from '@gladoffice/docs-core/ai/ops'
  import { WORDART_PRESETS, wordArtStrokePx } from '@gladoffice/ui/wordart-presets'
  import { SHAPE_GALLERY_GROUPS } from '@gladoffice/ui/shape-library'
  import {
    supportsInsert,
    type InsertFeature,
    insertBlankPageAt,
    insertImageViaDialog,
    insertPageBreakAt,
    insertShapeAt,
    insertTableAt,
    insertTextboxAt,
    focusTextboxEditorAt,
    TEXTBOX_WIDTH_EMU,
    TEXTBOX_HEIGHT_EMU,
    insertWordArtAt,
  } from '../renderer/insert-actions'
  import EquationGallery from './InsertEquationGallery.svelte'
  import { pickModelFile } from './model3d-pick'
  import { loadModel3dActions } from './model3d-load'
  import { FEATURE_3D } from '@gladoffice/platform/features'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import type { SvgAsset } from '@gladoffice/svg/samples'
  import Icon from './InsertIcon.svelte'
  import Shape from './InsertShapePreview.svelte'
  import Cover from './InsertCoverPreview.svelte'
  import InsertDialog from './InsertDialog.svelte'
  import Equation from './InsertEquation.svelte'
  let props: {
    editor: Editor
    lang: Lang
    hasDoc: boolean
    dropdown: string | null
    setDropdown: (updater: (previous: string | null) => string | null) => void
    header: HeaderFooter | null
    onHeader: (next: HeaderFooter) => void
    footer: HeaderFooter | null
    onFooter: (next: HeaderFooter) => void
    onPageNumFormat: () => void
    onInsertField: (instruction: string) => void
    onHfEdit: (kind: 'header' | 'footer') => void
    canComment: boolean
    onNewComment: () => void
    isProtected: boolean
    commentsAllowed: boolean
    onTableInserted: () => void
    pickImage: () => Promise<PickImageResult | null>
    onError?: (error: unknown) => void
    documentKey?: unknown
    readOnly?: boolean
    /** the 3D switch (docs/spec/scene3d.md, Feature switch): Insert › 3D model only with it */
    with3d?: boolean
  } = $props()
  const t: TFunc = (key, values) => translate(props.lang, key, values)
  const covers = $derived.by(() => {
    void props.lang
    return COVER_PRESETS.map((preset) => ({
      id: preset.id,
      name: preset.name,
      paras: preset.paras,
    }))
  })
  let revision = $state(0)
  let disposed = false
  const target = $derived.by(() => {
    void revision
    return getActiveSubEditor() ?? props.editor
  })
  const writable = $derived.by(() => {
    void revision
    return (
      props.hasDoc &&
      !props.readOnly &&
      !props.editor.isDestroyed &&
      props.editor.isEditable &&
      !target.isDestroyed &&
      target.isEditable
    )
  })
  const menus: Record<string, HTMLButtonElement | undefined> = {}
  let root: HTMLDivElement
  let grid = $state({ r: 0, c: 0 })
  let modal = $state<'bookmark' | 'crossRef' | 'chart' | 'table' | 'link' | 'equation' | null>(null)
  let returnFocus = $state<HTMLElement | null>(null)
  let menuValid: (() => boolean) | null = null
  let drawing = $state.raw<{ valid: () => boolean; cancel: () => void } | null>(null)
  $effect(() => {
    void revision
    void props.documentKey
    void props.editor
    void writable
    void target
    if (drawing && !drawing.valid()) {
      drawing.cancel()
      drawing = null
    }
  })
  const SYMBOLS = [
    '—',
    '…',
    '·',
    '§',
    '¶',
    '†',
    '©',
    '®',
    '™',
    '°',
    '±',
    '×',
    '÷',
    '≤',
    '≥',
    '≠',
    '≈',
    '∞',
    '√',
    'µ',
    '€',
    '£',
    '¥',
    '¢',
    '←',
    '→',
    '↑',
    '↓',
    '⇐',
    '⇒',
    '★',
    '☆',
    '✓',
    '✗',
    '●',
    '○',
    '■',
    '□',
    '◆',
    '◇',
    '①',
    '②',
    '③',
    '④',
    '⑤',
    '⑥',
    '⑦',
    '⑧',
    '⑨',
    '⑩',
  ]
  const dropOptions: readonly [null | 'drop' | 'margin', StringKey, StringKey][] = [
    [null, 'ribbonNone', 'ribbonDropCapNoneDesc'],
    ['drop', 'ribbonDropCapDropped', 'ribbonDropCapDroppedDesc'],
    ['margin', 'ribbonDropCapMargin', 'ribbonDropCapMarginDesc'],
  ]
  const fields: readonly [string, StringKey][] = [
    ['DATE', 'ribbonFieldDate'],
    ['TIME', 'ribbonFieldTime'],
    ['PAGE', 'ribbonFieldPage'],
    ['NUMPAGES', 'ribbonFieldNumPages'],
    ['FILENAME', 'ribbonFieldFileName'],
  ]
  const pageNumbers: readonly [StringKey, 'header' | 'footer', 'left' | 'center' | 'right'][] = [
    ['ribbonPnTopLeft', 'header', 'left'],
    ['ribbonPnTopCenter', 'header', 'center'],
    ['ribbonPnTopRight', 'header', 'right'],
    ['ribbonPnBottomLeft', 'footer', 'left'],
    ['ribbonPnBottomCenter', 'footer', 'center'],
    ['ribbonPnBottomRight', 'footer', 'right'],
  ]
  $effect(() => {
    const editors = new Set([props.editor, target])
    const refresh = () => {
      revision++
    }
    for (const editor of editors) {
      editor.on('transaction', refresh)
      editor.on('update', refresh)
      editor.on('destroy', refresh)
    }
    return () => {
      for (const editor of editors) {
        editor.off('transaction', refresh)
        editor.off('update', refresh)
        editor.off('destroy', refresh)
      }
    }
  })
  onMount(() => {
    const unsubscribe = subscribeSubEditorState(() => {
      revision++
    })
    return () => {
      disposed = true
      unsubscribe()
      drawing?.cancel()
    }
  })
  function capture(selection = true, document = true, mainOnly = false) {
    const owner = props.editor,
      current = mainOnly ? props.editor : target,
      key = props.documentKey,
      state = current.state,
      ownerDoc = owner.state.doc
    return () =>
      !disposed &&
      props.hasDoc &&
      !props.readOnly &&
      props.editor === owner &&
      props.documentKey === key &&
      !owner.isDestroyed &&
      owner.isEditable &&
      !current.isDestroyed &&
      current.isEditable &&
      (mainOnly || (getActiveSubEditor() ?? owner) === current) &&
      (!document || (current.state.doc === state.doc && owner.state.doc === ownerDoc)) &&
      (!selection || current.state.selection.eq(state.selection))
  }
  function close() {
    props.setDropdown(() => null)
  }
  // Insert › SVG assets (docs/spec/docs-insert-ui.md, SVG pictures): the shared picker
  // loads when its panel first opens, never in Docs' first open
  type AssetPicker = typeof import('@gladoffice/svg/asset-picker').default
  let assetPicker = $state.raw<AssetPicker | null>(null)
  let assetPickerFailed = $state(false)
  let assetBusy = $state<string | null>(null)
  $effect(() => {
    if (props.dropdown !== 'svgAssets' || assetPicker) return
    assetPickerFailed = false
    import('@gladoffice/svg/asset-picker')
      .then((module) => (assetPicker = module.default))
      .catch(() => (assetPickerFailed = true))
  })
  async function pickSvgAsset(asset: SvgAsset) {
    if (assetBusy || !writable || (menuValid && !menuValid())) return
    const valid = capture(true, true, true)
    assetBusy = asset.id
    try {
      await nextPaint()
      const { insertSvgAsset } = await import('./svg-assets')
      // the insert itself changes the document, so the panel closes on its result
      const inserted = valid() && (await insertSvgAsset(props.editor, asset, valid))
      if (inserted || valid()) close()
    } catch (error) {
      if (valid()) props.onError?.(error)
    } finally {
      assetBusy = null
    }
  }
  function toggle(id: string) {
    if (!writable) return
    if (props.dropdown === id) {
      close()
      return
    }
    menuValid = capture()
    props.setDropdown(() => id)
  }
  function command(run: (editor: Editor) => void) {
    if (writable && (!props.dropdown || !menuValid || menuValid())) run(target)
    close()
  }
  function documentCommand(run: (editor: Editor) => void) {
    command(() => run(props.editor))
  }
  function supports(label: StringKey) {
    void revision
    const features: Partial<Record<StringKey, InsertFeature>> = {
      ribbonTable: 'table',
      ribbonEquation: 'equation',
      ribbonLink: 'link',
      ribbonCrossRef: 'crossRef',
      ribbonField: 'field',
      ribbonBookmark: 'bookmark',
      ribbonDropCap: 'dropCap',
    }
    const feature = features[label]
    return !feature || supportsInsert(target, feature)
  }
  function openDialog(kind: typeof modal, opener?: HTMLElement) {
    if (!writable || (props.dropdown && menuValid && !menuValid())) return
    returnFocus = opener ?? menus[props.dropdown ?? ''] ?? (document.activeElement as HTMLElement)
    modal = kind
    close()
  }
  function insertTable(rows: number, cols: number) {
    command((editor) => {
      insertTableAt(editor, rows, cols)
      props.onTableInserted()
    })
  }
  function draw(textbox: boolean, prst = 'rect') {
    documentCommand((editor) => {
      drawing?.cancel()
      const owns = capture(false, false, true)
      let expected = editor.state.doc
      const valid = () => owns() && editor.state.doc === expected
      const cancel = startShapeDrawMode(
        editor,
        prst,
        (options) => {
          if (!valid()) return null
          const pos = textbox
            ? insertTextboxAt(editor, options)
            : insertShapeAt(editor, prst, options)
          expected = editor.state.doc
          return pos
        },
        {
          isCurrent: valid,
          ...(textbox
            ? {
                clickSize: { widthEmu: TEXTBOX_WIDTH_EMU, heightEmu: TEXTBOX_HEIGHT_EMU },
                ghost: { fill: 'rgba(255,255,255,0.6)', border: '#000000' },
                onInserted: (pos: number) => {
                  if (owns()) focusTextboxEditorAt(editor, pos)
                },
              }
            : {}),
        },
      )
      drawing = { valid, cancel }
    })
  }
  function keyboard(event: KeyboardEvent) {
    if (!props.dropdown || event.isComposing) return
    if (closeMenuOnEscape(event, true, close, menus[props.dropdown])) return
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
      return
    const panel = root.querySelector('[data-rb-panel]')
    const buttons = [...(panel?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    if (!buttons.length) return
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const step =
      panel?.classList.contains('table-picker') &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
        ? 10
        : 1
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : event.key === 'ArrowDown' || event.key === 'ArrowRight'
            ? Math.min(index + step, buttons.length - 1)
            : Math.max(index - step, 0)
    event.preventDefault()
    event.stopPropagation()
    buttons[next]?.focus()
  }
  async function openByKeyboard(event: KeyboardEvent, id: string) {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    if (props.dropdown !== id) toggle(id)
    await tick()
    const buttons = root.querySelectorAll<HTMLButtonElement>(
      '[data-rb-panel] button:not(:disabled)',
    )
    ;(event.key === 'ArrowUp' ? buttons[buttons.length - 1] : buttons[0])?.focus()
  }
</script>

{#snippet action(
  label: StringKey,
  kind: string,
  run: (opener: HTMLButtonElement) => void,
  tip: StringKey = label,
  small = false,
)}
  <button
    class={small ? 'rb-small' : 'rb-big'}
    disabled={!writable || !supports(label)}
    aria-label={t(label)}
    data-tip={t(tip)}
    data-command={`insert.${label.replace(/^ribbon/, '')}`}
    onclick={(event) => {
      if (writable && supports(label)) run(event.currentTarget)
    }}
  >
    {#if small}<Icon {kind} size={14} />{:else}<span class="rb-big-icon"><Icon {kind} /></span
      >{/if}<span>{t(label)}</span>
  </button>
{/snippet}
{#snippet opener(
  id: string,
  label: StringKey,
  kind: string,
  tip: StringKey = label,
  active = false,
)}
  <button
    bind:this={menus[id]}
    class="rb-big"
    class:active
    disabled={!writable || !supports(label)}
    aria-label={t(label)}
    data-tip={t(tip)}
    aria-haspopup="true"
    aria-expanded={props.dropdown === id}
    data-opens={`insert.${id}`}
    data-command={`insert.${id}`}
    onclick={() => {
      if (supports(label)) toggle(id)
    }}
    onkeydown={(event) => {
      if (supports(label)) void openByKeyboard(event, id)
    }}
  >
    <span class="rb-big-icon"
      >{#if kind === 'DropCap'}<span style="font-size:20px;line-height:1;font-weight:bold">A̲</span
        >{:else if kind === 'Field'}<span style="font-size:15px;line-height:1.2">{'{ }'}</span
        >{:else}<Icon {kind} />{/if}<Icon kind="Caret" size={10} /></span
    ><span>{t(label)}</span>
  </button>
{/snippet}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={root} style="display:contents" onkeydown={keyboard}>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-split-wrap">
        {@render opener('cover', 'ribbonCoverPage', 'Doc', 'ribbonCoverPageTip')}
        {#if props.dropdown === 'cover'}<div data-rb-panel="" class="cover-gallery">
            {#each covers as preset (preset.id)}<button
                class="cover-card"
                disabled={!writable}
                data-tip={t('ribbonInsertCoverTip', { name: preset.name })}
                onclick={() =>
                  documentCommand((editor) => {
                    insertCoverPage(editor, preset)
                  })}><Cover {preset} /><span class="cover-card-name">{preset.name}</span></button
              >{/each}<button
              class="cover-gallery-remove"
              data-command="insert.remove-cover-page"
              disabled={!writable || !coverPageRange(props.editor.state.doc)}
              onclick={() => documentCommand(removeCoverPage)}>{t('ribbonRemoveCoverPage')}</button
            >
          </div>{/if}
      </div>
      {@render action(
        'ribbonBlankPage',
        'Doc',
        () => documentCommand(insertBlankPageAt),
        'ribbonBlankPageTip',
      )}
      {@render action(
        'ribbonPageBreak',
        'PageBreak',
        () => documentCommand(insertPageBreakAt),
        'ribbonPageBreakTip',
      )}
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupPages')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-split-wrap">
        {@render opener('table', 'ribbonTable', 'Table', 'ribbonTableTip')}
        {#if props.dropdown === 'table'}<div
            data-rb-panel=""
            class="table-picker"
            onmouseleave={() => (grid = { r: 0, c: 0 })}
            role="group"
            aria-label={t('ribbonTable')}
          >
            <div class="table-picker-title">
              {grid.r ? t('ribbonTableSize', grid) : t('ribbonTablePickSize')}
            </div>
            <div class="table-picker-grid">
              {#each Array.from( { length: 80 }, (_, index) => ({ r: Math.floor(index / 10) + 1, c: (index % 10) + 1 }) ) as cell (`${cell.r}-${cell.c}`)}<button
                  class="table-cell"
                  class:hot={cell.r <= grid.r && cell.c <= grid.c}
                  disabled={!writable}
                  aria-label={t('ribbonTableSize', cell)}
                  onmouseenter={() => (grid = cell)}
                  onfocus={() => (grid = cell)}
                  onclick={() => insertTable(cell.r, cell.c)}
                ></button>{/each}
            </div>
            <button
              class="table-picker-custom"
              data-command="insert.table-dialog"
              disabled={!writable}
              onclick={() => openDialog('table')}>{t('ribbonTableInsertDialog')}</button
            >
          </div>{/if}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupTables')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      {@render action(
        'ribbonPicture',
        'Picture',
        () => {
          const valid = capture(true, true, true)
          void insertImageViaDialog(props.editor, valid, props.pickImage).catch((error) => {
            if (valid()) props.onError?.(error)
          })
        },
        'ribbonPictureTip',
      )}
      <div class="rb-split-wrap">
        {@render opener(
          'svgAssets',
          'ribbonSvgAssets',
          'SvgAssets',
          'ribbonSvgAssetsTip',
        )}{#if props.dropdown === 'svgAssets'}<!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            data-rb-panel=""
            class="shape-palette rb-svg-assets"
            onkeydown={(event) => {
              // the search field keeps its own arrows, Home and End
              if (event.target instanceof HTMLInputElement && event.key !== 'Escape')
                event.stopPropagation()
            }}
          >
            {#if assetPicker}
              {@const Picker = assetPicker}
              <Picker
                lang={props.lang}
                labels={{
                  title: t('ribbonSvgAssets'),
                  search: t('ribbonSvgAssetsSearch'),
                  clear: t('ribbonSvgAssetsClearSearch'),
                  empty: t('ribbonSvgAssetsEmpty'),
                  failed: t('ribbonSvgAssetsFailed'),
                  loading: t('ribbonSvgAssetsLoading'),
                  categoriesTitle: t('ribbonSvgAssetsCategories'),
                  all: t('ribbonSvgAssetsAll'),
                  moving: t('ribbonSvgAssetsMoving'),
                  count: (count) => t('ribbonSvgAssetsCount', { count }),
                  style: t('ribbonSvgAssetsStyle'),
                  allStyles: t('ribbonSvgAssetsAllStyles'),
                  styles: {
                    'flat-cut': t('ribbonSvgAssetsStyleFlatCut'),
                    'mono-line': t('ribbonSvgAssetsStyleMonoLine'),
                    'rounded-cartoon': t('ribbonSvgAssetsStyleRoundedCartoon'),
                    'shaded-game': t('ribbonSvgAssetsStyleShadedGame'),
                    humaaans: t('ribbonSvgAssetsStyleHumaaans'),
                    'open-peeps': t('ribbonSvgAssetsStyleOpenPeeps'),
                    'kenney-toon': t('ribbonSvgAssetsStyleKenneyToon'),
                    'kenney-shape': t('ribbonSvgAssetsStyleKenneyShape'),
                    pixel: t('ribbonSvgAssetsStylePixel'),
                  },
                  categories: {
                    people: t('ribbonSvgAssetsCategoryPeople'),
                    animals: t('ribbonSvgAssetsCategoryAnimals'),
                    objects: t('ribbonSvgAssetsCategoryObjects'),
                    vehicles: t('ribbonSvgAssetsCategoryVehicles'),
                    buildings: t('ribbonSvgAssetsCategoryBuildings'),
                    nature: t('ribbonSvgAssetsCategoryNature'),
                    symbols: t('ribbonSvgAssetsCategorySymbols'),
                    tiles: t('ribbonSvgAssetsCategoryTiles'),
                  },
                }}
                busy={assetBusy}
                compact
                onpick={(asset) => void pickSvgAsset(asset)}
              />
            {:else}
              <p class="rb-svg-assets-note" aria-busy={!assetPickerFailed}>
                {t(assetPickerFailed ? 'ribbonSvgAssetsFailed' : 'ribbonSvgAssetsLoading')}
              </p>
            {/if}
          </div>{/if}
      </div>
      {#if props.with3d ?? FEATURE_3D}
        {@render action(
          'ribbon3dModel',
          'Model3d',
          () => {
            // the picker opens in the click; the 3D core loads once a file is picked
            const valid = capture(true, true, true)
            const editor = props.editor
            void pickModelFile()
              .then(async (file) => {
                if (!file || !valid()) return
                const { insertModel3dFile } = await loadModel3dActions()
                await insertModel3dFile(editor, file, valid)
              })
              .catch((error) => {
                if (valid()) props.onError?.(error)
              })
          },
          'ribbon3dModelTip',
        )}
      {/if}
      {@render action(
        'ribbonChart',
        'Chart',
        (opener) => openDialog('chart', opener),
        'ribbonChartTip',
      )}
      <div class="rb-split-wrap">
        {@render opener(
          'shape',
          'ribbonShapes',
          'Shapes',
          'ribbonShapesTip',
        )}{#if props.dropdown === 'shape'}<div
            data-rb-panel=""
            class="shape-palette rb-shape-gallery"
          >
            {#each SHAPE_GALLERY_GROUPS as group (group.groupKey)}<div>
                <div class="rb-drop-title">{t(group.groupKey as StringKey)}</div>
                <div class="rb-shape-grid">
                  {#each group.shapes as shape (shape.prst)}<button
                      class="rb-shape-cell"
                      disabled={!writable}
                      data-tip={t(shape.labelKey as StringKey)}
                      aria-label={t(shape.labelKey as StringKey)}
                      onclick={() => draw(false, shape.prst)}><Shape prst={shape.prst} /></button
                    >{/each}
                </div>
              </div>{/each}
          </div>{/if}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupIllustrations')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-split-wrap">
        {@render opener(
          'textBox',
          'ribbonTextBox',
          'TextBox',
          'ribbonTextBoxTip',
        )}{#if props.dropdown === 'textBox'}<div
            data-rb-panel=""
            class="layout-menu rb-textbox-menu"
          >
            <button
              disabled={!writable}
              data-command="insert.textBox"
              data-value="draw"
              onclick={() => draw(true)}>{t('ribbonTextBoxDraw')}</button
            ><button
              disabled={!writable}
              data-command="insert.text-box-simple"
              onclick={() =>
                documentCommand((editor) => {
                  const owns = capture(false, false, true)
                  const pos = insertTextboxAt(editor)
                  const doc = editor.state.doc
                  if (pos !== null)
                    requestAnimationFrame(() => {
                      if (owns() && editor.state.doc === doc) focusTextboxEditorAt(editor, pos)
                    })
                })}>{t('ribbonTextBoxSimple')}</button
            >
          </div>{/if}
      </div>
      <div class="rb-split-wrap">
        {@render opener(
          'wordArt',
          'ribbonWordArt',
          'WordArt',
          'ribbonWordArtTip',
        )}{#if props.dropdown === 'wordArt'}<div data-rb-panel="" class="wordart-palette">
            {#each WORDART_PRESETS as preset (preset.id)}<button
                class="wordart-cell"
                disabled={!writable}
                data-tip={t(preset.nameKey as StringKey)}
                aria-label={t(preset.nameKey as StringKey)}
                style:color={preset.fill}
                style:-webkit-text-stroke={preset.outline
                  ? `${wordArtStrokePx(preset.outline.widthEmu)}px ${preset.outline.color}`
                  : undefined}
                style:font-weight={preset.bold ? 800 : 400}
                style:font-style={preset.italic ? 'italic' : undefined}
                onclick={() => documentCommand((editor) => insertWordArtAt(editor, preset))}
                >{t('ribbonWordArtPreviewChar')}</button
              >{/each}
          </div>{/if}
      </div>
      <div class="rb-split-wrap">
        {@render opener(
          'dropCap',
          'ribbonDropCap',
          'DropCap',
        )}{#if props.dropdown === 'dropCap'}<div data-rb-panel="" class="dropcap-menu">
            {#each dropOptions as [value, label, description] (value)}<button
                class="dropcap-option"
                data-command="insert.dropCap"
                data-value={value ?? 'none'}
                aria-label={t(label)}
                disabled={!writable}
                data-tip={t(description)}
                onclick={() =>
                  command((editor) => {
                    editor.view.dispatch(closeHistory(editor.state.tr))
                    runUiOps(
                      editor,
                      [
                        {
                          op: 'setParagraphAttrs',
                          target: { scope: 'selection' },
                          attrs: {
                            dropCap: value ? JSON.stringify({ type: value, lines: 3 }) : null,
                          },
                        },
                      ],
                      { focus: true },
                    )
                  })}
                ><span class="dropcap-preview" aria-hidden="true">{value ? 'A' : '—'}</span><span
                  >{t(label)}</span
                ></button
              >{/each}
          </div>{/if}
      </div>
      <div class="rb-split-wrap">
        {@render opener(
          'field',
          'ribbonField',
          'Field',
          'ribbonFieldTip',
        )}{#if props.dropdown === 'field'}<div data-rb-panel="" class="layout-menu">
            {#each fields as [instruction, label] (instruction)}<button
                disabled={!writable}
                data-command="insert.field"
                data-value={instruction}
                onclick={() => command(() => props.onInsertField(instruction))}>{t(label)}</button
              >{/each}
          </div>{/if}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupText')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-col">
        {@render action(
          'ribbonLink',
          'Link',
          (opener) => openDialog('link', opener),
          'ribbonLinkTip',
          true,
        )}
        {@render action(
          'ribbonBookmark',
          'Book',
          (opener) => openDialog('bookmark', opener),
          'ribbonBookmarkTip',
          true,
        )}
        {@render action(
          'ribbonCrossRef',
          'Refresh',
          (opener) => openDialog('crossRef', opener),
          'ribbonCrossRefTip',
          true,
        )}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupLinks')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <button
        class="rb-big"
        disabled={!props.canComment ||
          props.readOnly ||
          props.editor.isDestroyed ||
          (props.isProtected && !props.commentsAllowed)}
        data-tip={t(props.canComment ? 'ribbonNewCommentTip' : 'ribbonNewCommentSelectTip')}
        data-command="insert.comment"
        aria-label={t('ribbonComment')}
        onclick={() => {
          if (
            props.canComment &&
            !props.readOnly &&
            !props.editor.isDestroyed &&
            (!props.isProtected || props.commentsAllowed)
          )
            props.onNewComment()
        }}
        ><span class="rb-big-icon"><Icon kind="Comment" /></span><span>{t('ribbonComment')}</span
        ></button
      >
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupComments')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      {#each ['header', 'footer'] as kind (kind)}<div class="rb-split-wrap">
          {@render opener(
            kind,
            kind === 'header' ? 'ribbonHeader' : 'ribbonFooter',
            kind === 'header' ? 'Header' : 'Footer',
            kind === 'header' ? 'ribbonHeaderTip' : 'ribbonFooterTip',
            !!(kind === 'header' ? props.header : props.footer)?.text,
          )}{#if props.dropdown === kind}<div data-rb-panel="" class="layout-menu">
              <button
                disabled={!writable}
                data-command="insert.header-footer-edit"
                data-value={kind}
                onclick={() => command(() => props.onHfEdit(kind as 'header' | 'footer'))}
                >{t(kind === 'header' ? 'ribbonHfEditHeader' : 'ribbonHfEditFooter')}</button
              ><button
                disabled={!writable}
                data-command="insert.header-footer-remove"
                data-value={kind}
                onclick={() =>
                  command(() =>
                    (kind === 'header' ? props.onHeader : props.onFooter)({ text: '' }),
                  )}
                >{t(kind === 'header' ? 'ribbonHfRemoveHeader' : 'ribbonHfRemoveFooter')}</button
              >
            </div>{/if}
        </div>{/each}
      <div class="rb-split-wrap">
        {@render opener(
          'pagenum',
          'ribbonPageNumber',
          'PageNumber',
          'ribbonPageNumber',
          hfHasPageField(props.header) || hfHasPageField(props.footer),
        )}{#if props.dropdown === 'pagenum'}<div data-rb-panel="" class="layout-menu">
            {#each pageNumbers as [label, kind, align] (label)}<button
                disabled={!writable}
                data-command="insert.pagenum"
                data-value={label}
                onclick={() =>
                  command(() =>
                    (kind === 'header' ? props.onHeader : props.onFooter)({
                      text: '#',
                      pageNumber: true,
                      paras: [{ align, runs: [{ text: '#' }] }],
                    }),
                  )}>{t(label)}</button
              >{/each}<button
              disabled={!writable}
              data-opens="dialog.page-number-format"
              data-command="insert.page-number-format"
              onclick={() => command(() => props.onPageNumFormat())}>{t('ribbonPnFormat')}</button
            ><button
              disabled={!writable}
              data-command="insert.page-number-remove"
              onclick={() =>
                command(() => {
                  if (hfHasPageField(props.footer))
                    props.onFooter(hfWithoutPageMarks(props.footer!))
                  if (hfHasPageField(props.header))
                    props.onHeader(hfWithoutPageMarks(props.header!))
                })}>{t('ribbonPnRemove')}</button
            >
          </div>{/if}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupHeaderFooter')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-split-wrap">
        {@render opener(
          'symbol',
          'ribbonSymbol',
          'Symbol',
          'ribbonSymbolTip',
        )}{#if props.dropdown === 'symbol'}<div data-rb-panel="" class="symbol-palette">
            {#each SYMBOLS as symbol (symbol)}<button
                class="symbol-cell"
                disabled={!writable}
                onclick={() =>
                  command((editor) => {
                    editor.chain().focus().insertContent(symbol).run()
                  })}>{symbol}</button
              >{/each}
          </div>{/if}
      </div>
      <div class="rb-split-wrap">
        {@render opener(
          'equation',
          'ribbonEquation',
          'Equation',
          'ribbonEquationTip',
        )}{#if props.dropdown === 'equation'}<EquationGallery
            editor={props.editor}
            lang={props.lang}
            canEdit={writable}
            documentKey={props.documentKey}
            isCurrent={() => !menuValid || menuValid()}
            onPick={close}
            onCustom={() => openDialog('equation')}
          />{/if}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupSymbols')}</div>
  </div>
  {#if modal === 'equation'}<Equation
      editor={props.editor}
      lang={props.lang}
      canEdit={props.hasDoc && !props.readOnly}
      documentKey={props.documentKey}
      {returnFocus}
      onClose={() => (modal = null)}
    />
  {:else if modal}<InsertDialog
      kind={modal}
      editor={props.editor}
      lang={props.lang}
      canEdit={props.hasDoc && !props.readOnly}
      documentKey={props.documentKey}
      {returnFocus}
      onClose={() => (modal = null)}
      onInserted={props.onTableInserted}
    />{/if}
</div>
