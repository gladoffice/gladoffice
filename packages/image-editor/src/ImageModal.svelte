<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import './late/words'
  import type { Snippet } from 'svelte'
  import { Redo2, Undo2 } from './vendor/lucide/late-icons'
  import Question from './Question.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { decode, encode, hasTransparency } from './codec'
  import { docFrom, type PictureDoc } from './doc'
  import { en, stringsFor, text, uiLang, type Key, type Strings } from './i18n'
  import ImageEditor from './ImageEditor.svelte'
  import type { ImageEditorResult } from './index'

  /**
   * Edit picture (docs/spec/image-editor.md): the editor full screen over the host;
   * Apply hands back the flattened picture, Cancel, Escape or the host's abort nothing.
   * Escape with unapplied edits asks first (Question); Cancel and ✕ do not.
   */
  let {
    src,
    lang,
    onDone,
    openInTab,
    selection = false,
  }: {
    src: string | Blob
    lang: () => string
    onDone: (result: ImageEditorResult | null) => void
    /** the host's label for Open in a new tab; no button without it */
    openInTab?: string
    /** Apply also hands back the selection and whether the picture itself changed */
    selection?: boolean
  } = $props()

  const code = $derived(uiLang(lang()))
  let strings = $state.raw<Strings>(en)
  $effect(() => {
    const want = code
    let live = true
    void stringsFor(want).then((loaded) => {
      if (live) strings = loaded
    })
    return () => {
      live = false
    }
  })
  const t = (key: Key) => text(strings, code, key)

  let doc = $state.raw<PictureDoc | null>(null)
  let type = 'image/png'
  /** the picture as it came in, kept only to tell a host of `selection` that it is the same */
  let first: ImageData['data'] | null = null
  let failed = $state<Key | null>(null)
  let canUndo = $state(false)
  let canRedo = $state(false)
  let editor = $state<ReturnType<typeof ImageEditor>>()
  let panel = $state<HTMLDivElement>()
  const headingId = $props.id()

  let open = true
  $effect(() => () => {
    open = false
  })
  $effect(() => {
    const from = src
    decode(from).then(
      (picture) => {
        if (!open) return
        type = picture.type
        const opened = docFrom(picture, en.background)
        // a small picture opens in Pixel art mode, remembered by its address (Pixel art)
        opened.openedAs = typeof from === 'string' ? from : ''
        if (selection) first = opened.flatten().data.slice()
        doc = opened
      },
      (error) => {
        if (open) failed = error?.name === 'HeicUnsupported' ? 'heicUnsupported' : 'cannotOpen'
      },
    )
  })

  let done = false
  function finish(result: ImageEditorResult | null) {
    if (done) return
    done = true
    onDone(result)
  }
  /** Apply, or Open in a new tab (`newTab`) with the changes made here (Linked tab) */
  async function apply(newTab = false) {
    if (!doc) return
    // what is under way lands before the picture is read (a text waiting for its font)
    const flat = editor ? await editor.enqueue(() => doc!.flatten()) : doc.flatten()
    const jpeg = type === 'image/jpeg' && !hasTransparency(flat)
    let blob = await encode(flat, jpeg ? 'image/jpeg' : 'image/png')
    // the picture's paper goes with it, as Save writes it (Paper grain)
    if (!jpeg && doc.paper !== 'smooth') {
      const { runFormat } = await import('./formats/run')
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const done = await runFormat<{ bytes: Uint8Array<ArrayBuffer> }>({
        op: 'finish',
        bytes,
        paper: doc.paper,
      })
      blob = new Blob([done.bytes], { type: 'image/png' })
    }
    finish({
      blob,
      width: flat.width,
      height: flat.height,
      ...(newTab ? { newTab, unsaved: doc.dirty } : {}),
      ...(selection
        ? {
            selection: doc.selection,
            same: first?.length === flat.data.length && flat.data.every((v, i) => v === first![i]),
          }
        : {}),
    })
  }
  const cancel = () => finish(null)
  /** Escape with unapplied edits: "Discard your changes?"; Keep editing leaves all as it was */
  function askDiscard(on: NonNullable<typeof editor>) {
    on.openDialog(
      Question,
      {
        kind: 'discard',
        title: t('discardTitle'),
        yes: t('discardChanges'),
        no: t('keepEditing'),
        done: (discard: boolean) => {
          if (discard) cancel()
          else panel?.focus({ preventScroll: true })
        },
      },
      { centred: true },
    )
  }

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isComposing(e)) return
      // a dialog opened inside (Smart Upscale & Enhance, Keyboard shortcuts) closes on its own
      if (panel?.querySelector('[aria-modal="true"]')) return
      // an open Select's list closes first, as a select's did
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('[role="listbox"], [role="combobox"][aria-expanded="true"]')) return
      // the editor's own Escape row would run escape() a second time (and close the question)
      e.stopImmediatePropagation()
      e.preventDefault()
      if (editor?.escape()) return
      if (editor && doc?.dirty) askDiscard(editor)
      else cancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  $effect(() => {
    if (!panel) return
    const opener = document.activeElement as HTMLElement | null
    panel.focus({ preventScroll: true })
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  })
</script>

