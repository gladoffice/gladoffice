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
   * transparent PNG in one undoable change.
   */
  $effect(() => {
    if (ui.dialog !== 'remove-background') return
    const picture = untrack(() => {
      if (editor.selection.length !== 1) return null
      const el = findElement(editor.page, editor.selection[0]!)
      return el?.type === 'image' && el.src ? el : null
    })
    if (!picture) return void (ui.dialog = null)
    const closed = new AbortController()
    void openRemoveBackground({
      src: picture.src,
      lang: () => locale.current,
      signal: closed.signal,
    }).then((result) => {
      if (closed.signal.aborted) return
      if (result) editor.updateElements([picture.id], { src: result.dataUrl })
      ui.dialog = null
    })
    return () => closed.abort()
  })
</script>
