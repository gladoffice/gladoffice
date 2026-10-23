<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Reply, Trash2 } from 'lucide';
  import { ANNOT, type AnnotationInfo } from '@/engine/pdfium/annots';
  import { fromPdfDate } from '@/engine/pdfium/metadata';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useAnnotationStore } from '@/app/stores/annotationStore';
  import { useViewStore } from '@/app/stores/viewStore';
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
  const document = watch(useDocumentStore);
  const annotation = watch(useAnnotationStore);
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
<div class="flex h-full flex-col" data-testid="comments-panel">
  <div class="border-b border-slate-200 px-3 py-1 text-[11px] text-slate-500">
    {t('comments.count', { count: total })}
  </div>
  <div class="flex-1 overflow-y-auto">
    {#if groups.length === 0}<p class="p-3 text-[12px] text-slate-500">
        {t('comments.empty')}
      </p>{/if}
    {#each groups as g (g.pageIndex)}
      <div>
        <div class="bg-slate-200/60 px-3 py-0.5 text-[11px] font-medium text-slate-600">
          {t('status.page')}
          {g.pageIndex + 1}
        </div>
        {#each g.items.filter((a) => !a.inReplyTo) as a (a.name || a.index)}
          {@const replies = g.items.filter((r) => r.inReplyTo === a.name)}
          {@const isSel = selected?.name === a.name && selected.pageIndex === g.pageIndex}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            data-testid={`comment-${g.pageIndex}-${a.index}`}
            class={[
              'cursor-pointer border-b border-slate-200 px-3 py-2 text-[12px]',
              isSel ? 'bg-blue-50' : 'hover:bg-slate-100',
            ]}
            onclick={() => {
              useAnnotationStore
                .getState()
                .select({ pageIndex: g.pageIndex, index: a.index, name: a.name });
              useViewStore.getState().goToPage(g.pageIndex);
            }}
          >
            <div class="flex items-center gap-2">
              <span class="font-medium text-slate-800">{a.author || t('comments.anonymous')}</span>
              <span class="text-[10px] uppercase text-slate-400"
                >{t(`ribbon.review.${LABEL[a.subtype] ?? 'note'}`)}</span
              >
              <span class="flex-1"></span>
              <span class="text-[10px] text-slate-400">{when(a.modified)}</span>
            </div>
            {#if editing === a.name}
              <textarea
                {@attach (input) => input.focus()}
                data-testid="comment-editor"
                class="mt-1 w-full rounded border border-slate-300 p-1 text-[12px]"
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
                class={['mt-1 whitespace-pre-wrap', !a.contents && 'italic text-slate-400']}
                ondblclick={(event) => {
                  event.stopPropagation();
                  editing = a.name;
                }}
              >
                {a.contents || t('comments.noText')}
              </p>
            {/if}
            {#each replies as r (r.name || r.index)}
              <div class="ml-3 mt-1 border-l-2 border-slate-300 pl-2">
                <div class="flex items-center gap-2">
                  <span class="font-medium text-slate-700"
                    >{r.author || t('comments.anonymous')}</span
                  >
                  <span class="flex-1"></span>
                  <span class="text-[10px] text-slate-400">{when(r.modified)}</span>
                  <button
                    type="button"
                    title={t('comments.delete')}
                    class="rounded p-0.5 text-slate-400 hover:bg-white hover:text-red-600"
                    onclick={(event) => {
                      event.stopPropagation();
                      void annotationActions.remove(g.pageIndex, r.index);
                    }}><Icon icon={Trash2} size={11} /></button
                  >
                </div>
                <p class="whitespace-pre-wrap">{r.contents}</p>
              </div>
            {/each}
            {#if replyTo === a.name}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <div class="mt-1 flex gap-1" onclick={(event) => event.stopPropagation()}>
                <input
                  {@attach (input) => input.focus()}
                  data-testid="reply-input"
                  class="h-6 flex-1 rounded border border-slate-300 px-1"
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
                  class="rounded bg-blue-600 px-2 text-white"
                  onclick={() => void submitReply(g.pageIndex, a)}
                  data-testid="reply-submit">{t('comments.reply')}</button
                >
              </div>
            {:else}
              <div class="mt-1 flex gap-2 text-[11px]">
                <button
                  type="button"
                  class="flex items-center gap-1 text-blue-700 hover:underline"
                  onclick={(event) => {
                    event.stopPropagation();
                    replyTo = a.name;
                    draft = '';
                  }}><Icon icon={Reply} size={11} /> {t('comments.reply')}</button
                >
                <button
                  type="button"
                  class="flex items-center gap-1 text-slate-500 hover:text-red-600"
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
