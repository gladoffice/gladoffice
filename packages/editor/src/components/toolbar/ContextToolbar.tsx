import { useRef } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Blend,
  Bold,
  Brush,
  CaseUpper,
  Check,
  ChevronDown,
  ChevronsDown,
  ChevronsUp,
  ChevronUp,
  Circle,
  Copy,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Group,
  ImagePlus,
  Italic,
  Lock,
  LockOpen,
  Minus,
  Plus,
  SlidersHorizontal,
  Strikethrough,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  Trash2,
  Underline,
  UnfoldVertical,
  Ungroup,
} from 'lucide-react'
import { useCurrentPage, useEditor, useSelectedElements } from '../../store/editorStore'
import type { AlignOp, ReorderOp } from '../../store/editorStore'
import { GestureSlider, IconBtn, NumberField, Popover, Segmented, ToolbarDivider, usePopover } from '../ui'
import { ColorPickerPopover } from '../pickers/ColorPickerPopover'
import { FontPickerPopover } from '../pickers/FontPickerPopover'
import { importImageFile } from '../../export/images'
import { NEUTRAL_FILTERS } from '../../types'
import type {
  CanvasElement,
  ImageElement,
  ImageFilters,
  LineCap,
  LineElement,
  ShapeElement,
  TextAlign,
  TextElement,
} from '../../types'

const GHOST_BTN =
  'flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50'

const STROKE_STYLES = [
  { value: 'solid' as const, label: 'Solid' },
  { value: 'dashed' as const, label: 'Dashed' },
  { value: 'dotted' as const, label: 'Dotted' },
]

/**
 * Context-sensitive properties bar under the TopBar. Shows page controls with
 * nothing selected, otherwise the controls common to the selected element
 * type(s) plus the shared arrange/opacity/lock/duplicate/delete cluster.
 */
export function ContextToolbar() {
  const els = useSelectedElements()
  return (
    <div className="oab-scroll flex h-12 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-ink-100 bg-white px-3">
      {els.length === 0 ? <PageControls /> : <SelectionControls els={els} />}
    </div>
  )
}

// ───────────────────────────────────────────── page (no selection)

function PageControls() {
  const page = useCurrentPage()
  const setPageBackground = useEditor((s) => s.setPageBackground)
  return (
    <>
      <span className="shrink-0 text-xs font-semibold text-ink-400">Page</span>
      <ColorPickerPopover
        label="Page background color"
        allowGradient
        value={page.background}
        onChange={(fill) => setPageBackground(fill, { transient: true })}
      />
    </>
  )
}

// ───────────────────────────────────────────── selection dispatcher

function SelectionControls({ els }: { els: CanvasElement[] }) {
  const updateElements = useEditor((s) => s.updateElements)
  const groupSelection = useEditor((s) => s.groupSelection)
  const ungroupSelection = useEditor((s) => s.ungroupSelection)
  const ids = els.map((e) => e.id)

  // locked elements expose only the unlock affordance
  if (els.some((e) => e.locked)) {
    return (
      <>
        <span className="shrink-0 text-xs font-semibold text-ink-400">
          Locked — unlock to edit
        </span>
        <div className="ml-auto">
          <IconBtn label="Unlock" active onClick={() => updateElements(ids, { locked: false })}>
            <Lock size={15} />
          </IconBtn>
        </div>
      </>
    )
  }

  const allText = els.every((e) => e.type === 'text')
  const allShape = els.every((e) => e.type === 'shape')
  const allImage = els.every((e) => e.type === 'image')
  const allLine = els.every((e) => e.type === 'line')
  const single = els.length === 1
  const isGroup = single && els[0].type === 'group'
  const multi = els.length > 1

  return (
    <>
      {allText && <TextControls els={els as TextElement[]} ids={ids} />}
      {allShape && <ShapeControls els={els as ShapeElement[]} ids={ids} />}
      {allImage && <ImageControls els={els as ImageElement[]} ids={ids} />}
      {allLine && <LineControls els={els as LineElement[]} ids={ids} />}

      {isGroup && (
        <button
          type="button"
          title="Ungroup elements"
          className={GHOST_BTN}
          onClick={() => ungroupSelection()}
        >
          <Ungroup size={14} />
          Ungroup
        </button>
      )}
      {multi && (
        <button
          type="button"
          title="Group elements"
          className={GHOST_BTN}
          onClick={() => groupSelection()}
        >
          <Group size={14} />
          Group
        </button>
      )}

      <CommonControls els={els} ids={ids} />
    </>
  )
}

