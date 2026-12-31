<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte';
  import { Reply, Trash2 } from 'lucide';
  import { ANNOT, type AnnotationInfo } from '@/engine/pdfium/annots';
  import { fromPdfDate } from '@/engine/pdfium/metadata';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore, isAnnotation } from '@/app/stores/annotationStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { annotationActions, pageAnnotations, placeOf } from '@/app/annotations/annotationActions';
  import { isComposing } from '@gladoffice/ui/composing';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { lang, t } from '@/web-svelte/reactive';

  const LABEL: Record<number, string> = {
    [ANNOT.TEXT]: 'note',
    [ANNOT.FREETEXT]: 'textBox',
    [ANNOT.HIGHLIGHT]: 'highlight',
    [ANNOT.UNDERLINE]: 'underline',
    [ANNOT.STRIKEOUT]: 'strikeout',
    [ANNOT.SQUIGGLY]: 'squiggly',
    [ANNOT.SQUARE]: 'rectangle',
    [ANNOT.CIRCLE]: 'ellipse',
    [ANNOT.LINE]: 'line',
    [ANNOT.POLYGON]: 'polygon',
    [ANNOT.POLYLINE]: 'polyline',
    [ANNOT.INK]: 'pencil',
    [ANNOT.STAMP]: 'stamp',
  };
  const document = documentStore;
  const annotation = annotationStore;
  const selected = $derived(annotation.current.selected);
  let replyTo = $state.raw<typeof selected>(null);
  let draft = $state('');
  let sending: typeof selected = null;
  let editing = $state.raw<typeof selected>(null);
  const groups = $derived.by(() => {
    const { doc, pages, pageRevisions } = document.current;
    if (!doc || doc.isDisposed) return [];
    return pages
      .map((p, i) => ({ pageIndex: i, items: pageAnnotations(doc, i, pageRevisions[i] ?? 0) }))
      .filter((g) => g.items.length > 0);
  });
  const total = $derived(
    groups.reduce((n, g) => n + g.items.filter((a) => a.parent === undefined).length, 0),
  );
  const when = (s: string) => fromPdfDate(s)?.toLocaleString(lang()) ?? '';
  let panel: HTMLElement;
  /** after a field closed by the keyboard: back to the control of its comment that opened it */
  async function backTo(pageIndex: number, index: number, control: string) {
    await tick();
    panel
      .querySelector<HTMLElement>(`[data-testid="comment-${pageIndex}-${index}"] ${control}`)
      ?.focus();
  }
  async function submitReply(pageIndex: number, a: AnnotationInfo, keyboard: boolean) {
    const text = draft.trim();
    const to = replyTo;
    if (text) {
      if (sending === to) return;
      sending = to;
      const written = await annotationActions.reply(pageIndex, a.index, text);
      if (sending === to) sending = null;
      // the text stays until the PDF has it, and one that is typed since stays too
      if (!written && !draft.trim()) [replyTo, draft] = [to, text];
      if (!written || replyTo !== to || draft.trim() !== text) return;
    }
    // the focus may have gone elsewhere since
    const active = panel?.ownerDocument.activeElement;
    const inForm = !!active?.closest('.reply-form');
    replyTo = null;
    draft = '';
    // after a mouse press a later Space must run nothing
    if (keyboard && inForm) await backTo(pageIndex, a.index, '.reply-link');
  }
</script>

