// SPDX-License-Identifier: Apache-2.0
// Fade out (docs/spec/editors.md, Emphasis and exit animations).
import { exitTo } from './exit-to'

export const fadeOut = exitTo('fade-out', { opacity: 0 }, { effect: 'fadeOut' })
