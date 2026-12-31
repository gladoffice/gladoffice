// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { fireEvent, waitFor } from '@testing-library/dom';
import CommentMargin from '@/web-svelte/CommentMargin.svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { buildCommentThreads, type CommentMarginProps } from '@/app/annotations/comment-threads';
import type { AnnotationInfo } from '@/engine/pdfium/annots';

const note = (name: string, index = 0): AnnotationInfo => ({
  index,
  object: 0,
  name,
  subtype: 1,
  rect: { left: 10, bottom: 10, right: 30, top: 30 },
  contents: `Saved ${name}`,
  author: 'Reviewer',
  subject: '',
  modified: '',
  created: '',
  color: null,
  interiorColor: null,
  opacity: 1,
  flags: 4,
  strokeWidth: 1,
  hasAppearance: false,
});
const labels = {
  marginLabel: 'Page comments',
  edit: 'Edit comment',
  saveFailed: 'The comment could not be saved. Your draft is still here.',
  unnamedThread: 'This imported comment has no persistent ID. You can read it here.',
  anonymous: 'Anonymous',
  noText: '(no text)',
  reply: 'Reply',
  replyPlaceholder: 'Write a reply…',
  delete: 'Delete',
  contents: 'Comment',
  apply: 'Apply',
  cancel: 'Cancel',
};
const dispose: Array<() => void> = [];
afterEach(() => {
  dispose.splice(0).forEach((fn) => fn());
  document.body.innerHTML = '';
});

