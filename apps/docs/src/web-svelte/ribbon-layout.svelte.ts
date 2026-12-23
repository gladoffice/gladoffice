// SPDX-License-Identifier: Apache-2.0
import { onMount, tick, untrack } from 'svelte'
import { onFontsLoaded } from '@gladoffice/platform/font-loads'
import { isComposing } from '@gladoffice/ui/composing'
import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
import type { RibbonDensity } from '../renderer/ribbon-density'

interface Group {
  node: HTMLElement
  key: string
  label: string
}
interface LayoutContext {
  id: string
  root(): HTMLElement
  body(): HTMLElement
  content(): HTMLElement
  tab(): string
  density(): RibbonDensity
  language(): string
  label(node: HTMLElement): string
  closeDropdown(): void
  hasDropdown(): boolean
}
const GROUPS = '.ribbon-group, .table-tool-group'
const PANELS = '[data-rb-panel], .gs-dd-pop'
const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'

/**
 * The control a ribbon panel opens under: the first button or input beside it, never one inside
 * it. A panel rendered in a menu's display: contents wrapper looks one level further out.
 */
export function panelAnchor(panel: HTMLElement): HTMLElement | null {
  for (let node = panel.parentElement; node; node = node.parentElement) {
    const anchor = [...node.querySelectorAll<HTMLElement>('button, input')].find(
      (control) => !panel.contains(control),
    )
    if (anchor) return anchor
  }
  return panel.parentElement
}

