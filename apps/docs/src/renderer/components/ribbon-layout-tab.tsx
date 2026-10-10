// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace the React UI with a temporary Svelte mounting adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount } from 'svelte'
import View from '../../web-svelte/Layout.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'
import type { LayoutTabProps } from '../layout-ribbon-model'
export {
  MARGIN_PRESETS,
  PAPER_SIZES,
  paperSizeCaption,
  paperSizeKeyOf,
} from '../layout-ribbon-model'

export function LayoutTab(incoming: LayoutTabProps) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => {
      Object.assign(props, incoming, { lang })
    })
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(View, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
