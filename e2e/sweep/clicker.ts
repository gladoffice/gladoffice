// SPDX-License-Identifier: Apache-2.0
// The UI sweep's clicking (docs/testing/ui-sweep.md, What it does): find the controls that
// open UI in the editor, click each, open each menu item that opens UI one level deep, and
// close everything again.
import type { Frame, Page } from '@playwright/test'
import { deniedReason, opensUi, type Control } from './deny'
import type { Kind } from '../web/helpers'
import { isIsland } from './samples'

/** where the editor lives: its frame and the selector of its root in that frame */
export interface Root {
  frame: Frame
  scope: string
  /** whether the File button is clear at rest, so that a cover over it means UI is open */
  coverCheck: boolean
}

export async function editorRoot(page: Page, kind: Kind): Promise<Root> {
  const id = await page.locator('.editor-panel:not([hidden])').getAttribute('id')
  const panel = `[id="${id}"]`
  let root: Root
  if (isIsland(kind)) {
    const host = page.locator(`${panel} iframe[data-editor-kind="${kind}"]`)
    const frame = await (await host.elementHandle())?.contentFrame()
    if (!frame) throw new Error(`no frame for ${kind}`)
    root = { frame, scope: 'body', coverCheck: false }
  } else {
    const scope = `${panel} .editor-page[data-editor-kind="${kind}"]`
    root = { frame: page.mainFrame(), scope, coverCheck: false }
  }
  root.coverCheck =
    (await root.frame.evaluate(coverOf, { scope: root.scope, close: false })) === 'clear'
  return root
}

/** a control found in the page, with the id the sweep gave it to find it again */
export interface Found extends Control {
  id: string
  /** stable across enumerations and reopenings: name, role, classes and its index */
  key: string
}

/**
 * Runs in the page: the visible, enabled controls inside `scope` (or `item` controls inside
 * the element marked `data-sweep-overlay=<within>`), each marked `data-sweep-id`.
 */
function listControls({
  scope,
  within,
  prefix,
  every = !within,
}: {
  scope: string
  within: string | null
  prefix: string
  /** a dialog's buttons and tabs too, not only a menu's items */
  every?: boolean
}): Omit<Found, 'key'>[] {
  const root = within
    ? document.querySelector(`[data-sweep-overlay="${within}"]`)
    : document.querySelector(scope)
  if (!root) return []
  const items = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]'
  const controls =
    'button, summary, a[href], [role="button"], [role="tab"], [aria-haspopup]:not([aria-haspopup="false"])'
  const selector = !every ? items : within ? `${items}, ${controls}` : controls
  const found: Omit<Found, 'key'>[] = []
  // ids are never reused: an element marked earlier keeps its mark when it hides
  let n = Number(document.documentElement.getAttribute('data-sweep-ids') ?? 0)
  for (const el of root.querySelectorAll(selector)) {
    if (el.closest(':disabled, [aria-disabled="true"], [inert], [hidden]')) continue
    if (!within && el.closest('[data-sweep-overlay]')) continue
    const check = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility
    if (check && !check.call(el, { opacityProperty: true, visibilityProperty: true })) continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) continue
    const labelledBy = el.getAttribute('aria-labelledby')
    const name = (
      el.getAttribute('aria-label') ??
      (labelledBy ? document.getElementById(labelledBy)?.textContent : null) ??
      ((el as HTMLElement).innerText || el.getAttribute('title') || '')
    )
      .replace(/\s+/g, ' ')
      .trim()
    const attrs: Record<string, string> = {}
    for (const attr of el.attributes)
      if (
        attr.name.startsWith('data-') ||
        ['class', 'href', 'target', 'role', 'aria-haspopup', 'aria-expanded', 'title'].includes(
          attr.name,
        )
      )
        attrs[attr.name] = attr.value
    attrs.tag = el.tagName.toLowerCase()
    const id = `${prefix}${n++}`
    el.setAttribute('data-sweep-id', id)
    found.push({ id, name: name || (el.getAttribute('title') ?? ''), attrs })
  }
  document.documentElement.setAttribute('data-sweep-ids', String(n))
  return found
}

/** Runs in the page: the open menus and dialogs, each marked `data-sweep-overlay` */
function listOverlays(prefix: string): string[] {
  const open: string[] = []
  const selector =
    '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"], dialog[open], [popover]'
  let n = Number(document.documentElement.getAttribute('data-sweep-overlays') ?? 0)
  for (const el of document.querySelectorAll(selector)) {
    if (el.hasAttribute('popover') && !el.matches(':popover-open')) continue
    // a toast (a status popover) closes itself; Escape is not its way out
    if (el.matches('[role="status"], [role="alert"]')) continue
    const check = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility
    if (check && !check.call(el, { visibilityProperty: true })) continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) continue
    // a listbox inside an open menu or dialog belongs to it
    if (el.parentElement?.closest('[data-sweep-overlay]') && el.getAttribute('role') === 'listbox')
      continue
    if (!el.hasAttribute('data-sweep-overlay'))
      el.setAttribute('data-sweep-overlay', `${prefix}${n++}`)
    open.push(el.getAttribute('data-sweep-overlay')!)
  }
  document.documentElement.setAttribute('data-sweep-overlays', String(n))
  return open
}

/** the frames the sweep looks at: the page, and the editor's iframe when it has one */
const frames = (page: Page, root: Root) =>
  root.frame === page.mainFrame() ? [page.mainFrame()] : [page.mainFrame(), root.frame]

export interface Overlay {
  frame: Frame
  id: string
}

