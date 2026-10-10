// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace the React navigation/find surface with a temporary Svelte mounting adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import NavigationPagesView from '../../web-svelte/NavigationPages.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'

export function NavPageThumbs(incoming: Omit<ComponentProps<typeof NavigationPagesView>, 'lang'>) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() =>
      mount(NavigationPagesView, { target: target.current!, props }),
    )
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}

export {
  snapshotPages,
  pageIndexAtY,
  type ThumbPage,
  type ThumbSnapshot,
} from '../navigation-pages'
