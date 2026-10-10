// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: mount the Svelte ink layer until the editor root migrates.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import InkLayer from '../../web-svelte/InkOverlay.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'

export function InkOverlay(incoming: ComponentProps<typeof InkLayer>) {
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps(incoming))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming))
  }, [props, incoming])
  useEffect(() => {
    const component = flushSync(() => mount(InkLayer, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
