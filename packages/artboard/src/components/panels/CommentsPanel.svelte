<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Comments (docs/spec/editors.md, Comments): the slide's comments, oldest first, and a
   * box to post one. The author's name is asked once and kept in this browser.
   */
  const KEY = 'gladoffice-comment-author'
  const stored = () => {
    try {
      return localStorage.getItem(KEY) ?? ''
    } catch {
      return ''
    }
  }
  let author = $state(stored())
  let text = $state('')
  let box = $state<HTMLTextAreaElement>()
  const comments = $derived(editor.page?.comments ?? [])

  // New Comment from a menu focuses the box
  $effect(() => {
    if (ui.commentFocus) {
      box?.focus()
      ui.commentFocus = false
    }
  })

  function post() {
    const body = text.trim()
    const name = author.trim()
    if (!body || !name) return
    try {
      localStorage.setItem(KEY, name)
    } catch {
      /* private mode */
    }
    editor.addComment(name, body)
    text = ''
  }
  const when = (iso: string) => {
    const d = new Date(iso)
    // in the app's language (reactive: it follows a live switch)
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale.current)
  }
</script>

<div class="flex flex-col gap-3 px-3 pb-4 text-xs" data-comments-panel>
  {#if !comments.length}
    <p class="text-ink-400">{t('No comments on this slide.')}</p>
  {/if}
  <ol class="flex flex-col gap-2">
    {#each comments as c (c.id)}
      <li class="rounded-lg border border-ink-100 p-2" data-comment>
        <div class="flex items-center gap-2">
          <span class="font-semibold text-ink-800">{c.author}</span>
          <span class="text-ink-400">{when(c.at)}</span>
          <button
            type="button"
            class="ms-auto rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-danger"
            aria-label={t('Delete comment')}
            title={t('Delete comment')}
            onclick={() => editor.deleteComment(c.id)}
          >
            <Icon icon={Trash2} size={12} />
          </button>
        </div>
        <p class="mt-1 whitespace-pre-wrap text-ink-700">{c.text}</p>
      </li>
    {/each}
  </ol>
  <div class="flex flex-col gap-2 border-t border-ink-100 pt-3">
    {#if !stored()}
      <input
        bind:value={author}
        placeholder={t('Your name')}
        aria-label={t('Your name')}
        data-comment-author
        class="h-8 rounded-lg border border-ink-200 bg-surface px-2"
      />
    {/if}
    <textarea
      bind:this={box}
      bind:value={text}
      rows="3"
      placeholder={t('Start a conversation')}
      aria-label={t('New comment')}
      data-comment-text
      class="rounded-lg border border-ink-200 bg-surface p-2"
      onkeydown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          post()
        }
      }}></textarea>
    <button
      type="button"
      data-comment-post
      disabled={!text.trim() || !author.trim()}
      onclick={post}
      class="self-end rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-on-brand hover:bg-brand-700 disabled:opacity-50"
      >{t('Post')}</button
    >
  </div>
</div>
