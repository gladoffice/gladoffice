// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import { FIELD, type FormField } from '@/engine/pdfium/forms';
import {
  createFieldFocusController,
  fieldProgress,
  logicalFields,
  nextField,
  type LocatedField,
} from '@/app/forms/field-navigation';

export function located(
  pageIndex: number,
  index: number,
  patch: Partial<FormField> = {},
): LocatedField {
  return {
    pageIndex,
    field: {
      index,
      name: `field-${pageIndex}-${index}`,
      type: FIELD.TEXTFIELD,
      rect: { left: 10, bottom: 10, right: 110, top: 30 },
      alternateName: '',
      value: '',
      flags: 0,
      readOnly: false,
      required: false,
      borderColor: null,
      backgroundColor: null,
      ...patch,
    },
  };
}

it('PDF Previous and Next field wrap through document order with logical-field progress', () => {
  const first = located(0, 2);
  const radio1 = located(1, 1, { name: 'choice', type: FIELD.RADIOBUTTON, checked: false });
  const radio2 = located(2, 0, { name: 'choice', type: FIELD.RADIOBUTTON, checked: true });
  const last = located(3, 0);
  const groups = logicalFields([
    last,
    radio2,
    located(0, 0, { readOnly: true }),
    located(0, 1, { type: FIELD.PUSHBUTTON }),
    radio1,
    first,
  ]);
  expect(groups.map((group) => group.target)).toEqual([first, radio2, last]);
  expect(nextField(groups, null, 1)).toBe(first);
  expect(nextField(groups, null, -1)).toBe(last);
  expect(nextField(groups, last, 1)).toBe(first);
  expect(nextField(groups, first, -1)).toBe(last);
  expect(nextField(groups, radio1, 1)).toBe(last);
  expect(fieldProgress(groups, radio1)).toEqual({ current: 2, total: 3 });
  expect(fieldProgress(groups, null)).toEqual({ current: 0, total: 3 });
  expect(nextField([], null, 1)).toBeNull();
});

it('unnamed fields do not accidentally become one logical field', () => {
  const groups = logicalFields([located(0, 0, { name: '' }), located(0, 1, { name: '' })]);
  expect(groups).toHaveLength(2);
});

it('duplicate logical fields retain required/read-only sibling information', () => {
  const editable = located(0, 0, { name: 'same' });
  const readonly = located(1, 0, { name: 'same', required: true, readOnly: true });
  expect(logicalFields([readonly, editable])[0]).toMatchObject({
    required: true,
    target: editable,
    widgets: [editable, readonly],
  });
});

describe('virtual field focus', () => {
  it('keeps a request until the matching virtualized control mounts', () => {
    const document = {};
    const goToField = vi.fn();
    const controller = createFieldFocusController({ getDocument: () => document, goToField });
    const target = located(12, 3);
    controller.request(target);
    expect(goToField).toHaveBeenCalledWith(target);
    const wrong = { focus: vi.fn() };
    controller.register(document, located(12, 4), wrong);
    expect(wrong.focus).not.toHaveBeenCalled();
    const control = { focus: vi.fn() };
    controller.register(document, target, control);
    expect(control.focus).toHaveBeenCalledOnce();
    expect(controller.active()).toEqual(target);
  });

  it('does not focus a stale document, removed registration or superseded target', () => {
    let document = {};
    const oldDocument = document;
    const controller = createFieldFocusController({
      getDocument: () => document,
      goToField: vi.fn(),
    });
    const first = located(0, 0),
      second = located(5, 0);
    const stale = { focus: vi.fn() };
    controller.request(first);
    controller.request(second);
    controller.register(document, first, stale);
    expect(stale.focus).not.toHaveBeenCalled();
    document = {};
    controller.register(oldDocument, second, stale);
    expect(stale.focus).not.toHaveBeenCalled();
    controller.sync();
    expect(controller.active()).toBeNull();
    const current = { focus: vi.fn() };
    const unregister = controller.register(document, second, current);
    unregister();
    controller.request(second);
    expect(current.focus).not.toHaveBeenCalled();
    controller.dispose();
    controller.register(document, second, current);
    expect(current.focus).not.toHaveBeenCalled();
  });

  it('flushes the active draft even after toolbar focus and propagates rejection', async () => {
    const document = {};
    const controller = createFieldFocusController({
      getDocument: () => document,
      goToField: vi.fn(),
    });
    const target = located(0, 0);
    const commit = vi.fn(async () => false);
    controller.register(document, target, { focus: vi.fn(), commit });
    controller.activate(document, target);
    expect(await controller.commitActive()).toBe(false);
    expect(commit).toHaveBeenCalledOnce();
  });
});
