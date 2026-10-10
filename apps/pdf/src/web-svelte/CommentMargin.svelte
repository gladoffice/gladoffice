<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { on } from 'svelte/events';
  import { fromPdfDate } from '@/engine/pdfium/metadata';
  import {
    canEditComment,
    isSelectedCommentThread,
    type CommentMarginProps,
    type CommentThread,
    type CommentMutation,
  } from '@/app/annotations/comment-threads';
  import {
    layoutNoteMargin,
    noteMarginLeader,
    NOTE_MARGIN_WIDTH,
    NOTE_MARGIN_GUTTER,
    NOTE_MARGIN_SLOT,
  } from '@/app/annotations/note-margin-layout';
  import './comment-margin.css';

  let {
    documentKey,
    lang,
    labels,
    threads,
    anchors,
    pageWidth,
    side,
    selectedName,
    canEdit,
    onSelect,
    onMutate,
    onPrepareTarget,
    onHeightChange,
  }: CommentMarginProps = $props();
  type Editor = { kind: 'update' | 'reply'; text: string; pending: boolean; error: boolean };
  let editors = $state<Record<string, Editor>>({});
  let heights = $state<Record<string, number>>({});
  let deletion = $state<Record<string, 'pending' | 'error'>>({});
  let preparing = $state<Record<string, boolean>>({});
  let activeId = $state<string | null>(null);
  let activeOffset = $state(-20);
  let sessionKey = untrack(() => documentKey);
  let generation = 0;
  let alive = true;
  let reportedHeight: number | undefined;
  let reportedKey: string | undefined;
  const layout = $derived(layoutNoteMargin(anchors, heights, { activeId, activeOffset }));
  const cardLeft = $derived(side === 'right' ? pageWidth + NOTE_MARGIN_GUTTER : -NOTE_MARGIN_SLOT);

  $effect(() => {
    const key = documentKey;
    untrack(() => {
      if (key !== sessionKey) {
        sessionKey = key;
        generation++;
        editors = {};
        deletion = {};
        preparing = {};
        heights = {};
        activeId = null;
      }
    });
  });
  $effect(() => {
    const height = layout.height;
    if (reportedHeight !== height || reportedKey !== documentKey) {
      reportedHeight = height;
      reportedKey = documentKey;
      untrack(() => onHeightChange?.(height));
    }
  });
  $effect(() => () => {
    alive = false;
    generation++;
  });

  function isolateEvents(node: HTMLElement) {
    const stop = (event: Event) => event.stopPropagation();
    const stopPointer = on(node, 'pointerdown', stop);
    const keydown = (event: KeyboardEvent) => {
      const editable = event.target instanceof HTMLTextAreaElement;
      const key = event.key.toLowerCase();
      const command = (event.ctrlKey || event.metaKey) && !event.isComposing;
      // Keep native draft undo local, but preserve shell save/print/zoom commands.
      if (!command || key === 'enter' || (editable && ['z', 'y'].includes(key))) stop(event);
    };
    const stopKeydown = on(node, 'keydown', keydown);
    return {
      destroy() {
        stopPointer();
        stopKeydown();
      },
    };
  }
  function measure(node: HTMLElement, id: string) {
    const update = () => {
      const height = Math.ceil(node.getBoundingClientRect().height);
      if (height > 0 && heights[id] !== height) heights = { ...heights, [id]: height };
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(node);
    return {
      destroy() {
        observer?.disconnect();
      },
    };
  }
  function focusEditor(node: HTMLTextAreaElement) {
    node.focus({ preventScroll: true });
  }
  function activate(id: string) {
    if (activeId === id) return;
    const card = layout.cards.find((item) => item.id === id);
    activeOffset = card ? card.top - card.anchor.y : -20;
    activeId = id;
  }
  async function begin(thread: CommentThread, kind: Editor['kind']) {
    if (!canEdit || !canEditComment(thread.root, !!onPrepareTarget) || preparing[thread.id]) return;
    activate(thread.id);
    let name = thread.root.name;
    let id = thread.id;
    if (!name) {
      const key = documentKey;
      const token = generation;
      preparing[id] = true;
      try {
        name =
          (await onPrepareTarget?.({
            documentKey: key,
            pageIndex: thread.pageIndex,
            index: thread.root.index,
          })) || '';
      } catch {
        name = '';
      }
      if (!alive || token !== generation || key !== documentKey) return;
      delete preparing[id];
      if (!name) {
        deletion[id] = 'error';
        return;
      }
      id = `${thread.pageIndex}:${name}`;
      activeId = id;
    }
    if (!editors[id])
      editors[id] = {
        kind,
        text: kind === 'update' ? thread.root.contents : '',
        pending: false,
        error: false,
      };
    onSelect({ pageIndex: thread.pageIndex, name });
  }

  function cancel(id: string) {
    delete editors[id];
    if (activeId === id) activeId = null;
  }
  async function submit(thread: CommentThread) {
    const editor = editors[thread.id];
    if (!editor || editor.pending || !canEdit || !canEditComment(thread.root)) return;
    const text = editor.text;
    if (editor.kind === 'reply' && !text.trim()) return;
    const key = documentKey;
    const token = generation;
    editor.pending = true;
    editor.error = false;
    const request: CommentMutation = {
      documentKey: key,
      kind: editor.kind,
      target: { pageIndex: thread.pageIndex, name: thread.root.name },
      contents: text,
    };
    let ok = false;
    try {
      ok = await onMutate(request);
    } catch {
      /* The draft is the recovery surface. */
    }
    if (!alive || token !== generation || key !== documentKey || editors[thread.id] !== editor)
      return;
    editor.pending = false;
    if (ok && editor.text === text) cancel(thread.id);
    else if (!ok) editor.error = true;
  }
  async function remove(thread: CommentThread, name: string) {
    const target = [thread.root, ...thread.replies].find((item) => item.name === name);
    if (!target || !canEdit || !canEditComment(target) || deletion[thread.id] === 'pending') return;
    const key = documentKey;
    const token = generation;
    deletion[thread.id] = 'pending';
    let ok = false;
    try {
      ok = await onMutate({
        documentKey: key,
        kind: 'remove',
        target: { pageIndex: thread.pageIndex, name },
      });
    } catch {
      /* Report through the same error surface. */
    }
    if (!alive || token !== generation || key !== documentKey) return;
    if (ok) delete deletion[thread.id];
    else deletion[thread.id] = 'error';
  }
  function when(value: string): string {
    const date = fromPdfDate(value);
    if (!date) return '';
    try {
      return date.toLocaleString(lang);
    } catch {
      return date.toLocaleString();
    }
  }
</script>

<div
  class="pdf-comment-margin"
  data-testid="comment-margin"
  data-side={side}
  role="region"
  aria-label={labels.marginLabel}
  use:isolateEvents
>
  <svg
    class="pdf-comment-leaders"
    aria-hidden="true"
    style:left={`${-NOTE_MARGIN_SLOT}px`}
    width={pageWidth + NOTE_MARGIN_SLOT * 2}
    height={Math.max(1, layout.height)}
    viewBox={`${-NOTE_MARGIN_SLOT} 0 ${pageWidth + NOTE_MARGIN_SLOT * 2} ${Math.max(1, layout.height)}`}
  >
    {#each layout.cards as card (card.id)}
      <polyline
        data-leader-id={card.id}
        points={noteMarginLeader(card, pageWidth, side)
          .map((point) => `${point.x},${point.y}`)
          .join(' ')}
      />
    {/each}
  </svg>
  {#each threads as thread (thread.id)}
    {@const card = layout.cards.find((item) => item.id === thread.id)}
    {@const editor = editors[thread.id]}
    {@const editable = canEdit && canEditComment(thread.root)}
    {@const preparable =
      canEdit && canEditComment(thread.root, !!onPrepareTarget) && !preparing[thread.id]}
    {#if card}
      <article
        class="pdf-comment-card"
        class:pdf-comment-card-active={activeId === thread.id}
        data-testid="margin-thread"
        data-thread-id={thread.id}
        data-selected={isSelectedCommentThread(thread, selectedName)}
        style:left={`${cardLeft}px`}
        style:top={`${card.top}px`}
        style:width={`${NOTE_MARGIN_WIDTH}px`}
        use:measure={thread.id}
      >
        <button
          type="button"
          class="pdf-comment-heading"
          data-testid="margin-select"
          onclick={() => onSelect({ pageIndex: thread.pageIndex, name: thread.root.name })}
        >
          <span class="pdf-comment-author">{thread.root.author || labels.anonymous}</span>
          {#if thread.root.modified}<time>{when(thread.root.modified)}</time>{/if}
        </button>
        {#if !editor || editor.kind !== 'update'}<p class="pdf-comment-text">
            {thread.root.contents || labels.noText}
          </p>{/if}
        {#each thread.replies as reply (`${reply.name}:${reply.index}`)}
          <div class="pdf-comment-reply" data-reply-name={reply.name}>
            <div class="pdf-comment-reply-heading">
              <span class="pdf-comment-author">{reply.author || labels.anonymous}</span><button
                type="button"
                disabled={!canEdit || !canEditComment(reply) || deletion[thread.id] === 'pending'}
                onclick={() => remove(thread, reply.name)}>{labels.delete}</button
              >
            </div>
            {#if reply.modified}<time>{when(reply.modified)}</time>{/if}
            <p class="pdf-comment-text">{reply.contents || labels.noText}</p>
          </div>
        {/each}
        {#if editor}
          <form
            class="pdf-comment-editor"
            onsubmit={(event) => {
              event.preventDefault();
              void submit(thread);
            }}
          >
            <textarea
              data-testid="margin-editor"
              aria-label={editor.kind === 'reply' ? labels.replyPlaceholder : labels.contents}
              placeholder={editor.kind === 'reply' ? labels.replyPlaceholder : undefined}
              value={editor.text}
              oninput={(event) => {
                editor.text = event.currentTarget.value;
                editor.error = false;
              }}
              onfocus={() => activate(thread.id)}
              onkeydown={(event) => {
                if (event.isComposing) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancel(thread.id);
                } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void submit(thread);
                }
              }}
              use:focusEditor
              rows="3"></textarea>
            <div class="pdf-comment-actions">
              <button
                type="submit"
                disabled={!editable ||
                  editor.pending ||
                  (editor.kind === 'reply' && !editor.text.trim())}
                >{editor.kind === 'reply' ? labels.reply : labels.apply}</button
              ><button type="button" onclick={() => cancel(thread.id)}>{labels.cancel}</button>
            </div>
            {#if editor.error}<p role="alert" class="pdf-comment-error">{labels.saveFailed}</p>{/if}
          </form>
        {:else}
          <div class="pdf-comment-actions">
            <button type="button" disabled={!preparable} onclick={() => begin(thread, 'reply')}
              >{labels.reply}</button
            ><button type="button" disabled={!preparable} onclick={() => begin(thread, 'update')}
              >{labels.edit}</button
            ><button
              type="button"
              disabled={!editable || deletion[thread.id] === 'pending'}
              onclick={() => remove(thread, thread.root.name)}>{labels.delete}</button
            >
          </div>
        {/if}
        {#if !thread.root.name && !onPrepareTarget}<p class="pdf-comment-hint">
            {labels.unnamedThread}
          </p>{/if}
        {#if deletion[thread.id] === 'error'}<p role="alert" class="pdf-comment-error">
            {labels.saveFailed}
          </p>{/if}
      </article>
    {/if}
  {/each}
</div>
