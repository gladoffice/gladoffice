// SPDX-License-Identifier: Apache-2.0
// The packs the editor loads with it (docs/spec/picture-editor.md, Code layout): each adds
// tools, Select and Image menu commands and panels without touching the editor component.
import type { Pack } from '../tools/context'
import { adjust } from './adjust'
import { library } from './library'
import { paint } from './paint'
import { retouch } from './retouch'
import { select } from './select'

export const PACKS: readonly Pack[] = [select, paint, retouch, adjust, library]
