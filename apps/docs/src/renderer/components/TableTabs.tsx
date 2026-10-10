// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import Design from '../../web-svelte/TableDesign.svelte'
import Layout from '../../web-svelte/TableLayout.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'
import type { TableDesignProps, TableLayoutProps } from '../table-ribbon-props'

export function TableDesignTab(incoming: TableDesignProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const instance = flushSync(() => mount(Design, { target: target.current!, props }))
    return () => {
      void unmount(instance)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
export function TableLayoutTab(incoming: TableLayoutProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const instance = flushSync(() => mount(Layout, { target: target.current!, props }))
    return () => {
      void unmount(instance)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
