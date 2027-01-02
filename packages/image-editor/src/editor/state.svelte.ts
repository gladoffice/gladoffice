// SPDX-License-Identifier: Apache-2.0
// The image editor's state (docs/spec/image-editor.md, Code layout): what `ImageEditor.svelte`
// keeps for its life, created once by the component. The modules beside it act on it.
import { untrack, type Component } from 'svelte'
import { dialogRequests } from '../tools/context'
import { prepareCommand, type CommandOptions } from './pointer'
import { CommandQueue } from './command-queue.svelte'
import { IS_MAC } from '@gladoffice/i18n'
import type { FrontSignal } from '@gladoffice/platform/front'
import type { LargeView } from './large-view'
import type { startPinch } from '@gladoffice/ui/pinch'
import type { PictureDoc } from '../doc'
import type { Step, TileEdit } from '../history'
import { en, text as phrase, uiLang, type Key, type Strings } from '../i18n'
import { formatCombo, keyTable } from '../keys'
import type { Adjustments } from '../pending'
import type { Smoother } from '../paint'
import type { BrushState } from '../brush/fields'
import { TOOL_START, startBrush, type BrushTool } from '../brush/start'
import type { Painting } from './pressed-stroke'
import type { PaperId } from '../brush/ids'
import { readLocalPref, removeLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'

/** Brush settings › Mouse and finger: pressure from speed (Brush options UI › Without a pen) */
const PRESSURE_FROM_SPEED = 'gladoffice.image.pressureFromSpeed'
import type { Layer } from '../pixels'
import type { Outside } from '../outside'
import { bounds, type SelectMode } from '../selection'
import type { Affine } from '../text/affine'
import type { OnPath } from '../text/commit'
import type { TextWarp } from '../text/warp'
import type { TextBox } from '../text/commit'
import type { TextEditing } from '../text/editing.svelte'
import type { Run, RunStyle } from '../text/runs'
import type { Animator } from '../animation/strip.svelte'
import type {
  CommandDef,
  DialogExports,
  DialogProps,
  ExtraOptionsProps,
  ModeDef,
  OptionsDef,
  Pack,
  ToolContext,
  ToolHandler,
} from '../tools/context'
import {
  BUILTIN,
  railGroups,
  type GroupId,
  type RailGroup,
  type ToolDef,
  type ToolId,
} from '../tools/registry'
import type { Box, Point, Quad } from '../transform'
import { fit as fitTo, type View } from '../view'
import type { SelectionRuns } from '../patch'

/** what the editor reads from its props, as they are when read */
interface Host {
  doc: PictureDoc
  packs: readonly Pack[]
  lang: () => string
  onChange: () => void
  openPicture: (() => Promise<File | null>) | undefined
  zoomUpTo: number
  /** what closing the tab would stop (Smart Upscale & Enhance in the background), or null */
  onBusy: ((message: string | null) => void) | undefined
  /** whether the tab is in front: behind, playback and the selection outline rest */
  front: FrontSignal | undefined
}

/** the tiled models' commands (Smart Upscale & Enhance, Smart Denoise) */
export type SmartKind = 'upscale' | 'denoise'

export type DialogComponent = Component<DialogProps & Record<string, unknown>, DialogExports>
type LayersPanelComponent = Component<{
  ctx: ToolContext
  onSelect: (index: number, target: 'pixels' | 'mask', pick?: 'toggle' | 'range') => void
  onToggle: (layer: Layer, key: 'visible' | 'locked') => void
}>
/** the menus opened at an anchor (the menus beside File are the shared menu bar's: `barMenu`) */
type MenuId = 'adjustment' | 'layers'
/** one of several layers the Move tool moves in one frame: as `moving` for one layer */
interface Part {
  layer: Layer
  box: Box
  base: Uint8ClampedArray
  mask: Uint8Array | null
  edit: TileEdit
  copy: boolean
  outside?: Outside | undefined
  stays?: boolean
}
/** editors made in this page, for ids unique to each */
let editors = 0

export class EditorState {
  readonly host: Host
  /** the picture and the packs stay the same for the editor's life */
  readonly doc: PictureDoc
  readonly added: readonly Pack[]

  code = $derived.by(() => uiLang(this.host.lang()))
  strings = $state.raw<Strings>(en)

  // ---- tools, commands, panels and keys ----
  readonly rail: RailGroup[]
  readonly toolDefs: Map<ToolId, ToolDef>
  readonly commands: CommandDef[]
  readonly panels: Pack['panels']
  readonly modes: ModeDef[]
  readonly extraOptions: OptionsDef[]
  readonly hasFilters: boolean
  readonly keyRows: ReturnType<typeof keyTable>

  tool = $state<ToolId>('brush')
  /** each group's tool used last, which its rail button shows */
  lastUsed = $state<Partial<Record<GroupId, ToolId>>>({})
  /** the active tool's handler when it is not one of the editor's own */
  handler = $state.raw<ToolHandler | null>(null)
  readonly handlers = new Map<ToolId, ToolHandler>()

  colors = $state({ foreground: '#000000', background: '#ffffff' })
  /**
   * the brush's fields in the op's units (src/brush/fields.ts), and the smoothing: the values
   * of `brushTool`; the bar's fields only until the field table loads (`fillBrush`)
   */
  brush = $state<BrushState & { smoothing: number }>({ ...startBrush('brush'), smoothing: 10 })
  /** the brush tool whose values `brush` holds; the others' wait in `toolBrushes` (Brush options UI › The preset picker) */
  private brushTool: BrushTool = 'brush'
  private readonly toolBrushes: Partial<Record<BrushTool, BrushState>> = {}
  /** each brush tool's preset: a built-in id or a My brushes id */
  brushPresets = $state<Record<BrushTool, string>>({
    brush: TOOL_START.brush.preset,
    eraser: TOOL_START.eraser.preset,
    smudge: TOOL_START.smudge.preset,
  })
  /** brings tool `tool`'s own brush values into `brush`, keeping the smoothing */
  holdBrushOf(tool: BrushTool): void {
    if (tool === this.brushTool) return
    const { smoothing, ...values } = $state.snapshot(this.brush)
    this.toolBrushes[this.brushTool] = values
    Object.assign(this.brush, this.toolBrushes[tool] ?? startBrush(tool), { smoothing })
    this.brushTool = tool
  }
  /** Brush settings › Dynamics › Mouse and finger: pressure from speed (an editor setting, off by default) */
  pressureFromSpeed = $state(readLocalPref(PRESSURE_FROM_SPEED) === 'true')
  setPressureFromSpeed(on: boolean): void {
    this.pressureFromSpeed = on
    if (on) writeLocalPref(PRESSURE_FROM_SPEED, 'true')
    else removeLocalPref(PRESSURE_FROM_SPEED)
  }
  /** a pen has painted in this session (Brush settings says pressure needs a pen until then) */
  penUsed = $state(false)
  /** the preset picker is open, under the bar's Preset button or at `presetPickerAt` */
  presetPickerOpen = $state(false)
  /** where a right-click on the canvas opened the picker (window px) */
  presetPickerAt = $state<[number, number] | null>(null)
  /** palm rejection (Pen, finger and mouse): a pen is on the canvas, when one last lifted, the touches taken for palms */
  penDown = false
  penUp = -Infinity
  readonly palms = new Set<number>()
  /** the pointer of an Alt+right-drag sizing the brush: its outline stays at the press (Keys and pointer) */
  sizing = $state<number | null>(null)
  /** the context menu event of that drag's right button is not a right-click */
  dragMenu = false
  /** the picture's paper as the controls show it (the document's own field is not reactive; docChanged follows it) */
  paper = $state<PaperId>('smooth')
  /** chooses the picture's paper, an undo step saved with it (Brush options UI › Paper is the picture's) */
  setPaper(paper: PaperId): void {
    // behind any document command still running, as every other edit
    void this.queue.run(() => {
      this.doc.setPaper(paper)
      this.paper = this.doc.paper
    })
  }
  /** the Brush settings panel: open, and its sections open (Brush options UI) */
  brushSettings = $state({
    open: false,
    sections: { tip: true } as Record<string, boolean>,
  })
  readonly brushPanelId = `pe-brush-settings-${++editors}`
  /** opens or closes Brush settings; on a phone it and the Layers sheet take turns */
  toggleBrushSettings(open = !this.brushSettings.open): void {
    this.brushSettings.open = open
    if (open) this.layersOpen = false
  }
  tolerance = $state(15)
  contiguous = $state(true)
  featherRadius = $state(4)
  font = $state('Arial')
  fontSize = $state(48)
  bold = $state(false)
  italic = $state(false)
  underline = $state(false)
  /**
   * who holds the editor busy, by name (a long action, an agent's run, Smart Upscale &
   * Enhance's dialog): while anyone does, nothing the person does changes the document; one
   * owner's release never ends another's hold
   */
  holders = $state.raw<ReadonlySet<string>>(new Set())
  get busy(): boolean {
    return this.holders.size > 0
  }
  free: Promise<void> | null = null
  private notifyFree?: () => void
  hold = (owner: string) => {
    this.free ??= new Promise((resolve) => {
      this.notifyFree = resolve
    })
    this.holders = new Set(this.holders).add(owner)
  }
  release = (owner: string) => {
    const next = new Set(this.holders)
    next.delete(owner)
    this.holders = next
    if (!next.size) {
      this.notifyFree?.()
      this.free = null
    }
  }
  /** a tool's or a mode's code loading: the canvas waits for it (not the busy lock) */
  loadingTool = $state(false)
  notice = $state('')
  /** a notice with a close button while it shows (Pixel art mode on) */
  noticeClose = $state('')
  /** Pixel art (src/pixel/): the mode as the editor shows it, the grid, and the tools' pixel options */
  pixel = $state({ on: false, grid: true, antiAlias: true, snap: false, eraser: false })
  /** each tiled model's loading or open dialog: choosing its row again joins it (editor/actions.ts) */
  smartJobs: Record<SmartKind, (() => void) | null> = { upscale: null, denoise: null }
  /**
   * the one background job running, either kind (the notice has one line and one Cancel):
   * shows its notice again; choosing either row meanwhile shows it (size/upscale-command.ts)
   */
  smartRunning: (() => void) | null = null
  /** aborted when the editor closes: a dialog it opened (Remove background) closes with it */
  readonly lifetime = new AbortController()
  /** the running long job's Cancel (the notice's Cancel and Escape), while it can be stopped */
  longJob = $state<AbortController | null>(null)

  /** bumps whenever the document changes, so the template reads fresh values */
  version = $state(0)
  selectionVersion = $state(0)

  root = $state<HTMLDivElement>()
  viewport = $state<HTMLDivElement>()
  canvas = $state<HTMLCanvasElement>()
  view = $state<View>({ zoom: 1, x: 0, y: 0 })
  vw = $state(0)
  vh = $state(0)

  // the flattened picture, redrawn in the boxes that change (./canvas, putPicture)
  readonly composite: HTMLCanvasElement
  readonly compositeCtx: CanvasRenderingContext2D
  /** what a picture too large for `composite` is drawn from; null while its code loads */
  large: LargeView | null | undefined
  /** its code did not load */
  noLarge = false
  /** the canvas holds something else than the document: a preview, the picture under a Move drag */
  previewed: boolean | 'move' = false
  /** the timer that puts idle layers to rest (./rest-layers) */
  resting: ReturnType<typeof setTimeout> | undefined
  /** the picture's size at the last change */
  shownSize: [number, number]

  // ---- drawing ----
  ants: Path2D | null = null
  /** the selection `ants` outlines */
  antsOf: Uint8Array | null = null
  antsOffset = 0

  pointer: [number, number] | null = null
  /** Rectangle select's drag, in picture pixels */
  marquee: { mode: SelectMode; from: Point; to: Point } | null = null
  /** a Text press: a click starts point text, a drag a paragraph frame (Tools › Text: Paragraph text) */
  textPress: { from: Point; to: Point } | null = null
  /** the outline Lasso, Patch and Content-aware fill are drawing */
  lasso: { mode: SelectMode; points: Point[]; target?: () => Layer | undefined } | null = null
  /** Patch's drag from the selection to its source, and the offset so far */
  patchDrag: { from: Point; d: Point } | null = null
  frame = 0
  /** the frame that draws emptied canvases again (./canvas, emptied) */
  refill = 0
  /** bumps at every redraw: what a tool has pending is read again then (Undo and Redo) */
  ticks = $state(0)
  /** the marquee's corners; Shift while dragging keeps it square */
  squareMarquee = false
  // Patch's preview: the selected area shows the pixels the outline is over, unblended
  readonly preview: HTMLCanvasElement
  /** what `preview` was last built from (the drag, its offset, the selection and the layer), and the selection's box and runs */
  previewOf:
    | ({
        drag: object
        dx: number
        dy: number
        selection: Uint8Array
        pixels: object
        box: readonly [number, number, number, number]
      } & SelectionRuns)
    | null = null

  // ---- selection ----
  /** what Deselect or a replacing selection dropped last (Reselect) */
  dropped = $state.raw<{ mask: Uint8Array; geometry: number } | null>(null)
  /** the next paste event is Paste in place (Ctrl/⌘+Shift+V was pressed) */
  pasteInPlace = false
  /** a press on the canvas is under way (from pointerdown to pointerup) */
  pressing = false
  /** A released tool is waiting for its worker. Further presses wait for it. */
  releaseCommand = false
  /** the last pointer event on the canvas: a press a long action ends is released with it */
  lastPointer: PointerEvent | null = null
  /** Tool-local input may run between requests while their external input is outstanding. */
  interact = (action: () => void) => {
    if (this.queue.running) void this.enqueue(action, { finish: false })
    else this.queue.input(action)
  }
  readonly nextPageRequest = dialogRequests()
  readonly queue = new CommandQueue()
  enqueue = <T>(command: () => T | Promise<T>, options?: CommandOptions): Promise<T> =>
    this.queue.run(() => prepareCommand(this, command, options), options?.ready)
  /** the name of the selection step the press under way made (recorded when it ends) */
  selectionLabel: Key | null = null
  /** the last run of outline nudges: one history step while they are less than a second apart */
  outlineNudged: { time: number; step: Step | null } = { time: -Infinity, step: null }

  // ---- the context tools, commands and panels get ----
  dialog = $state.raw<{
    component?: DialogComponent
    api?: DialogExports
    props: Record<string, unknown>
    replaced?: (() => void) | undefined
    /** opened by a command in its turn, which waits for the answer (a PDF page chooser) */
    holdsTurn?: boolean
    /** the turn waits for its answer, and Cancel changes nothing in the picture */
    awaited?: boolean | undefined
  } | null>(null)
  dismissDialog(request = this.dialog) {
    if (!request || this.dialog !== request) return
    this.dialog = null
    this.pointPick = null
    request.replaced?.()
  }
  /** the open dialog's armed eyedropper: the next canvas press goes to it (ToolContext.pickPoint) */
  pointPick = $state.raw<((x: number, y: number) => void) | null>(null)
  /** the dialog sits in the middle of the canvas (a save's questions) instead of beside it */
  dialogCentred = $state(false)
  /** the dialog is its own modal `<dialog>` (DialogOptions.modal) */
  dialogModal = $state(false)
  /** the dialog's preview is in the document (DialogOptions.previews) */
  dialogPreviews = false
  /** set by the component right after the state is made (`makeContext`) */
  ctx!: ToolContext

  // ---- input ----
  /** a tool held by a key: Space the hand, Ctrl+Space the zoom */
  held = $state<'hand' | 'zoom' | null>(null)
  /** the Zoom tool's mode, from the status bar's Zoom menu: a click zooms out (Alt: in) */
  zoomOut = $state(false)
  altDown = $state(false)
  /** a pan, by the pointer `id` alone (a hovering pen beside a finger does not move it) */
  pan: { x: number; y: number; vx: number; vy: number; id: number } | null = null
  stroke: {
    stroke: Painting
    /** the pointer that pressed it: another's moves and release are not the stroke's */
    pointer: number
    edit: TileEdit
    smoother: Smoother
    /** released, waiting for its engine or media: takes no more points */
    ended?: boolean
  } | null = null
  /** the handler that got the pointer down, which gets its move and up */
  pointerTool: ToolHandler | null = null
  lastDown = { time: 0, x: 0, y: 0, clicks: 0 }
  /** the touch points down on the canvas, in viewport pixels */
  readonly touches = new Map<number, [number, number]>()
  /** a two-finger pinch under way (its start), or 'ending' until the last finger lifts */
  pinching: ReturnType<typeof startPinch> | 'ending' | null = null
  cursor = $state('crosshair')

  // ---- text ----
  /** the open text box: its place, plain text, runs and the style of an empty box (Tools › Text) */
  text = $state<{
    x: number
    y: number
    value: string
    runs: Run[]
    base: RunStyle
    transform?: Affine
    /** a text on a path: the box edits it as a line above the path's start */
    path?: OnPath
    /** a paragraph text's frame, px */
    frame?: { width: number; height: number }
    /** Warp Text: kept while the box shows the text unwarped */
    warp?: TextWarp
  } | null>(null)
  /** the open box's model (src/text/editing.svelte.ts), set by the box while it is open */
  textEdit = $state.raw<TextEditing | null>(null)
  /** the text layer the open box edits again (Text stays editable); plain, not a state proxy */
  textLayer: Layer | null = null
  textArea = $state<HTMLElement>()
  /** what a pack's Text options add (src/text/commit.ts) */
  textBox = $state<TextBox>({ extra: {}, css: '' })

  // ---- transform (the Move tool) ----
  /**
   * The pixels being moved: a Move drag (applied on release) or the pending free transform
   * (`framed`: its frame and handles show until it is applied). `base` keeps the original
   * pixels and `quad` the accumulated corners, so every redraw, and the result, is resampled
   * once from the original; `steps` holds the corners after each adjustment (Ctrl/⌘+Z).
   */
  moving = $state.raw<{
    layer: Layer
    box: Box
    quad: Quad
    base: Uint8ClampedArray
    mask: Uint8Array | null
    edit: TileEdit
    framed: boolean
    steps: Adjustments<Quad>
    /** an Alt-drag with a selection: the selected pixels stay where they were */
    copy: boolean
    /** an Alt-drag without a selection: the duplicate's step, which the move joins */
    join: Step | null
    /** the layer's pixels outside the canvas where the frame puts them now (Pixels outside the canvas) */
    outside?: Outside | undefined
    /** no pixel of the layer would be kept at the frame: the commit cancels */
    stays?: boolean
    /** several layers in one frame (Layer model › Several layers), and where the frame's `quad` puts a part's box */
    parts?: Part[]
    at?: (quad: Quad, box: Box) => Quad
  } | null>(null)
  /** a drag of the Move tool (`rotate`: just outside a corner of the frame); `duplicate`: an Alt-drag without a selection, the layer duplicated once the pointer moves */
  grab: {
    corner: number
    edge: number
    rotate?: boolean
    fresh?: boolean
    from: Point
    quad: Quad
    shift: boolean
    duplicate?: boolean
    /** a release without a drag, on a chosen layer */
    click?: (() => void) | undefined
  } | null = null
  /** Move's Auto-select group */
  selectGroup = $state(false)
  /** the Move tool's double-click opened a text: the Move tool comes back when its box closes */
  backToMove = false
  /** the active layer's bounds the Move tool outlines, found again when the picture changes */
  boundsOf: { version: number; layer: Layer; visible: boolean; box: Box | null } | null = null
  /** the last arrow-key nudge of the Move tool: when, its undo step, the run's offset so far and its selection before the run */
  nudged: {
    time: number
    step: Step | null
    layer?: Layer
    offset: readonly [number, number]
    mask: Uint8Array | null
  } = { time: -Infinity, step: null, offset: [0, 0], mask: null }
  /** the last nudge of the free transform's frame (a run of them is one adjustment) */
  frameNudged = -Infinity
  /**
   * A drag's live picture (Move › Live pixels; ./move-live.ts, loaded with the Move tool), set
   * at the drag's first move: `frame` shows the pixels at the frame, `paint` draws them over
   * the composite, `rebuild` composites again during the drag (false: an ordinary recomposite
   * does), `drop` frees it.
   */
  live: {
    grab: object
    edit: TileEdit
    frame(): void
    paint(ctx: CanvasRenderingContext2D, x: number, y: number, zoom: number): void
    rebuild(): boolean
    drop(): void
  } | null = null

  // ---- modes (Liquify's full-canvas mode, Move's Warp) ----
  /** the mode under way, which has taken the canvas from the tool's own handler */
  mode = $state.raw<{ handler: ToolHandler; saved: ToolHandler | null } | null>(null)
  /** the last filter applied, which Ctrl/⌘+Alt+F runs again */
  lastFilter: ((ctx: ToolContext) => void | Promise<void>) | null = null

  // ---- the layer model (src/layers/, loaded when a document first needs it) ----
  LayersPanel = $state.raw<LayersPanelComponent | null>(null)
  /** the adjustments for the New adjustment layer menu (loaded with it) */
  adjustments = $state.raw<readonly { id: string; name: Key }[]>([])

  // ---- commands ----
  settling = false

  // ---- the rail's flyouts and the options bar's menus ----
  flyout = $state.raw<{ group: RailGroup; x: number; y: number } | null>(null)
  /** `layers`: the indices Move's right-click lists (onContextMenu) */
  menu = $state.raw<{ id: MenuId; x: number; y: number; layers?: number[] } | null>(null)
  /** the open menu of the menu bar beside File (HeadMenus.svelte), bound to the shared MenuBar */
  barMenu = $state<string | null>(null)
  popup = $state<HTMLDivElement>()
  shortcutsOpen = $state(false)
  /** what a shared Ctrl/⌘ zoom key does (it returns the new view); set when the status bar's zoom group loads (ZoomBar.svelte) */
  zoomKey?: (e: KeyboardEvent) => (() => unknown) | undefined
  /** on a phone, the Layers and History column as a sheet over the canvas (Look › On a phone) */
  layersOpen = $state(false)

  // ---- the start card of a new image (Start card and canvas size) ----
  starting = $state(false)

  // ---- the animation (src/animation/, loaded when the picture is one or the Animation button is first pressed) ----
  /** whether the picture is an animation: it has a Frames group */
  animated = $derived.by(() => {
    void this.version
    return this.doc.layers.some((l) => l.kind === 'group' && !!l.anim)
  })
  /** the frame strip is closed (its Close; the Animation button shows it again) */
  framesClosed = $state(false)
  /** the strip, playback and onion skin, once loaded */
  anim = $state.raw<Animator | null>(null)
  /** what the canvas shows instead of the picture while an animation plays (display only) */
  showing: CanvasImageSource | null = null

  /** the extra options packs add to the active tool, loaded when it is first chosen */
  extras = $state.raw(new Map<OptionsDef, Component<ExtraOptionsProps>>())

  layersTopFirst = $derived.by(() => {
    void this.version
    return this.doc.layers.map((layer, index) => ({ layer, index })).reverse()
  })
  active = $derived.by(() => {
    void this.version
    return this.doc.active
  })
  several = $derived.by(() => {
    void this.version
    return this.doc.several
  })
  /** whether `command` cannot run now, as one for one layer with several chosen */
  off(command: Pick<CommandDef, 'enabled'> & Partial<CommandDef>): boolean {
    const { id = '', menu } = command
    return (
      (!!command.enabled && !command.enabled(this.ctx)) ||
      (!!this.doc.several &&
        (menu === 'filter' ||
          id === 'ungroupLayers' ||
          (menu === 'image' && !/^(imageSize|canvasSize|libraryInsert)$/.test(id))))
    )
  }
  advanced = $derived.by(() => {
    void this.version
    return this.doc.advanced
  })
  /** the active layer's fields (read here: the layers are plain objects) */
  activeLayer = $derived.by(() => {
    void this.version
    const layer = this.doc.layers[this.doc.active]
    return {
      blend: layer?.blend,
      group: layer?.kind === 'group',
      adjustment: layer?.kind === 'adjustment',
      mask: Boolean(layer?.mask),
      locked: Boolean(layer?.locked),
    }
  })
  activeOpacity = $derived.by(() => {
    void this.version
    return Math.round((this.doc.layers[this.doc.active]?.opacity ?? 1) * 100)
  })
  size = $derived.by(() => {
    void this.version
    return { width: this.doc.width, height: this.doc.height }
  })
  hasSelection = $derived.by(() => Boolean(this.selectionVersion && this.doc.selection))
  /** the commands that cannot run now */
  commandsOff = $derived.by(() => {
    void [this.version, this.selectionVersion]
    return new Set(this.commands.filter((c) => this.off(c)).map((c) => c.id))
  })
  activeDef = $derived.by(() => this.toolDefs.get(this.tool)!)
  activeGroup = $derived(this.activeDef.group)
  zoomPercent = $derived(Math.round(this.view.zoom * 100))
  /** the selection's bounds, while there is one (the status bar) */
  selectionSize = $derived.by(() => {
    if (!this.selectionVersion || !this.doc.selection) return null
    const box = bounds(this.doc.selection, this.doc.width, this.doc.height)
    return box && { width: box[2] - box[0], height: box[3] - box[1] }
  })
  /**
   * the brush outline's diameter on screen while a tool that paints with the brush's dabs is
   * chosen and nothing else owns the pointer (the hand, zoom, a pan, a long job); else null
   * (Tools › Brush cursor)
   */
  brushRing = $derived.by(() => {
    const outlined = this.handler
      ? this.handler.brushOutline
      : ['brush', 'eraser', 'smudge'].includes(this.tool)
    // a dialog's armed eyedropper shows its crosshair instead
    if (
      !outlined ||
      this.held ||
      this.busy ||
      this.cursor === 'grab' ||
      this.pointPick ||
      this.sizing !== null
    )
      return null
    return this.brush.size * this.view.zoom
  })
  /** the canvas's CSS cursor: the brush outline where a cursor image can be it, else hidden for the outline element */
  /** the brush cursor's code (`./brush-cursor`), fetched right after the first open (Budgets); until then the plain cursor */
  cursorCode = $state.raw<(typeof import('./brush-cursor'))['brushCode']>()
  canvasCursor = $derived(
    this.brushRing === null || !this.cursorCode
      ? this.cursor
      : (this.cursorCode.brushCursor(this.brushRing) ?? 'none'),
  )
  /** the outline element of a brush too large for a cursor image */
  ringEl = $state<HTMLElement>()

  constructor(host: Host, starting: boolean) {
    void import('./brush-cursor').then(({ brushCode }) => (this.cursorCode = brushCode))
    this.host = host
    this.doc = untrack(() => host.doc)
    this.doc.inTurn = () => this.queue.ownsDocument
    this.paper = this.doc.paper
    this.added = untrack(() => host.packs)
    const added = this.added
    this.rail = railGroups([...BUILTIN, ...added.flatMap((pack) => pack.tools)])
    this.toolDefs = new Map<ToolId, ToolDef>(
      this.rail.flatMap((g) => g.tools.map((def) => [def.id, def] as const)),
    )
    this.commands = added.flatMap((pack) => pack.commands)
    this.panels = added.flatMap((pack) => pack.panels)
    this.modes = added.flatMap((pack) => pack.modes ?? [])
    this.extraOptions = added.flatMap((pack) => pack.options ?? [])
    this.hasFilters = this.commands.some((c) => c.menu === 'filter')
    this.keyRows = keyTable(this.rail, this.commands, this.modes)
    this.composite = document.createElement('canvas')
    this.shownSize = [this.doc.width, this.doc.height]
    this.compositeCtx = this.composite.getContext('2d')!
    this.preview = document.createElement('canvas')
    this.starting = starting
  }

  /** the picture fitted in the viewport, a small one zoomed in; `byWidth`: Fit width (Zoom and pan) */
  fit = (width: number, height: number, vw: number, vh: number, byWidth = false) =>
    fitTo(width, height, vw, vh, 24, this.host.zoomUpTo, byWidth)
  /** a share as a percentage in the UI language's number format */
  percent = (share: number) =>
    new Intl.NumberFormat(this.code, { style: 'percent', maximumFractionDigits: 0 }).format(share)
  t = (key: Key, params?: Record<string, string | number>) =>
    phrase(this.strings, this.code, key, params)
  /** a row's first key as this platform writes it, for tooltips and menus */
  keyHint = (id: string) => {
    const row = this.keyRows.find((r) => r.id === id)
    return row ? formatCombo(row.keys[0]!, IS_MAC, this.code) : ''
  }
  shownTool = (g: RailGroup): ToolDef =>
    g.tools.find((def) => def.id === this.lastUsed[g.group.id]) ?? g.tools[0]!
  /** loads the animation's module (src/animation/) once; `opened`: the picture opened as an animation (autoplay) */
  loadAnimation = async (opened = false): Promise<Animator> => {
    const module = await import('../animation/strip.svelte')
    this.anim ??= module.animator(this, opened)
    return this.anim
  }
  cancellable = (): AbortSignal => {
    this.longJob = new AbortController()
    return this.longJob.signal
  }
}
