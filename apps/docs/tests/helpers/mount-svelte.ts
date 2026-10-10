// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount, type Component } from 'svelte'
import { createComponentProps } from '../../src/web-svelte/component-props.svelte'

/** Mount the production Svelte component with caller-owned, shallow reactive props. */
export function mountSvelte<P extends object>(component: Component<P>, initial: NoInfer<P>) {
  const container = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps(initial)
  const instance = flushSync(() => mount(component, { target: container, props }))
  let mounted = true
  return {
    container,
    props,
    update(next: Partial<P>) {
      flushSync(() => Object.assign(props, next))
    },
    cleanup() {
      if (!mounted) return
      mounted = false
      // No outros are requested, so destruction and listener cleanup run synchronously.
      flushSync(() => void unmount(instance))
      container.remove()
    },
  }
}
