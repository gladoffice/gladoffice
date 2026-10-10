// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import Component from '../../web-svelte/View.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'
import type { ViewTabProps } from '../view-controls'
export function ViewTab({ filePath, ...incoming }: ViewTabProps & { filePath: string | null }) {
  const { lang } = useI18n()
  const windowCommands = useMemo(
    () => ({
      openNew: () => window.desktop.openNewTab(filePath),
      list: () => window.desktop.listDocsTabs(),
      focus: (id: string) => window.desktop.focusDocsTab(id),
    }),
    [filePath],
  )
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang, windowCommands }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang, windowCommands }))
  }, [props, incoming, lang, windowCommands])
  useEffect(() => {
    const component = flushSync(() => mount(Component, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
