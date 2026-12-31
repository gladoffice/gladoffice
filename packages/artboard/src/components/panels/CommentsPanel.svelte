<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Check, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { commentThreads } from '../../utils/comments'
  import { locale, t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { onUserNameChange, readUserName, writeUserName } from '@gladoffice/ui/user-name'

  /**
   * Comments (docs/spec/editors.md, Comments): the slide's comments, oldest first, and a
   * box to post one. The author's name is the app's one name (docs/spec/shell.md, Settings ›
   * You): asked here when it is not set, and the same as in Settings.
   */
  let author = $state(readUserName())
  // a name changed in Settings or another editor shows here at once
  $effect(() => onUserNameChange((name) => (author = name)))
  let text = $state('')
  let box = $state<HTMLTextAreaElement>()
  // threads: a reply sits under its thread (Comments › Threads)
  const threads = $derived(commentThreads(editor.page?.comments ?? []))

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
    writeUserName(name)
    editor.addComment(name, body)
    text = ''
  }
  const when = (iso: string) => {
    const d = new Date(iso)
    // in the app's language (reactive: it follows a live switch)
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale.current)
  }
</script>

<div class="comments-panel" data-comments-panel>
  {#if !threads.length}
    <p class="muted">{t('No comments on this slide.')}</p>
  {/if}
  <ol class="list">
    {#each threads as { root: c, replies } (c.id)}
      <li class="comment" class:resolved={c.resolved} data-comment data-resolved={c.resolved}>
        <div class="comment-head">
          <span class="author">{c.author}</span>
          <span class="muted">{when(c.at)}</span>
          {#if c.resolved}
            <span class="done"><Icon icon={Check} size={12} />{t('Done')}</span>
          {/if}
          {#if !c.readOnly}
            <button
              type="button"
              class="delete"
              aria-label={t('Delete comment')}
              data-command="panel.comments.Delete comment"
              title={t('Delete comment')}
              onclick={() => editor.deleteComment(c.id)}
            >
              <Icon icon={Trash2} size={12} />
            </button>
          {/if}
        </div>
        <p class="comment-text">{c.text}</p>
        {#each replies as r (r.id)}
          <div class="reply" data-comment-reply>
            <div class="comment-head">
              <span class="author">{r.author}</span>
              <span class="muted">{when(r.at)}</span>
            </div>
            <p class="reply-text">{r.text}</p>
          </div>
        {/each}
      </li>
    {/each}
  </ol>
  <div class="compose">
    {#if !readUserName()}
      <input
        bind:value={author}
        placeholder={t('Your name')}
        aria-label={t('Your name')}
        data-comment-author
        data-command="panel.comments.Your name"
        class="comment-author"
      />
    {/if}
    <textarea
      bind:this={box}
      bind:value={text}
      rows="3"
      placeholder={t('Start a conversation')}
      aria-label={t('New comment')}
      data-comment-text
      data-command="panel.comments.New comment"
      class="comment-input"
      onkeydown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !isComposing(e)) {
          e.preventDefault()
          post()
        }
      }}></textarea>
    <button
      type="button"
      data-comment-post
      data-command="panel.comments.Post"
      disabled={!text.trim() || !author.trim()}
      onclick={post}
      class="comment-post">{t('Post')}</button
    >
  </div>
</div>

<style>
  .comments-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .muted {
    color: var(--color-ink-400);
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .comment {
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.5rem;
  }

  .comment-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .author {
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .delete {
    margin-inline-start: auto;
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .delete:hover {
      color: var(--color-danger);
      background-color: var(--color-ink-100);
    }
  }

  .comment-text,
  .reply-text {
    margin-top: 0.25rem;
    white-space: pre-wrap;
    color: var(--color-ink-700);
  }

  .resolved {
    opacity: 0.6;
  }

  .done {
    display: inline-flex;
    align-items: center;
    gap: 0.125rem;
    color: var(--color-ink-500);
  }

  .reply {
    margin-top: 0.5rem;
    margin-inline-start: 0.75rem;
    border-inline-start-style: solid;
    border-inline-start-width: 2px;
    border-color: var(--color-ink-100);
    padding-inline-start: 0.5rem;
  }

  .compose {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding-top: 0.75rem;
  }

  .comment-author {
    height: 2rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
  }

  .comment-input {
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding: 0.5rem;
  }

  .comment-post {
    align-self: flex-end;
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .comment-post:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
