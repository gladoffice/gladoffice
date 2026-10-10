// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: preserve list dialog entry points as temporary Svelte mount adapters.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import { useI18n } from '../i18n/locale'
import type { Lang } from '@gladoffice/i18n'
export type { ListDialogKind, BulletPicture } from '../list-dialog-model'
import type {
  DefineBulletDialogProps,
  DefineNumberFormatDialogProps,
  DefineMultilevelDialogProps,
  SetNumberingValueDialogProps,
  AdjustListIndentsDialogProps,
} from '../list-dialog-model'
import DefineBulletDialogView from '../../web-svelte/DefineBulletDialog.svelte'
import DefineNumberFormatDialogView from '../../web-svelte/DefineNumberFormatDialog.svelte'
import DefineMultilevelDialogView from '../../web-svelte/DefineMultilevelDialog.svelte'
import SetNumberingValueDialogView from '../../web-svelte/SetNumberingValueDialog.svelte'
import AdjustListIndentsDialogView from '../../web-svelte/AdjustListIndentsDialog.svelte'

function ListDialog<P extends { lang: Lang }>({
  view,
  incoming,
}: {
  view: Component<P>
  incoming: Omit<P, 'lang'>
}) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang } as P))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const component = flushSync(() => mount(view, { target: target.current!, props }))
    return () => {
      void unmount(component)
    }
  }, [props, view])
  return <div style={{ display: 'contents' }} ref={target} />
}
export function DefineBulletDialog(incoming: DefineBulletDialogProps) {
  return <ListDialog view={DefineBulletDialogView} incoming={incoming} />
}
export function DefineNumberFormatDialog(incoming: DefineNumberFormatDialogProps) {
  return <ListDialog view={DefineNumberFormatDialogView} incoming={incoming} />
}
export function DefineMultilevelDialog(incoming: DefineMultilevelDialogProps) {
  return <ListDialog view={DefineMultilevelDialogView} incoming={incoming} />
}
export function SetNumberingValueDialog(incoming: SetNumberingValueDialogProps) {
  return <ListDialog view={SetNumberingValueDialogView} incoming={incoming} />
}
export function AdjustListIndentsDialog(incoming: AdjustListIndentsDialogProps) {
  return <ListDialog view={AdjustListIndentsDialogView} incoming={incoming} />
}
