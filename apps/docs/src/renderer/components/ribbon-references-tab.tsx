// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace the References React UI with a thin Svelte mount adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import ReferencesUi from '../../web-svelte/References.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { ReferencesProps } from '../../web-svelte/references-props'
import { useI18n } from '../i18n/locale'

type ReferencesTabProps = Omit<ReferencesProps, 'lang'>
const desktopZotero: NonNullable<ReferencesProps['onZoteroCommand']> = (command) =>
  window.desktop.zoteroCommand(command)
export function ReferencesTab(incoming: ReferencesTabProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() =>
    createComponentProps({
      ...incoming,
      lang,
      onZoteroCommand: incoming.onZoteroCommand ?? desktopZotero,
    }),
  )
  useEffect(() => {
    flushSync(() =>
      Object.assign(props, incoming, {
        lang,
        onZoteroCommand: incoming.onZoteroCommand ?? desktopZotero,
      }),
    )
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(ReferencesUi, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
