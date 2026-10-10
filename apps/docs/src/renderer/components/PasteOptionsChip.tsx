// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: mount Svelte paste options until the editor root is migrated.
import { useEffect, useRef, useState } from 'react'
import { mount, unmount } from 'svelte'
import type { Editor } from '@tiptap/core'
import { useI18n } from '../i18n/locale'
import PasteOptions from '../../web-svelte/PasteOptions.svelte'
import { createPasteOptionsProps } from '../../web-svelte/paste-options-props.svelte'

export function PasteOptionsChip({ editor }: { editor: Editor }) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createPasteOptionsProps({ editor, lang }))
  useEffect(() => {
    Object.assign(props, { editor, lang })
  }, [props, editor, lang])
  useEffect(() => {
    const component = mount(PasteOptions, { target: target.current!, props })
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div ref={target} />
}
