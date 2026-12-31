// SPDX-License-Identifier: Apache-2.0
// My looks (docs/spec/image-editor.md, Looks › My looks): a look with its Amount under the
// person's own name, kept in this browser as My brushes are.
import { ownPresets, type OwnPreset } from '../own-presets'
import { lookById } from './looks'

export interface MyLook extends OwnPreset {
  /** a built-in look's id */
  look: string
  /** 1–100 % */
  amount: number
}

export const myLooks = ownPresets('gladoffice.image.looks', 'looks', ({ look, amount }) =>
  typeof look === 'string' &&
  lookById(look) &&
  typeof amount === 'number' &&
  amount >= 1 &&
  amount <= 100
    ? { look, amount }
    : null,
)
