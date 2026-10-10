// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace the React navigation/find surface with a temporary Svelte mounting adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import FindView from '../../web-svelte/Find.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'

export function FindPanel(incoming: Omit<ComponentProps<typeof FindView>, 'lang'>) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(FindView, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}

export { findMatches, type FindTab } from '../find-panel-actions'
export { foldCase } from '@gladoffice/docs-core/editor/find'
