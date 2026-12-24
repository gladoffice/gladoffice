<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { openRemoveBackground } from '@gladoffice/cutout'
  import { blobToDataUrl } from '@gladoffice/platform/base64'
  import { untrack } from 'svelte'
  import { locale, t } from '../../i18n'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { ui } from '../uiState.svelte'
  import { linkHost } from '../../media/link-host'
  import { imageEditor } from '../../host/capabilities'
  import { errorToast } from '../overlays.svelte'

  /**
   * Picture Tools › Remove Background (docs/spec/editors.md, Remove Background): the shared
   * dialog (@gladoffice/cutout) for the selected picture; Apply replaces its source with the
   * transparent PNG in one undoable change. Edit picture (docs/spec/image-editor.md, Hosts)
   * opens the image editor the same way; its Open in a new tab opens the picture, with the
   * modal's changes, in a linked tab instead (docs/spec/image-editor.md, Linked tab).
   */

  $effect(() => {
    const kind = ui.dialog
    if (kind !== 'remove-background' && kind !== 'edit-picture') return
    const picture = untrack(() => {
      if (editor.selection.length !== 1) return null
      const el = findElement(editor.page, editor.selection[0]!)
      return el?.type === 'image' && el.src ? el : null
    })
    if (!picture) return void (ui.dialog = null)
    const closed = new AbortController()
    const options = { src: picture.src, lang: () => locale.current, signal: closed.signal }
    const openLinked = linkHost.openLinked
    const edited =
      kind === 'edit-picture'
        ? imageEditor()
            .then(({ openImageEditor }) =>
              openImageEditor(
                openLinked ? { ...options, openInTab: t('Open in a new tab') } : options,
              ),
            )
            .then(async (result) => {
              if (!result?.newTab || !openLinked)
                return result && { dataUrl: await blobToDataUrl(result.blob) }
              const { openLinkedPicture } = await import('../../media/linked')
              await openLinkedPicture(openLinked, picture.id, result)
              return null
            })
        : openRemoveBackground(options)
    void edited
      .then((result) => {
        if (closed.signal.aborted) return
        if (result) editor.updateElements([picture.id], { src: result.dataUrl })
        ui.dialog = null
      })
      .catch((error) => {
        if (closed.signal.aborted) return
        ui.dialog = null
        errorToast(t('The image could not be edited. Check your connection and try again.'), error)
      })
    return () => closed.abort()
  })
</script>