export async function overlays(page: Page, root: Root): Promise<Overlay[]> {
  const all: Overlay[] = []
  for (const [i, frame] of frames(page, root).entries()) {
    if (frame.isDetached()) continue
    const ids = await frame.evaluate(listOverlays, `f${i}o`).catch(() => [] as string[])
    all.push(...ids.map((id) => ({ frame, id })))
  }
  return all
}

const keyOf = (control: Omit<Found, 'key'>) =>
  [control.name, control.attrs.role ?? '', (control.attrs.class ?? '').replace(/\bs-\S+/g, '')]
    .join('|')
    .replace(/\s+/g, ' ')

function withKeys(list: Omit<Found, 'key'>[]): Found[] {
  const seen = new Map<string, number>()
  return list.map((control) => {
    const base = keyOf(control)
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return { ...control, key: `${base}#${n}` }
  })
}

/** the editor's controls at rest */
export async function topControls(root: Root): Promise<Found[]> {
  return withKeys(
    await root.frame.evaluate(listControls, { scope: root.scope, within: null, prefix: 't' }),
  )
}

/** the items of an open menu */
export async function menuItems(overlay: Overlay): Promise<Found[]> {
  return withKeys(
    await overlay.frame.evaluate(listControls, { scope: '', within: overlay.id, prefix: 'm' }),
  )
}

/** every control of an open menu, dialog or popover */
export async function overlayControls(overlay: Overlay): Promise<Found[]> {
  return withKeys(
    await overlay.frame.evaluate(listControls, {
      scope: '',
      within: overlay.id,
      prefix: 'd',
      every: true,
    }),
  )
}

/** the sweep may click it: it opens UI and is not on the deny-list */
export const clickable = (control: Control) => opensUi(control) && !deniedReason(control)

/**
 * A plain button that says nothing of what it does (many toolbars open their panels and
 * popovers without ARIA): tried after the ones that say so, when the deny-list lets it.
 * Links are left alone: they lead away.
 */
export const plain = (control: Control) =>
  !opensUi(control) &&
  !deniedReason(control) &&
  control.attrs.tag !== 'a' &&
  control.attrs.href === undefined &&
  control.name !== ''

export async function clickControl(frame: Frame, control: Found): Promise<void> {
  await frame.locator(`[data-sweep-id="${control.id}"]`).first().click({ timeout: 4000 })
}

/** the dialog's own Cancel or Close button, for a dialog that Escape leaves open */
async function cancelDialog(overlay: Overlay): Promise<boolean> {
  const dialog = overlay.frame.locator(`[data-sweep-overlay="${overlay.id}"]`)
  for (const name of [/^cancel$/i, /^close$/i, /^done$/i, /^not now$/i]) {
    const button = dialog.getByRole('button', { name }).first()
    if (await button.isVisible().catch(() => false)) {
      await button.click({ timeout: 2000 }).catch(() => undefined)
      return true
    }
  }
  return false
}

/**
 * Runs in the page: whether something covers the editor's File button (a preview or a mode
 * without a dialog role). With `close`, presses the cover's own Close, Cancel or Back.
 */
function coverOf({ scope, close }: { scope: string; close: boolean }): 'clear' | 'covered' {
  const area = document.querySelector(scope) ?? document.body
  const trigger = area.querySelector('.gladoffice-file-menu-trigger')
  if (!trigger) return 'clear'
  const r = trigger.getBoundingClientRect()
  const x = r.left + r.width / 2
  const y = r.top + r.height / 2
  // scrolled out of sight (a phone's toolbar row scrolls sideways): nothing to judge by
  for (let box: Element | null = trigger; box; box = box.parentElement) {
    const b = box === trigger ? null : box.getBoundingClientRect()
    if (b && getComputedStyle(box).overflowX !== 'visible')
      if (x < b.left || x > b.right || y < b.top || y > b.bottom) return 'clear'
  }
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return 'clear'
  const hit = r.width >= 1 ? document.elementFromPoint(x, y) : null
  if (hit && (hit === trigger || trigger.contains(hit))) return 'clear'
  if (!close) return 'covered'
  // the outermost box around the hit that does not hold the File button
  let cover: Element | null = hit
  while (cover?.parentElement && !cover.parentElement.contains(trigger)) cover = cover.parentElement
  const within = cover && area.contains(cover) ? cover : area
  const way = [...within.querySelectorAll('button, [role="button"]')].find((button) =>
    /^(close|cancel|done|back|exit|exit preview|close preview)$/i.test(
      (button.getAttribute('aria-label') ?? button.textContent ?? '').trim(),
    ),
  )
  ;(way as HTMLElement | undefined)?.click()
  return 'covered'
}

/** whether something the sweep opened still covers the editor */
export const covered = (root: Root) =>
  root.coverCheck
    ? root.frame
        .evaluate(coverOf, { scope: root.scope, close: false })
        .then((cover) => cover === 'covered')
        .catch(() => false)
    : Promise.resolve(false)

/**
 * Closes every overlay that was not open at rest, and whatever covers the editor: Escape, then
 * the dialog's or the cover's own Cancel or Close. False when something stays open.
 */
export async function closeOverlays(page: Page, root: Root, rest: Overlay[]): Promise<boolean> {
  const extra = async () =>
    (await overlays(page, root)).filter((o) => !rest.some((r) => r.id === o.id))
  for (let attempt = 0; attempt < 5; attempt++) {
    const open = await extra()
    const cover = await covered(root)
    if (!open.length && !cover) return true
    if (attempt < 2) await page.keyboard.press('Escape')
    else if (open.length) await cancelDialog(open[open.length - 1])
    else
      await root.frame.evaluate(coverOf, { scope: root.scope, close: true }).catch(() => undefined)
    await page.waitForTimeout(250)
  }
  return !(await extra()).length && !(await covered(root))
}
