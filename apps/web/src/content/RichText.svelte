<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    readRichText,
    SOURCE,
    writeRichText,
    type RichText,
  } from '@gladoffice/site-content/rich-text'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { Editor } from '@tiptap/core'
  import {
    Bold,
    Code,
    Image,
    Italic,
    Link,
    List,
    ListOrdered,
    Quote,
    Table,
    type IconNode,
  } from 'lucide'
  import { untrack } from 'svelte'
  import { askText } from '../lib/dialogs.svelte'
  import type { EntryForm } from './entry.svelte'
  import { t } from './strings'
  import { mountVisual } from './visual'

  /** Markdown as it looks, or as its source (docs/spec/site-content.md, 1, The visual editor, and 4) */
  let {
    form,
    value,
    label,
    attributes,
    choose,
    onchange,
  }: {
    form: EntryForm
    value: string
    label: string
    /** what ties the text to its problem */
    attributes: Record<string, string>
    /** asks for a picture's address */
    choose: (() => Promise<string | undefined>) | undefined
    onchange: (value: string) => void
  } = $props()

  let markdown = $state(false)
  let failed = $state(false)
  let editor = $state.raw<Editor>()
  /** counts the editor's changes, so that the toolbar follows them */
  let turn = $state(0)
  let read: RichText | undefined
  /** the text the editor shows or gave last */
  let known: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  let handing = Promise.resolve()
  /** hands over what the editor has; a save, and the page that goes, wait for it */
  function flush(): Promise<void> {
    if (editor && read && (timer || form.stuck.has(flush))) handing = hand(editor, read)
    return handing
  }
  async function hand(editor: Editor, read: RichText) {
    clearTimeout(timer)
    timer = undefined
    const text = await writeRichText(editor.getJSON(), read).catch(() => undefined)
    if (text !== undefined) form.stuck.delete(flush)
    else if (!editor.isDestroyed) form.stuck.add(flush)
    if (text !== undefined && text !== known) onchange((known = text))
    // typed meanwhile: who waits gets that too
    if (timer) await hand(editor, read)
  }
  untrack(() => form.pending.add(flush))

  const own = $derived({
    ...attributes,
    'aria-label': label,
    role: 'textbox',
    'aria-multiline': 'true',
  })
  // a problem comes later than the editor
  $effect(() => editor?.view.setProps({ attributes: own }))

  const mount = (element: HTMLElement) => {
    let gone = false
    let made: Editor | undefined
    const text = untrack(() => value)
    known = text
    readRichText(text)
      .then(async (found) => {
        if (gone) return
        read = found
        made = await mountVisual({
          element,
          document: found.document,
          attributes: untrack(() => own),
          source: { type: SOURCE, label: t('keptAsSource') },
          picture: (address) => form.site.picture(address, form.files),
          onchange(edited) {
            turn++
            if (!edited) return
            clearTimeout(timer)
            timer = setTimeout(() => void flush(), 300)
          },
        })
        if (gone) made.destroy()
        else editor = made
      })
      // a text past the limits is edited as it is
      .catch(() => (failed = markdown = true))
    return () => {
      gone = true
      void flush()
      form.stuck.delete(flush)
      made?.destroy()
      editor = undefined
    }
  }

  // Discard, a conflict: another text than the one that is shown
  let round = $state(0)
  $effect(() => {
    if (known !== undefined && value !== known && !markdown) round++
  })

  const is = (name: string, attrs?: object) => {
    void turn
    return editor?.isActive(name, attrs) ?? false
  }
  const block = $derived(
    [2, 3, 4].find((level) => is('heading', { level })) ?? (is('heading', { level: 1 }) ? 1 : 0),
  )
  const run = () => editor!.chain().focus()

  async function link() {
    const href = await askText({
      title: t('link'),
      label: t('address'),
      value: editor!.getAttributes('link').href ?? '',
      confirm: t('apply'),
    })
    if (href === undefined) return
    if (href.trim()) run().extendMarkRange('link').setLink({ href: href.trim() }).run()
    else run().extendMarkRange('link').unsetLink().run()
  }
  async function picture() {
    const src = await choose?.()
    if (src) run().setImage({ src }).run()
  }
</script>

