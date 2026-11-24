// SPDX-License-Identifier: Apache-2.0
/**
 * Opens the content preview dialog (svelte/ContentPreviewDialog.svelte) at the end of the
 * page, outside any editor panel, so it shows whichever tab is in front; it loads on use
 * and is removed when closed (docs/spec/architecture.md, Outside content).
 */
import type { ContentPage } from './content-frame'

export async function openContentPreview(options: {
  title: string
  closeLabel: string
  page: Extract<ContentPage, 'svg-run' | 'lottie'>
  message: Record<string, unknown>
}): Promise<void> {
  const [{ mount, unmount }, { default: ContentPreviewDialog }] = await Promise.all([
    import('svelte'),
    import('./svelte/ContentPreviewDialog.svelte'),
  ])
  const host = document.body.appendChild(document.createElement('div'))
  const dialog = mount(ContentPreviewDialog, {
    target: host,
    props: {
      ...options,
      onClose: () => {
        void unmount(dialog)
        host.remove()
      },
    },
  })
}