// ───────────────────────────────────────────── text

const ALIGN_ORDER: TextAlign[] = ['left', 'center', 'right', 'justify']
const ALIGN_ICONS = {
  left: TextAlignStart,
  center: TextAlignCenter,
  right: TextAlignEnd,
  justify: TextAlignJustify,
} as const

function TextControls({ els, ids }: { els: TextElement[]; ids: string[] }) {
  const updateElements = useEditor((s) => s.updateElements)
  const t = els[0]
  const AlignIcon = ALIGN_ICONS[t.align]
  const bold = t.fontWeight >= 600
  const uppercase = t.textTransform === 'uppercase'

  const stepFontSize = (delta: number) =>
    updateElements(ids, (el) => {
      if (el.type === 'text') el.fontSize = Math.min(800, Math.max(4, el.fontSize + delta))
    })

  return (
    <>
      <FontPickerPopover
        value={t.fontFamily}
        onChange={(family) => updateElements(ids, { fontFamily: family })}
      />

      <div className="flex shrink-0 items-center gap-0.5">
        <IconBtn label="Decrease font size" onClick={() => stepFontSize(-2)}>
          <Minus size={14} />
        </IconBtn>
        <NumberField
          label=""
          value={t.fontSize}
          min={4}
          max={800}
          width={32}
          onCommit={(v) => updateElements(ids, { fontSize: v })}
        />
        <IconBtn label="Increase font size" onClick={() => stepFontSize(2)}>
          <Plus size={14} />
        </IconBtn>
      </div>

      <ColorPickerPopover
        label="Text color"
        value={t.color}
        onChange={(fill) => {
          if (typeof fill === 'string') updateElements(ids, { color: fill }, { transient: true })
        }}
      />

      <ToolbarDivider />

      <IconBtn
        label="Bold"
        active={bold}
        onClick={() => updateElements(ids, { fontWeight: bold ? 400 : 700 })}
      >
        <Bold size={15} />
      </IconBtn>
      <IconBtn
        label="Italic"
        active={t.italic}
        onClick={() =>
          updateElements(ids, (el) => {
            if (el.type === 'text') el.italic = !el.italic
          })
        }
      >
        <Italic size={15} />
      </IconBtn>
      <IconBtn
        label="Underline"
        active={t.underline}
        onClick={() =>
          updateElements(ids, (el) => {
            if (el.type === 'text') el.underline = !el.underline
          })
        }
      >
        <Underline size={15} />
      </IconBtn>
      <IconBtn
        label="Strikethrough"
        active={t.strike}
        onClick={() =>
          updateElements(ids, (el) => {
            if (el.type === 'text') el.strike = !el.strike
          })
        }
      >
        <Strikethrough size={15} />
      </IconBtn>

      <IconBtn
        label={`Text align: ${t.align} (click to cycle)`}
        onClick={() => {
          const next = ALIGN_ORDER[(ALIGN_ORDER.indexOf(t.align) + 1) % ALIGN_ORDER.length]
          updateElements(ids, { align: next })
        }}
      >
        <AlignIcon size={15} />
      </IconBtn>

      <Popover
        width={236}
        trigger={(open) => (
          <IconBtn label="Line height & letter spacing" active={open}>
            <UnfoldVertical size={15} />
          </IconBtn>
        )}
      >
        <div className="p-3">
          <SliderRow
            label="Line height"
            display={t.lineHeight.toFixed(2)}
            value={t.lineHeight}
            min={0.7}
            max={3}
            step={0.05}
            onChange={(v) =>
              updateElements(
                ids,
                (el) => {
                  if (el.type === 'text') el.lineHeight = v
                },
                { transient: true },
              )
            }
          />
          <SliderRow
            label="Letter spacing"
            display={`${t.letterSpacing.toFixed(3)}em`}
            value={t.letterSpacing}
            min={-0.05}
            max={0.5}
            step={0.005}
            onChange={(v) =>
              updateElements(
                ids,
                (el) => {
                  if (el.type === 'text') el.letterSpacing = v
                },
                { transient: true },
              )
            }
          />
        </div>
      </Popover>

      <IconBtn
        label="Uppercase"
        active={uppercase}
        onClick={() => updateElements(ids, { textTransform: uppercase ? 'none' : 'uppercase' })}
      >
        <CaseUpper size={16} />
      </IconBtn>
    </>
  )
}

