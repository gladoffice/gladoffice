// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import * as navigation from '@/app/forms/field-navigation';

it('PDF field navigation exposes only its consumed navigation API', () => {
  expect(Object.keys(navigation).sort()).toEqual([
    'createFieldFocusController',
    'fieldProgress',
    'logicalFieldKey',
    'logicalFields',
    'nextField',
  ]);
});
