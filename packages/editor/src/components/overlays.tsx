import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { useT } from '../i18n'

/**
 * App-wide overlays: toasts (optionally with an action such as "Undo"),
 * promise-based confirm/choice dialogs and the right-click context menu.
 *
 * State lives in one small store so any code — store actions, keyboard
 * shortcuts, the host web app — can open them. `OverlayHost` renders them;
 * it may be mounted more than once (web app root + editor shell) and only the
 * first mounted instance draws, so nothing ever shows twice.
 */

// ───────────────────────────────────────────── state

export interface ToastAction {
  label: string
  onClick: () => void
}

interface ToastState {
  id: number
  message: string
  action?: ToastAction
}

export interface DialogChoice<T extends string = string> {
  id: T
  label: string
  /** the highlighted default action */
  primary?: boolean
  danger?: boolean
  hint?: string
}

interface DialogState {
  title: string
  message?: string
  choices: DialogChoice[]
  resolve: (id: string | null) => void
}

export type MenuItem =
  | {
      label: string
      shortcut?: string
      onClick: () => void
      disabled?: boolean
      danger?: boolean
    }
  | 'divider'

interface MenuState {
  x: number
  y: number
  items: MenuItem[]
}

interface OverlayStore {
  toast: ToastState | null
  dialog: DialogState | null
  menu: MenuState | null
  hosts: number[]
}

const useOverlays = create<OverlayStore>(() => ({
  toast: null,
  dialog: null,
  menu: null,
  hosts: [],
}))

// ───────────────────────────────────────────── imperative API

let toastSeq = 0
let toastTimer: ReturnType<typeof setTimeout> | null = null

/** Show a short message; pass an action for things like "Undo". */
export function toast(message: string, opts: { action?: ToastAction; duration?: number } = {}) {
  const id = ++toastSeq
  useOverlays.setState({ toast: { id, message, action: opts.action } })
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(
    () => {
      if (useOverlays.getState().toast?.id === id) useOverlays.setState({ toast: null })
    },
    opts.duration ?? (opts.action ? 5000 : 2400),
  )
}

/** Ask the user to pick one of several actions. Resolves null on dismiss. */
export function choiceDialog<T extends string>(opts: {
  title: string
  message?: string
  choices: DialogChoice<T>[]
}): Promise<T | null> {
  return new Promise((resolve) => {
    // a still-open dialog is dismissed by the new one
    useOverlays.getState().dialog?.resolve(null)
    useOverlays.setState({
      dialog: {
        title: opts.title,
        message: opts.message,
        choices: opts.choices,
        resolve: (id) => resolve(id as T | null),
      },
    })
  })
}

/** Yes/no confirmation. Resolves true only when confirmed. */
export async function confirmDialog(opts: {
  title: string
  message?: string
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
}): Promise<boolean> {
  const id = await choiceDialog({
    title: opts.title,
    message: opts.message,
    choices: [
      { id: 'cancel', label: opts.cancelLabel },
      { id: 'ok', label: opts.confirmLabel, primary: true, danger: opts.danger },
    ],
  })
  return id === 'ok'
}

/** Informational dialog with a single button. */
export async function alertDialog(opts: {
  title: string
  message?: string
  okLabel: string
}): Promise<void> {
  await choiceDialog({
    title: opts.title,
    message: opts.message,
    choices: [{ id: 'ok', label: opts.okLabel, primary: true }],
  })
}

export function showContextMenu(x: number, y: number, items: MenuItem[]) {
  // drop leading/trailing/double dividers produced by conditional items
  const clean: MenuItem[] = []
  for (const item of items) {
    if (item === 'divider' && (!clean.length || clean[clean.length - 1] === 'divider')) continue
    clean.push(item)
  }
  while (clean[clean.length - 1] === 'divider') clean.pop()
  if (!clean.length) return
  useOverlays.setState({ menu: { x, y, items: clean } })
}

export function closeContextMenu() {
  useOverlays.setState({ menu: null })
}

// ───────────────────────────────────────────── host

let hostSeq = 0

export function OverlayHost() {
  const [hostId] = useState(() => ++hostSeq)
  const primary = useOverlays((s) => s.hosts[0] === hostId)

  useEffect(() => {
    useOverlays.setState((s) => ({ hosts: [...s.hosts, hostId] }))
    return () => useOverlays.setState((s) => ({ hosts: s.hosts.filter((h) => h !== hostId) }))
  }, [hostId])

  if (!primary) return null
  return (
    <>
      <ToastView />
      <DialogView />
      <MenuView />
    </>
  )
}

