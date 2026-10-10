// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: preserve context-menu exports as a temporary Svelte mount adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import { useI18n } from '../i18n/locale'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import ContextMenuView from '../../web-svelte/ContextMenu.svelte'
import type { EditorContextMenuProps } from '../context-menu-props'
export type { ContextMenuState, EditorContextMenuProps } from '../context-menu-props'
export { FontDialog } from './FontDialog'
export { ParagraphDialog } from './ParagraphDialog'
export { WRAP_OPTIONS } from '../wrap-options'

export function EditorContextMenu(incoming: EditorContextMenuProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(ContextMenuView, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
