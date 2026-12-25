<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import type { Node as PmNode } from '@tiptap/pm/model'
  import type { CommentInfo } from '@gladoffice/docx-engine'
  import { htmlLang, type Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import Icon from './ReviewIcon.svelte'
  import { wordDate } from '@gladoffice/platform/wall-time'
  import { isComposing } from '@gladoffice/ui/composing'
  import { scrollIntoViewGently } from '@gladoffice/ui/scroll-into-view'
  let {
    comments,
    docNode,
    anchorRoot,
    composing,
    canEdit = true,
    onSubmitNew,
    onReply,
    onEdit,
    onResolve,
    onCancelNew,
    onDelete,
    onClose,
    focus,
    lang,
  }: {
    comments: CommentInfo[]
    docNode: PmNode
    /** Omitted only for legacy mounts; null means the owning editor is unavailable. */
    anchorRoot?: HTMLElement | null
    composing: boolean
    canEdit?: boolean
    onSubmitNew(text: string): void
    onReply(id: string, text: string): void
    onEdit(id: string, text: string): void
    onResolve(id: string, done: boolean): void
    onCancelNew(): void
    onDelete(id: string): void
    onClose(): void
    focus?: { id: string; nonce: number } | null
    lang: Lang
  } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
  let pane: HTMLElement
  let activeId = $state<string | null>(null)
  let draft = $state('')
  let replyTo = $state<string | null>(null)
  let replyDraft = $state('')
  let editingId = $state<string | null>(null)
  let editDraft = $state('')
  let showResolved = $state(false)
  const roots = $derived(comments.filter((comment) => !comment.parentId))
  const openThreads = $derived(roots.filter((comment) => !comment.done))
  const resolvedThreads = $derived(roots.filter((comment) => comment.done))
  const repliesOf = (id: string) => comments.filter((comment) => comment.parentId === id)
  function anchorSpans(): HTMLElement[] {
    if (anchorRoot === null) return []
    return [
      ...(anchorRoot ?? document).querySelectorAll<HTMLElement>(
        anchorRoot === undefined ? '.ProseMirror .doc-comment' : '.doc-comment',
      ),
    ]
  }
  const anchorTexts = $derived.by(() => {
    void docNode
    void comments
    const result = new Map<string, string>()
    for (const span of anchorSpans()) {
      for (const id of (span.dataset.commentIds ?? '').split(' ')) {
        if (id) result.set(id, (result.get(id) ?? '') + (span.textContent ?? ''))
      }
    }
    return result
  })
  const exists = (id: string | null): id is string =>
    !!id && comments.some((comment) => comment.id === id)
  function formatDate(iso?: string, utc?: string): string {
    if (!iso) return ''
    const date = wordDate(iso, utc)
    return Number.isNaN(date.getTime())
      ? ''
      : date.toLocaleString(htmlLang(lang), {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
  }
  function jumpTo(id: string) {
    activeId = id
    const spans = anchorSpans().filter((span) =>
      (span.dataset.commentIds ?? '').split(' ').includes(id),
    )
    scrollIntoViewGently(spans[0], { block: 'center' })
    for (const span of spans) {
      span.classList.remove('doc-comment-flash')
      void span.offsetWidth
      span.classList.add('doc-comment-flash')
    }
  }
  function autofocus(element: HTMLTextAreaElement) {
    element.focus()
  }
  function activate(event: KeyboardEvent, run: () => void) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    run()
  }
  function submitNew() {
    if (!canEdit || !composing || !draft.trim()) return
    onSubmitNew(draft.trim())
    draft = ''
  }
  function submitReply() {
    if (!canEdit || !exists(replyTo) || !replyDraft.trim()) return
    onReply(replyTo, replyDraft.trim())
    replyDraft = ''
    replyTo = null
  }
  function startEdit(comment: CommentInfo) {
    if (!canEdit || !exists(comment.id)) return
    if (editingId === comment.id) {
      editingId = null
      return
    }
    editingId = comment.id
    editDraft = comment.text
    replyTo = null
  }
  function submitEdit() {
    if (!canEdit || !exists(editingId) || !editDraft.trim()) return
    onEdit(editingId, editDraft.trim())
    editingId = null
  }
  function resolve(comment: CommentInfo) {
    if (!canEdit || !exists(comment.id)) return
    if (editingId === comment.id || repliesOf(comment.id).some((reply) => reply.id === editingId)) {
      if (exists(editingId) && editDraft.trim()) onEdit(editingId, editDraft.trim())
      editingId = null
    }
    onResolve(comment.id, !comment.done)
  }
  function remove(id: string) {
    if (!canEdit || !exists(id)) return
    const ids = [id, ...repliesOf(id).map((reply) => reply.id)]
    if (editingId && ids.includes(editingId)) editingId = null
    if (replyTo && ids.includes(replyTo)) {
      replyTo = null
      replyDraft = ''
    }
    onDelete(id)
  }
  function composerKey(event: KeyboardEvent, submit: () => void, cancel: () => void) {
    if (isComposing(event)) return
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      submit()
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
  }
  $effect(() => {
    const request = focus
    if (!request) return
    let alive = true
    untrack(() => {
      activeId = request.id
      if (comments.some((comment) => comment.id === request.id && comment.done)) showResolved = true
      void tick().then(() => {
        if (!alive) return
        const thread = [...pane.querySelectorAll<HTMLElement>('[data-comment-id]')].find(
          (element) => element.dataset.commentId === request.id,
        )
        thread?.scrollIntoView({ block: 'nearest' })
      })
    })
    return () => {
      alive = false
    }
  })
</script>

{#snippet head(comment: CommentInfo, reply = false)}
  <div class="comment-card-head">
    <span class="comment-avatar"
      >{[...(comment.initials || comment.author || '?')].slice(0, 2).join('')}</span
    >
    <span class="comment-author">{comment.author || t('appUnknownAuthor')}</span>
    <span class="comment-date">{formatDate(comment.date, comment.dateUtc)}</span>
    {#if !reply && comment.done}<span class="comment-resolved-badge">{t('appResolved')}</span>{/if}
    <button
      class="comment-card-edit"
      data-opens="panel.comments-edit"
      disabled={!canEdit}
      data-tip={t('appEditComment')}
      aria-label={t('appEditComment')}
      onclick={(event) => {
        event.stopPropagation()
        startEdit(comment)
      }}
      onkeydown={(event) => activate(event, () => startEdit(comment))}
      ><Icon kind="Pencil" size={reply ? 12 : 13} /></button
    >
    <button
      class="comment-card-del"
      data-command={reply ? 'panel.comments-delete-reply' : 'panel.comments-delete'}
      disabled={!canEdit}
      data-tip={t(
        reply
          ? 'appDeleteReply'
          : repliesOf(comment.id).length > 0
            ? 'appDeleteCommentWithReplies'
            : 'appDeleteComment',
      )}
      aria-label={t(reply ? 'appDeleteReply' : 'appDeleteComment')}
      onclick={(event) => {
        event.stopPropagation()
        remove(comment.id)
      }}
      onkeydown={(event) => activate(event, () => remove(comment.id))}
      ><Icon kind="Trash" size={reply ? 12 : 13} /></button
    >
  </div>
{/snippet}
{#snippet edit()}
  <div class="comment-reply-compose">
    <textarea
      use:autofocus
      aria-label={t('appEditComment')}
      data-field="edit-draft"
      disabled={!canEdit}
      bind:value={editDraft}
      onkeydown={(event) => composerKey(event, submitEdit, () => (editingId = null))}></textarea>
    <div class="comment-compose-actions">
      <button onclick={() => (editingId = null)}>{t('appCancel')}</button>
      <button
        class="primary"
        data-command="panel.comments-edit"
        disabled={!canEdit || !editDraft.trim()}
        onclick={submitEdit}>{t('appSave')}</button
      >
    </div>
  </div>
{/snippet}
{#snippet thread(comment: CommentInfo)}
  {@const anchor = anchorTexts.get(comment.id) ?? ''}
  <div data-comment-id={comment.id} class="comment-thread" class:resolved={comment.done}>
    {#if editingId === comment.id}
      <div class="comment-card" class:active={activeId === comment.id}>
        {@render head(comment)}
        {#if anchor}<div class="comment-anchor">“{anchor.slice(0, 60)}”</div>{/if}
        {@render edit()}
      </div>
    {:else}
      <div
        class="comment-card"
        class:active={activeId === comment.id}
        role="button"
        tabindex="0"
        aria-current={activeId === comment.id}
        data-command="panel.comments-jump"
        onclick={() => jumpTo(comment.id)}
        onkeydown={(event) => {
          if (event.target === event.currentTarget) activate(event, () => jumpTo(comment.id))
        }}
      >
        {@render head(comment)}
        {#if anchor}<div class="comment-anchor">“{anchor.slice(0, 60)}”</div>{/if}
        <div class="comment-text">{comment.text}</div>
      </div>
    {/if}
    {#each repliesOf(comment.id) as reply (reply.id)}
      <div class="comment-reply">
        {@render head(reply, true)}
        {#if editingId === reply.id}{@render edit()}{:else}<div class="comment-text">
            {reply.text}
          </div>{/if}
      </div>
    {/each}
    <div class="comment-thread-actions">
      {#if replyTo === comment.id}
        <div class="comment-reply-compose">
          <textarea
            use:autofocus
            aria-label={t('appReplyPlaceholder')}
            placeholder={t('appReplyPlaceholder')}
            data-field="reply-draft"
            disabled={!canEdit}
            bind:value={replyDraft}
            onkeydown={(event) => composerKey(event, submitReply, () => (replyTo = null))}
          ></textarea>
          <div class="comment-compose-actions">
            <button onclick={() => (replyTo = null)}>{t('appCancel')}</button>
            <button
              class="primary"
              data-command="panel.comments-reply"
              disabled={!canEdit || !replyDraft.trim()}
              onclick={submitReply}>{t('appReply')}</button
            >
          </div>
        </div>
      {:else}
        <button
          data-opens="panel.comments-reply"
          disabled={!canEdit}
          onclick={() => {
            if (canEdit) replyTo = comment.id
          }}>{t('appReply')}</button
        >
        <button
          data-command="panel.comments-resolve"
          data-value={comment.done ? 'reopen' : 'resolve'}
          disabled={!canEdit}
          onclick={() => resolve(comment)}>{t(comment.done ? 'appReopen' : 'appResolve')}</button
        >
      {/if}
    </div>
  </div>
{/snippet}

<aside class="comments-pane" bind:this={pane}>
  <div class="comments-pane-head">
    <span class="comments-pane-title"
      ><Icon kind="Comment" size={14} /> {t('appCommentsTitle', { n: comments.length })}</span
    >
    <button
      class="comments-pane-close"
      data-tip={t('appClose')}
      aria-label={t('appClose')}
      onclick={onClose}>✕</button
    >
  </div>
  {#if composing}
    <div class="comment-compose">
      <textarea
        use:autofocus
        aria-label={t('appCommentPlaceholder')}
        placeholder={t('appCommentPlaceholder')}
        data-field="comment-draft"
        disabled={!canEdit}
        bind:value={draft}
        onkeydown={(event) => composerKey(event, submitNew, onCancelNew)}></textarea>
      <div class="comment-compose-actions">
        <button onclick={onCancelNew}>{t('appCancel')}</button>
        <button
          class="primary"
          data-command="panel.comments-new"
          disabled={!canEdit || !draft.trim()}
          onclick={submitNew}>{t('appCommentBtn')}</button
        >
      </div>
    </div>
  {/if}
  <div class="comments-pane-list">
    {#each openThreads as comment (comment.id)}{@render thread(comment)}{/each}
    {#if resolvedThreads.length > 0}
      <div class="comments-resolved-group">
        <button
          class="comments-resolved-toggle"
          data-opens="panel.comments-resolved"
          aria-expanded={showResolved}
          onclick={() => (showResolved = !showResolved)}
          ><span class="comments-resolved-caret" class:open={showResolved}>▸</span>{t(
            'appResolvedComments',
            { n: resolvedThreads.length },
          )}</button
        >
        {#if showResolved}{#each resolvedThreads as comment (comment.id)}{@render thread(
              comment,
            )}{/each}{/if}
      </div>
    {/if}
    {#if comments.length === 0 && !composing}<div class="comments-empty">
        {t('appNoComments')}
      </div>{/if}
  </div>
</aside>
