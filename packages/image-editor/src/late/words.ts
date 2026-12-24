// SPDX-License-Identifier: Apache-2.0
/**
 * Adds the English of the words only parts loaded on use show to the first open's
 * (docs/spec/image-editor.md, Budgets). Every such part imports this module, so the words are
 * there before it draws (tests/words.test.ts).
 */
import { en } from '../i18n'
import { onUse } from './on-use'

Object.assign(en, onUse)
