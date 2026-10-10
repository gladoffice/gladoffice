// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import FontGroupUi from '../../web-svelte/FontGroup.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { FontGroupProps } from '../../web-svelte/font-group-props'
import { useI18n } from '../i18n/locale'

export function FontGroup(incoming: Omit<FontGroupProps, 'lang'>) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(FontGroupUi, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
