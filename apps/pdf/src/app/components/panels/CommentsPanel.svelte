<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Reply, Trash2 } from 'lucide';
  import { ANNOT, type AnnotationInfo } from '@/engine/pdfium/annots';
  import { fromPdfDate } from '@/engine/pdfium/metadata';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { annotationActions, pageAnnotations } from '@/app/annotations/annotationActions';
  import Icon from '@/web-svelte/Icon.svelte';
  import { lang, t, watch } from '@/web-svelte/reactive';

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
  const document = watch(documentStore);
  const annotation = watch(annotationStore);
  const selected = $derived(annotation.current.selected);
  let replyTo = $state<string | null>(null);
  let draft = $state('');
  let editing = $state<string | null>(null);
  const groups = $derived.by(() => {
    const { doc, pages, pageRevisions } = document.current;
    if (!doc || doc.isDisposed) return [];
    return pages
      .map((p, i) => ({ pageIndex: i, items: pageAnnotations(doc, i, pageRevisions[i] ?? 0) }))
      .filter((g) => g.items.length > 0);
  });
  const total = $derived(
    groups.reduce((n, g) => n + g.items.filter((a) => !a.inReplyTo).length, 0),
  );
  const when = (s: string) => fromPdfDate(s)?.toLocaleString(lang()) ?? '';
  async function submitReply(pageIndex: number, a: AnnotationInfo) {
    const text = draft.trim();
    replyTo = null;
    draft = '';
    if (text) await annotationActions.reply(pageIndex, a.index, text);
  }
</script>

<!-- Every annotation in the document, grouped by page, with replies. -->
<div class="comments-panel" data-testid="comments-panel">
  <div class="box">
    {t('comments.count', { count: total })}
  </div>
  <div class="comments-panel-box">
    {#if groups.length === 0}<p class="text">
        {t('comments.empty')}
      </p>{/if}
    {#each groups as g (g.pageIndex)}
      <div>
        <div class="box-box">
          {t('status.page')}
          {g.pageIndex + 1}
        </div>
        {#each g.items.filter((a) => !a.inReplyTo) as a (a.index)}
          {@const replies = g.items.filter((r) => r.inReplyTo === a.name)}
          {@const isSel = selected?.name === a.name && selected.pageIndex === g.pageIndex}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            data-testid={`comment-${g.pageIndex}-${a.index}`}
            class={['box-2', isSel ? 'sel' : 'not-sel']}
            onclick={() => {
              annotationStore
                .getState()
                .select({ pageIndex: g.pageIndex, index: a.index, name: a.name });
              viewStore.getState().goToPage(g.pageIndex);
            }}
          >
            <div class="row">
              <span class="row-text">{a.author || t('comments.anonymous')}</span>
              <span class="text-2">{t(`ribbon.review.${LABEL[a.subtype] ?? 'note'}`)}</span>
              <span class="text-3"></span>
              <span class="text-4">{when(a.modified)}</span>
            </div>
            {#if editing === a.name}
              <textarea
                {@attach (input) => input.focus()}
                data-testid="comment-editor"
                class="comment-editor"
                defaultValue={a.contents}
                onclick={(event) => event.stopPropagation()}
                onblur={(event) => {
                  editing = null;
                  if (event.currentTarget.value !== a.contents)
                    void annotationActions.update(g.pageIndex, a.index, {
                      contents: event.currentTarget.value,
                    });
                }}></textarea>
            {:else}
              <p
                class={['box-2-text', !a.contents && 'not-contents']}
                ondblclick={(event) => {
                  event.stopPropagation();
                  editing = a.name;
                }}
              >
                {a.contents || t('comments.noText')}
              </p>
            {/if}
            {#each replies as r (r.index)}
              <div class="box-2-box">
                <div class="row">
                  <span class="box-text">{r.author || t('comments.anonymous')}</span>
                  <span class="text-3"></span>
                  <span class="text-4">{when(r.modified)}</span>
                  <button
                    type="button"
                    title={t('comments.delete')}
                    class="button"
                    onclick={(event) => {
                      event.stopPropagation();
                      void annotationActions.remove(g.pageIndex, r.index);
                    }}><Icon icon={Trash2} size={11} /></button
                  >
                </div>
                <p class="box-2-box-text">{r.contents}</p>
              </div>
            {/each}
            {#if replyTo === a.name}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div class="box-2-row" onclick={(event) => event.stopPropagation()}>
                <input
                  {@attach (input) => input.focus()}
                  data-testid="reply-input"
                  class="reply-input"
                  value={draft}
                  oninput={(event) => (draft = event.currentTarget.value)}
                  onkeydown={(event) => {
                    if (event.key === 'Enter') void submitReply(g.pageIndex, a);
                    if (event.key === 'Escape') replyTo = null;
                  }}
                  placeholder={t('comments.replyPlaceholder')}
                />
                <button
                  type="button"
                  class="reply-submit"
                  onclick={() => void submitReply(g.pageIndex, a)}
                  data-testid="reply-submit">{t('comments.reply')}</button
                >
              </div>
            {:else}
              <div class="row-2">
                <button
                  type="button"
                  class="row-2-button"
                  onclick={(event) => {
                    event.stopPropagation();
                    replyTo = a.name;
                    draft = '';
                  }}><Icon icon={Reply} size={11} /> {t('comments.reply')}</button
                >
                <button
                  type="button"
                  class="button-2"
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
  .comments-panel {
    display: flex;
    height: 100%;
    flex-direction: column;
  }

  .box {
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 11px;
    color: var(--text-muted);
  }

  .comments-panel-box {
    flex: 1;
    overflow-y: auto;
  }

  .text {
    padding: 0.75rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .box-box {
    background-color: color-mix(in oklab, var(--border) 60%, transparent);
    padding-inline: 0.75rem;
    padding-block: 0.125rem;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .box-2 {
    cursor: pointer;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 12px;
  }

  .sel {
    background-color: var(--accent-soft);
  }

  @media (hover: hover) {
    .not-sel:hover {
      background-color: var(--bg-hover-subtle);
    }
  }

  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .row-text {
    font-weight: 500;
    color: var(--text);
  }

  .text-2 {
    font-size: 10px;
    color: var(--text-tertiary);
    text-transform: uppercase;
  }

  .text-3 {
    flex: 1;
  }

  .text-4 {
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

  .box-2-text {
    margin-top: 0.25rem;
    white-space: pre-wrap;
  }

  .not-contents {
    color: var(--text-tertiary);
    font-style: italic;
  }

  .box-2-box {
    margin-top: 0.25rem;
    margin-left: 0.75rem;
    border-left-style: solid;
    border-left-width: 2px;
    border-color: var(--border-strong);
    padding-left: 0.5rem;
  }

  .box-text {
    font-weight: 500;
    color: var(--text);
  }

  .button {
    border-radius: 0.25rem;
    padding: 0.125rem;
    color: var(--text-tertiary);
  }

  @media (hover: hover) {
    .button:hover {
      color: var(--danger);
      background-color: var(--surface);
    }
  }

  .box-2-box-text {
    white-space: pre-wrap;
  }

  .box-2-row {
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

  .row-2 {
    margin-top: 0.25rem;
    display: flex;
    gap: 0.5rem;
    font-size: 11px;
  }

  .row-2-button {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--accent-dark);
  }

  @media (hover: hover) {
    .row-2-button:hover {
      text-decoration-line: underline;
    }
  }

  .button-2 {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .button-2:hover {
      color: var(--danger);
    }
  }
</style>
