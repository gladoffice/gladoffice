// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: replace the Equation modal with a temporary Svelte mount adapter.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import Equation from '../../web-svelte/InsertEquation.svelte'
import Gallery from '../../web-svelte/InsertEquationGallery.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'
export {
  BUILTIN_EQUATIONS,
  insertEquationFromLatex,
  insertInlineEquationFromLatex,
  type MathEditTarget,
} from '../insert-equation'
export function EquationModal(incoming: Omit<ComponentProps<typeof Equation>, 'lang'>) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(Equation, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}

export function EquationGallery(incoming: Omit<ComponentProps<typeof Gallery>, 'lang'>) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(Gallery, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props])
  return <div style={{ display: 'contents' }} ref={target} />
}
