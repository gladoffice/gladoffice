// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace React print UI with a temporary Svelte mounting adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import Print from '../../web-svelte/Print.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'

type Props = { onClose(): void; setStatus(status: string): void }
export function PrintDialog(incoming: Props) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() =>
    createComponentProps({
      ...incoming,
      lang,
      previewRoot: () =>
        target.current?.closest('.app')?.querySelector<HTMLElement>('.pagination-preview') ?? null,
      print: (scale: number) => window.desktop.print(scale),
    }),
  )
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(Print, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
