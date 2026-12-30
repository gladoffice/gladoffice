// SPDX-License-Identifier: Apache-2.0
// The open text box's model (docs/spec/image-editor.md, Tools › Text): its runs, its
// selection, the style typed next and its own undo, a pending operation (Pending operations).
// The box (TextBox.svelte) draws it; the options bar reads and changes it. Loaded with the box.
import type { EditorState } from '../editor/state.svelte'
import { dropText } from '../editor/text.svelte'
import { Adjustments, type Pending } from '../pending'
import {
  applyStyle,
  normalize,
  plain,
  rangeStyle,
  replaceRange,
  styleAt,
  type MixedStyle,
  type Run,
  type RunStyle,
  type StylePatch,
} from './runs'

interface Snapshot {
  runs: Run[]
  base: RunStyle
  from: number
  to: number
}
/** what the last change was, so a burst of typing or one slider drag joins one step */
type Kind = 'type' | `style:${string}` | 'other'

/** inputs or style changes less than this apart join one step */
const BURST_MS = 1000

export class TextEditing {
  runs = $state.raw<Run[]>([])
  /** the style of an empty box */
  base = $state.raw<RunStyle>({} as RunStyle)
  /** the selection, as offsets into the plain text (`from` ≤ `to`) */
  from = $state(0)
  to = $state(0)
  /** the selection runs backward (its focus at `from`) */
  backward = false
  /** the style typed next at the caret, set by the options bar; dropped when the caret moves */
  typing = $state.raw<StylePatch | null>(null)
  /** set by the box: draws the runs again and puts the selection back */
  redraw: () => void = () => {}
  /**
   * set by the box: takes the word an input method still composes, before the box closes, is
   * drawn again, or has its runs changed by anything but typing
   */
  takeComposed: () => void = () => {}

  private readonly steps: Adjustments<Snapshot>
  private last: { kind: Kind; time: number } = { kind: 'other', time: -Infinity }

  constructor(
    private readonly ed: EditorState,
    runs: Run[],
    base: RunStyle,
  ) {
    this.runs = normalize(runs)
    this.base = base
    this.from = this.to = plain(this.runs).length
    this.steps = new Adjustments(this.snapshot())
    this.sync()
  }

  get value(): string {
    return plain(this.runs)
  }
  /** the style typed at the caret: the character before it (or the first selected one), and the pending style */
  caretStyle(): RunStyle {
    const at =
      this.from < this.to
        ? styleAt(this.runs, this.from + 1, this.base)
        : styleAt(this.runs, this.from, this.base)
    return { ...at, ...this.typing }
  }
  /** what the options bar shows: the selected characters' common style, else the caret's */
  shown: MixedStyle = $derived.by(() => {
    void [this.runs, this.from, this.to, this.typing, this.base]
    return this.from < this.to
      ? rangeStyle(this.runs, this.from, this.to, this.base)
      : this.caretStyle()
  })
  /** the style of the box's end (the caret's height of an empty box or an empty last line) */
  endStyle(): RunStyle {
    const end = this.value.length
    return this.typing && this.from === end ? this.caretStyle() : styleAt(this.runs, end, this.base)
  }

  /** the selection moved (the user): a pending typing style is dropped */
  select(anchor: number, focus: number): void {
    const from = Math.min(anchor, focus)
    const to = Math.max(anchor, focus)
    this.backward = focus < anchor
    if (from === this.from && to === this.to) return
    this.from = from
    this.to = to
    this.typing = null
  }

  /** [from, to) replaced by `text`, which takes the caret's style; the caret goes after it */
  replace(from: number, to: number, text: string, kind: Kind = 'type'): void {
    if (from === to && !text) return
    const style =
      from < to
        ? styleAt(this.runs, from + 1, this.base)
        : { ...styleAt(this.runs, from, this.base) }
    // the pending typing style applies where it was set
    const typed = this.typing && from === this.from ? { ...style, ...this.typing } : style
    if (!this.runs.length) this.base = typed
    this.runs = replaceRange(this.runs, from, to, text, typed)
    this.from = this.to = from + text.length
    this.backward = false
    this.typing = null
    this.push(kind)
  }
  /** a line break or a paste at the selection, a step of its own */
  insert(text: string): void {
    this.takeComposed()
    this.replace(this.from, this.to, text, 'other')
  }

  /**
   * An options-bar change: the selected characters take it; with a caret only it is the
   * style typed next (and an empty box's style). Returns whether it was for the caret (so
   * the defaults of the next text take it too).
   */
  apply(patch: StylePatch): boolean {
    this.takeComposed()
    if (this.from < this.to) {
      this.runs = applyStyle(this.runs, this.from, this.to, patch)
      this.push(`style:${Object.keys(patch).sort().join()}`)
      return false
    }
    this.typing = { ...this.typing, ...patch }
    if (!this.runs.length) this.base = { ...this.base, ...patch }
    this.redraw()
    return true
  }

  /** the box's own undo (Ctrl/⌘+Z inside it, Edit › Undo): with nothing left the box closes as Escape does */
  pending(): Pending {
    return {
      undo: () => {
        this.takeComposed()
        if (!this.steps.undo()) return dropText(this.ed)
        this.restore()
      },
      redo: () => {
        this.takeComposed()
        if (this.steps.redo()) this.restore()
      },
      canRedo: this.steps.canRedo,
    }
  }

  private snapshot(): Snapshot {
    return { runs: this.runs, base: this.base, from: this.from, to: this.to }
  }
  private push(kind: Kind): void {
    const now = performance.now()
    const join = kind !== 'other' && kind === this.last.kind && now - this.last.time < BURST_MS
    this.steps.push(this.snapshot(), join)
    this.last = { kind, time: now }
    this.sync()
    this.redraw()
  }
  private restore(): void {
    const s = this.steps.current
    this.runs = s.runs
    this.base = s.base
    this.from = s.from
    this.to = s.to
    this.typing = null
    this.last = { kind: 'other', time: -Infinity }
    this.sync()
    this.redraw()
  }
  /** the editor's open text follows the runs (its commit reads them) */
  private sync(): void {
    if (!this.ed.text) return
    this.ed.text.runs = this.runs
    this.ed.text.base = this.base
    this.ed.text.value = this.value
  }
}
