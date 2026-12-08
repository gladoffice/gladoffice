// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Color tool trigger + the suite's Word-style palette (@gladoffice/ui/svelte/ColorPicker.svelte,
 * the one the ribbon uses, mounted into this React panel),
 * anchored below its trigger via the `.menu-select` / `.sheets-color-pop` CSS
 * anchor pair. Used by the ribbon (swatch-letter trigger via `display`) and by
 * dialogs/panes (plain color-well trigger when `display` is omitted).
 *
 * Same outside-click/Escape/chrome-press closing as MenuSelect; no blur close —
 * opening the native "More Colors" dialog blurs the window and must not tear
 * the panel down while the OS picker is still open.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { mount, unmount } from 'svelte'
import ColorPicker from '@gladoffice/ui/svelte/ColorPicker.svelte'
import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
// module-level t (not useI18n): this dropdown also renders inside Univer's
// float-DOM React root, which lives outside our LocaleProvider; the module
// translator is kept in sync on every language switch and re-renders arrive
// with the host component
import { t } from './i18n/locale'

/// Portal wrapper for hosts inside Univer's float DOM (chart editor): the
/// float container is transformed and clips overflow, which breaks the CSS
/// anchor positioning — position the panel manually against the trigger's
/// viewport rect, clamped to the window (same escape as ChartContextMenu).
function PortalPop({
  anchor,
  popRef,
  children,
}: {
  readonly anchor: HTMLElement
  readonly popRef: React.RefObject<HTMLDivElement | null>
  readonly children: React.ReactNode
}): React.JSX.Element {
  useLayoutEffect(() => {
    const el = popRef.current
    if (!el) return undefined
    const place = (): void => {
      const r = anchor.getBoundingClientRect()
      const left = Math.min(Math.max(8, r.left), window.innerWidth - el.offsetWidth - 8)
      let top = r.bottom + 4
      if (top + el.offsetHeight > window.innerHeight - 8)
        top = Math.max(8, r.top - el.offsetHeight - 4)
      el.style.left = `${left}px`
      el.style.top = `${top}px`
    }
    place()
    // placed again when More Colors adds its square under the palette
    if (typeof ResizeObserver === 'undefined') return undefined
    const sizes = new ResizeObserver(place)
    sizes.observe(el)
    return () => sizes.disconnect()
  }, [anchor, popRef])
  return createPortal(
    <div ref={popRef} className="sheets-color-pop-portal">
      {children}
    </div>,
    document.body,
  )
}

/// The Svelte palette, mounted once per opening: a live "More Colors" pick must not
/// remount it, or the still-open native colour dialog would be torn down. The labels and
/// the current colour are those of the opening; the callbacks are always the latest.
function Palette(props: {
  readonly className: string | undefined
  readonly value: string
  readonly auto: string | undefined
  readonly onPick: (hex: string | null) => void
  readonly onMoreInput: (hex: string) => void
}): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  useLayoutEffect(() => {
    const { className, value, auto } = latest.current
    const app = mount(ColorPicker, {
      target: host.current!,
      props: {
        value,
        className,
        auto,
        themeColors: t('appThemeColors'),
        standardColors: t('appStandardColors'),
        moreColors: t('appMoreColors'),
        onPick: (hex: string | null) => latest.current.onPick(hex),
        onMoreInput: (hex: string) => latest.current.onMoreInput(hex),
      },
    })
    return () => void unmount(app)
  }, [])
  return <div ref={host} style={{ display: 'contents' }} />
}

export function ColorDropdown({
  label,
  'data-tip': tip,
  display,
  value,
  auto,
  disabled,
  portal,
  split,
  onPick,
}: {
  /// aria-label of the trigger
  readonly label: string
  readonly 'data-tip'?: string
  /// trigger content (glyph + color echo bar); omitted = plain color well
  readonly display?: React.ReactNode
  /// current color (#rrggbb)
  readonly value: string
  /// label of the automatic / no-fill entry; picking it emits null
  readonly auto?: string
  readonly disabled?: boolean
  /// render the panel in a body portal (for transformed/clipping hosts)
  readonly portal?: boolean
  /// Excel split button: the glyph applies the current color, a separate
  /// caret opens the palette (ribbon color tools)
  readonly split?: boolean
  readonly onPick: (hex: string | null) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    // capture phase (the default): the grid canvas stops mousedown propagation
    const offPress = onPressOutside(
      () => [wrapRef.current, popRef.current],
      () => setOpen(false),
    )
    window.addEventListener('keydown', onKey)
    return () => {
      offPress()
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={wrapRef} className={`menu-select${split ? ' color-split' : ''}`}>
      <button
        type="button"
        className={display ? 'color-tool' : 'color-well'}
        data-tip={tip}
        aria-label={label}
        aria-haspopup={split ? undefined : 'dialog'}
        aria-expanded={split ? undefined : open}
        disabled={disabled}
        style={display ? undefined : { background: value }}
        onClick={() => (split ? onPick(value) : setOpen((v) => !v))}
      >
        {display}
      </button>
      {split && (
        <button
          type="button"
          className={`color-tool-caret${open ? ' is-active' : ''}`}
          aria-label={`${label} options`}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
        >
          <svg
            className="chev"
            width="10"
            height="10"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M5.5 9.25 12 15.75l6.5-6.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
      {open &&
        (() => {
          const picker = (
            <Palette
              className={portal ? undefined : 'sheets-color-pop'}
              value={value}
              auto={auto}
              onPick={(hex) => {
                onPick(hex ? hex.toLowerCase() : null)
                setOpen(false)
              }}
              // apply live without closing: unmounting the native input would tear down
              // the still-open native color dialog
              onMoreInput={(hex) => onPick(hex.toLowerCase())}
            />
          )
          return portal && wrapRef.current ? (
            <PortalPop anchor={wrapRef.current} popRef={popRef}>
              {picker}
            </PortalPop>
          ) : (
            picker
          )
        })()}
    </div>
  )
}
