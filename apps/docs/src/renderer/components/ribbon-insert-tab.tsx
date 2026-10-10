// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace Insert ribbon and dialogs with temporary Svelte mount adapters.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import Insert from '../../web-svelte/Insert.svelte'
import Dialog from '../../web-svelte/InsertDialog.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'

type RibbonProps = Omit<ComponentProps<typeof Insert>, 'lang'>
type DialogProps = Omit<ComponentProps<typeof Dialog>, 'lang' | 'kind'>
export function InsertTab(incoming: RibbonProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(Insert, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
function DialogAdapter(incoming: DialogProps & { kind: ComponentProps<typeof Dialog>['kind'] }) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(Dialog, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
export function BookmarkModal(props: DialogProps) {
  return <DialogAdapter {...props} kind="bookmark" />
}
export function CrossRefModal(props: DialogProps) {
  return <DialogAdapter {...props} kind="crossRef" />
}
export function ChartInsertModal(props: DialogProps) {
  return <DialogAdapter {...props} kind="chart" />
}
export function TableInsertModal(props: DialogProps) {
  return <DialogAdapter {...props} kind="table" />
}
export function LinkInsertModal(props: DialogProps) {
  return <DialogAdapter {...props} kind="link" />
}
