<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { openRemoveBackground } from '@gladoffice/cutout'
  import { untrack } from 'svelte'
  import { locale } from '../../i18n'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Picture Tools › Remove Background (docs/spec/editors.md, Remove Background): the shared
   * dialog (@gladoffice/cutout) for the selected picture; Apply replaces its source with the
   * transparent PNG in one undoable change. Edit picture (docs/spec/picture-editor.md, Hosts)
   * opens the picture editor the same way.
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
    const edited =
      kind === 'edit-picture'
        ? import('@gladoffice/picture-editor')
            .then(({ openPictureEditor }) => openPictureEditor(options))
            .then(async (result) => result && { dataUrl: await blobToDataUrl(result.blob) })
        : openRemoveBackground(options)
    void edited.then((result) => {
      if (closed.signal.aborted) return
      if (result) editor.updateElements([picture.id], { src: result.dataUrl })
      ui.dialog = null
    })
    return () => closed.abort()
  })

  function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  }
</script>