<!-- Every annotation in the document, grouped by page, with replies. -->
<div class="comments" data-testid="comments-panel" bind:this={panel}>
  <div class="comment-count">
    {t('comments.count', { count: total })}
  </div>
  <div class="list">
    {#if groups.length === 0}<p class="empty">
        {t('comments.empty')}
      </p>{/if}
    {#each groups as g (g.pageIndex)}
      <div>
        <div class="page-head">
          {t('status.page')}
          {g.pageIndex + 1}
        </div>
        {#each g.items.filter((a) => a.parent === undefined) as a (a.index)}
          {@const replies = g.items.filter((r) => r.parent === a.index)}
          {@const place = placeOf(g.pageIndex, a)}
          {@const isSel = isAnnotation(selected, g.pageIndex, a)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            data-testid={`comment-${g.pageIndex}-${a.index}`}
            class={['comment', isSel && 'selected']}
            onclick={() => {
              annotationStore.getState().select(place);
              viewStore.getState().goToPage(g.pageIndex);
            }}
          >
            <div class="meta">
              <span class="author">{a.author || t('comments.anonymous')}</span>
              <span class="kind">{t(`ribbon.review.${LABEL[a.subtype] ?? 'note'}`)}</span>
              <span class="spacer"></span>
              <span class="date">{when(a.modified)}</span>
            </div>
            {#if isAnnotation(editing, g.pageIndex, a)}
              <textarea
                {@attach (input) => input.focus()}
                data-testid="comment-editor"
                class="comment-editor"
                aria-label={t('comments.contents')}
                defaultValue={a.contents}
                onclick={(event) => event.stopPropagation()}
                onkeydown={(event) => {
                  if (event.key !== 'Escape' || isComposing(event)) return;
                  editing = null;
                  void backTo(g.pageIndex, a.index, '.note-text');
                }}
                onblur={(event) => {
                  // Escape gave the text up: its field also blurs as it goes
                  if (!isAnnotation(editing, g.pageIndex, a)) return;
                  editing = null;
                  if (event.currentTarget.value !== a.contents)
                    void annotationActions.update(g.pageIndex, a.index, {
                      contents: event.currentTarget.value,
                    });
                }}></textarea>
            {:else}
              <!-- the comment's keyboard stop: Enter or Space selects it and shows its page (the
                   row's click), F2 edits it (docs/spec/accessibility.md, Keyboard) -->
              <button
                type="button"
                class={['note-text', !a.contents && 'placeholder']}
                aria-current={isSel ? 'true' : undefined}
                ondblclick={(event) => {
                  event.stopPropagation();
                  editing = place;
                }}
                onkeydown={(event) => {
                  if (event.key === 'F2') {
                    event.preventDefault();
                    editing = place;
                  }
                }}
              >
                {a.contents || t('comments.noText')}
              </button>
            {/if}
            {#each replies as r (r.index)}
              <div class="reply" data-testid={`comment-${g.pageIndex}-${r.index}`}>
                <div class="meta">
                  <span class="author">{r.author || t('comments.anonymous')}</span>
                  <span class="spacer"></span>
                  <span class="date">{when(r.modified)}</span>
                  <button
                    type="button"
                    title={t('comments.delete')}
                    class="delete-reply"
                    data-command="comments.delete.reply"
                    onclick={(event) => {
                      event.stopPropagation();
                      void annotationActions.remove(g.pageIndex, r.index);
                    }}><Icon icon={Trash2} size={11} /></button
                  >
                </div>
                <p class="reply-body">{r.contents}</p>
              </div>
            {/each}
            {#if isAnnotation(replyTo, g.pageIndex, a)}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div class="reply-form" onclick={(event) => event.stopPropagation()}>
                <input
                  {@attach (input) => input.focus()}
                  data-testid="reply-input"
                  class="reply-input"
                  value={draft}
                  oninput={(event) => (draft = event.currentTarget.value)}
                  onkeydown={(event) => {
                    if (isComposing(event)) return;
                    if (event.key === 'Enter') void submitReply(g.pageIndex, a, true);
                    if (event.key === 'Escape') {
                      replyTo = null;
                      void backTo(g.pageIndex, a.index, '.reply-link');
                    }
                  }}
                  placeholder={t('comments.replyPlaceholder')}
                  aria-label={t('comments.replyPlaceholder')}
                />
                <button
                  type="button"
                  class="reply-submit"
                  data-command="comments.reply.submit"
                  onclick={(event) => void submitReply(g.pageIndex, a, event.detail === 0)}
                  data-testid="reply-submit">{t('comments.reply')}</button
                >
              </div>
            {:else}
              <div class="actions">
                <button
                  type="button"
                  class="reply-link"
                  data-command="comments.reply"
                  onclick={(event) => {
                    event.stopPropagation();
                    replyTo = place;
                    draft = '';
                  }}><Icon icon={Reply} size={11} /> {t('comments.reply')}</button
                >
                <button
                  type="button"
                  class="delete"
                  data-command="comments.delete"
                  onclick={(event) => {
                    event.stopPropagation();
                    void annotationActions.remove(g.pageIndex, a.index);
                  }}><Icon icon={Trash2} size={11} /> {t('comments.delete')}</button
                >
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/each}
  </div>
</div>

<style>
  .comments {
    display: flex;
    height: 100%;
    flex-direction: column;
  }

  .comment-count {
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 11px;
    color: var(--text-muted);
  }

  .list {
    flex: 1;
    overflow-y: auto;
  }

  .empty {
    padding: 0.75rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .page-head {
    background-color: color-mix(in oklab, var(--border) 60%, transparent);
    padding-inline: 0.75rem;
    padding-block: 0.125rem;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .comment {
    cursor: pointer;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 12px;
  }

  .selected {
    background-color: var(--accent-soft);
  }

  @media (hover: hover) {
    .comment:not(.selected):hover {
      background-color: var(--bg-hover-subtle);
    }
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 0.5rem;
  }

  /* where the date takes a line of its own, the delete button stays on the first */
  .reply .date {
    order: 1;
  }

  .author {
    font-weight: 500;
    color: var(--text);
  }

  .kind {
    font-size: 10px;
    color: var(--text-tertiary);
    text-transform: uppercase;
  }

  .spacer {
    flex: 1;
  }

  .date {
    font-size: 10px;
    color: var(--text-tertiary);
  }

  .comment-editor {
    margin-top: 0.25rem;
    width: 100%;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding: 0.25rem;
    font-size: 12px;
  }

  .note-text {
    display: block;
    width: 100%;
    margin-top: 0.25rem;
    padding: 0;
    border: 0;
    color: inherit;
    background: transparent;
    font: inherit;
    text-align: start;
    white-space: pre-wrap;
    cursor: pointer;
  }

  .placeholder {
    color: var(--text-tertiary);
    font-style: italic;
  }

  .reply {
    margin-top: 0.25rem;
    margin-left: 0.75rem;
    border-left-style: solid;
    border-left-width: 2px;
    border-color: var(--border-strong);
    padding-left: 0.5rem;
  }

  .delete-reply {
    border-radius: 0.25rem;
    padding: 0.125rem;
    color: var(--text-tertiary);
  }

  @media (hover: hover) {
    .delete-reply:hover {
      color: var(--danger);
      background-color: var(--surface);
    }
  }

  .reply-body {
    white-space: pre-wrap;
  }

  .reply-form {
    margin-top: 0.25rem;
    display: flex;
    gap: 0.25rem;
  }

  .reply-input {
    height: 1.5rem;
    flex: 1;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.25rem;
  }

  .reply-submit {
    border-radius: 0.25rem;
    background-color: var(--accent);
    padding-inline: 0.5rem;
    color: var(--surface);
  }

  .actions {
    margin-top: 0.25rem;
    display: flex;
    gap: 0.5rem;
    font-size: 11px;
  }

  .reply-link {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--accent-dark);
  }

  @media (hover: hover) {
    .reply-link:hover {
      text-decoration-line: underline;
    }
  }

  .delete {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .delete:hover {
      color: var(--danger);
    }
  }
</style>
