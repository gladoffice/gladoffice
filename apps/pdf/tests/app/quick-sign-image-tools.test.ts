// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { pickColor } from './helpers/commands';
import { initI18n, changeLanguage, t } from '@/app/i18n.svelte';
import QuickSignDialog from '@/app/components/dialogs/QuickSignDialog.svelte';
import FormLayer from '@/app/components/stage/FormLayer.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { viewStore } from '@/app/stores/viewStore';
import { historyStore } from '@/app/stores/historyStore';
import { addSignatureField } from '@/engine/sign';
import { captureVisualSignatureTarget } from '@/app/forms/signature-placement';
import { readAnnotations, ANNOT } from '@/engine/pdfium/annots';
import { FIELD_FLAG, updateField } from '@/engine/pdfium/forms';
import { decodeToRgba, pickImageFile } from '@/engine/text/util/imagePicking';

vi.mock('@/engine/text/util/imagePicking', () => ({
  pickImageFile: vi.fn(),
  decodeToRgba: vi.fn(),
}));
const pixels = {
  width: 3,
  height: 1,
  rgba: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 80, 160, 160, 160, 128]),
};
const mounted: ReturnType<typeof mount>[] = [];
function setup(initial: ComponentProps<typeof QuickSignDialog>) {
  const props = createComponentProps(initial);
  const component = mount(QuickSignDialog, { target: document.body, props });
  mounted.push(component);
  flushSync();
  return {
    props,
    unmount: async () => {
      mounted.splice(mounted.indexOf(component), 1);
      await unmount(component);
    },
  };
}
function click(element: HTMLElement) {
  flushSync(() => fireEvent.click(element));
}
function input(element: HTMLElement, value: string) {
  flushSync(() => fireEvent.input(element, { target: { value } }));
}
async function act(action: () => unknown) {
  await action();
  flushSync();
}
let decode: ReturnType<typeof vi.fn<() => Promise<void>>>;
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  localStorage.clear();
  decode = vi.fn(async () => {});
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      naturalWidth = 3;
      naturalHeight = 1;
      decode() {
        return decode();
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect() {},
    drawImage() {},
    putImageData() {},
    fillText() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    getImageData() {
      return { data: new Uint8ClampedArray(pixels.rgba), width: 3, height: 1 };
    },
  } as unknown as CanvasRenderingContext2D);
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 800,
    height: 240,
  } as DOMRect);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,c2ln');
  vi.mocked(pickImageFile).mockResolvedValue(
    new File(['image'], 'signature.png', { type: 'image/png' }),
  );
  vi.mocked(decodeToRgba).mockResolvedValue(pixels);
  viewStore.getState().setTool('hand');
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  documentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function openField() {
  const bytes = await addSignatureField(
    await makeFixture('blank'),
    0,
    { left: 100, bottom: 100, right: 300, top: 180 },
    'Approval',
  );
  await documentStore.getState().openBytes({ name: 'signature.pdf', bytes });
  return captureVisualSignatureTarget(0, 0)!;
}
async function chooseImage() {
  click(screen.getByTestId('quicksign-tab-image'));
  click(screen.getByRole('button', { name: t('common.browse') }));
  await waitFor(() => expect(screen.getByTestId('quicksign-place')).toBeEnabled());
}

