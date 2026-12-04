// SPDX-License-Identifier: Apache-2.0
// The packs the editor loads with it (docs/spec/image-editor.md, Code layout): each adds
// tools, menu commands, panels, tool modes and extra tool options without touching the
// editor component.
import type { Pack } from '../tools/context'
import { adjust } from './adjust'
import { filters } from './filters'
import { layers } from './layers'
import { library } from './library'
import { paint } from './paint'
import { pen } from './pen'
import { pixel } from './pixel'
import { retouch } from './retouch'
import { select } from './select'
import { select2 } from './select2'
import { size } from './size'
import { text2 } from './text2'
import { warp } from './warp'

export const PACKS: readonly Pack[] = [
  select,
  paint,
  retouch,
  adjust,
  library,
  layers,
  select2,
  warp,
  text2,
  filters,
  size,
  pen,
  pixel,
]
