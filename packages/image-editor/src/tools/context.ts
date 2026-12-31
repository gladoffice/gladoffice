// SPDX-License-Identifier: Apache-2.0
// What a tool, a menu command and a panel get from the editor, and what they give it
// (docs/spec/image-editor.md, Code layout). The packs (`src/packs/`) add tools, commands
// and panels through these types without touching `ImageEditor.svelte`.
import type { Component } from 'svelte'
import type { TextBox } from '../text/commit'
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import type { Pending } from '../pending'
import type { Pixels } from '../pixels'
import type { SelectMode } from '../selection'
import type { Box } from '../transform'
import type { View } from '../view'
import type { ToolDef, ToolId } from './registry'

/** the options the brush-like tools share (and the `[` `]` and digit keys change), in % except size */
export interface BrushOptions {
  /** diameter in picture pixels, 1–300 */
  size: number
  /** 1–100 */
  opacity: number
  /** 0–100 */
  hardness: number
  /** 0–90: how far the pen trails the pointer */
  smoothing: number
  /** 1–100: smudge's strength */
  strength: number
}

/** the foreground and background colours, `#rrggbb` */
export interface Colors {
  foreground: string
  background: string
}

/** one pointer event, in picture pixels (x, y) and viewport pixels (sx, sy) */
export interface ToolPointer {
  x: number
  y: number
  sx: number
  sy: number
  /** a pen's pressure, 0–1; 1 for a mouse or touch */
  pressure: number
  pointerType: string
  /** the button that changed (down, up); 0 is the primary one */
  button: number
  /** the buttons held (1: primary); 0 while the pointer only hovers */
  buttons: number
  shift: boolean
  alt: boolean
  /** Ctrl, or ⌘ on macOS */
  mod: boolean
  /** 1 for a click, 2 for the second click of a double-click, and so on (down and up only) */
  clicks: number
  /** every position since the last move (the browser's coalesced events), oldest first; the last is (x, y) */
  points: readonly { x: number; y: number; pressure: number }[]
}

/** the props of a dialog opened with `ToolContext.dialog` (beside the canvas) */
export interface DialogProps {
  ctx: ToolContext
  /** closes the dialog */
  close: () => void
}

/**
 * where a dialog shows: `centred` in the middle of the canvas instead of beside it (a save's
 * own questions, after the centred Save As dialog); `modal`: the component is its own modal
 * `<dialog>` (the library browser, gallery-frame.md), with no box of the editor around it,
 * and Enter is left to its focused control
 */
export interface DialogOptions {
  signal?: AbortSignal | undefined
  centred?: boolean
  modal?: boolean
  /** its preview is written into the document, not only drawn: no copy is taken while it is open */
  previews?: boolean
  /** the command that opens it waits for the answer in its turn: a Save asked for meanwhile cancels it */
  awaited?: boolean
  /**
   * called when the editor closes or replaces this request, mounted or not, so an
   * unanswered dialog can resolve as cancelled
   */
  replaced?: () => void
}

/** Replacing an unanswered request frees its turn, including while its component is loading. */
export function dialogRequests() {
  let previous: AbortController | undefined
  return () => {
    previous?.abort()
    previous = new AbortController()
    return previous.signal
  }
}

/** A command waiting on a dialog gets Cancel whenever the editor dismisses the request. */
export function dialogAnswer<T>(
  show: (done: (answer: T | null) => void, replaced: () => void) => void,
) {
  return new Promise<T | null>((done) => show(done, () => done(null)))
}

/** opens a dialog from outside the editor (the Image tab) */
export type OpenDialog = <P extends Record<string, unknown>>(
  component: Component<DialogProps & P, DialogExports>,
  props: P,
  options?: DialogOptions,
) => void

/** what a dialog may export: Enter calls `ok`, Escape calls `cancel` (each also closes it if it wants) */
export interface DialogExports {
  ok?: () => void
  cancel?: () => void
}

