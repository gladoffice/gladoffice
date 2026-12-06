// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { LANGS, htmlDir } from '@gladoffice/i18n';
import { initI18n, changeLanguage, t } from '@/app/i18n.svelte';
import PageToolsDialog from '@/web-svelte/PageToolsDialog.svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import type { PageToolsDialogProps } from '@/app/pages/page-tools-dialog';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
function setup(mode: PageToolsDialogProps['mode'], overrides: Partial<PageToolsDialogProps> = {}) {
  const target = document.createElement('div');
  document.body.append(target);
  const props = createComponentProps<PageToolsDialogProps>({
    mode,
    lang: 'en',
    documentKey: {},
    pageCount: 7,
    firstPageSize: { width: 200, height: 400 },
    canApply: true,
    onApply: vi.fn(async () => true),
    onClose: vi.fn(),
    ...overrides,
  });
  const component = mount(PageToolsDialog, { target, props });
  mounted.push(component);
  flushSync();
  return { props, component, ui: within(target), target };
}
const settle = async () => {
  await Promise.resolve();
  flushSync();
};
function change(input: HTMLElement, value: string) {
  fireEvent.input(input, { target: { value } });
  fireEvent.change(input, { target: { value } });
  flushSync();
}
/** picks a value in the shared Select, as the user does: open the list, click the option */
function choose(trigger: HTMLElement, value: string) {
  fireEvent.click(trigger);
  flushSync();
  const option = trigger
    .closest('.menu-select')!
    .querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`);
  if (!option) throw new Error(`no option ${value}`);
  fireEvent.click(option);
  flushSync();
}

it('PDF paper dialog submits every preset in portrait or landscape', async () => {
  for (const [preset, width, height] of [
    ['A3', 842, 1191],
    ['A4', 595, 842],
    ['A5', 420, 595],
    ['Letter', 612, 792],
    ['Legal', 612, 1008],
  ] as const) {
    for (const orientation of ['portrait', 'landscape']) {
      const { ui, props, component } = setup('size');
      choose(ui.getByTestId('page-tools-paper'), preset);
      choose(ui.getByLabelText('Orientation'), orientation);
      fireEvent.click(ui.getByRole('button', { name: 'Apply' }));
      await settle();
      expect(props.onApply).toHaveBeenCalledWith(
        {
          type: 'size',
          size: orientation === 'portrait' ? { width, height } : { width: height, height: width },
        },
        expect.any(AbortSignal),
      );
      expect(props.onClose).toHaveBeenCalledTimes(1);
      await unmount(component);
      mounted.splice(mounted.indexOf(component), 1);
    }
  }
});

it('PDF N-up dialog validates counts and previews the selected traversal', async () => {
  const { ui, props } = setup('nup');
  const count = ui.getByLabelText('Pages per sheet');
  for (const invalid of ['1', '17', '2.5', '']) {
    change(count, invalid);
    expect(ui.getByRole('button', { name: 'Open result' })).toBeDisabled();
    expect(ui.getByRole('alert')).toHaveTextContent('Enter a whole number from 2 to 16.');
  }
  expect(props.onApply).not.toHaveBeenCalled();
  change(count, '5');
  choose(ui.getByLabelText('Page sequence'), 'vertical');
  const preview = ui.getByLabelText('Layout preview');
  expect(
    [...preview.querySelectorAll('[data-page]')].map((el) => [
      el.textContent,
      (el as HTMLElement).style.gridColumn,
      (el as HTMLElement).style.gridRow,
    ]),
  ).toEqual([
    ['1', '1', '1'],
    ['2', '1', '2'],
    ['3', '2', '1'],
    ['4', '2', '2'],
    ['5', '3', '1'],
  ]);
  choose(ui.getByLabelText('Page sequence'), 'horizontal');
  fireEvent.click(ui.getByLabelText('Show separator lines'));
  flushSync();
  fireEvent.click(ui.getByRole('button', { name: 'Open result' }));
  await settle();
  expect(props.onApply).toHaveBeenCalledWith(
    { type: 'nup', options: { perSheet: 5, direction: 'horizontal', separator: true } },
    expect.any(AbortSignal),
  );
});

it.each([2, 4, 9])(
  'PDF grid dialog offers 2, 4 and 9 cells and explains form output (%i)',
  async (count) => {
    const { ui, props } = setup('grid');
    expect(
      ui.getByText(
        'Form fields become page content in the result. The source keeps its editable fields.',
      ),
    ).toBeVisible();
    choose(ui.getByLabelText('Pages per source page'), String(count));
    expect(ui.getByLabelText('Layout preview').querySelectorAll('[data-page]')).toHaveLength(count);
    fireEvent.click(ui.getByRole('button', { name: 'Open result' }));
    await settle();
    expect(props.onApply).toHaveBeenCalledWith({ type: 'grid', count }, expect.any(AbortSignal));
  },
);

// Loads all 21 language bundles in turn: well under a second alone, but slower than the
// default 5 s timeout when the whole suite runs in parallel on a busy machine.
it(
  'PDF page tool dialogs retain drafts and focus across live language changes',
  { timeout: 30_000 },
  async () => {
    const { ui, props } = setup('nup');
    const count = ui.getByRole('spinbutton', { name: 'Pages per sheet' });
    change(count, '13');
    count.focus();
    for (const lang of LANGS) {
      await changeLanguage(lang);
      flushSync(() => {
        props.lang = lang;
      });
      expect(ui.getByRole('dialog')).toHaveAttribute('dir', htmlDir(lang));
      expect(ui.getByRole('spinbutton', { name: t('pageTools.perSheet') })).toBe(count);
      expect(count).toHaveValue(13);
      expect(count).toHaveFocus();
    }
    expect(props.onApply).not.toHaveBeenCalled();
  },
);

it.each(['cancel', 'escape', 'identity', 'permission', 'dispose'] as const)(
  'PDF page tool dialogs prevent duplicate submissions and abort canceled or stale work (%s)',
  async (reason) => {
    let resolve!: (value: boolean) => void;
    const onApply = vi.fn(
      (_request, _signal: AbortSignal) =>
        new Promise<boolean>((done) => {
          resolve = done;
        }),
    );
    const { ui, props, component } = setup('nup', { onApply });
    const apply = ui.getByRole('button', { name: 'Open result' });
    fireEvent.click(apply);
    flushSync();
    fireEvent.click(apply);
    flushSync();
    expect(onApply).toHaveBeenCalledTimes(1);
    const signal = onApply.mock.calls[0]![1];
    if (reason === 'cancel') fireEvent.click(ui.getByRole('button', { name: 'Cancel' }));
    if (reason === 'escape') fireEvent.keyDown(ui.getByRole('dialog'), { key: 'Escape' });
    if (reason === 'identity')
      flushSync(() => {
        props.documentKey = {};
      });
    if (reason === 'permission')
      flushSync(() => {
        props.canApply = false;
      });
    if (reason === 'dispose') {
      await unmount(component);
      mounted.splice(mounted.indexOf(component), 1);
    }
    flushSync();
    expect(signal.aborted).toBe(true);
    const closed = vi.mocked(props.onClose).mock.calls.length;
    resolve(true);
    await settle();
    expect(props.onClose).toHaveBeenCalledTimes(closed);
  },
);

it('PDF page tool dialogs trap Tab and restore focus without stealing external focus', async () => {
  const origin = document.createElement('button');
  document.body.append(origin);
  origin.focus();
  const { ui, component } = setup('size');
  await settle();
  // the first field has the focus; the first Tab stop is the title bar's close button
  const field = ui.getByTestId('page-tools-paper');
  const first = ui.getByRole('button', { name: 'Close' });
  const last = ui.getByRole('button', { name: 'Apply' });
  expect(field).toHaveFocus();
  const leaked = vi.fn();
  document.addEventListener('keydown', leaked);
  first.focus();
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(first).toHaveFocus();
  expect(leaked).not.toHaveBeenCalled();
  document.removeEventListener('keydown', leaked);
  await unmount(component);
  mounted.splice(mounted.indexOf(component), 1);
  expect(origin).toHaveFocus();
  const next = setup('grid');
  await settle();
  origin.focus();
  await unmount(next.component);
  mounted.splice(mounted.indexOf(next.component), 1);
  expect(origin).toHaveFocus();
});

it('PDF page tool dialogs retain drafts after a failed operation and permit a fresh retry', async () => {
  const onApply = vi
    .fn<PageToolsDialogProps['onApply']>()
    .mockRejectedValueOnce(new Error('Output generation failed'))
    .mockResolvedValueOnce(true);
  const { ui, props } = setup('nup', { onApply });
  change(ui.getByLabelText('Pages per sheet'), '7');
  const submit = ui.getByRole('button', { name: 'Open result' });
  fireEvent.click(submit);
  await settle();
  expect(await ui.findByRole('alert')).toHaveTextContent('Output generation failed');
  expect(ui.getByLabelText('Pages per sheet')).toHaveValue(7);
  expect(submit).toBeEnabled();
  expect(props.onClose).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await settle();
  expect(onApply).toHaveBeenCalledTimes(2);
  expect(onApply.mock.calls[1]![1]).not.toBe(onApply.mock.calls[0]![1]);
  expect(onApply.mock.calls[1]![0]).toEqual({
    type: 'nup',
    options: { perSheet: 7, direction: 'vertical', separator: false },
  });
  expect(ui.queryByRole('alert')).toBeNull();
  await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
});

it('PDF busy page tool dialogs keep Cancel keyboard reachable and ignore IME Escape', async () => {
  let resolve!: (value: boolean) => void;
  const onApply = vi.fn<PageToolsDialogProps['onApply']>(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const { ui, props } = setup('grid', { onApply });
  fireEvent.click(ui.getByRole('button', { name: 'Open result' }));
  flushSync();
  const cancel = ui.getByRole('button', { name: 'Cancel' });
  expect(ui.getByLabelText('Pages per source page')).toBeDisabled();
  expect(cancel).toBeEnabled();
  // the title bar's close button and Cancel are the only enabled controls: Tab wraps between them
  const close = ui.getByRole('button', { name: 'Close' });
  cancel.focus();
  fireEvent.keyDown(cancel, { key: 'Tab' });
  expect(close).toHaveFocus();
  fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
  expect(cancel).toHaveFocus();
  fireEvent.keyDown(cancel, { key: 'Escape', isComposing: true });
  expect(onApply.mock.calls[0]![1].aborted).toBe(false);
  expect(props.onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(cancel, { key: 'Escape' });
  expect(onApply.mock.calls[0]![1].aborted).toBe(true);
  expect(props.onClose).toHaveBeenCalledTimes(1);
  resolve(false);
  await settle();
});
