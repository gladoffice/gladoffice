// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: preserve the FieldDialog entry point as a temporary Svelte mount adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import { useI18n } from '../i18n/locale'
import type { FieldDialogProps } from '../field-prompt-props'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import FieldDialogView from '../../web-svelte/FieldDialog.svelte'

export function FieldDialog(incoming: FieldDialogProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(FieldDialogView, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
