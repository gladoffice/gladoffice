// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import LeftPanel from '@/app/components/panels/LeftPanel.svelte';
import PropertiesPanel from '@/app/components/panels/PropertiesPanel.svelte';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { uiStore } from '@/app/stores/uiStore';
import { formStore } from '@/app/forms/formActions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { createBlankDocument } from '@/engine/pdfium/create';
import { createAnnotation, readAnnotations, ANNOT } from '@/engine/pdfium/annots';
import { createField, readFields, FIELD } from '@/engine/pdfium/forms';
import { PdfDocument } from '@/engine/pdfium/document';
import { createSelfSignedId, signDocument } from '@/engine/sign';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.setState({
    leftPanel: 'pages',
    tool: 'hand',
    tab: 'home',
    selectedPages: [],
    currentPage: 0,
  });
  annotationStore.setState({ selected: null });
  formStore.setState({ selected: null });
  uiStore.setState({ busy: null });
  // These tests exercise page operations; thumbnails remain outside the viewport.
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(async () => {
  for (const item of mounted.splice(0)) await unmount(item);
  document.body.replaceChildren();
  documentStore.getState().close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function setup(component: typeof LeftPanel = LeftPanel) {
  const target = document.createElement('div');
  document.body.append(target);
  mounted.push(mount(component, { target }));
  flushSync();
  return within(target);
}
const focusedElement = () => document.activeElement as HTMLElement;
async function open(pages = 1) {
  await documentStore
    .getState()
    .openBytes({ name: 'panels.pdf', bytes: await createBlankDocument(pages) });
}

it('PDF page panel applies context actions to the selection and reorders dragged pages', async () => {
  await open(4);
  const ui = setup();
  fireEvent.click(ui.getByTestId('thumb-0'));
  fireEvent.click(ui.getByTestId('thumb-1'), { ctrlKey: true });
  fireEvent.click(ui.getByTestId('thumb-2'), { shiftKey: true });
  fireEvent.click(ui.getByTestId('thumb-0'), { metaKey: true });
  flushSync();
  expect(viewStore.getState().selectedPages).toEqual([1, 2]);
  expect(ui.getByTestId('thumb-2')).toHaveAttribute('data-selected', 'true');
  fireEvent.contextMenu(ui.getByTestId('thumb-1'), { clientX: 100, clientY: 200 });
  flushSync();
  fireEvent.click(ui.getByRole('menuitem', { name: 'Rotate right 90°' }));
  await waitFor(() =>
    expect(documentStore.getState().pages.map((p) => p.rotation)).toEqual([0, 1, 1, 0]),
  );
  await waitFor(() => expect(uiStore.getState().busy).toBeNull());
  const data = new Map<string, string>();
  const dataTransfer = {
    types: ['application/x-gladoffice-pdf-pages'],
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: '',
    dropEffect: '',
  };
  fireEvent.dragStart(ui.getByTestId('thumb-1').parentElement!, { dataTransfer });
  const last = ui.getByTestId('thumb-3').parentElement!;
  fireEvent(
    last,
    Object.assign(new MouseEvent('dragover', { bubbles: true, cancelable: true, clientY: 10 }), {
      dataTransfer,
    }),
  );
  flushSync();
  expect(last).toHaveClass('drop-after');
  fireEvent(
    last,
    Object.assign(new MouseEvent('drop', { bubbles: true, cancelable: true, clientY: 10 }), {
      dataTransfer,
    }),
  );
  await waitFor(() =>
    expect(documentStore.getState().pages.map((p) => p.rotation)).toEqual([0, 0, 1, 1]),
  );
  await waitFor(() => expect(uiStore.getState().busy).toBeNull());
  expect(await undoDocumentOp()).toBe(true);
  flushSync();
  expect(documentStore.getState().pages.map((p) => p.rotation)).toEqual([0, 1, 1, 0]);
  fireEvent.click(ui.getByTestId('panel-pages'));
  flushSync();
  expect(ui.queryByTestId('pages-panel')).toBeNull();
  fireEvent.click(ui.getByTestId('panel-pages'));
  flushSync();
  expect(ui.getByTestId('thumb-0')).toHaveAttribute('aria-current', 'page');
});

it('PDF comment and annotation properties edit real annotations and retain undo', async () => {
  await open();
  const doc = documentStore.getState().doc!;
  createAnnotation(doc, 0, {
    subtype: ANNOT.SQUARE,
    name: 'note',
    contents: 'Original note',
    rect: { left: 20, bottom: 20, right: 80, top: 80 },
  });
  documentStore.getState().bump();
  const ui = setup();
  fireEvent.click(ui.getByTestId('panel-comments'));
  flushSync();
  fireEvent.click(ui.getByText('Original note'));
  const properties = setup(PropertiesPanel);
  const contents = properties.getByTestId('prop-contents');
  expect(contents).toHaveValue('Original note');
  fireEvent.change(contents, { target: { value: 'Revised note' } });
  fireEvent.blur(contents);
  await waitFor(() => expect(ui.getByText('Revised note')).toBeInTheDocument());
  await waitFor(() => expect(uiStore.getState().busy).toBeNull());
  expect(await undoDocumentOp()).toBe(true);
  await waitFor(() => expect(ui.getByText('Original note')).toBeInTheDocument());
  fireEvent.doubleClick(ui.getByText('Original note'));
  flushSync();
  expect(ui.getByTestId('comment-editor')).toHaveFocus();
  fireEvent.input(ui.getByTestId('comment-editor'), { target: { value: 'Edited in comments' } });
  fireEvent.blur(ui.getByTestId('comment-editor'));
  await waitFor(() => expect(ui.getByText('Edited in comments')).toBeInTheDocument());
  await waitFor(() => expect(uiStore.getState().busy).toBeNull());
  fireEvent.click(ui.getByRole('button', { name: 'Reply' }));
  flushSync();
  expect(ui.getByTestId('reply-input')).toHaveFocus();
  fireEvent.input(ui.getByTestId('reply-input'), { target: { value: 'A reply' } });
  fireEvent.keyDown(ui.getByTestId('reply-input'), { key: 'Enter' });
  await waitFor(() => expect(ui.getByText('A reply')).toBeInTheDocument());
  expect(readAnnotations(documentStore.getState().doc!, 0)).toHaveLength(2);
});

// docs/spec/accessibility.md, Keyboard: a row a pointer selects has a focusable control
it('PDF comments from the keyboard: the comment is a button that selects it and F2 edits it', async () => {
  await open();
  const doc = documentStore.getState().doc!;
  createAnnotation(doc, 0, {
    subtype: ANNOT.SQUARE,
    name: 'note',
    contents: 'Keyboard note',
    rect: { left: 20, bottom: 20, right: 80, top: 80 },
  });
  documentStore.getState().bump();
  const ui = setup();
  fireEvent.click(ui.getByTestId('panel-comments'));
  flushSync();
  const comment = ui.getByRole('button', { name: 'Keyboard note' });
  // a keyboard press on a button arrives as its click
  comment.click();
  flushSync();
  expect(comment).toHaveAttribute('aria-current', 'true');
  fireEvent.keyDown(comment, { key: 'F2' });
  flushSync();
  expect(ui.getByTestId('comment-editor')).toHaveFocus();
});

// docs/spec/accessibility.md, Keyboard: a press never loses the focus
it('PDF comments keep the keyboard focus after Escape, a reply and a deletion', async () => {
  await open();
  const doc = documentStore.getState().doc!;
  for (const name of ['first', 'second'])
    createAnnotation(doc, 0, {
      subtype: ANNOT.SQUARE,
      name,
      contents: name,
      rect: { left: 20, bottom: 20, right: 80, top: 80 },
    });
  documentStore.getState().bump();
  const stage = document.createElement('div');
  stage.tabIndex = 0;
  stage.dataset.testid = 'page-stage';
  document.body.append(stage);
  const ui = setup();
  fireEvent.click(ui.getByTestId('panel-comments'));
  flushSync();
  const idle = () => waitFor(() => expect(uiStore.getState().busy).toBeNull());
  const row = (index: number) => within(ui.getByTestId(`comment-0-${index}`));

  fireEvent.keyDown(ui.getByRole('button', { name: 'first' }), { key: 'F2' });
  flushSync();
  const field = ui.getByRole('textbox', { name: 'Comment' });
  fireEvent.input(field, { target: { value: 'given up' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  await waitFor(() => expect(ui.getByRole('button', { name: 'first' })).toHaveFocus());

  row(0).getByRole('button', { name: 'Reply' }).click();
  flushSync();
  fireEvent.keyDown(ui.getByRole('textbox', { name: 'Write a reply…' }), { key: 'Escape' });
  await waitFor(() => expect(row(0).getByRole('button', { name: 'Reply' })).toHaveFocus());
  row(0).getByRole('button', { name: 'Reply' }).click();
  flushSync();
  const reply = ui.getByRole('textbox', { name: 'Write a reply…' });
  fireEvent.input(reply, { target: { value: 'Agreed' } });
  fireEvent.keyDown(reply, { key: 'Enter' });
  await waitFor(() => expect(ui.getByText('Agreed')).toBeInTheDocument());
  await idle();
  await waitFor(() => expect(row(0).getByRole('button', { name: 'Reply' })).toHaveFocus());

  // the last comment: by the keyboard the one before it takes the focus, by the mouse the page
  const press = (index: number, keyboard: boolean) => {
    const button = row(index).getAllByRole('button', { name: 'Delete' }).at(-1)!;
    // jsdom does not tell the keyboard's focus from the mouse's
    const matches = button.matches.bind(button);
    vi.spyOn(button, 'matches').mockImplementation((selector) =>
      selector === ':focus-visible' ? keyboard : matches(selector),
    );
    button.focus();
    button.click();
  };
  press(1, true);
  await waitFor(() => expect(ui.queryByRole('button', { name: 'second' })).toBeNull());
  await idle();
  await waitFor(() => expect(ui.getByTestId('comments-panel')).toContainElement(focusedElement()));
  // the key still held presses nothing there, a new press does
  const passes = (repeat: boolean) => fireEvent.keyDown(focusedElement(), { key: 'Enter', repeat });
  expect(focusedElement()).toHaveAccessibleName('Delete');
  expect([passes(true), passes(false)]).toEqual([false, true]);
  press(0, false);
  await waitFor(() => expect(ui.queryByRole('button', { name: 'first' })).toBeNull());
  await idle();
  await waitFor(() => expect(stage).toHaveFocus());
});

it('PDF field properties edit names and flags and show the restored value after undo', async () => {
  await open();
  createField(documentStore.getState().doc!, 0, {
    type: FIELD.TEXTFIELD,
    name: 'City',
    value: 'Paris',
    rect: { left: 20, bottom: 20, right: 180, top: 50 },
  });
  documentStore.getState().bump();
  const field = readFields(documentStore.getState().doc!, 0)[0]!;
  viewStore.setState({ tab: 'forms' });
  formStore.getState().select({ pageIndex: 0, index: field.index, name: field.name });
  const ui = setup(PropertiesPanel);
  expect(ui.getByDisplayValue('Paris')).toBeInTheDocument();
  // a refused name leaves the box
  fireEvent.input(ui.getByTestId('field-name'), { target: { value: 'my.city' } });
  fireEvent.blur(ui.getByTestId('field-name'));
  await waitFor(() => expect(uiStore.getState().errorDialog).not.toBeNull());
  await waitFor(() => expect(ui.getByTestId('field-name')).toHaveValue('City'));
  uiStore.setState({ errorDialog: null });
  fireEvent.input(ui.getByTestId('field-name'), { target: { value: 'Town' } });
  fireEvent.blur(ui.getByTestId('field-name'));
  await waitFor(() => expect(uiStore.getState().busy).toBeNull());
  expect(ui.getByTestId('field-name')).toHaveValue('Town');
  fireEvent.click(ui.getByRole('checkbox', { name: 'Required' }));
  await waitFor(() => expect(readFields(documentStore.getState().doc!, 0)[0]!.required).toBe(true));
  await waitFor(() => expect(uiStore.getState().busy).toBeNull());
  const savedField = async () => {
    const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
    try {
      return readFields(saved, 0)[0];
    } finally {
      saved.dispose();
    }
  };
  expect(await savedField()).toMatchObject({ name: 'Town', required: true, value: 'Paris' });
  expect(await undoDocumentOp()).toBe(true);
  await waitFor(() => expect(ui.getByRole('checkbox', { name: 'Required' })).not.toBeChecked());
  expect(await savedField()).toMatchObject({ name: 'Town', required: false });
  // the rename is its own undo step
  expect(await undoDocumentOp()).toBe(true);
  expect(await savedField()).toMatchObject({ name: 'City', required: false, value: 'Paris' });
});

it('PDF signatures panel verifies a real signed file and drops it when another document opens', async () => {
  const { id } = await createSelfSignedId({ name: 'Panel Signer', password: 'test', days: 30 });
  const bytes = await signDocument(await createBlankDocument(), { id, pageIndex: 0 });
  await documentStore.getState().openBytes({ name: 'signed.pdf', bytes });
  const ui = setup();
  fireEvent.click(ui.getByTestId('panel-signatures'));
  flushSync();
  await waitFor(
    () => expect(ui.getByTestId('signature-0')).toHaveAttribute('data-status', 'untrusted'),
    { timeout: 10000 },
  );
  expect(ui.getByText('Panel Signer')).toBeInTheDocument();
  await open();
  await waitFor(() => expect(ui.queryByTestId('signature-0')).toBeNull());
  await waitFor(() =>
    expect(ui.getByText('This document has no digital signatures.')).toBeInTheDocument(),
  );
});
