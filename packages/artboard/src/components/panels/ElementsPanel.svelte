<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { createTable } from '../../utils/table'
  import { createChart, CHART_TYPES } from '../../chart/data'
  import { CHART_TYPE_UI } from '../../chart/types-ui'
  import type { ChartType, FormControlElement, MediaElement } from '../../types'
  import { mediaAccept } from '../../media/media'
  import { mediaFromFile } from '../../media/import'
  import { toast } from '../overlays.svelte'
  import type { LineElement } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { createFormControl, createLine, createShape } from '../../utils/factory'
  import { designScale, insertElements, shapeSize } from '../actions'
  import { armsShapes } from '../canvas/drawShape'
  import { resolveKind } from '../../export/html/kind'
  import { isVideo } from '../../video/model'
  import { ui } from '../uiState.svelte'
  import IconsSection from './IconsSection.svelte'
  import ShapeGrid from '../pickers/ShapeGrid.svelte'
  import InsertTableDialog from './InsertTableDialog.svelte'
  import { dragPayload } from './dragData'
  import { AppWindow, Film, ListMusic, MonitorUp, Music, Table } from 'lucide'
  import EmbedDialog from './EmbedDialog.svelte'
  import { FEATURE_3D } from '@gladoffice/platform/features'
  import { createEmbed, embedSize, type ParsedEmbed } from '../../embed/embed'
  import { canRecordScreen, startScreenRecording } from '../../media/screenRecording'
  import { insertSummaryZoom } from '../dialogs/zoom'
  import { SMARTART_LAYOUTS, smartArt, type SmartArtLayout } from '../../smartart/smartart'
  import Icon from '../ui/Icon.svelte'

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
    const file = await recording.done
    // the editor closed meanwhile (ui.reset): the recording is dropped
    if (ui.recording !== recording) return
    ui.recording = null
    if (file) await addMedia(file)
  }
  const addMedia = async (file: File) => {
    const el = await mediaFromFile(file, editor.doc.width).catch(() => null)
    if (el) insertElements([el])
    else toast(t('Could not import {name}', { name: file.name }))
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
    insertElements([smartArt(layout, width * 0.6, height * 0.55, t('Text'))])
  }
  const ZOOM_BTN =
    'rounded-lg border border-ink-200 px-1 py-2 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600'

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
    const el = createFormControl(control, { label: t(label) })
    el.width = Math.min(el.width, editor.doc.width * 0.8)
    insertElements([el])
  }
</script>

