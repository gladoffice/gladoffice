<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { pageHeight } from '../../utils/pages'
  import { createTable } from '../../utils/table'
  import { createChart, CHART_TYPES } from '../../chart/data'
  import { CHART_TYPE_UI } from '../../chart/types-ui'
  import type { ChartType, FormControlElement, MediaElement } from '../../types'
  import { mediaAccept } from '../../media/media'
  import { importMedia } from '../import-media'
  import type { LineElement } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { createFormControl, createLine, createShape, createText } from '../../utils/factory'
  import { designScale, insertElements, shapeSize, textBoxWidth } from '../actions'
  import { freeFieldName, freeInputName, inputValues, newCalc } from '../../calc/model'
  import { loadCalc } from '../../calc/load'
  import { armsShapes } from '../canvas/drawShape'
  import { resolveKind } from '../../export/html/kind'
  import { isVideo } from '../../video/model'
  import { ui } from '../uiState.svelte'
  import { toast } from '../overlays.svelte'
  import { offerRecording } from '../offer-recording'
  import IconsSection from './IconsSection.svelte'
  import GeneratePictureButton from '../toolbar/GeneratePictureButton.svelte'
  import { GHOST_BTN } from '../toolbar/shared'
  import ShapeGrid from '../pickers/ShapeGrid.svelte'
  import InsertTableDialog from './InsertTableDialog.svelte'
  import { dragPayload } from './dragData'
  import {
    AppWindow,
    AudioLines,
    Braces,
    Film,
    Images,
    ListMusic,
    MonitorUp,
    Map as MapIcon,
    Orbit,
    Music,
    Shapes,
    Table,
  } from 'lucide'
  import EmbedDialog from './EmbedDialog.svelte'
  import { FEATURE_SVG } from '@gladoffice/platform/features'
  import { offersModel3d } from '../../model3d/host'
  import { getEditorConfig } from '../config'
  import { createEmbed, embedSize, type ParsedEmbed } from '../../embed/embed'
  import { canRecordScreen, startScreenRecording } from '../../media/screenRecording'
  import { insertSummaryZoom } from '../dialogs/zoom'
  import { GRAPH_LAYOUTS, isGraphLayout, OFFICE_LAYOUTS } from '@gladoffice/diagram-core'
  import { graphLook } from '../../smartart/graph'
  import { smartArt, type SmartArtLayout } from '../../smartart/smartart'
  import DiagramLayoutGallery from '@gladoffice/ui/svelte/DiagramLayoutGallery.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'

  /** the host's libraries, opened to insert here (docs/spec/libraries.md, 5); none without it */
  const { openLibrary, saveExport, onBusy } = getEditorConfig()

  /** Shape + line library. Click to insert, drag onto the canvas to place. */
  interface LinePreset {
    id: string
    name: string
    partial: Partial<LineElement>
  }

  const LINE_PRESETS: LinePreset[] = [
    { id: 'plain', name: 'Line', partial: {} },
    { id: 'arrow', name: 'Arrow', partial: { endCap: 'arrow' } },
    {
      id: 'arrow-both',
      name: 'Double-ended arrow',
      partial: { startCap: 'arrow', endCap: 'arrow' },
    },
    { id: 'dotted', name: 'Dotted line', partial: { strokeStyle: 'dotted' } },
    {
      id: 'elbow',
      name: 'Elbow connector',
      partial: { connector: { kind: 'elbow' }, endCap: 'arrow' },
    },
    {
      id: 'curved',
      name: 'Curved connector',
      partial: { connector: { kind: 'curved' }, endCap: 'arrow' },
    },
  ]

  const addLine = (preset: LinePreset) => {
    const k = designScale()
    const width = Math.round(Math.min(400 * k, editor.doc.width * 0.6))
    // a connector's box spans both ends: it runs corner to corner
    const height = preset.partial.connector ? Math.round(width / 2) : undefined
    insertElements([
      createLine({
        ...preset.partial,
        width,
        ...(height ? { height } : {}),
        strokeWidth: Math.max(2, Math.round(3 * k)),
      }),
    ])
  }

  const addTable = (rows = 3, cols = 3) => {
    const { doc } = editor
    const k = designScale()
    const width = Math.round(Math.min(240 * k * cols, doc.width * 0.8))
    const height = Math.round(Math.min(64 * k * rows, doc.height * 0.8))
    insertElements([createTable({ rows, cols, width, height, fontSize: Math.round(24 * k) })])
  }

  const addLightField = async () => {
    const { createLightField } = await import('../../lightfield/insert')
    insertElements([
      createLightField({ width: editor.doc.width, height: pageHeight(editor.doc, editor.page) }),
    ])
  }

  // Insert › Code: a trusted starter, half the page, centred (docs/spec/code-layer.md, 6)
  const addCode = async () => {
    const { insertCode } = await import('../../code/insert')
    await insertCode(editor.doc.width, pageHeight(editor.doc, editor.page))
  }

  // Insert › Map: the map code and its data load now (docs/spec/map-element.md, 4)
  const addMap = async () => {
    try {
      const [{ loadGeo, fetchGeo }, { newMap }] = await Promise.all([
        import('../../agent/map-context'),
        import('../../map/build'),
      ])
      const page = { width: editor.doc.width, height: pageHeight(editor.doc, editor.page) }
      insertElements([newMap(editor.doc, await loadGeo(fetchGeo), { region: 'world' }, page)])
    } catch {
      toast(t('The map data could not be loaded'))
    }
  }

  const addChart = (type: ChartType) => {
    const { doc } = editor
    const width = Math.round(Math.min(960 * designScale(), doc.width * 0.7))
    insertElements([createChart({ type, width, height: Math.round((width * 9) / 16) })])
  }

  let mediaInput = $state<HTMLInputElement>()
  const MEDIA_KINDS = [
    ['video', Film, 'Insert video'],
    ['audio', Music, 'Insert audio'],
  ] as const
  const video = $derived(isVideo(editor.doc))
  let mediaKind = $state<MediaElement['kind']>('video')
  const pickMedia = (kind: MediaElement['kind']) => {
    mediaKind = kind
    // the input's accept list follows the kind; open it once that has rendered
    queueMicrotask(() => mediaInput?.click())
  }
  /** Insert › Screen Recording: what the user shares, inserted as a video once stopped */
  const recordScreen = async () => {
    const recording = await startScreenRecording().catch(() => null)
    if (!recording) return
    ui.recording = recording
    const ended = onBusy?.(t('Recording'))
    try {
      const file = await recording.done
      // the editor closed meanwhile (ui.reset): the recording is dropped
      if (ui.recording !== recording) return
      ui.recording = null
      // one the design cannot take (too large, as a rule) is offered as a file
      if (file && !(await addMedia(file))) await offerRecording(saveExport, file, file.name)
    } finally {
      ended?.()
    }
  }
  const addMedia = async (file: File) => {
    const el = await importMedia(file, editor.doc.width)
    if (el) insertElements([el])
    return !!el
  }

  /** Insert › Embed: the checked code as an embed element (docs/spec/editors.md, Embeds) */
  let embedDialog = $state(false)
  const addEmbed = (parsed: ParsedEmbed) => {
    const size = embedSize(parsed, editor.doc.width, designScale())
    insertElements([createEmbed(parsed, size)])
  }

  /** the grid picker, as PowerPoint's: hover to size the table, click to insert it */
  const GRID = { rows: 6, cols: 8 }
  let hovered = $state<{ rows: number; cols: number } | null>(null)
  let tableDialog = $state(false)

  const addShape = (shapeId: string) => {
    // a presentation arms the shape: it is drawn on the slide next (PowerPoint)
    if (armsShapes(resolveKind(editor.doc) === 'deck')) {
      ui.drawShape = ui.drawShape === shapeId ? null : shapeId
      return
    }
    const size = shapeSize()
    insertElements([createShape({ shapeId, width: size, height: size })])
  }

  /** Insert › SmartArt: the layout as a group of shapes and text, centred */
  const addSmartArt = (layout: SmartArtLayout) => {
    const { width, height } = editor.doc
    // a mind map or a flowchart reads better with more of the page
    const [w, h] = isGraphLayout(layout) ? [0.7, 0.7] : [0.6, 0.55]
    const look = graphLook(editor.doc, editor.pageIndex)
    insertElements([smartArt(layout, width * w, height * h, t('Text'), undefined, look)])
  }

  const FORM_LABELS = [
    ['text', 'Text input'],
    ['email', 'Email'],
    ['number', 'Number input'],
    ['textarea', 'Textarea'],
    ['checkbox', 'Checkbox'],
    ['radio', 'Radio'],
    ['select', 'Select'],
    ['button', 'Button'],
  ] as const
  const addForm = (control: FormControlElement['control'], label: string) => {
    // a number input is named input1, input2, … and starts at 0 (presentation.md, Interactive slides)
    const named =
      control === 'number'
        ? { fieldName: freeInputName(editor.doc), value: '0' }
        : { fieldName: freeFieldName(editor.page, control, t(label)) }
    // a deck's input is read across the room: 24 px, its box sized to fit
    const big = control === 'number' && resolveKind(editor.doc) === 'deck'
    const el = createFormControl(control, {
      label: t(label),
      ...named,
      ...(big ? { fontSize: 24, width: 320, height: 114 } : {}),
    })
    el.width = Math.min(el.width, editor.doc.width * 0.8)
    insertElements([el])
  }

  /** a calculated result: a text box over the first input, its value already written */
  const addResult = async () => {
    const { calcText } = await loadCalc()
    const { doc } = editor
    const calc = newCalc(doc)
    const deck = resolveKind(doc) === 'deck'
    const fontSize = deck ? Math.round(48 * designScale()) : 24
    insertElements([
      createText({
        text: calcText(calc, inputValues(doc)),
        calc,
        fontSize,
        fontWeight: 700,
        width: deck ? textBoxWidth(480) : Math.min(280, Math.round(doc.width * 0.8)),
        height: Math.round(fontSize * 1.25),
      }),
    ])
  }