function ToastView() {
  const toastState = useOverlays((s) => s.toast)
  if (!toastState) return null
  const { action } = toastState
  return createPortal(
    <div
      key={toastState.id}
      role="status"
      className="oab-pop fixed bottom-20 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-3 rounded-full bg-ink-950/90 py-2 pl-4 text-sm font-medium text-white shadow-lg"
      style={{ paddingRight: action ? 6 : 16, pointerEvents: action ? 'auto' : 'none' }}
    >
      <span>{toastState.message}</span>
      {action && (
        <button
          type="button"
          onClick={() => {
            useOverlays.setState({ toast: null })
            action.onClick()
          }}
          className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-white/25"
        >
          {action.label}
        </button>
      )}
    </div>,
    document.body,
  )
}

function DialogView() {
  const t = useT()
  const dialog = useOverlays((s) => s.dialog)
  const primaryRef = useRef<HTMLButtonElement>(null)

  const finish = (id: string | null) => {
    const d = useOverlays.getState().dialog
    useOverlays.setState({ dialog: null })
    d?.resolve(id)
  }

  useEffect(() => {
    if (!dialog) return
    primaryRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        finish(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [dialog])

  if (!dialog) return null
  const stacked = dialog.choices.length > 2 || dialog.choices.some((c) => c.hint)
  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-ink-950/40 p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) finish(null)
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={dialog.title}
        className="oab-pop w-full max-w-[420px] rounded-2xl bg-white p-5 shadow-2xl"
      >
        <h2 className="text-base font-bold text-ink-900">{dialog.title}</h2>
        {dialog.message && (
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-500">
            {dialog.message}
          </p>
        )}
        <div className={`mt-5 flex gap-2 ${stacked ? 'flex-col' : 'justify-end'}`}>
          {dialog.choices.map((c) => (
            <button
              key={c.id}
              ref={c.primary ? primaryRef : undefined}
              type="button"
              onClick={() => finish(c.id)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                stacked ? 'text-left' : ''
              } ${
                c.primary
                  ? c.danger
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'bg-brand-600 text-white hover:bg-brand-700'
                  : 'border border-ink-200 text-ink-700 hover:bg-ink-50'
              }`}
            >
              {c.label}
              {c.hint && (
                <span
                  className={`mt-0.5 block text-xs font-normal ${c.primary ? 'text-white/80' : 'text-ink-400'}`}
                >
                  {c.hint}
                </span>
              )}
            </button>
          ))}
          {stacked && (
            <button
              type="button"
              onClick={() => finish(null)}
              className="mt-1 self-center text-xs font-medium text-ink-400 hover:text-ink-700"
            >
              {t('Cancel')}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function MenuView() {
  const menu = useOverlays((s) => s.menu)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })

  useLayoutEffect(() => {
    if (!menu) return
    const r = ref.current?.getBoundingClientRect()
    const w = r?.width ?? 220
    const h = r?.height ?? 300
    setPos({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - w - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - h - 8)),
    })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeContextMenu()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeContextMenu()
      }
    }
    const onBlur = () => closeContextMenu()
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('wheel', onBlur, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('wheel', onBlur)
    }
  }, [menu])

  if (!menu) return null
  return createPortal(
    <div
      ref={ref}
      role="menu"
      className="oab-pop fixed z-[96] min-w-[220px] rounded-xl border border-ink-100 bg-white py-1 shadow-[0_12px_40px_-8px_rgba(31,35,45,0.35)]"
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.items.map((item, i) =>
        item === 'divider' ? (
          <div key={`d${i}`} className="my-1 h-px bg-ink-100" />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              closeContextMenu()
              item.onClick()
            }}
            className={`flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-ink-50 disabled:pointer-events-none disabled:opacity-40 ${
              item.danger ? 'text-red-600' : 'text-ink-800'
            }`}
          >
            <span>{item.label}</span>
            {item.shortcut && (
              <span className="text-[11px] tabular-nums text-ink-400">{item.shortcut}</span>
            )}
          </button>
        ),
      )}
    </div>,
    document.body,
  )
}
