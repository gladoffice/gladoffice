// SPDX-License-Identifier: Apache-2.0
/**
 * A stand-in for the types of `@gladoffice/platform/conversions` (docs/spec/conversions.md
 * 10.1) while that module is written on its own branch; deleted when it is merged.
 */
import type { EditorKind } from '@gladoffice/platform'

export type DedicatedId = 'picture-batch' | 'pictures-to-pdf'

export interface ConversionTarget {
  id: string
  ext: string
  via: 'save' | 'export' | DedicatedId | 'ui'
  from?: string[]
  docKind?: string[]
  needs?: 'webp' | 'aac' | 'opus' | 'office-converter' | 'video-encoder'
  notice?: 'macros' | 'lossy' | 'converter'
}

/** what `targetsFor` gives for one file */
export interface ConversionChoice {
  kind: EditorKind
  target: ConversionTarget
}
