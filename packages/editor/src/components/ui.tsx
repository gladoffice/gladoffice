import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { useEditor } from '../store/editorStore'
import { useT } from '../i18n'

/* Shared chrome primitives. Tailwind for layout, tokens match apps/web theme. */

// ───────────────────────────────────────────── popover

interface PopoverCtx {
  close: () => void
}
const PopoverContext = createContext<PopoverCtx>({ close: () => {} })
export const usePopover = () => useContext(PopoverContext)

export function Popover({
  trigger,
  children,
  align = 'start',
  width,
  onOpenChange,
}: {
  trigger: (open: boolean) => React.ReactNode
  children: React.ReactNode
  align?: 'start' | 'end' | 'center'
  width?: number
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })

  const close = () => {
    setOpen(false)
    onOpenChange?.(false)
  }

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect()
      const p = panelRef.current?.getBoundingClientRect()
      if (!a) return
      const pw = width ?? p?.width ?? 280
      const ph = p?.height ?? 320
      let left = align === 'end' ? a.right - pw : align === 'center' ? a.left + a.width / 2 - pw / 2 : a.left
      left = Math.max(8, Math.min(left, window.innerWidth - pw - 8))
      let top = a.bottom + 8
      if (top + ph > window.innerHeight - 8) top = Math.max(8, a.top - ph - 8)
      setPos({ left, top })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open, align, width])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      // clicks inside ANY popover panel (including nested ones rendered
      // through portals) must not close this popover
      if (
        !panelRef.current?.contains(t) &&
        !anchorRef.current?.contains(t) &&
        !t.closest?.('[data-oab-popover]')
      ) {
        close()
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <>
      <div
        ref={anchorRef}
        className="contents"
        onClick={() => {
          setOpen(!open)
          onOpenChange?.(!open)
        }}
      >
        {trigger(open)}
      </div>
      {open &&
        createPortal(
          <PopoverContext.Provider value={{ close }}>
            <div
              ref={panelRef}
              data-oab-popover
              className="oab-pop fixed z-[80] rounded-xl border border-ink-100 bg-white shadow-[0_12px_40px_-8px_rgba(31,35,45,0.3)]"
              style={{ left: pos.left, top: pos.top, width }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {children}
            </div>
          </PopoverContext.Provider>,
          document.body,
        )}
    </>
  )
}

// ───────────────────────────────────────────── buttons

export function IconBtn({
  label,
  active,
  disabled,
  onClick,
  children,
  className = '',
}: {
  label: string
  active?: boolean
  disabled?: boolean
  onClick?: (e: React.MouseEvent) => void
  children: React.ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-700 transition-colors hover:bg-ink-100 disabled:pointer-events-none disabled:opacity-35 ${
        active ? 'bg-brand-50 text-brand-600 hover:bg-brand-100' : ''
      } ${className}`}
    >
      {children}
    </button>
  )
}

export function ToolbarDivider() {
  return <div className="mx-1 h-6 w-px shrink-0 bg-ink-200" />
}

// ───────────────────────────────────────────── slider with history gesture

export function GestureSlider({
  value,
  min,
  max,
  step = 1,
  onChange,
  className = '',
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  className?: string
}) {
  const begin = useEditor((s) => s.beginGesture)
  const end = useEditor((s) => s.endGesture)
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onPointerDown={() => begin()}
      onPointerUp={() => end()}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className={`h-1.5 w-full cursor-pointer appearance-none rounded-full bg-ink-200 accent-brand-600 ${className}`}
    />
  )
}

// ───────────────────────────────────────────── number input

export function NumberField({
  value,
  onCommit,
  min = -99999,
  max = 99999,
  step = 1,
  suffix,
  width = 64,
  label,
}: {
  value: number
  onCommit: (v: number) => void
  min?: number
  max?: number
  step?: number
  suffix?: string
  width?: number
  label?: string
}) {
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? String(Math.round(value * 100) / 100)

  const commit = (raw: string) => {
    const v = parseFloat(raw)
    if (!Number.isNaN(v)) onCommit(Math.max(min, Math.min(max, v)))
    setText(null)
  }

  return (
    <label className="flex items-center gap-1 rounded-lg border border-ink-200 bg-white px-2 py-1 text-xs text-ink-700 focus-within:border-brand-400">
      {label && <span className="text-ink-400">{label}</span>}
      <input
        type="text"
        inputMode="decimal"
        value={shown}
        style={{ width }}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value)
          if (e.key === 'ArrowUp') {
            e.preventDefault()
            onCommit(Math.min(max, value + step))
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            onCommit(Math.max(min, value - step))
          }
        }}
        className="bg-transparent text-right font-medium outline-none"
      />
      {suffix && <span className="text-ink-400">{suffix}</span>}
    </label>
  )
}

// ───────────────────────────────────────────── segmented control

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: React.ReactNode; title?: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex rounded-lg bg-ink-100 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          onClick={() => onChange(o.value)}
          className={`flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs font-medium transition-colors ${
            value === o.value ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ───────────────────────────────────────────── toast

let toastFn: ((msg: string) => void) | null = null

export function toast(msg: string) {
  toastFn?.(msg)
}

export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    toastFn = (m) => {
      setMsg(m)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setMsg(null), 2400)
    }
    return () => {
      toastFn = null
    }
  }, [])
  if (!msg) return null
  return createPortal(
    <div className="oab-pop pointer-events-none fixed bottom-20 left-1/2 z-[100] -translate-x-1/2 rounded-full bg-ink-950/90 px-4 py-2 text-sm font-medium text-white shadow-lg">
      {msg}
    </div>,
    document.body,
  )
}

// ───────────────────────────────────────────── modal

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 460,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  width?: number
}) {
  const t = useT()
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  if (!open) return null
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-ink-950/40 p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="oab-pop max-h-[85vh] overflow-auto rounded-2xl bg-white p-5 shadow-2xl oab-scroll"
        style={{ width }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-ink-900">{title}</h2>
          <button
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-400 hover:bg-ink-100 hover:text-ink-700"
            aria-label={t('Close')}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
