<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The library browser in the picture editor (docs/spec/image-editor.md, Image library;
     gallery-frame.md, The image library browser): a modal dialog of the template gallery's
     size around the picture browser, headed with the command's name (Insert from image
     library). A click or Enter chooses; Close, Escape and the backdrop leave. -->
<script lang="ts">
  import '@gladoffice/ui/gallery-dialog.css'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'
  import type { Key } from '../i18n'
  import type { DialogProps } from '../tools/context'
  import PictureBrowser from './PictureBrowser.svelte'
  import type { LibraryPick } from './source'

  let {
    ctx,
    close,
    command,
    onChoose,
  }: DialogProps & {
    /** the menu command that opened it: its name is the heading */
    command: Key
    onChoose: (pick: LibraryPick) => void | Promise<void>
  } = $props()

  /** the picture being placed */
  let busy = $state<string | null>(null)

  async function onpick(pick: LibraryPick) {
    busy = pick.name
    try {
      await onChoose(pick)
    } catch {
      ctx.notice(ctx.t('libraryFailed'))
    } finally {
      busy = null
    }
    close()
  }
</script>

<dialog
  class="gallery-dialog pe-library"
  aria-label={ctx.t(command)}
  use:modal={close}
  onclick={(e) => {
    if (onBackdrop(e.currentTarget, e)) close()
  }}
  data-pe-library
>
  <button
    type="button"
    class="gallery-dialog-close gladoffice-dialog-close"
    aria-label={ctx.t('close')}
    title={ctx.t('close')}
    onclick={close}
    data-close
    data-pe-library-close
  ></button>
  <div class="gallery-dialog-body">
    <PictureBrowser lang={ctx.lang ?? 'en'} heading={ctx.t(command)} {busy} {onpick} />
  </div>
</dialog>
