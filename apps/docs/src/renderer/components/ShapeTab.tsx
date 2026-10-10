// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import Component from '../../web-svelte/ShapeFormatTab.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { ShapeTabProps } from '../shape-tab-actions'
import { useI18n } from '../i18n/locale'
export function ShapeTab(incoming: ShapeTabProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(Component, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