function host(overrides: Partial<CommentMarginProps> = {}) {
  const props = createComponentProps<CommentMarginProps>({
    documentKey: 'file-a',
    lang: 'en',
    labels,
    threads: buildCommentThreads(0, [note('a'), note('b', 1)]),
    anchors: [
      { id: '0:a', x: 50, y: 100 },
      { id: '0:b', x: 60, y: 130 },
    ],
    pageWidth: 600,
    side: 'right',
    selectedName: null,
    canEdit: true,
    onSelect: vi.fn(),
    onMutate: vi.fn(async () => true),
    ...overrides,
  });
  const target = document.createElement('div');
  document.body.append(target);
  const instance = flushSync(() => mount(CommentMargin, { target, props }));
  dispose.push(() => {
    void unmount(instance);
    flushSync();
  });
  const card = () => target.querySelector<HTMLElement>('[data-thread-id="0:a"]')!;
  const button = (text: string) =>
    [...card().querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const click = (text: string) =>
    flushSync(() => {
      fireEvent.click(button(text));
    });
  const editor = () => card().querySelector<HTMLTextAreaElement>('textarea')!;
  const input = (text: string) =>
    flushSync(() => {
      fireEvent.input(editor(), { target: { value: text } });
    });
  return { props, target, card, click, editor, input };
}

describe('PDF Svelte comment margin', () => {
  it('prepares an unnamed imported thread before opening a persistent reply draft', async () => {
    const onPrepareTarget = vi.fn(async () => {
      h.props.threads = buildCommentThreads(0, [note('prepared')]);
      h.props.anchors = [{ id: '0:prepared', x: 50, y: 100 }];
      return 'prepared';
    });
    const h: ReturnType<typeof host> = host({
      threads: buildCommentThreads(0, [note('')]),
      anchors: [{ id: '0:@0', x: 50, y: 100 }],
      onPrepareTarget,
    });
    const reply = [...h.target.querySelectorAll('button')].find(
      (button) => button.textContent === 'Reply',
    )!;
    expect(reply).not.toBeDisabled();
    flushSync(() => {
      fireEvent.click(reply);
    });
    await waitFor(() =>
      expect(onPrepareTarget).toHaveBeenCalledWith({
        documentKey: 'file-a',
        pageIndex: 0,
        index: 0,
      }),
    );
    await waitFor(() =>
      expect(h.target.querySelector('[data-thread-id="0:prepared"] textarea')).not.toBeNull(),
    );
    expect(h.target.querySelector('textarea')).toHaveFocus();
  });

  it('submits with Ctrl+Enter and cancels with Escape through the mounted event boundary', async () => {
    const onMutate = vi.fn(async () => true);
    const h = host({ onMutate });
    h.click('Reply');
    h.input('Keyboard reply');
    flushSync(() => {
      fireEvent.keyDown(h.editor(), { key: 'Enter', ctrlKey: true });
    });
    await waitFor(() => expect(onMutate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(h.card().querySelector('textarea')).toBeNull());
    h.click('Reply');
    h.input('Discard this');
    flushSync(() => {
      fireEvent.keyDown(h.editor(), { key: 'Escape' });
    });
    expect(h.card().querySelector('textarea')).toBeNull();
  });

  it('reports height changes without a parent callback identity feedback loop', () => {
    const onHeightChange = vi.fn();
    const h = host({ onHeightChange });
    expect(onHeightChange).toHaveBeenCalledTimes(1);
    const nextCallback = vi.fn();
    flushSync(() => {
      h.props.onHeightChange = nextCallback;
      h.props.anchors = [...h.props.anchors];
    });
    expect(nextCallback).not.toHaveBeenCalled();
    flushSync(() => {
      h.props.anchors = [{ id: '0:a', x: 50, y: 600 }];
    });
    expect(nextCallback).toHaveBeenCalledTimes(1);
  });

  it('isolates page navigation while allowing shell save and document undo from buttons', () => {
    const h = host();
    const received = vi.fn();
    window.addEventListener('keydown', received);
    try {
      h.click('Reply');
      fireEvent.keyDown(h.editor(), { key: 'ArrowDown' });
      fireEvent.keyDown(h.editor(), { key: 'z', ctrlKey: true });
      expect(received).not.toHaveBeenCalled();
      fireEvent.keyDown(h.editor(), { key: 's', ctrlKey: true });
      expect(received).toHaveBeenCalledTimes(1);
      h.click('Cancel');
      fireEvent.keyDown(h.card().querySelector('button')!, { key: 'z', ctrlKey: true });
      expect(received).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('keydown', received);
    }
  });

  it('preserves draft, caret, focus and leader endpoints across live language, zoom, spread and sidebar changes', () => {
    const h = host();
    h.click('Reply');
    h.input('Unsent reply');
    const editor = h.editor();
    editor.focus();
    editor.setSelectionRange(3, 8);
    const before = h.card().style.top;
    flushSync(() => {
      h.props.lang = 'en-GB';
      h.props.labels = { ...labels, reply: 'Reply (live)' };
      h.props.pageWidth = 900;
      h.props.side = 'left';
      h.props.selectedName = 'b';
      h.props.anchors = [
        { id: '0:a', x: 75, y: 150 },
        { id: '0:b', x: 90, y: 195 },
      ];
      h.props.threads = buildCommentThreads(0, [note('a', 5), note('b', 6)]);
    });
    expect(h.editor()).toBe(editor);
    expect(editor.value).toBe('Unsent reply');
    expect(editor).toHaveFocus();
    expect(editor.selectionStart).toBe(3);
    expect(editor.selectionEnd).toBe(8);
    expect(parseFloat(h.card().style.top) - parseFloat(before)).toBe(50);
    expect(h.card().textContent).toContain('Reply (live)');
    expect(h.target.querySelector('[data-leader-id="0:a"]')?.getAttribute('points')).toMatch(
      /^75,150 /,
    );
    expect(h.target.querySelector('[data-leader-id="0:a"]')?.getAttribute('points')).toMatch(
      / -24,\d+$/,
    );
  });
  it('retains a failed edit and blocks duplicate save requests', async () => {
    let finish!: (ok: boolean) => void;
    const onMutate = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    const h = host({ onMutate });
    h.click('Edit comment');
    h.input('Updated note');
    h.click('Apply');
    h.click('Apply');
    expect(onMutate).toHaveBeenCalledTimes(1);
    expect(onMutate).toHaveBeenCalledWith({
      documentKey: 'file-a',
      kind: 'update',
      target: { pageIndex: 0, name: 'a' },
      contents: 'Updated note',
    });
    finish(false);
    await waitFor(() => expect(h.card().querySelector('[role="alert"]')).not.toBeNull());
    expect(h.editor().value).toBe('Updated note');
  });
  it('does not erase text typed after an older successful reply submission', async () => {
    let finish!: (ok: boolean) => void;
    const h = host({
      onMutate: () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    });
    h.click('Reply');
    h.input('First version');
    h.click('Reply');
    h.input('Newer version');
    finish(true);
    await Promise.resolve();
    flushSync();
    expect(h.editor().value).toBe('Newer version');
  });
  it('clears an old document draft and ignores its late save result', async () => {
    let finish!: (ok: boolean) => void;
    const h = host({
      onMutate: () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    });
    h.click('Reply');
    h.input('Private old draft');
    h.click('Reply');
    flushSync(() => {
      h.props.documentKey = 'file-b';
    });
    expect(h.target.querySelector('textarea')).toBeNull();
    finish(false);
    await Promise.resolve();
    flushSync();
    expect(h.target.textContent).not.toContain('Private old draft');
    expect(h.target.querySelector('[role="alert"]')).toBeNull();
  });
  it('keeps drafts on permission changes and does not submit during IME composition', () => {
    const onMutate = vi.fn(async () => true);
    const h = host({ onMutate });
    h.click('Reply');
    h.input('Composing');
    flushSync(() => {
      fireEvent.keyDown(h.editor(), { key: 'Enter', ctrlKey: true, isComposing: true });
    });
    expect(onMutate).not.toHaveBeenCalled();
    flushSync(() => {
      h.props.canEdit = false;
    });
    expect(h.editor().value).toBe('Composing');
    expect(h.card().querySelector<HTMLButtonElement>('button[type="submit"]')).toBeDisabled();
    expect(onMutate).not.toHaveBeenCalled();
  });
  it('selects existing identities and deletes a reply through the same mutation callback', async () => {
    const root = note('a');
    const reply = { ...note('reply', 1), inReplyTo: 'a' };
    const onMutate = vi.fn(async () => true);
    const onSelect = vi.fn();
    const h = host({
      threads: buildCommentThreads(0, [root, reply]),
      onMutate,
      onSelect,
      selectedName: 'reply',
    });
    expect(h.card()).toHaveAttribute('data-selected', 'true');
    flushSync(() => {
      fireEvent.click(h.card().querySelector<HTMLButtonElement>('[data-testid="margin-select"]')!);
    });
    expect(onSelect).toHaveBeenCalledWith({ pageIndex: 0, name: 'a' });
    flushSync(() => {
      fireEvent.click(
        h.card().querySelector<HTMLButtonElement>('[data-reply-name="reply"] button')!,
      );
    });
    await waitFor(() =>
      expect(onMutate).toHaveBeenCalledWith({
        documentKey: 'file-a',
        kind: 'remove',
        target: { pageIndex: 0, name: 'reply' },
      }),
    );
  });
});