export interface ToolContext {
  /** the picture: layers, active layer, selection, history (`doc.begin(label)`, `doc.edit(label, …)`) */
  readonly doc: PictureDoc
  /** zoom and pan: a picture point (x, y) is at (view.x + x · view.zoom, view.y + y · view.zoom) on the canvas */
  readonly view: View
  /** reactive: change `foreground` or `background` to set them */
  readonly colors: Colors
  /** reactive: the shared brush options */
  readonly brush: BrushOptions
  /** bumps on every change of the document (read it in a component to follow the history) */
  readonly version: number
  /** true while anyone holds the editor busy (`hold`): the canvas and every edit wait */
  readonly busy: boolean
  /** `owner` (the long job's name) holds the editor busy until `release(owner)` */
  hold(owner: string): void
  /** ends `owner`'s hold only: another owner's hold goes on */
  release(owner: string): void
  /** Run a command after all earlier commands have finished. */
  enqueue<T>(
    command: () => T | Promise<T>,
    options?: { ready?: Promise<unknown>; finish?: boolean; press?: boolean; check?: () => void },
  ): Promise<T>
  /**
   * makes the long job just started (`hold`) one that the notice's Cancel and Escape stop:
   * the signal aborts then; it ends with the last release
   */
  cancellable(): AbortSignal
  /** a share (0–1) as a percentage in the UI language's number format */
  percent(share: number): string
  /**
   * a new selection met with the current one: replaced, added (Shift) or taken away (Alt); a
   * history step named after the tool, or `label`
   */
  select(mask: Uint8Array, mode: SelectMode, label?: Key, previous?: Uint8Array | null): void
  /**
   * sets the selection (null: none) and redraws its marching ants; with `label` a history
   * step of its own, else part of the step under way (a warp's)
   */
  setSelection(mask: Uint8Array | null, label?: Key): void
  /**
   * redraws the flattened picture in `box` ([x0, y0, x1, y1) in picture pixels; all by default)
   * after a change of pixels; `source` gives the picture until the next call, when it is not the
   * document's (a preview): a large picture's parts are read when they come into view
   */
  recomposite(box?: Box, source?: (box: Box) => Pixels): void
  /** asks for a redraw of the canvas (and the active tool's overlay) at the next frame */
  draw(): void
  /** shows a short message over the canvas; '' hides it */
  notice(message: string): void
  t(key: Key, params?: Record<string, string | number>): string
  /** the visible picture, flattened */
  snapshot(): Pixels
  /** a colour as [r, g, b], 0–255; grey (its luma) while a layer mask is the paint target */
  rgb(which: keyof Colors): [number, number, number]
  /** opens a dialog beside the canvas (one at a time); it gets `ctx`, `close` and `props` */
  dialog<P extends Record<string, unknown>>(
    component: Component<DialogProps & P, DialogExports>,
    props: P | (() => P),
    options?: DialogOptions,
  ): void
  /** the editor's undo and redo: inside a pending operation they step through its adjustments */
  undo(): void
  redo(): void
  /** true while an operation is pending (docs/spec/image-editor.md, Pending operations); the editor always gives it */
  readonly pending?: boolean
  /** the interface language (an `@gladoffice/i18n` code); the editor always gives it */
  readonly lang?: string
  /** Pixel art's state and the tools' pixel options (docs/spec/image-editor.md, Pixel art); the editor always gives it */
  readonly pixel?: PixelOptions
  /** chooses a tool, as its rail button does (Insert from image library chooses Move); the editor always gives it */
  chooseTool?(id: ToolId): void
  /**
   * Starts a mode (Liquify's full-canvas mode, Move's Warp): `handler` takes the canvas, the
   * options bar and the keys until Enter (its `commit`) or Escape (its `cancel`) ends it, or
   * it calls `exitMode`; meanwhile no other tool can be chosen. The editor always gives it.
   */
  enterMode?(handler: ToolHandler): void
  /** ends the current mode (the active tool's handler takes over again) */
  exitMode?(): void
  /** remembers the filter just applied, with its values: Ctrl/⌘+Alt+F runs `run` again; the editor always gives it */
  setLastFilter?(run: (ctx: ToolContext) => void | Promise<void>): void
  /**
   * a dialog's eyedropper: the next press on the canvas while the dialog is open goes to
   * `done` with its picture point; null disarms it. The editor always gives it.
   */
  pickPoint?(done: ((x: number, y: number) => void) | null): void
}

/** Pixel art's state in an editor (reactive): the mode as shown, its grid, and the tools' pixel options */
export interface PixelOptions {
  /** the picture's Pixel art mode, as the editor shows it */
  on: boolean
  /** the pixel grid shows (from 800 %) */
  grid: boolean
  /** the selections are anti-aliased (off: hard, on whole pixels) */
  antiAlias: boolean
  /** Move and the free transform keep to whole pixels, sampled nearest */
  snap: boolean
  /** Eraser › Pixel: whole pixels, a square tip */
  eraser: boolean
}