// ───────────────────────────────────────────── shape

function ShapeControls({ els, ids }: { els: ShapeElement[]; ids: string[] }) {
  const updateElements = useEditor((s) => s.updateElements)
  const s = els[0]

  return (
    <>
      <ColorPickerPopover
        label="Fill color"
        allowGradient
        value={s.fill}
        onChange={(fill) => updateElements(ids, { fill }, { transient: true })}
      />

      <Popover
        width={248}
        trigger={(open) => (
          <IconBtn label="Border" active={open}>
            <Brush size={15} />
          </IconBtn>
        )}
      >
        <div className="flex flex-col gap-2.5 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-500">Color</span>
            <ColorPickerPopover
              label="Border color"
              value={s.stroke ?? '#1f232d'}
              onChange={(fill) => {
                if (typeof fill === 'string')
                  updateElements(
                    ids,
                    (el) => {
                      if (el.type === 'shape') el.stroke = fill
                    },
                    { transient: true },
                  )
              }}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-500">Width</span>
            <NumberField
              value={s.strokeWidth}
              min={0}
              max={60}
              width={40}
              suffix="px"
              onCommit={(v) => updateElements(ids, { strokeWidth: v })}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-500">Style</span>
            <Segmented
              options={STROKE_STYLES}
              value={s.strokeStyle ?? 'solid'}
              onChange={(v) => updateElements(ids, { strokeStyle: v })}
            />
          </div>
        </div>
      </Popover>

      <FlipButtons ids={ids} type="shape" />
    </>
  )
}

// ───────────────────────────────────────────── image

const FILTER_ROWS: {
  key: keyof ImageFilters
  label: string
  min: number
  max: number
  step?: number
  suffix?: string
}[] = [
  { key: 'brightness', label: 'Brightness', min: 0, max: 200 },
  { key: 'contrast', label: 'Contrast', min: 0, max: 200 },
  { key: 'saturate', label: 'Saturation', min: 0, max: 200 },
  { key: 'blur', label: 'Blur', min: 0, max: 20, step: 0.5, suffix: 'px' },
  { key: 'grayscale', label: 'Grayscale', min: 0, max: 100 },
  { key: 'sepia', label: 'Sepia', min: 0, max: 100 },
  { key: 'hueRotate', label: 'Hue rotate', min: 0, max: 360, suffix: '°' },
]