{#snippet tool(name: string, icon: IconNode, on: boolean | undefined, act: () => unknown)}
  <button
    type="button"
    class="button"
    aria-label={name}
    title={name}
    aria-pressed={on}
    disabled={!editor}
    onclick={act}
  >
    <Icon {icon} size={16} />
  </button>
{/snippet}

<div class="rich">
  <div class="bar" role="group" aria-label={t('formatting')}>
    {#if !markdown}
      <Select
        label={t('paragraphStyle')}
        value={block}
        options={[
          { value: 0, label: t('paragraph') },
          ...[1, 2, 3, 4].map((n) => ({ value: n, label: t('heading', { n }) })),
        ]}
        onchange={(event) => {
          const level = Number(event.currentTarget.value) as 0 | 1 | 2 | 3 | 4
          if (level) run().setHeading({ level }).run()
          else run().setParagraph().run()
        }}
      />
      {@render tool(t('bold'), Bold, is('bold'), () => run().toggleBold().run())}
      {@render tool(t('italic'), Italic, is('italic'), () => run().toggleItalic().run())}
      {@render tool(t('link'), Link, is('link'), link)}
      {@render tool(t('bullets'), List, is('bulletList'), () => run().toggleBulletList().run())}
      {@render tool(t('numbers'), ListOrdered, is('orderedList'), () =>
        run().toggleOrderedList().run(),
      )}
      {@render tool(t('quote'), Quote, is('blockquote'), () => run().toggleBlockquote().run())}
      {@render tool(t('code'), Code, is('codeBlock'), () => run().toggleCodeBlock().run())}
      {@render tool(t('table'), Table, undefined, () =>
        run().insertTable({ rows: 3, cols: 3 }).run(),
      )}
      {#if choose}{@render tool(t('picture'), Image, undefined, picture)}{/if}
    {/if}
    <label class="switch">
      <input
        type="checkbox"
        role="switch"
        checked={markdown}
        disabled={failed}
        onchange={async (event) => {
          const { checked } = event.currentTarget
          await flush()
          markdown = checked
        }}
      />
      {t('markdown')}
    </label>
  </div>
  {#if markdown}
    <textarea
      {...attributes}
      aria-label={label}
      {value}
      oninput={(event) => onchange((known = event.currentTarget.value))}></textarea>
  {:else}
    {#key round}<div class="text" {@attach mount}></div>{/key}
  {/if}
</div>

<style>
  .rich {
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2);
    border-bottom: 1px solid var(--border);
  }
  .bar .button {
    min-width: 32px;
    padding: 0 var(--space-2);
    border-color: transparent;
  }
  .switch {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-inline-start: auto;
  }
  textarea {
    display: block;
    width: 100%;
    min-height: 320px;
    field-sizing: content;
    border: 0;
    font-family: var(--font-mono);
    line-height: 1.5;
  }
  .text :global {
    .ProseMirror {
      min-height: 320px;
      padding: var(--space-4);
      font-size: 15px;
      line-height: 1.6;
      white-space: break-spaces;
      overflow-wrap: anywhere;
      border-radius: var(--radius-md);
    }
    .ProseMirror:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    :is(p, ul, ol, blockquote, pre, table) {
      margin: 0 0 0.75em;
    }
    blockquote {
      padding-inline-start: 1em;
      border-inline-start: 3px solid var(--border-strong);
    }
    pre {
      padding: var(--space-4);
      border-radius: var(--radius-md);
      background: var(--surface-subtle);
      font-family: var(--font-mono);
    }
    table {
      border-collapse: collapse;
    }
    :is(td, th) {
      min-width: 60px;
      padding: 4px 8px;
      border: 1px solid var(--border-strong);
      text-align: start;
    }
    :is(td, th) p {
      margin: 0;
    }
    img {
      max-width: 100%;
    }
    a {
      color: var(--accent);
    }
    .ProseMirror-selectednode {
      outline: 2px solid var(--accent);
    }
    [data-markdown-source] {
      display: block;
      margin-bottom: 0.75em;
      padding: var(--space-3);
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius-md);
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }
    [data-markdown-source] textarea {
      display: block;
      width: 100%;
      margin-top: var(--space-2);
      field-sizing: content;
      font-family: var(--font-mono);
    }
  }
</style>
