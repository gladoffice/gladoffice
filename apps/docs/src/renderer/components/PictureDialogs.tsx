// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: mount the Svelte picture dialogs until the editor root migrates.
import { useEffect, useRef, useState } from 'react'
import { flushSync, mount, unmount, type Component } from 'svelte'
import Crop from '../../web-svelte/CropDialog.svelte'
import Cutout from '../../web-svelte/CutoutDialog.svelte'
import { createComponentProps } from '../../web-svelte/component-props.svelte'
import type { PictureDialogProps } from '../../web-svelte/picture-dialog-model'
import { useI18n } from '../i18n/locale'
export { fitCropPreview } from '../../web-svelte/picture-dialog-model'

type Props = Omit<PictureDialogProps, 'lang'>
function PictureDialogAdapter({
  component,
  incoming,
}: {
  component: Component<PictureDialogProps>
  incoming: Props
}) {
  const { lang } = useI18n()
  const target = useRef<HTMLDivElement>(null)
  const [props] = useState(() => createComponentProps({ ...incoming, lang }))
  useEffect(() => {
    flushSync(() => Object.assign(props, incoming, { lang }))
  }, [props, incoming, lang])
  useEffect(() => {
    const instance = flushSync(() => mount(component, { target: target.current!, props }))
    return () => {
      void unmount(instance)
    }
  }, [component, props])
  return <div style={{ display: 'contents' }} ref={target} />
}
export function CropDialog(incoming: Props) {
  return <PictureDialogAdapter component={Crop} incoming={incoming} />
}
export function CutoutDialog(incoming: Props) {
  return <PictureDialogAdapter component={Cutout} incoming={incoming} />
}