function ImageControls({ els, ids }: { els: ImageElement[]; ids: string[] }) {
  const updateElements = useEditor((s) => s.updateElements)
  const startCrop = useEditor((s) => s.startCrop)
  const fileRef = useRef<HTMLInputElement>(null)
  const img = els[0]
  const single = els.length === 1
  const isCircle = img.radius === 'circle'

  const replaceImage = async (file: File) => {
    const { src, aspect } = await importImageFile(file)
    updateElements(ids, (el) => {
      if (el.type === 'image') {
        el.src = src
        el.naturalAspect = aspect
        el.cropX = 0.5
        el.cropY = 0.5
        el.cropScale = 1
      }
    })
  }

  return (
    <>
      {single && img.src && (
        <button
          type="button"
          title="Crop image"
          className={GHOST_BTN}
          onClick={() => startCrop(img.id)}
        >
          <Crop size={14} />
          Crop
        </button>
      )}

      <Popover
        width={264}
        trigger={(open) => (
          <button type="button" title="Image filters" className={`${GHOST_BTN} ${open ? 'ring-2 ring-brand-300' : ''}`}>
            <SlidersHorizontal size={14} />
            Filters
          </button>
        )}
      >
        <div className="p-3">
          {FILTER_ROWS.map((f) => (
            <SliderRow
              key={f.key}
              label={f.label}
              display={`${img.filters[f.key]}${f.suffix ?? ''}`}
              value={img.filters[f.key]}
              min={f.min}
              max={f.max}
              step={f.step ?? 1}
              onChange={(v) =>
                updateElements(
                  ids,
                  (el) => {
                    if (el.type === 'image') el.filters = { ...el.filters, [f.key]: v }
                  },
                  { transient: true },
                )
              }
            />
          ))}
          <button
            type="button"
            title="Reset all filters"
            className="mt-1 w-full rounded-lg border border-ink-200 py-1.5 text-xs font-semibold text-ink-600 transition-colors hover:bg-ink-50"
            onClick={() =>
              updateElements(ids, (el) => {
                if (el.type === 'image') el.filters = { ...NEUTRAL_FILTERS }
              })
            }
          >
            Reset
          </button>
        </div>
      </Popover>

      <NumberField
        label="Radius"
        value={typeof img.radius === 'number' ? img.radius : 0}
        min={0}
        max={200}
        width={32}
        onCommit={(v) =>
          updateElements(ids, (el) => {
            if (el.type === 'image') el.radius = v
          })
        }
      />
      <IconBtn
        label="Circle crop"
        active={isCircle}
        onClick={() =>
          updateElements(ids, (el) => {
            if (el.type === 'image') el.radius = el.radius === 'circle' ? 0 : 'circle'
          })
        }
      >
        <Circle size={15} />
      </IconBtn>

      <FlipButtons ids={ids} type="image" />

      <button
        type="button"
        title="Replace image"
        className={GHOST_BTN}
        onClick={() => fileRef.current?.click()}
      >
        <ImagePlus size={14} />
        Replace
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void replaceImage(file)
          e.target.value = ''
        }}
      />
    </>
  )
}

// ───────────────────────────────────────────── line

const LINE_CAPS: LineCap[] = ['none', 'arrow', 'triangle', 'circle', 'square', 'bar']

function LineControls({ els, ids }: { els: LineElement[]; ids: string[] }) {
  const updateElements = useEditor((s) => s.updateElements)
  const l = els[0]

  return (
    <>
      <ColorPickerPopover
        label="Line color"
        value={l.stroke}
        onChange={(fill) => {
          if (typeof fill === 'string') updateElements(ids, { stroke: fill }, { transient: true })
        }}
      />
      <NumberField
        value={l.strokeWidth}
        min={1}
        max={40}
        width={28}
        suffix="px"
        onCommit={(v) => updateElements(ids, { strokeWidth: v })}
      />
      <Segmented
        options={STROKE_STYLES}
        value={l.strokeStyle}
        onChange={(v) => updateElements(ids, { strokeStyle: v })}
      />
      <CapPicker
        side="Start"
        value={l.startCap}
        onPick={(cap) => updateElements(ids, { startCap: cap })}
      />
      <CapPicker
        side="End"
        value={l.endCap}
        onPick={(cap) => updateElements(ids, { endCap: cap })}
      />
    </>
  )
}

