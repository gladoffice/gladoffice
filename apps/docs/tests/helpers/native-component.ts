// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount, type Component } from 'svelte'
import { createComponentProps } from '../../src/web-svelte/component-props.svelte'

export function renderNative<P extends object>(
  component: Component<P>,
  incoming: P,
  container = document.body.appendChild(document.createElement('div')),
) {
  const props = createComponentProps(incoming)
  const instance = flushSync(() => mount(component, { target: container, props }))
  let disposed = false
  return {
    container,
    props,
    update(next: Partial<P>) {
      flushSync(() => Object.assign(props, next))
    },
    async unmount() {
      if (disposed) return
      disposed = true
      await unmount(instance)
      container.remove()
    },
  }
}
