// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import StyleGallery from '../../web-svelte/StyleGallery.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'

/** Mount the Svelte group until the complete ribbon changes frameworks. */
export function StylesGroup(incoming: ComponentProps<typeof StyleGallery>) {
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps(incoming))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming))
  }, [props, incoming])
  useEffect(() => {
    const component = flushSync(() => mount(StyleGallery, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div className="ribbon-group ribbon-group-styles" ref={target} />
}