function CapPicker({
  side,
  value,
  onPick,
}: {
  side: 'Start' | 'End'
  value: LineCap
  onPick: (cap: LineCap) => void
}) {
  return (
    <Popover
      width={148}
      trigger={(open) => (
        <button
          type="button"
          title={`${side} cap style`}
          className={`flex h-8 shrink-0 items-center gap-1 rounded-lg border border-ink-200 px-2 text-xs font-medium text-ink-700 transition-colors hover:bg-ink-50 ${
            open ? 'ring-2 ring-brand-300' : ''
          }`}
        >
          <span className="text-ink-400">{side}</span>
          <span className="capitalize">{value}</span>
          <ChevronDown size={12} className="text-ink-400" />
        </button>
      )}
    >
      <CapList value={value} onPick={onPick} />
    </Popover>
  )
}

function CapList({ value, onPick }: { value: LineCap; onPick: (cap: LineCap) => void }) {
  const { close } = usePopover()
  return (
    <div className="p-1">
      {LINE_CAPS.map((cap) => (
        <button
          key={cap}
          type="button"
          title={`Cap: ${cap}`}
          onClick={() => {
            onPick(cap)
            close()
          }}
          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs capitalize transition-colors hover:bg-brand-50 ${
            cap === value ? 'font-semibold text-brand-600' : 'text-ink-700'
          }`}
        >
          {cap}
          {cap === value && <Check size={12} className="shrink-0" />}
        </button>
      ))}
    </div>
  )
}

// ───────────────────────────────────────────── shared bits

function FlipButtons({ ids, type }: { ids: string[]; type: 'shape' | 'image' }) {
  const updateElements = useEditor((s) => s.updateElements)
  const flip = (axis: 'flipH' | 'flipV') =>
    updateElements(ids, (el) => {
      if (el.type === type) el[axis] = !el[axis]
    })
  return (
    <>
      <IconBtn label="Flip horizontally" onClick={() => flip('flipH')}>
        <FlipHorizontal2 size={15} />
      </IconBtn>
      <IconBtn label="Flip vertically" onClick={() => flip('flipV')}>
        <FlipVertical2 size={15} />
      </IconBtn>
    </>
  )
}

function SliderRow({
  label,
  display,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  display: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
}) {
  return (
    <div className="mb-2.5 last:mb-0">
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-medium text-ink-600">{label}</span>
        <span className="tabular-nums text-ink-400">{display}</span>
      </div>
      <GestureSlider value={value} min={min} max={max} step={step ?? 1} onChange={onChange} />
    </div>
  )
}

// ───────────────────────────────────────────── common (arrange / opacity / lock …)

const ALIGN_BUTTONS: { op: AlignOp; label: string; Icon: typeof AlignStartVertical }[] = [
  { op: 'left', label: 'Align left', Icon: AlignStartVertical },
  { op: 'centerH', label: 'Align center', Icon: AlignCenterVertical },
  { op: 'right', label: 'Align right', Icon: AlignEndVertical },
  { op: 'top', label: 'Align top', Icon: AlignStartHorizontal },
  { op: 'centerV', label: 'Align middle', Icon: AlignCenterHorizontal },
  { op: 'bottom', label: 'Align bottom', Icon: AlignEndHorizontal },
]

const ORDER_BUTTONS: { op: ReorderOp; label: string; Icon: typeof ChevronsUp }[] = [
  { op: 'front', label: 'Bring to front', Icon: ChevronsUp },
  { op: 'forward', label: 'Bring forward', Icon: ChevronUp },
  { op: 'backward', label: 'Send backward', Icon: ChevronDown },
  { op: 'back', label: 'Send to back', Icon: ChevronsDown },
]

function CommonControls({ els, ids }: { els: CanvasElement[]; ids: string[] }) {
  const updateElements = useEditor((s) => s.updateElements)
  const alignSelection = useEditor((s) => s.alignSelection)
  const distributeSelection = useEditor((s) => s.distributeSelection)
  const reorderElements = useEditor((s) => s.reorderElements)
  const duplicateSelection = useEditor((s) => s.duplicateSelection)
  const deleteElements = useEditor((s) => s.deleteElements)
  const first = els[0]
  const single = els.length === 1

  return (
    <div className="ml-auto flex shrink-0 items-center gap-1.5">
      <Popover
        align="end"
        width={224}
        trigger={(open) => (
          <IconBtn label="Opacity" active={open}>
            <Blend size={15} />
          </IconBtn>
        )}
      >
        <div className="p-3">
          <SliderRow
            label="Opacity"
            display={`${Math.round(first.opacity * 100)}%`}
            value={Math.round(first.opacity * 100)}
            min={0}
            max={100}
            onChange={(v) => updateElements(ids, { opacity: v / 100 }, { transient: true })}
          />
        </div>
      </Popover>

      <Popover
        align="end"
        width={264}
        trigger={(open) => (
          <button
            type="button"
            title="Position, alignment & layer order"
            className={`${GHOST_BTN} ${open ? 'ring-2 ring-brand-300' : ''}`}
          >
            Position
          </button>
        )}
      >
        <div className="p-3">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
            {single ? 'Align to page' : 'Align'}
          </div>
          <div className="grid grid-cols-6 gap-1">
            {ALIGN_BUTTONS.map(({ op, label, Icon }) => (
              <IconBtn key={op} label={label} onClick={() => alignSelection(op)}>
                <Icon size={15} />
              </IconBtn>
            ))}
          </div>

          {ids.length >= 3 && (
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                title="Distribute horizontally"
                className="flex items-center justify-center gap-1.5 rounded-lg border border-ink-200 py-1.5 text-xs font-medium text-ink-600 transition-colors hover:bg-ink-50"
                onClick={() => distributeSelection('h')}
              >
                <AlignHorizontalDistributeCenter size={13} />
                Distribute H
              </button>
              <button
                type="button"
                title="Distribute vertically"
                className="flex items-center justify-center gap-1.5 rounded-lg border border-ink-200 py-1.5 text-xs font-medium text-ink-600 transition-colors hover:bg-ink-50"
                onClick={() => distributeSelection('v')}
              >
                <AlignVerticalDistributeCenter size={13} />
                Distribute V
              </button>
            </div>
          )}

          <div className="mb-1.5 mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
            Layer order
          </div>
          <div className="flex gap-1">
            {ORDER_BUTTONS.map(({ op, label, Icon }) => (
              <IconBtn key={op} label={label} onClick={() => reorderElements(ids, op)}>
                <Icon size={15} />
              </IconBtn>
            ))}
          </div>

          {single && (
            <>
              <div className="mb-1.5 mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
                Transform
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <NumberField
                  label="X"
                  value={first.x}
                  width={56}
                  onCommit={(v) => updateElements([first.id], { x: v })}
                />
                <NumberField
                  label="Y"
                  value={first.y}
                  width={56}
                  onCommit={(v) => updateElements([first.id], { y: v })}
                />
                <NumberField
                  label="W"
                  value={first.width}
                  min={1}
                  width={56}
                  onCommit={(v) => updateElements([first.id], { width: v })}
                />
                <NumberField
                  label="H"
                  value={first.height}
                  min={1}
                  width={56}
                  onCommit={(v) => updateElements([first.id], { height: v })}
                />
                <NumberField
                  label="Rotate"
                  value={first.rotation}
                  min={-360}
                  max={360}
                  suffix="°"
                  width={40}
                  onCommit={(v) => updateElements([first.id], { rotation: v })}
                />
              </div>
            </>
          )}
        </div>
      </Popover>

      <ToolbarDivider />

      <IconBtn label="Lock" onClick={() => updateElements(ids, { locked: true })}>
        <LockOpen size={15} />
      </IconBtn>
      <IconBtn label="Duplicate (Ctrl+D)" onClick={() => duplicateSelection()}>
        <Copy size={15} />
      </IconBtn>
      <IconBtn label="Delete" onClick={() => deleteElements(ids)}>
        <Trash2 size={15} />
      </IconBtn>
    </div>
  )
}
