// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { isEditableTarget, navigationAction } from '@/app/view/keyboard-navigation';

const context = {
  pageCount: 7,
  currentPage: 1,
  facing: true,
  editing: false,
  dialogOpen: false,
  viewportHeight: 600,
};
const event = (key: string, target: Element = document.body, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
  Object.defineProperty(e, 'target', { value: target });
  return e;
};
it('PDF navigation steps facing rows and respects form, text editor and dialog focus', () => {
  expect(navigationAction(event('ArrowRight'), context)).toEqual({ kind: 'page', page: 2 });
  expect(navigationAction(event('ArrowLeft'), context)).toEqual({ kind: 'page', page: 0 });
  for (const tag of ['input', 'textarea', 'select'])
    expect(navigationAction(event('ArrowRight', document.createElement(tag)), context)).toBeNull();
  const editor = document.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  const span = editor.appendChild(document.createElement('span'));
  expect(navigationAction(event('Home', span), context)).toBeNull();
  expect(navigationAction(event('ArrowRight'), { ...context, editing: true })).toBeNull();
  expect(navigationAction(event('ArrowRight'), { ...context, dialogOpen: true })).toBeNull();
  expect(
    navigationAction(event('ArrowRight', document.body, { isComposing: true }), context),
  ).toBeNull();
  expect(
    navigationAction(event('ArrowRight', document.body, { altKey: true }), context),
  ).toBeNull();
});
it('PDF keyboard navigation preserves button activation and thumbnail focus ownership', () => {
  const button = document.createElement('button');
  expect(navigationAction(event(' ', button), context)).toBeNull();
  expect(navigationAction(event('PageDown'), context)).toEqual({ kind: 'scroll', delta: 540 });
  expect(navigationAction(event(' ', document.body, { shiftKey: true }), context)).toEqual({
    kind: 'scroll',
    delta: -540,
  });
  const panel = document.createElement('div');
  panel.dataset.testid = 'pages-panel';
  panel.append(button);
  expect(navigationAction(event('ArrowDown', button), context)).toEqual({
    kind: 'page',
    page: 2,
    focusThumbnail: true,
  });
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  menu.append(button);
  expect(navigationAction(event('ArrowDown', button), context)).toBeNull();
});

it('PDF navigation yields to native modal dialogs used by XFA confirmation', () => {
  const dialog = document.createElement('dialog');
  dialog.open = true;
  const button = dialog.appendChild(document.createElement('button'));
  expect(navigationAction(event('ArrowRight', button), context)).toBeNull();
});
it('PDF keys stay inert in fields and ARIA text and value widgets', () => {
  const box = document.createElement('div');
  box.setAttribute('contenteditable', 'true');
  box.innerHTML = '<p>text</p><span contenteditable="false"><b>island</b></span>';
  const slider = document.createElement('div');
  slider.setAttribute('role', 'slider');
  const input = document.createElement('input');
  document.body.append(box, slider, input);
  const text = box.querySelector('p')!.firstChild!;
  expect(isEditableTarget(input)).toBe(true);
  // a text node counts as its parent; a contenteditable="false" island does not type
  expect(isEditableTarget(text)).toBe(true);
  expect(isEditableTarget(box.querySelector('b'))).toBe(false);
  expect(isEditableTarget(slider)).toBe(true);
  expect(isEditableTarget(document.body)).toBe(false);
  expect(navigationAction(event('ArrowRight', slider), context)).toBeNull();
  box.remove();
  slider.remove();
  input.remove();
});