describe('QuickSign image and field integration', () => {
  it('an empty writable signature widget launches its captured visual target', async () => {
    const target = await openField();
    const onSignField = vi.fn();
    const props = createComponentProps({
      pageIndex: 0,
      zoom: 1,
      revision: 0,
      design: false,
      onSignField,
    });
    mounted.push(mount(FormLayer, { target: document.body, props }));
    flushSync();
    click(screen.getByRole('button', { name: 'Add visual signature: Approval' }));
    expect(onSignField).toHaveBeenCalledOnce();
    expect(onSignField.mock.calls[0]![0]).toEqual(target);
    updateField(documentStore.getState().doc!, 0, 0, { flags: FIELD_FLAG.READONLY });
    flushSync(() => {
      props.revision = 1;
    });
    expect(screen.queryByRole('button', { name: 'Add visual signature: Approval' })).toBeNull();
  });

  it('a rendered signature launcher rejects a changed field before its next render', async () => {
    const target = await openField();
    const onSignField = vi.fn();
    mounted.push(
      mount(FormLayer, {
        target: document.body,
        props: { pageIndex: 0, zoom: 1, revision: 0, design: false, onSignField },
      }),
    );
    flushSync();
    updateField(documentStore.getState().doc!, 0, 0, {
      rect: { ...target.field.rect, right: target.field.rect.right + 50 },
    });
    click(screen.getByRole('button', { name: 'Add visual signature: Approval' }));
    expect(onSignField).not.toHaveBeenCalled();
  });

  it('imported signature cleanup survives live language changes and fills the captured field', async () => {
    const target = await openField();
    const onClose = vi.fn();
    setup({ target, onClose });
    await chooseImage();
    const checkbox = await screen.findByRole('checkbox', { name: 'Black & white' });
    click(checkbox);
    expect(checkbox).toBeChecked();
    await act(() => changeLanguage('ar'));
    expect(screen.getByRole('checkbox')).toBe(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.getByText(t('quickSign.visualHint'))).toBeInTheDocument();
    click(screen.getByTestId('quicksign-place'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(captureVisualSignatureTarget(0, 0)).toBeNull();
    expect(historyStore.getState().past).toHaveLength(1);
    expect(viewStore.getState().tool).toBe('hand');
    expect(JSON.parse(localStorage.getItem('gladoffice.pdf.signatures')!)).toHaveLength(1);
  });

  it.each(['cancel', 'dispose', 'replace'] as const)(
    'pending signature decoding ignores %s before any persistence or placement',
    async (reason) => {
      const target = await openField();
      const onClose = vi.fn();
      const view = setup({ target, onClose });
      await chooseImage();
      let resolve!: () => void;
      decode.mockImplementationOnce(
        () =>
          new Promise<void>((done) => {
            resolve = done;
          }),
      );
      click(screen.getByTestId('quicksign-place'));
      expect(decode).toHaveBeenCalledOnce();
      if (reason === 'cancel') click(screen.getByRole('button', { name: 'Cancel' }));
      if (reason === 'dispose') await view.unmount();
      if (reason === 'replace')
        await act(() =>
          // the same field, but of another file
          documentStore.getState().openBytes({ ...documentStore.getState().file! }),
        );
      await act(async () => {
        resolve();
        await Promise.resolve();
      });
      expect(
        readAnnotations(documentStore.getState().doc!, 0).filter((a) => a.subtype === ANNOT.STAMP),
      ).toHaveLength(0);
      expect(historyStore.getState().past).toHaveLength(0);
      expect(localStorage.getItem('gladoffice.pdf.signatures')).toBeNull();
      expect(viewStore.getState().tool).toBe('hand');
    },
  );

  it('retargeting the signature dialog releases stale work without unlocking a newer operation', async () => {
    const target = await openField();
    const onClose = vi.fn();
    const view = setup({ target, onClose });
    await chooseImage();
    let first!: () => void;
    let second!: () => void;
    decode
      .mockImplementationOnce(
        () =>
          new Promise<void>((done) => {
            first = done;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((done) => {
            second = done;
          }),
      );
    click(screen.getByTestId('quicksign-place'));
    expect(screen.getByTestId('quicksign-place')).toBeDisabled();
    flushSync(() => {
      view.props.target = { ...target };
    });
    expect(screen.getByTestId('quicksign-place')).toBeEnabled();
    click(screen.getByTestId('quicksign-place'));
    await act(async () => {
      first();
      await Promise.resolve();
    });
    expect(screen.getByTestId('quicksign-place')).toBeDisabled();
    expect(historyStore.getState().past).toHaveLength(0);
    expect(localStorage.getItem('gladoffice.pdf.signatures')).toBeNull();
    await act(async () => {
      second();
      await Promise.resolve();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(historyStore.getState().past).toHaveLength(1);
  });

  it.each(['draw', 'type'] as const)(
    'the %s signature flow preserves ink color and ordinary placement',
    async (mode) => {
      await openField();
      const onClose = vi.fn();
      setup({ onClose });
      screen.getByTestId(`quicksign-tab-${mode}`).focus();
      click(screen.getByTestId(`quicksign-tab-${mode}`));
      if (mode === 'type') expect(screen.getByTestId('quicksign-typed')).toHaveFocus();
      const color = document.querySelector<HTMLButtonElement>('.color-field .color-well')!;
      await pickColor(color, 'Dark Blue');
      if (mode === 'type') input(screen.getByTestId('quicksign-typed'), 'A. Signer');
      else {
        const canvas = screen.getByTestId('quicksign-canvas');
        canvas.setPointerCapture = vi.fn();
        fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10 });
        fireEvent.pointerMove(canvas, { clientX: 80, clientY: 40 });
        fireEvent.pointerUp(canvas);
        flushSync();
      }
      expect(color.style.background).toBe('rgb(0, 32, 96)');
      expect(screen.getByTestId('quicksign-place')).toBeEnabled();
      click(screen.getByTestId('quicksign-place'));
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      expect(annotationStore.getState().stamp.kind).toBe('image');
      expect(viewStore.getState().tool).toBe('stamp');
      expect(JSON.parse(localStorage.getItem('gladoffice.pdf.signatures')!)).toHaveLength(1);
    },
  );

  it('the signature tabs say which is picked and take the arrow keys', async () => {
    await openField();
    setup({ onClose: vi.fn() });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => [tab.getAttribute('aria-selected'), tab.tabIndex])).toEqual([
      ['true', 0],
      ['false', -1],
      ['false', -1],
    ]);
    tabs[0]!.focus();
    fireEvent.keyDown(tabs[0]!, { key: 'End' });
    expect(tabs[2]).toHaveFocus();
  });

  it('ordinary image signatures still use free placement and support saved reuse and deletion', async () => {
    await openField();
    const onClose = vi.fn();
    const view = setup({ onClose });
    await chooseImage();
    click(screen.getByTestId('quicksign-place'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(annotationStore.getState().stamp.kind).toBe('image');
    expect(viewStore.getState().tool).toBe('stamp');
    expect(historyStore.getState().past).toHaveLength(0);
    await view.unmount();
    const reused = setup({ onClose });
    click(screen.getByTitle(t('quickSign.use')));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
    await reused.unmount();
    setup({ onClose });
    click(screen.getByRole('button', { name: t('common.remove') }));
    expect(JSON.parse(localStorage.getItem('gladoffice.pdf.signatures')!)).toHaveLength(0);
  });
});
