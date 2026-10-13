// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { ANNOT } from '@/engine/pdfium/annots';
import { DrawLayer } from '@/app/components/stage/DrawLayer';
import { formActions } from '@/app/forms/formActions';
import { annotationActions } from '@/app/annotations/annotationActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { BUILTIN_STAMPS, useAnnotationStore } from '@/app/stores/annotationStore';
import { DocumentOpCancelled } from '@/app/document/runDocumentOp';
import { ReviewTab } from '@/app/components/ribbon/tabs/ReviewTab';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';

async function open() {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'stamp.pdf', bytes: await makeFixture('blank') });
}
afterEach(() => {
  cleanup();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
function place(view: ReturnType<typeof render>) {
  const layer = view.getByTestId('draw-layer-0');
  Object.defineProperty(layer, 'setPointerCapture', { configurable: true, value: vi.fn() });
  fireEvent(
    layer,
    new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 120, clientY: 120 }),
  );
}

it('flat marks use 24pt stamp placement with a captured current-permission guard', async () => {
  await open();
  expect(await formActions.chooseStaticMark('check')).toBe(true);
  expect(useAnnotationStore.getState().stamp.width).toBe(24);
  const create = vi.spyOn(annotationActions, 'create').mockResolvedValue(true);
  const view = render(<DrawLayer pageIndex={0} zoom={1} />);
  place(view);
  expect(create).toHaveBeenCalledOnce();
  const [, spec, , guard] = create.mock.calls[0]!;
  expect(spec.subtype).toBe(ANNOT.STAMP);
  if (spec.subtype !== ANNOT.STAMP) throw new Error('Expected an image stamp');
  expect(spec.rect.right - spec.rect.left).toBe(24);
  expect(guard?.assertCurrent).toBeTypeOf('function');
  expect(() => guard!.assertCurrent!()).not.toThrow();
  const doc = useDocumentStore.getState().doc!;
  vi.spyOn(doc.m, 'EPDF_IsOwnerUnlocked').mockReturnValue(false);
  vi.spyOn(doc.m, 'FPDF_GetDocPermissions').mockReturnValue(0);
  expect(() => guard!.assertCurrent!()).toThrow(DocumentOpCancelled);
});

it('stamp placement refuses a revoked document and a captured guard cannot target another source', async () => {
  await open();
  await formActions.chooseStaticMark('cross');
  const create = vi.spyOn(annotationActions, 'create').mockResolvedValue(true);
  const view = render(<DrawLayer pageIndex={0} zoom={1} />);
  place(view);
  const guard = create.mock.calls[0]![3]!;
  await open();
  expect(() => guard.assertCurrent!()).toThrow(DocumentOpCancelled);
  const doc = useDocumentStore.getState().doc!;
  vi.spyOn(doc.m, 'EPDF_IsOwnerUnlocked').mockReturnValue(false);
  vi.spyOn(doc.m, 'FPDF_GetDocPermissions').mockReturnValue(0);
  create.mockClear();
  place(view);
  expect(create).not.toHaveBeenCalled();
});

it('PDF chosen mark labels follow a live language switch', async () => {
  await initI18n();
  await open();
  expect(await formActions.chooseStaticMark('check')).toBe(true);
  const view = render(<ReviewTab />);
  const stamp = view.getByTestId('tool-stamp');
  expect(stamp).toHaveTextContent(i18next.t('forms.fill.check'));
  await act(async () => {
    await changeLanguage('de');
  });
  expect(stamp).toHaveTextContent(i18next.t('forms.fill.check'));
  expect(i18next.t('forms.fill.check')).not.toBe('Check mark');
  await act(async () => {
    await changeLanguage('en');
  });
});

it('PDF built-in stamp names follow a live language switch', async () => {
  await initI18n();
  await open();
  const view = render(<ReviewTab />);
  await act(async () => {
    await changeLanguage('de');
  });
  // Radix opens its menu on a primary-button pointer down
  fireEvent.pointerDown(view.getByTestId('tool-stamp'), { button: 0, pointerType: 'mouse' });
  for (const stamp of BUILTIN_STAMPS) {
    expect(stamp.labelKey).toBeTruthy();
    expect(await view.findByRole('menuitem', { name: i18next.t(stamp.labelKey!) })).toBeTruthy();
  }
  expect(i18next.t(BUILTIN_STAMPS[0]!.labelKey!)).not.toBe('Approved');
  await act(async () => {
    await changeLanguage('en');
  });
});