<div
  bind:this={panel}
  class="pe-modal"
  role="dialog"
  aria-modal="true"
  aria-labelledby={headingId}
  tabindex="-1"
  onkeydown={(e) => wrapTab(e.currentTarget, e)}
  data-image-editor-modal
>
  {#snippet head(menus?: Snippet)}
    <div class="pe-modal-head">
      <h2 id={headingId}>{t('title')}</h2>
      <!-- Edit, Select, Image and Filter after the title (docs/spec/image-editor.md, Menus beside File) -->
      {@render menus?.()}
      <button
        type="button"
        class="pe-icon"
        aria-label={t('undo')}
        title={t('undo')}
        disabled={!canUndo}
        onclick={() => editor?.undo()}
        data-pe-undo><Icon icon={Undo2} size={16} /></button
      >
      <button
        type="button"
        class="pe-icon"
        aria-label={t('redo')}
        title={t('redo')}
        disabled={!canRedo}
        onclick={() => editor?.redo()}
        data-pe-redo><Icon icon={Redo2} size={16} /></button
      >
      <span class="pe-gap"></span>
      {#if openInTab}<button
          type="button"
          class="pe-secondary"
          onclick={() => apply(true)}
          disabled={!doc}
          data-pe-new-tab>{openInTab}</button
        >{/if}
      <button type="button" class="pe-secondary" onclick={cancel} data-pe-cancel
        >{t('cancel')}</button
      >
      <button type="button" class="pe-primary" onclick={() => apply()} disabled={!doc} data-pe-apply
        >{t('apply')}</button
      >
      <button
        data-close
        type="button"
        class="gladoffice-dialog-close"
        aria-label={t('close')}
        onclick={cancel}
      ></button>
    </div>
  {/snippet}
  {#if doc}
    <ImageEditor
      bind:this={editor}
      {doc}
      {lang}
      {head}
      onHistory={(can) => {
        canUndo = can.undo
        canRedo = can.redo
      }}
    />
  {:else}
    {@render head()}
    {#if failed}<p class="pe-note">{t(failed)}</p>{/if}
  {/if}
</div>

<style>
  .pe-modal {
    /* the Image kind colour, as in the editor (docs/spec/shell.md, UI consistency) */
    --accent: var(--kind-image-accent, var(--color-btn-primary));
    --accent-dark: var(--kind-image-accent-hover, var(--color-btn-primary-hover));
    --on-accent: var(--kind-image-on-accent, var(--color-btn-primary-text));
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    color: var(--color-text-primary);
    font-family: var(--font-ui, inherit);
    outline: none;
  }
  .pe-modal-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
  }
  /* the dialog frame's title (packages/ui/src/dialog-frame.css), which here shares the bar
     with the menus, so it does not stretch */
  h2 {
    margin: 0 8px 0 0;
    font-size: var(--text-lg);
    font-weight: 600;
  }
  .pe-gap {
    flex: 1;
  }
  button:not(.gladoffice-dialog-close) {
    cursor: pointer;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    height: 28px;
    border-radius: var(--radius-8, 8px);
  }
  .pe-icon {
    width: 30px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    background: none;
    color: var(--color-text-primary);
  }
  .pe-icon:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .pe-secondary {
    padding: 0 14px;
    border: 1px solid var(--border);
    background: none;
    color: var(--color-text-primary);
  }
  .pe-secondary:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .pe-primary {
    padding: 0 14px;
    border: 0;
    background: var(--accent);
    color: var(--on-accent, var(--surface));
  }
  .pe-primary:hover:not(:disabled) {
    background: var(--accent-dark);
  }
  .pe-note {
    padding: 16px;
    color: var(--color-text-secondary);
  }
</style>
