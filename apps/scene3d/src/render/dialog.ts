// SPDX-License-Identifier: Apache-2.0
/**
 * The Render picture dialog (docs/spec/scene3d.md, Rendering a picture): the editor loads
 * this module on use and mounts the dialog into its own element.
 */
import { mount, unmount } from 'svelte'
import type { Picture, RenderOptions, RenderSource } from '@gladoffice/scene3d-core/render'
import RenderDialog from './RenderDialog.svelte'
import type { RenderStrings } from './strings.en'

export type { RenderStrings } from './strings.en'

export interface RenderDialogOptions {
  /** the element the dialog covers (positioned: the dialog is `position: absolute`) */
  target: HTMLElement
  strings: RenderStrings
  /** what to render, read when Render is pressed */
  source: RenderSource | (() => RenderSource)
  /** the finished picture; the dialog closes once this returns or resolves */
  onPicture: (bytes: Uint8Array, mimeType: string, extension: string) => void | Promise<void>
  onClose: () => void
  /** the renderer (tests pass their own); `renderPicture` by default */
  render?: (source: RenderSource, options: RenderOptions) => Promise<Picture>
}

export function openRenderDialog(options: RenderDialogOptions): { close: () => void } {
  let open = true
  const close = () => {
    if (!open) return
    open = false
    void unmount(component)
    options.onClose()
  }
  const component = mount(RenderDialog, {
    target: options.target,
    props: {
      strings: options.strings,
      source: options.source,
      onPicture: options.onPicture,
      render: options.render,
      onClose: close,
    },
  })
  return { close }
}
