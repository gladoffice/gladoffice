// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: retain the public API as a temporary Svelte mounting adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import View from '../../web-svelte/TablePropertiesDialog.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'
import type { TablePropertiesDialogProps } from '../table-dialog-values'
export {
  TABLE_AUTO_FIT_OPTIONS,
  tableValueOf,
  applyTableValue,
  rowPatchFor,
  type TablePropertiesTab,
  type TableValue,
  type RowValue,
} from '../table-dialog-values'

export function TablePropertiesDialog(incoming: TablePropertiesDialogProps) {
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