/**
 * The active tool. The editor calls `down`, then `move` for every pointer move (also while
 * no button is held, `p.buttons === 0`), then `up`; the canvas has the pointer captured from
 * `down` to `up`. Every other member is optional.
 */
export interface ToolHandler {
  down(p: ToolPointer): void
  move(p: ToolPointer): void
  up(
    p: ToolPointer,
    submit?: (command: () => Promise<void>) => void | Promise<void>,
  ): void | Promise<void>
  /** a key while the tool is active, before the editor's own keys; true when the tool used it */
  key?(e: KeyboardEvent): boolean
  /** Escape: drops what the tool has under way; true when there was something */
  cancel?(): boolean
  /**
   * the operation the tool has pending, whose adjustments Ctrl/⌘+Z steps back through before
   * the history (src/pending.ts); null when there is none
   */
  pending?(): Pending | null
  /** Enter (and Apply, Save or a tool switch): finishes what the tool has under way; true when there was something */
  commit?(): boolean
  /** the tool was chosen */
  activate?(): void
  /** another tool was chosen (after `commit`) */
  deactivate?(): void
  /** draws over the canvas after the picture, in viewport pixels (the device pixel ratio is applied) */
  overlay?(c: CanvasRenderingContext2D): void
  /** its fields at the start of the options bar: inline controls only (the bar is one row) */
  options?: Component<ToolOptionsProps>
  /** the canvas cursor (CSS), read on every pointer move */
  cursor?: string | (() => string)
  /** the editor draws the brush outline (ctx.brush.size) round the pointer */
  brushOutline?: boolean
  /** the right button's press goes to the tool too (the Pencil erases with it) */
  rightButton?: boolean
  /** Pixel art mode turned on or off: the tool sets its options as the mode wants them */
  pixelArt?(on: boolean): void
  /** the digit keys (10–100 %): sets the tool's opacity, strength or exposure; false leaves it to the layer's opacity */
  amount?(percent: number): boolean
}

/** the props of a tool's options component; cast `handler` to the tool's own type */
export interface ToolOptionsProps {
  ctx: ToolContext
  handler: ToolHandler
}

/** makes a tool's handler for one editor (each editor has its own) */
export type ToolFactory = (ctx: ToolContext) => ToolHandler

/**
 * A row in the Select, Image or Filter menu (the Filter menu shows once it has one), with its
 * shortcut in the key table; a 'layer' command has no menu row, only its keys (in the Layers
 * section of the shortcuts list).
 */
export type CommandSurface = ReturnType<PictureDoc['captureSurface']>

export interface CommandDef {
  id: string
  name: Key
  menu: 'select' | 'image' | 'filter' | 'layer'
  /** it opens a dialog: its menu row shows "…" after the name */
  dialog?: boolean
  /** its keys (`src/keys.ts` notation, e.g. 'Mod+M'); the first one shows in the menu */
  shortcut?: readonly string[]
  /** false greys the row out (and the keys do nothing) */
  enabled?(ctx: ToolContext): boolean
  /** the greyed-out row's tooltip: why it cannot run (a dictionary key) */
  disabledTip?(ctx: ToolContext): Key | null
  run(ctx: ToolContext, surface?: CommandSurface): void | Promise<void>
}

/** a panel under Layers, in the inline-end column, under a heading with its name */
export interface PanelDef {
  id: string
  name: Key
  component: Component<{ ctx: ToolContext }>
}

/**
 * A sub-mode of a tool (Move → Warp): a button with its name in that tool's options bar (and
 * its keys) loads the mode's handler and starts it as `ToolContext.enterMode` does.
 */
export interface ModeDef {
  id: string
  name: Key
  tool: ToolId
  shortcut?: readonly string[]
  load(): Promise<ToolFactory>
}

/** the props of a pack's extra options for a tool (`OptionsDef`) */
export interface ExtraOptionsProps {
  ctx: ToolContext
  /** the tool's handler (null for the editor's own tools, such as Text) */
  handler: ToolHandler | null
  /** the Text tool's box (its extra settings and style), read by `src/text/commit.ts` */
  text: TextBox
}

/** a pack's extra fields after a tool's own in the options bar, loaded when the tool is first chosen */
export interface OptionsDef {
  tool: ToolId
  load(): Promise<Component<ExtraOptionsProps>>
}

/** what a pack adds */
export interface Pack {
  tools: readonly ToolDef[]
  commands: readonly CommandDef[]
  panels: readonly PanelDef[]
  modes?: readonly ModeDef[]
  options?: readonly OptionsDef[]
}