</script>

{#snippet diagrams(layouts: readonly SmartArtLayout[])}
  <div class="smartart-gallery">
    <DiagramLayoutGallery
      {layouts}
      label={(english) => t(english)}
      commandPrefix="panel.elements.smartart"
      onpick={addSmartArt}
    />
  </div>
{/snippet}

{#snippet sectionLabel(text: string)}
  <div class="section-label">
    {text}
  </div>
{/snippet}

<div class="elements">
  {#if openLibrary}
    {@render sectionLabel(t('Libraries'))}
    <div class="pairs" data-insert-libraries>
      <button
        type="button"
        data-command="panel.elements.Image library"
        onclick={() => openLibrary('pictures', { insert: true })}
        class="insert-embed"
      >
        <Icon icon={Images} size={16} />
        {t('Image library')}
      </button>
      {#if FEATURE_SVG}
        <button
          type="button"
          data-command="panel.elements.SVG vector asset library"
          onclick={() => openLibrary('svg-assets', { insert: true })}
          class="insert-embed"
        >
          <Icon icon={Shapes} size={16} />
          {t('SVG asset library')}
        </button>
      {/if}
    </div>
  {/if}
  <div class="inset generate-picture">
    <GeneratePictureButton command="panel.elements.Generate a picture" look={GHOST_BTN} />
  </div>
  <IconsSection />
  {#if resolveKind(editor.doc) === 'site' || resolveKind(editor.doc) === 'app'}
    {@render sectionLabel(t('Form controls'))}
    <div class="pairs">
      {#each FORM_LABELS as [control, label] (control)}
        <button
          type="button"
          class="zoom-btn"
          data-insert-form={control}
          data-command="panel.elements.form.{control}"
          onclick={() => addForm(control, label)}>{t(label)}</button
        >
      {/each}
      <button
        type="button"
        class="zoom-btn"
        data-insert-interactive="result"
        data-command="panel.elements.Calculated result"
        onclick={() => void addResult()}>{t('Calculated result')}</button
      >
    </div>
  {:else if resolveKind(editor.doc) === 'deck'}
    <!-- a number input and a result the show recalculates (presentation.md, Interactive slides) -->
    {@render sectionLabel(t('Interactive'))}
    <div class="pairs" data-insert-interactive-group>
      <button
        type="button"
        class="zoom-btn"
        data-insert-interactive="number"
        data-command="panel.elements.Number input"
        onclick={() => addForm('number', 'Number input')}>{t('Number input')}</button
      >
      <button
        type="button"
        class="zoom-btn"
        data-insert-interactive="result"
        data-command="panel.elements.Calculated result"
        onclick={() => void addResult()}>{t('Calculated result')}</button
      >
    </div>
  {/if}
  {@render sectionLabel(t('Video and audio'))}
  <div class="pairs">
    <!-- a video adds sound on its timeline's lanes only (docs/spec/video.md, 3, One place for sound) -->
    {#each video ? ([['video', Film, 'Insert video']] as const) : MEDIA_KINDS as [kind, icon, label] (kind)}
      <button
        type="button"
        data-insert-media={kind}
        data-command="panel.elements.media.{kind}"
        onclick={() => pickMedia(kind)}
        class="insert-media"
      >
        <Icon {icon} size={16} />
        {t(label)}
      </button>
    {/each}
    <button
      type="button"
      data-insert-embed
      data-command="panel.elements.Embed"
      onclick={() => (embedDialog = true)}
      class="insert-embed"
    >
      <Icon icon={AppWindow} size={16} />
      {t('Embed')}
    </button>
    {#if !video}
      <button
        type="button"
        data-background-music
        data-command="panel.elements.Add background music"
        onclick={() => (ui.dialog = 'background-music')}
        class="insert-embed"
      >
        <Icon icon={ListMusic} size={16} />
        {t('Add background music')}
      </button>
      {#if openLibrary}
        <button
          type="button"
          data-command="panel.elements.Sound effects library"
          onclick={() => openLibrary('sounds', { insert: true })}
          class="insert-embed"
        >
          <Icon icon={AudioLines} size={16} />
          {t('Sound library')}
        </button>
      {/if}
    {/if}
    <EmbedDialog open={embedDialog} onClose={() => (embedDialog = false)} onInsert={addEmbed} />
    {#if canRecordScreen()}
      <button
        type="button"
        data-screen-recording
        data-command="panel.elements.Screen recording"
        disabled={!!ui.recording}
        onclick={() => (video ? (ui.dialog = 'record-screen') : void recordScreen())}
        class="insert-embed"
      >
        <Icon icon={MonitorUp} size={16} />
        {t('Screen recording')}
      </button>
    {/if}
    <input
      bind:this={mediaInput}
      type="file"
      accept={mediaAccept(mediaKind)}
      class="media-input"
      data-media-input
      onchange={(e) => {
        const file = e.currentTarget.files?.[0]
        if (file) void addMedia(file)
        e.currentTarget.value = ''
      }}
    />
  </div>
  {@render sectionLabel(t('Light field'))}
  <div class="pairs">
    <button
      type="button"
      class="insert-embed"
      data-insert-lightfield
      data-command="panel.elements.Insert light field"
      onclick={addLightField}
    >
      <Icon icon={Orbit} size={16} />
      {t('Insert light field')}
    </button>
  </div>
  {@render sectionLabel(t('Code'))}
  <div class="pairs">
    <button
      type="button"
      class="insert-embed"
      data-insert-code
      data-command="panel.elements.Insert code"
      onclick={addCode}
    >
      <Icon icon={Braces} size={16} />
      {t('Insert code')}
    </button>
  </div>
  {@render sectionLabel(t('Map'))}
  <div class="pairs">
    <button
      type="button"
      class="insert-embed"
      data-insert-map
      data-command="panel.elements.Insert map"
      onclick={addMap}
    >
      <Icon icon={MapIcon} size={16} />
      {t('Insert map')}
    </button>
  </div>
  {#if offersModel3d(editor.doc)}
    <!-- Insert › 3D model: Slides and Website & App, Design with the 3D switch on
      (docs/spec/fly-through.md, 3.2) -->
    {#await import('../../model3d/InsertModel3d.svelte') then insert}
      {@render sectionLabel(t('3D models'))}
      <insert.default />
    {/await}
  {/if}
  {@render sectionLabel(t('Diagram'))}
  {@render diagrams(GRAPH_LAYOUTS)}
  {@render sectionLabel(t('SmartArt'))}
  {@render diagrams(OFFICE_LAYOUTS)}
  {@render sectionLabel(t('Symbols'))}
  <div class="inset">
    <button
      type="button"
      data-insert-equation
      data-command="panel.elements.Equation"
      class="zoom-btn insert-equation"
      onclick={() => {
        editor.clearSelection()
        ui.dialog = 'equation'
      }}>{t('Equation')}</button
    >
  </div>
  {#if resolveKind(editor.doc) === 'deck'}
    <!-- Insert › Zoom: pictures of slides or sections the show zooms into -->
    {@render sectionLabel(t('Zoom'))}
    <div class="insert-zoom" data-insert-zoom>
      <button
        type="button"
        class="zoom-btn"
        data-command="panel.elements.Slide Zoom"
        onclick={() => (ui.dialog = 'zoom-slide')}>{t('Slide Zoom')}</button
      >
      <button
        type="button"
        class="zoom-btn"
        disabled={!editor.doc.sections?.length}
        data-command="panel.elements.Section Zoom"
        onclick={() => (ui.dialog = 'zoom-section')}>{t('Section Zoom')}</button
      >
      <button
        type="button"
        class="zoom-btn"
        disabled={!editor.doc.sections?.length}
        data-command="panel.elements.Summary Zoom"
        onclick={() => void insertSummaryZoom()}>{t('Summary Zoom')}</button
      >
    </div>
  {/if}
  {@render sectionLabel(t('Chart'))}
  <div class="tiles">
    {#each CHART_TYPES as type (type)}
      <button
        type="button"
        data-insert-chart={type}
        data-command="panel.elements.chart.{type}"
        title={t(CHART_TYPE_UI[type].name)}
        aria-label={t(CHART_TYPE_UI[type].name)}
        onclick={() => addChart(type)}
        class="chart"
      >
        <Icon icon={CHART_TYPE_UI[type].icon} size={22} />
      </button>
    {/each}
  </div>
  {@render sectionLabel(t('Table'))}
  <div class="inset">
    <button
      type="button"
      data-insert-table
      data-command="panel.elements.Insert table"
      onclick={() => addTable()}
      class="insert-table"
    >
      <Icon icon={Table} size={16} />
      {t('Insert table')}
    </button>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="table-grid"
      style:grid-template-columns="repeat({GRID.cols}, 1fr)"
      data-table-grid
      onpointerleave={() => (hovered = null)}
    >
      {#each Array.from({ length: GRID.rows * GRID.cols }, (_, i) => i) as i (i)}
        {@const row = Math.floor(i / GRID.cols) + 1}
        {@const col = (i % GRID.cols) + 1}
        <button
          type="button"
          data-grid-cell="{row}x{col}"
          aria-label="{t('Insert table')}: {row} × {col}"
          onpointerenter={() => (hovered = { rows: row, cols: col })}
          onfocus={() => (hovered = { rows: row, cols: col })}
          onclick={() => addTable(row, col)}
          class="cell"
          class:on={hovered && row <= hovered.rows && col <= hovered.cols}
        ></button>
      {/each}
    </div>
    <div class="table-size">
      {hovered ? `${hovered.rows} × ${hovered.cols}` : ''}
    </div>
    <button
      type="button"
      data-open-table-dialog
      class="open-table-dialog"
      data-command="panel.elements.More rows and columns…"
      onclick={() => (tableDialog = true)}>{t('More rows and columns…')}</button
    >
    <InsertTableDialog
      open={tableDialog}
      onClose={() => (tableDialog = false)}
      onInsert={(rows, cols) => addTable(rows, cols)}
    />
  </div>
  {@render sectionLabel(t('Lines'))}
  <div class="tiles">
    {#each LINE_PRESETS as preset (preset.id)}
      {@const { startCap, endCap, strokeStyle, connector } = preset.partial}
      <button
        type="button"
        data-line-preset={preset.id}
        title={t(preset.name)}
        draggable="true"
        ondragstart={dragPayload({ kind: 'line', props: preset.partial })}
        onclick={() => addLine(preset)}
        class="line"
      >
        <svg viewBox="0 0 32 32" class="line-art" preserveAspectRatio="xMidYMid meet">
          {#if connector}
            <path
              d={connector.kind === 'elbow' ? 'M4,8 H16 V24 H26' : 'M4,8 C16,8 16,24 26,24'}
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <path
              d="M22,20 L27,24 L22,28"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          {:else}
            <line
              x1={startCap === 'arrow' ? 8 : 4}
              y1="16"
              x2={endCap === 'arrow' ? 24 : 28}
              y2="16"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-dasharray={strokeStyle === 'dotted' ? '0.1 5' : undefined}
            />
            {#if startCap === 'arrow'}
              <path
                d="M9,11 L4,16 L9,21"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            {/if}
            {#if endCap === 'arrow'}
              <path
                d="M23,11 L28,16 L23,21"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            {/if}
          {/if}
        </svg>
      </button>
    {/each}
  </div>

  <ShapeGrid onPick={addShape} draggable commands current={ui.drawShape ?? undefined} />
</div>

<style>
  .section-label {
    padding-inline: 0.75rem;
    padding-top: 0.75rem;
    padding-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .elements {
    padding-bottom: 1rem;
  }

  .smartart-gallery {
    padding-inline: 0.75rem;
  }

  .pairs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    padding-inline: 0.75rem;
  }

  .insert-media {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .insert-media:hover {
      border-color: var(--color-brand-300);
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }

  .insert-embed {
    grid-column: span 2 / span 2;
    display: flex;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .insert-embed:hover {
      border-color: var(--color-brand-300);
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }

  .media-input {
    display: none;
  }

  .inset {
    padding-inline: 0.75rem;
  }

  .generate-picture :global(.ghost-btn) {
    width: 100%;
    justify-content: center;
  }

  .insert-equation {
    width: 100%;
  }

  .insert-zoom {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    padding-inline: 0.75rem;
  }

  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(56px, 1fr));
    gap: 0.25rem;
    padding-inline: 0.75rem;
  }

  .chart {
    display: flex;
    aspect-ratio: 1 / 1;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-500);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .chart:hover {
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }

  .insert-table {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .insert-table:hover {
      border-color: var(--color-brand-300);
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }

  .table-grid {
    margin-top: 0.5rem;
    display: grid;
    gap: 0.125rem;
  }

  .cell {
    aspect-ratio: 1 / 1;
    border-radius: 3px;
    border-style: solid;
    border-width: 1px;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    border-color: var(--color-ink-200);
  }

  .cell.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-100);
  }

  .table-size {
    margin-top: 0.25rem;
    height: 1rem;
    text-align: center;
    font-size: 11px;
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .open-table-dialog {
    width: 100%;
    border-radius: 0.25rem;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .open-table-dialog:hover {
      background-color: var(--color-brand-50);
    }
  }

  .line {
    aspect-ratio: 1 / 1;
    border-radius: 0.5rem;
    padding: 0.375rem;
    color: var(--color-ink-400);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .line:hover {
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }

  .line-art {
    height: 100%;
    width: 100%;
  }

  .zoom-btn {
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.25rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .zoom-btn:hover {
      border-color: var(--color-brand-300);
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }
</style>
