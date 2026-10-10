// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { FIELD } from '@/engine/pdfium/forms';
import { missingRequiredFields } from '@/app/forms/required-fields';
import type { LocatedField } from '@/app/forms/field-navigation';

function field(index: number, patch: Partial<LocatedField['field']> = {}): LocatedField {
  return {
    pageIndex: 0,
    field: {
      index,
      name: `field${index}`,
      type: FIELD.TEXTFIELD,
      rect: { left: 1, bottom: 1, right: 30, top: 20 },
      alternateName: '',
      value: '',
      flags: 2,
      required: true,
      readOnly: false,
      borderColor: null,
      backgroundColor: null,
      ...patch,
    },
  };
}

it('PDF Finish reports each empty required field once and skips read-only/nonfillable fields', () => {
  const fields = [
    field(0, { name: 'name', value: '   ' }),
    field(1, { name: 'name' }),
    field(2, { readOnly: true }),
    field(3, { type: FIELD.PUSHBUTTON }),
    field(4, { required: false }),
    field(5, { value: 'Ada' }),
    field(6, { type: FIELD.UNKNOWN }),
  ];
  expect(missingRequiredFields(fields).map((group) => group.target.field.index)).toEqual([0]);
});

it('PDF Finish aggregates radio groups across pages and checks actual selections', () => {
  const first = field(0, { name: 'radio', type: FIELD.RADIOBUTTON, checked: false, value: 'B' });
  const second = {
    ...field(1, { name: 'radio', type: FIELD.RADIOBUTTON, checked: true, value: 'B' }),
    pageIndex: 3,
  };
  expect(missingRequiredFields([first, second])).toEqual([]);
  second.field.checked = false;
  expect(missingRequiredFields([first, second])).toHaveLength(1);
  expect(
    missingRequiredFields([field(3, { type: FIELD.CHECKBOX, value: 'Yes', checked: false })]),
  ).toHaveLength(1);
});

it('required choices accept selected options but reject whitespace-only choices', () => {
  expect(
    missingRequiredFields([
      field(0, { type: FIELD.LISTBOX, options: [{ label: 'A', selected: true }] }),
      field(1, { type: FIELD.COMBOBOX, value: 'Chosen' }),
      field(2, { type: FIELD.LISTBOX, value: '\n  ' }),
    ]).map((group) => group.target.field.index),
  ).toEqual([2]);
});

it('visual marks and arbitrary signature values never satisfy required digital signatures', () => {
  const signature = field(0, { type: FIELD.SIGNATURE, value: 'visual-mark-or-invalid-value' });
  expect(missingRequiredFields([signature])).toHaveLength(1);
  expect(missingRequiredFields([signature], () => false)).toHaveLength(1);
  expect(missingRequiredFields([signature], (target) => target === signature)).toEqual([]);
});
