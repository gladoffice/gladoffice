// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import Component from '../../web-svelte/ImageViewer.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { ImageViewerProps } from '../image-viewer-model'
export function ImageViewer(incoming: ImageViewerProps) {
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps(incoming))
  useEffect(() => {
    flushSync(() =>
      Object.assign(
        props,
        {
          alt: undefined,
          lang: undefined,
          onSave: undefined,
          documentKey: undefined,
          returnFocus: undefined,
        },
        incoming,
      ),
    )
  }, [props, incoming])
  useEffect(() => {
    const component = flushSync(() => mount(Component, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