/** Fold complete groups without cloning or moving a component's DOM. */
export function createRibbonLayout(context: LayoutContext) {
  let folded = $state.raw<Group[]>([])
  let open = $state.raw<Group | null>(null)
  let autoCompact = $state(false)
  let mounted = false
  let generation = 0
  let groups: Group[] = []
  let sequence = 0
  const identities = new WeakMap<HTMLElement, string>()
  let launcher: HTMLButtonElement | null = null
  // a fit takes every fold button out of the page: the key of the one that gets the focus back
  let refocus: string | null = null

  function bounds() {
    const rect = context.root().getBoundingClientRect()
    return {
      left: Math.max(6, rect.width ? rect.left + 6 : 6),
      right: Math.min(window.innerWidth - 6, rect.width ? rect.right - 6 : window.innerWidth - 6),
      bottom: window.innerHeight - 6,
    }
  }
  function position(node: HTMLElement, anchor: HTMLElement) {
    const area = bounds()
    const trigger = anchor.getBoundingClientRect()
    const naturalHeight = node.scrollHeight || node.getBoundingClientRect().height
    const below = area.bottom - trigger.bottom - 4
    const above = trigger.top - 10
    const placeBelow = below >= Math.min(naturalHeight, 160) || below >= above
    node.style.maxWidth = `${Math.max(1, area.right - area.left)}px`
    node.style.maxHeight = `${Math.max(1, placeBelow ? below : above)}px`
    const rect = node.getBoundingClientRect()
    const left = context.root().dir === 'rtl' ? trigger.right - rect.width : trigger.left
    node.style.left = `${Math.max(area.left, Math.min(left, area.right - rect.width))}px`
    node.style.top = `${Math.max(6, Math.min(placeBelow ? trigger.bottom + 4 : trigger.top - rect.height - 4, area.bottom - rect.height))}px`
  }
  function positionPanels() {
    for (const panel of context.content().querySelectorAll<HTMLElement>(PANELS)) {
      const anchor = panelAnchor(panel)
      if (!anchor) continue
      panel.classList.add('docs-ribbon-panel')
      position(panel, anchor)
    }
  }
  function clearGroup(group: Group) {
    group.node.classList.remove('docs-ribbon-group-folded', 'docs-ribbon-group-open')
    for (const name of ['left', 'top', 'max-width', 'max-height'])
      group.node.style.removeProperty(name)
  }
  function close(restore = false) {
    open?.node.classList.remove('docs-ribbon-group-open')
    open = null
    if (restore && launcher?.isConnected) launcher.focus({ preventScroll: true })
    launcher = null
  }
  async function toggle(group: Group, trigger: HTMLButtonElement, keyboard: boolean) {
    if (open === group) {
      close(true)
      return
    }
    close()
    context.closeDropdown()
    open = group
    launcher = trigger
    group.node.classList.add('docs-ribbon-group-open')
    position(group.node, trigger)
    await tick()
    if (open !== group) return
    position(group.node, trigger)
    if (keyboard) group.node.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true })
  }
  function collect(): Group[] {
    return [...context.content().querySelectorAll<HTMLElement>(GROUPS)]
      .filter((node) => !node.parentElement?.closest(GROUPS))
      .map((node) => {
        let key = identities.get(node)
        if (!key) {
          key = `${context.tab()}-${sequence++}`
          identities.set(node, key)
        }
        node.id ||= `${context.id}-group-${key}`
        node.dataset.ribbonGroup = key
        const label =
          node.dataset.ribbonLabel ??
          node.querySelector('.ribbon-group-label')?.textContent?.trim() ??
          context.label(node)
        // a named group for assistive tech and for command search's paths (command-search.md)
        node.setAttribute('role', 'group')
        node.setAttribute('aria-label', label)
        return { node, key, label }
      })
  }
  const foldButton = (key: string) =>
    context.root().querySelector<HTMLButtonElement>(`[data-ribbon-fold="${key}"]`)
  async function fit() {
    if (!mounted) return
    const current = ++generation
    const focused = document.activeElement
    if (focused !== document.body)
      refocus = (focused instanceof HTMLElement && focused.dataset.ribbonFold) || null
    const previousOpen =
      open?.node ?? groups.find((group) => focused && group.node.contains(focused))?.node
    const previousLauncher = launcher
    groups.forEach(clearGroup)
    groups = collect()
    folded = []
    autoCompact = false
    await tick()
    if (generation !== current) return
    const body = context.body()
    if (!body.clientWidth || context.density() === 'collapsed') {
      refocus = null
      return
    }
    const overflow = () => body.scrollWidth > body.clientWidth + 1
    if (context.density() === 'full' && overflow()) {
      autoCompact = true
      await tick()
      if (generation !== current) return
    }
    const next: Group[] = []
    for (const group of [...groups].reverse()) {
      if (!overflow()) break
      group.node.classList.add(
        'docs-ribbon-group-folded',
        ...(group.node === previousOpen ? ['docs-ribbon-group-open'] : []),
      )
      next.unshift(group)
      folded = [...next]
      await tick()
      if (generation !== current) return
    }
    open = folded.find((group) => group.node === previousOpen) ?? null
    launcher = open
      ? previousLauncher?.isConnected && previousLauncher.dataset.ribbonFold === open.key
        ? previousLauncher
        : foldButton(open.key)
      : null
    if (open && launcher?.isConnected) {
      open.node.classList.add('docs-ribbon-group-open')
      position(open.node, launcher)
    }
    if (refocus && document.activeElement === document.body)
      foldButton(refocus)?.focus({ preventScroll: true })
    refocus = null
    positionPanels()
  }
  $effect(() => {
    context.tab()
    context.density()
    context.language()
    untrack(() => {
      void fit()
    })
  })
  onMount(() => {
    mounted = true
    let width = -1
    const resize = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width ?? context.body().clientWidth
      if (next !== width) {
        width = next
        void fit()
      }
    })
    resize.observe(context.body())
    const mutations = new MutationObserver((records) => {
      const structural = records.some((record) =>
        [...record.addedNodes, ...record.removedNodes].some(
          (node) => node instanceof Element && (node.matches(GROUPS) || node.querySelector(GROUPS)),
        ),
      )
      if (structural) void fit()
      else positionPanels()
    })
    mutations.observe(context.content(), { childList: true, subtree: true })
    const onResize = () => {
      void fit()
    }
    const onKey = (event: KeyboardEvent) => {
      if (!open || isComposing(event) || event.defaultPrevented) return
      if (event.key === 'Escape') {
        if (context.hasDropdown()) return
        event.preventDefault()
        close(true)
      } else if (event.key === 'Tab') {
        const controls = [...open.node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
          (node) => node.tabIndex >= 0 && !node.closest('[hidden]'),
        )
        if (!controls.length) return
        const index = controls.indexOf(document.activeElement as HTMLElement)
        if (
          index < 0 ||
          (!event.shiftKey && index === controls.length - 1) ||
          (event.shiftKey && index === 0)
        ) {
          event.preventDefault()
          controls[event.shiftKey ? controls.length - 1 : 0].focus()
        }
      }
    }
    const onBlur = () => close()
    const offPress = onPressOutside(
      () => [open?.node, launcher],
      () => {
        if (open) close()
      },
      { doc: document },
    )
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', onBlur)
    window.addEventListener('resize', onResize)
    const stopFonts = onFontsLoaded(onResize)
    void fit()
    return () => {
      mounted = false
      ++generation
      close()
      groups.forEach(clearGroup)
      resize.disconnect()
      mutations.disconnect()
      offPress()
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('resize', onResize)
      stopFonts()
    }
  })
  return {
    get folded() {
      return folded
    },
    get open() {
      return open
    },
    get autoCompact() {
      return autoCompact
    },
    toggle,
    close,
    fit,
  }
}