{#snippet sectionLabel(text: string)}
  <div class="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
    {text}
  </div>
{/snippet}

<div class="pb-4">
  <IconsSection />
  {#if resolveKind(editor.doc) === 'site' || resolveKind(editor.doc) === 'app'}
    {@render sectionLabel(t('Form controls'))}
    <div class="grid grid-cols-2 gap-2 px-3">
      {#each FORM_LABELS as [control, label] (control)}
        <button
          type="button"
          class={ZOOM_BTN}
          data-insert-form={control}
          onclick={() => addForm(control, label)}>{t(label)}</button
        >
      {/each}
    </div>
  {/if}
  {@render sectionLabel(t('Video and audio'))}
  <div class="grid grid-cols-2 gap-2 px-3">
    <!-- a video adds sound on its timeline's lanes only (docs/spec/video.md, 3, One place for sound) -->
    {#each video ? ([['video', Film, 'Insert video']] as const) : MEDIA_KINDS as [kind, icon, label] (kind)}
      <button
        type="button"
        data-insert-media={kind}
        onclick={() => pickMedia(kind)}
        class="flex items-center justify-center gap-2 rounded-lg border border-ink-200 py-2 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600"
      >
        <Icon {icon} size={16} />
        {t(label)}
      </button>
    {/each}
    <button
      type="button"
      data-insert-embed
      onclick={() => (embedDialog = true)}
      class="col-span-2 flex items-center justify-center gap-2 rounded-lg border border-ink-200 py-2 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600"
    >
      <Icon icon={AppWindow} size={16} />
      {t('Embed')}
    </button>
    {#if !video}
      <button
        type="button"
        data-background-music
        onclick={() => (ui.dialog = 'background-music')}
        class="col-span-2 flex items-center justify-center gap-2 rounded-lg border border-ink-200 py-2 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600"
      >
        <Icon icon={ListMusic} size={16} />
        {t('Add background music')}
      </button>
    {/if}
    <EmbedDialog open={embedDialog} onClose={() => (embedDialog = false)} onInsert={addEmbed} />
    {#if canRecordScreen()}
      <button
        type="button"
        data-screen-recording
        disabled={!!ui.recording}
        onclick={() => void recordScreen()}
        class="col-span-2 flex items-center justify-center gap-2 rounded-lg border border-ink-200 py-2 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600"
      >
        <Icon icon={MonitorUp} size={16} />
        {t('Screen recording')}
      </button>
    {/if}
    <input
      bind:this={mediaInput}
      type="file"
      accept={mediaAccept(mediaKind)}
      class="hidden"
      data-media-input
      onchange={(e) => {
        const file = e.currentTarget.files?.[0]
        if (file) void addMedia(file)
        e.currentTarget.value = ''
      }}
    />
  </div>
  {#if FEATURE_3D}
    <!-- Insert › 3D model only with the 3D switch on (docs/spec/scene3d.md, Feature switch) -->
    {#await import('../../model3d/InsertModel3d.svelte') then insert}
      {@render sectionLabel(t('3D models'))}
      <insert.default />
    {/await}
  {/if}
  {@render sectionLabel(t('SmartArt'))}
  <div class="grid grid-cols-2 gap-2 px-3" data-insert-smartart>
    {#each SMARTART_LAYOUTS as layout (layout.id)}
      <button
        type="button"
        data-smartart={layout.id}
        class={ZOOM_BTN}
        onclick={() => addSmartArt(layout.id)}>{t(layout.label)}</button
      >
    {/each}
  </div>
  {@render sectionLabel(t('Symbols'))}
  <div class="px-3">
    <button
      type="button"
      data-insert-equation
      class="{ZOOM_BTN} w-full"
      onclick={() => {
        editor.clearSelection()
        ui.dialog = 'equation'
      }}>{t('Equation')}</button
    >
  </div>
  {#if resolveKind(editor.doc) === 'deck'}
    <!-- Insert › Zoom: pictures of slides or sections the show zooms into -->
    {@render sectionLabel(t('Zoom'))}
    <div class="grid grid-cols-3 gap-2 px-3" data-insert-zoom>
      <button type="button" class={ZOOM_BTN} onclick={() => (ui.dialog = 'zoom-slide')}
        >{t('Slide Zoom')}</button
      >
      <button
        type="button"
        class={ZOOM_BTN}
        disabled={!editor.doc.sections?.length}
        onclick={() => (ui.dialog = 'zoom-section')}>{t('Section Zoom')}</button
      >
      <button
        type="button"
        class={ZOOM_BTN}
        disabled={!editor.doc.sections?.length}
        onclick={() => void insertSummaryZoom()}>{t('Summary Zoom')}</button
      >
    </div>
  {/if}
  {@render sectionLabel(t('Chart'))}
  <div class="grid grid-cols-[repeat(auto-fill,minmax(56px,1fr))] gap-1 px-3">
    {#each CHART_TYPES as type (type)}
      <button
        type="button"
        data-insert-chart={type}
        title={t(CHART_TYPE_UI[type].name)}
        aria-label={t(CHART_TYPE_UI[type].name)}
        onclick={() => addChart(type)}
        class="flex aspect-square items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-brand-50 hover:text-brand-600"
      >
        <Icon icon={CHART_TYPE_UI[type].icon} size={22} />
      </button>
    {/each}
  </div>
  {@render sectionLabel(t('Table'))}
  <div class="px-3">
    <button
      type="button"
      data-insert-table
      onclick={() => addTable()}
      class="flex w-full items-center justify-center gap-2 rounded-lg border border-ink-200 py-2 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600"
    >
      <Icon icon={Table} size={16} />
      {t('Insert table')}
    </button>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="mt-2 grid gap-0.5"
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
          class="aspect-square rounded-[3px] border transition-colors {hovered &&
          row <= hovered.rows &&
          col <= hovered.cols
            ? 'border-brand-400 bg-brand-100'
            : 'border-ink-200'}"
        ></button>
      {/each}
    </div>
    <div class="mt-1 h-4 text-center text-[11px] tabular-nums text-ink-500">
      {hovered ? `${hovered.rows} × ${hovered.cols}` : ''}
    </div>
    <button
      type="button"
      data-open-table-dialog
      class="w-full rounded px-1.5 py-1 text-xs text-brand-600 hover:bg-brand-50"
      onclick={() => (tableDialog = true)}>{t('More rows and columns…')}</button
    >
    <InsertTableDialog
      open={tableDialog}
      onClose={() => (tableDialog = false)}
      onInsert={(rows, cols) => addTable(rows, cols)}
    />
  </div>
  {@render sectionLabel(t('Lines'))}
  <div class="grid grid-cols-[repeat(auto-fill,minmax(56px,1fr))] gap-1 px-3">
    {#each LINE_PRESETS as preset (preset.id)}
      {@const { startCap, endCap, strokeStyle, connector } = preset.partial}
      <button
        type="button"
        data-line-preset={preset.id}
        title={t(preset.name)}
        draggable="true"
        ondragstart={dragPayload({ kind: 'line', props: preset.partial })}
        onclick={() => addLine(preset)}
        class="group aspect-square rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-brand-50 hover:text-brand-600"
      >
        <svg viewBox="0 0 32 32" class="h-full w-full" preserveAspectRatio="xMidYMid meet">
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

  <ShapeGrid onPick={addShape} draggable current={ui.drawShape ?? undefined} />
</div>
