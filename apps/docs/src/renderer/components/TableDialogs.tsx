// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: retain table-dialog entry points as temporary Svelte mounting adapters.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import View from '../../web-svelte/TableCellsDialog.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'
import type { TableCellsDialogProps, TableDialogProps } from '../table-dialog-values'
export type { TableDialogKind } from '../table-dialog-values'

function TableDialog(incoming: TableCellsDialogProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(View, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
export function SplitCellsDialog(props: TableDialogProps) {
  return <TableDialog {...props} kind="splitCells" />
}
export function InsertCellsDialog(props: TableDialogProps & { sectionContentWidthPx: number }) {
  return <TableDialog {...props} kind="insertCells" />
}
export function DeleteCellsDialog(props: TableDialogProps) {
  return <TableDialog {...props} kind="deleteCells" />
}
export function CellMarginsDialog(props: TableDialogProps & { sectionContentWidthPx: number }) {
  return <TableDialog {...props} kind="cellMargins" />
}
