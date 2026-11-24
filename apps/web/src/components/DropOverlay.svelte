<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { acceptDroppedFiles, acceptDroppedFolders } from '../lib/workspace.svelte'
  import { splitDrop } from '../dropped-folders'

  // A full-screen overlay during a drag keeps drops over editor frames in the
  // shell. In-frame drops are additionally forwarded by the island runtime.
  // While an element marked `data-file-drop` is on screen (in this page or the active
  // editor's frame), the overlay lets the drag through to it and hides itself over it
  // (docs/spec/shell.md, File drop zones).
  let depth = $state(0)
  /** the drag inside the active editor's frame, which the shell window does not see */
  let frameDepth = $state(0)
  let passThrough = $state(false)
  let overZone = $state(false)
  let releaseFrame: (() => void) | undefined
  const isFileDrag = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
  const ZONE = '[data-file-drop]'

  /** Shown, not under the `hidden` attribute of a panel or a closed dialog. */
  function shown(element: Element): boolean {
    const check = (element as Element & { checkVisibility?(): boolean }).checkVisibility
    return check ? check.call(element) : !element.closest('[hidden]')
  }
  const hasZone = (root: ParentNode) => [...root.querySelectorAll(ZONE)].some(shown)
  /** The documents of the editor frames on screen; frames of another origin are skipped. */
  function frameDocuments(): Document[] {
    return [...document.querySelectorAll('iframe')].filter(shown).flatMap((frame) => {
      try {
        return frame.contentDocument ? [frame.contentDocument] : []
      } catch {
        return []
      }
    })
  }
  function inZone(target: EventTarget | null): boolean {
    const node = target as Node | null
    const element = node?.nodeType === 1 ? (node as Element) : node?.parentElement
    return !!element?.closest(ZONE)
  }

  /** Watch the drag inside the frame holding a zone, so the overlay follows it there. */
  function watchFrame(frameDocument: Document): void {
    const view = frameDocument.defaultView
    if (!view) return
    const enter = (event: DragEvent) => {
      if (!isFileDrag(event)) return
      frameDepth += 1
      overZone = inZone(event.target)
    }
    // The island runtime stops a drop it forwards before this frame listener hears it,
    // and a drop from outside the browser has no dragend: a drag goes on only while
    // dragover keeps firing (every few hundred milliseconds at most).
    let quiet: ReturnType<typeof setTimeout> | undefined
    const over = (event: DragEvent) => {
      if (!isFileDrag(event)) return
      overZone = inZone(event.target)
      clearTimeout(quiet)
      quiet = setTimeout(() => {
        if (depth === 0) reset()
      }, 1000)
    }
    const leave = () => (frameDepth = Math.max(0, frameDepth - 1))
    const drop = () => reset()
    view.addEventListener('dragenter', enter, true)
    view.addEventListener('dragover', over, true)
    view.addEventListener('dragleave', leave, true)
    view.addEventListener('drop', drop, true)
    releaseFrame = () => {
      clearTimeout(quiet)
      view.removeEventListener('dragenter', enter, true)
      view.removeEventListener('dragover', over, true)
      view.removeEventListener('dragleave', leave, true)
      view.removeEventListener('drop', drop, true)
    }
  }
  function begin(): void {
    const frames = frameDocuments().filter(hasZone)
    passThrough = hasZone(document) || frames.length > 0
    releaseFrame?.()
    releaseFrame = undefined
    if (frames[0]) watchFrame(frames[0])
  }
  function reset(): void {
    depth = 0
    frameDepth = 0
    overZone = false
    passThrough = false
    releaseFrame?.()
    releaseFrame = undefined
  }
</script>

<svelte:window
  ondragenter={(event) => {
    if (isFileDrag(event)) {
      event.preventDefault()
      if (depth === 0 && frameDepth === 0) begin()
      depth += 1
      overZone = inZone(event.target)
    }
  }}
  ondragleave={() => {
    depth = Math.max(0, depth - 1)
    if (depth === 0 && frameDepth === 0) overZone = false
  }}
  ondragover={(event) => {
    if (isFileDrag(event)) {
      event.preventDefault()
      overZone = inZone(event.target)
      if (event.dataTransfer && !overZone) event.dataTransfer.dropEffect = 'copy'
    }
  }}
  ondrop={(event) => {
    if (!isFileDrag(event)) return
    // a file drop zone took these files itself
    const handled = event.defaultPrevented
    event.preventDefault()
    reset()
    if (handled) return
    // a package folder's handle is read now, while the drop lasts (docs/spec/gladdoc.md)
    const { files, folders } = splitDrop(event.dataTransfer!)
    if (folders.length) void acceptDroppedFolders(folders)
    if (files.length || !folders.length) void acceptDroppedFiles(files)
  }}
  onblur={() => {
    // the drag moved into an editor frame the overlay watches: not the end of the drag
    if (!releaseFrame) reset()
  }}
  ondragend={reset}
/>

<div
  id="drop-overlay"
  class="drop-overlay"
  class:pass-through={passThrough}
  class:over-zone={overZone}
  hidden={(depth === 0 && frameDepth === 0) || (passThrough && overZone)}
>
  <div>
    {@html trustedHtml(icon('open'))}
    <h2>{t('dropOverlayTitle')}</h2>
    <p>{t('dropOverlayText')}</p>
  </div>
</div>
