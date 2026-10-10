// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace the React pane with a temporary Svelte mounting adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import StylesPaneView from '../../web-svelte/StylesPane.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'

export function StylesPane(incoming: Omit<ComponentProps<typeof StylesPaneView>, 'lang'>) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(StylesPaneView, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
