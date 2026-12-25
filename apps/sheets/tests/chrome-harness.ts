// SPDX-License-Identifier: Apache-2.0
// Mounts a piece of the Svelte chrome in jsdom with a stub controller.
import { flushSync, mount, unmount, type Component } from 'svelte'
import { vi } from 'vitest'
import { chromeContext } from '../src/chrome/context'
import { SheetsChrome } from '../src/chrome/store.svelte'
import { EMPTY_SNAPSHOT, type ChromeActions, type ChromeSnapshot } from '../src/chrome/types'

export interface Mounted {
  readonly chrome: SheetsChrome
  readonly target: HTMLElement
  /** Every command the chrome handed to the controller. */
  readonly commands: string[]
  destroy(): void
}

export function mountChromePart<Props extends Record<string, unknown>>(
  component: Component<Props>,
  props: Props,
  options: {
    actions?: Partial<ChromeActions>
    snapshot?: Partial<ChromeSnapshot>
    lang?: SheetsChrome['lang']
  } = {},
): Mounted {
  const chrome = new SheetsChrome(options.lang ?? 'en')
  const commands: string[] = []
  const fallback = (name: string) => () => {
    throw new Error(`unexpected controller call: ${name}`)
  }
  chrome.actions = new Proxy(
    {
      command: (command: string) => void commands.push(command),
      isCellEditing: () => false,
      routeShortcut: () => false,
      // once a workbook is open, and after every choice from a ribbon menu
      focusGrid: () => {},
      ...options.actions,
    } as ChromeActions,
    { get: (target, name) => target[name as keyof ChromeActions] ?? fallback(String(name)) },
  )
  chrome.publish({ ...EMPTY_SNAPSHOT, openingWorkbook: false, ...options.snapshot })
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(component, { target, props, context: chromeContext(chrome) })
  flushSync()
  return {
    chrome,
    target,
    commands,
    destroy() {
      void unmount(app)
      flushSync()
      target.remove()
    },
  }
}

export const keydown = (target: EventTarget, init: KeyboardEventInit): boolean =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))

export const click = (element: Element): void => {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  flushSync()
}

/** The open dialog's card, once its body (a chunk loaded on first open) has rendered. */
export const dialogCard = (target: ParentNode = document): Promise<HTMLElement> =>
  vi.waitFor(() => {
    const card = target.querySelector<HTMLElement>('[role="dialog"]')
    if (!card) throw new Error('The dialog card has not loaded yet.')
    return card
    // the first import of a body compiles it (the Icons catalogue takes seconds)
  }, 15_000)
