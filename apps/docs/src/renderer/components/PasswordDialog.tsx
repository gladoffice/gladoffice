// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace the React protection UI with a Svelte mount adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import PasswordDialogUi from '../../web-svelte/PasswordDialog.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { PasswordDialogProps } from '../../web-svelte/protection-props'
import { useI18n } from '../i18n/locale'

export function PasswordDialog(incoming: PasswordDialogProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(PasswordDialogUi, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
