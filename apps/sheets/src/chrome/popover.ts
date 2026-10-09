// SPDX-License-Identifier: Apache-2.0
import { installPopoverDismiss } from '@gladoffice/ui'

/**
 * Dismissal for the chrome's popovers while one is open: a press outside the
 * given roots, window blur, a shell chrome press, or Escape closes it. Returns
 * the teardown, so it fits a `$effect`.
 */
export function dismissPopover(
  close: () => void,
  inside: () => ReadonlyArray<Element | null | undefined>,
  options: { blur?: boolean } = {},
): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close()
  }
  window.addEventListener('keydown', onKey)
  if (options.blur === false) {
    // The colour palette's "More Colors" opens the OS picker, which blurs the
    // window: the panel must survive that, so only presses and Escape close it.
    const onDown = (event: Event): void => {
      const target = event.target as Node
      if (!inside().some((root) => root?.contains(target))) close()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }
  const teardown = installPopoverDismiss(close, { inside })
  return () => {
    window.removeEventListener('keydown', onKey)
    teardown()
  }
}
