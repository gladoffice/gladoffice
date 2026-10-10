// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import Clipboard from '../../web-svelte/Clipboard.svelte'
import { createClipboardProps } from '../../web-svelte/clipboard-props.svelte'

/** Mount the Svelte group until the complete ribbon changes frameworks. */
export function ClipboardGroup(incoming: ComponentProps<typeof Clipboard>) {
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createClipboardProps(incoming))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming))
  }, [props, incoming])
  useEffect(() => {
    const component = flushSync(() => mount(Clipboard, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div className="ribbon-group" ref={target} />
}
