// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import View from '../../web-svelte/ParagraphGroup.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { ParagraphGroupProps } from '../paragraph-group'

/** Mount once while the surrounding ribbon remains in React. */
export function ParagraphGroup(incoming: ParagraphGroupProps) {
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps(incoming))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming))
  }, [props, incoming])
  useEffect(() => {
    const component = flushSync(() => mount(View, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
