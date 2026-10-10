// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { initI18n, changeLanguage, i18next } from '@/app/i18n';
import { QuickSignDialog } from '@/app/components/dialogs/QuickSignDialog';
import { FormLayer } from '@/app/components/stage/FormLayer';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { addSignatureField } from '@/engine/sign';
import { captureVisualSignatureTarget } from '@/app/forms/signature-placement';
import { readAnnotations, ANNOT } from '@/engine/pdfium/annots';
import { FIELD_FLAG, updateField } from '@/engine/pdfium/forms';
import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';

vi.mock('@/engine/text/util/imagePicking', () => ({
  pickImageFile: vi.fn(),
  decodeImageForEmbed: vi.fn(),
}));
const pixels = {
  width: 3,
  height: 1,
  rgba: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 80, 160, 160, 160, 128]),
};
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
  vi.mocked(decodeImageForEmbed).mockResolvedValue({ decoded: pixels } as Awaited<
    ReturnType<typeof decodeImageForEmbed>
  >);
  useViewStore.getState().setTool('hand');
});
afterEach(() => {
  cleanup();
  useDocumentStore.getState().close();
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
  await useDocumentStore.getState().openBytes({ name: 'signature.pdf', bytes });
  return captureVisualSignatureTarget(0, 0)!;
}
async function chooseImage() {
  fireEvent.click(screen.getByTestId('quicksign-tab-image'));
  fireEvent.click(screen.getByRole('button', { name: i18next.t('common.browse') }));
  await waitFor(() => expect(screen.getByTestId('quicksign-place')).toBeEnabled());
}

describe('QuickSign image and field integration', () => {
  it('an empty writable signature widget launches its captured visual target', async () => {
    const target = await openField();
    const onSignField = vi.fn();
    const view = render(
      <FormLayer pageIndex={0} zoom={1} revision={0} design={false} onSignField={onSignField} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add visual signature: Approval' }));
    expect(onSignField).toHaveBeenCalledOnce();
    expect(onSignField.mock.calls[0]![0].document).toBe(target.document);
    expect(onSignField.mock.calls[0]![0].field).toEqual(target.field);
    updateField(target.document, 0, 0, { flags: FIELD_FLAG.READONLY });
    view.rerender(
      <FormLayer pageIndex={0} zoom={1} revision={1} design={false} onSignField={onSignField} />,
    );
    expect(screen.queryByRole('button', { name: 'Add visual signature: Approval' })).toBeNull();
  });

  it('a rendered signature launcher rejects a changed field before its next render', async () => {
    const target = await openField();
    const onSignField = vi.fn();
    render(
      <FormLayer pageIndex={0} zoom={1} revision={0} design={false} onSignField={onSignField} />,
    );
    updateField(target.document, 0, 0, {
      rect: { ...target.field.rect, right: target.field.rect.right + 50 },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add visual signature: Approval' }));
    expect(onSignField).not.toHaveBeenCalled();
  });

  it('imported signature cleanup survives live language changes and fills the captured field', async () => {
    const target = await openField();
    const onClose = vi.fn();
    render(<QuickSignDialog target={target} onClose={onClose} />);
    await chooseImage();
    const checkbox = await screen.findByRole('checkbox', { name: 'Black & white' });
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    await act(() => changeLanguage('ar'));
    expect(screen.getByRole('checkbox')).toBe(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.getByText(i18next.t('quickSign.visualHint'))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('quicksign-place'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(captureVisualSignatureTarget(0, 0)).toBeNull();
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(useViewStore.getState().tool).toBe('hand');
    expect(JSON.parse(localStorage.getItem('otp.signatures')!)).toHaveLength(1);
  });

  it.each(['cancel', 'dispose', 'replace'] as const)(
    'pending signature decoding ignores %s before any persistence or placement',
    async (reason) => {
      const target = await openField();
      const onClose = vi.fn();
      const view = render(<QuickSignDialog target={target} onClose={onClose} />);
      await chooseImage();
      let resolve!: () => void;
      decode.mockImplementationOnce(
        () =>
          new Promise<void>((done) => {
            resolve = done;
          }),
      );
      fireEvent.click(screen.getByTestId('quicksign-place'));
      expect(decode).toHaveBeenCalledOnce();
      if (reason === 'cancel') fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      if (reason === 'dispose') view.unmount();
      if (reason === 'replace')
        await act(() =>
          useDocumentStore
            .getState()
            .openBytes({ name: 'other.pdf', bytes: target.document.save() }),
        );
      await act(async () => {
        resolve();
        await Promise.resolve();
      });
      expect(
        readAnnotations(useDocumentStore.getState().doc!, 0).filter(
          (a) => a.subtype === ANNOT.STAMP,
        ),
      ).toHaveLength(0);
      expect(useHistoryStore.getState().past).toHaveLength(0);
      expect(localStorage.getItem('otp.signatures')).toBeNull();
      expect(useViewStore.getState().tool).toBe('hand');
    },
  );

  it('retargeting the signature dialog releases stale work without unlocking a newer operation', async () => {
    const target = await openField();
    const onClose = vi.fn();
    const view = render(<QuickSignDialog target={target} onClose={onClose} />);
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
    fireEvent.click(screen.getByTestId('quicksign-place'));
    expect(screen.getByTestId('quicksign-place')).toBeDisabled();
    view.rerender(<QuickSignDialog target={{ ...target }} onClose={onClose} />);
    expect(screen.getByTestId('quicksign-place')).toBeEnabled();
    fireEvent.click(screen.getByTestId('quicksign-place'));
    await act(async () => {
      first();
      await Promise.resolve();
    });
    expect(screen.getByTestId('quicksign-place')).toBeDisabled();
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(localStorage.getItem('otp.signatures')).toBeNull();
    await act(async () => {
      second();
      await Promise.resolve();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it.each(['draw', 'type'] as const)(
    'the %s signature flow preserves ink color and ordinary placement',
    async (mode) => {
      await openField();
      const onClose = vi.fn();
      render(<QuickSignDialog onClose={onClose} />);
      fireEvent.click(screen.getByTestId(`quicksign-tab-${mode}`));
      const color = document.querySelector<HTMLInputElement>('input[type="color"]')!;
      fireEvent.change(color, { target: { value: '#123456' } });
      if (mode === 'type')
        fireEvent.change(screen.getByTestId('quicksign-typed'), { target: { value: 'A. Signer' } });
      else {
        const canvas = screen.getByTestId('quicksign-canvas');
        canvas.setPointerCapture = vi.fn();
        fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10 });
        fireEvent.pointerMove(canvas, { clientX: 80, clientY: 40 });
        fireEvent.pointerUp(canvas);
      }
      expect(color.value).toBe('#123456');
      expect(screen.getByTestId('quicksign-place')).toBeEnabled();
      fireEvent.click(screen.getByTestId('quicksign-place'));
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      expect(useAnnotationStore.getState().stamp.kind).toBe('image');
      expect(useViewStore.getState().tool).toBe('stamp');
      expect(JSON.parse(localStorage.getItem('otp.signatures')!)).toHaveLength(1);
    },
  );

  it('ordinary image signatures still use free placement and support saved reuse and deletion', async () => {
    await openField();
    const onClose = vi.fn();
    const view = render(<QuickSignDialog onClose={onClose} />);
    await chooseImage();
    fireEvent.click(screen.getByTestId('quicksign-place'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(useAnnotationStore.getState().stamp.kind).toBe('image');
    expect(useViewStore.getState().tool).toBe('stamp');
    expect(useHistoryStore.getState().past).toHaveLength(0);
    view.unmount();
    const reused = render(<QuickSignDialog onClose={onClose} />);
    fireEvent.click(screen.getByTitle(i18next.t('quickSign.use')));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
    reused.unmount();
    render(<QuickSignDialog onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: i18next.t('common.remove') }));
    expect(JSON.parse(localStorage.getItem('otp.signatures')!)).toHaveLength(0);
  });
});
