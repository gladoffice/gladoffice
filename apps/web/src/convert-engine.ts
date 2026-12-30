// SPDX-License-Identifier: Apache-2.0
/**
 * What the Batch convert page needs of the runner (docs/spec/conversions.md, 10.3): a narrow
 * interface, so the page's tests pass a fake and the page loads the real runner
 * (`./convert/`) only when it opens.
 */
import type { EditorKind, OfficeFile } from '@gladoffice/platform'
import type { ConversionTarget } from '@gladoffice/platform/conversions'
import type { RecipeStep } from '@gladoffice/platform/recipes'
import type { ExportOptionGroup, ExportSettings } from '@gladoffice/platform/export-settings'

export interface ConvertJob {
  file: File
  /** the chosen kind and target (`targetsFor`) */
  choice?: { kind: EditorKind; target: ConversionTarget }
  /** a recipe's steps (10.9), run before the choice or in its place */
  recipe?: readonly RecipeStep[]
}

/** the chosen options (10.2); a target that takes none ignores them */
export interface ConvertSettings {
  /** 1–100, a picture target's quality */
  quality?: number
  /** pictures: None, Percent, or fit within width × height (never enlarges) */
  resize?:
    | { mode: 'none' }
    | { mode: 'percent'; percent: number }
    | { mode: 'fit'; width: number; height: number }
  /** pictures to PDF: the page, and its margin in millimetres on A4 and Letter */
  pdf?: { pageSize: 'fit' | 'a4' | 'letter'; margin: number }
  /** kbit/s, Audio's MP3 and Ogg */
  bitrate?: number
  /** Settings: a former dialog export's chosen values, per option group (10.7) */
  export?: Partial<Record<ExportOptionGroup, ExportSettings>>
}

export interface ConvertedFile {
  name: string
  bytes: Uint8Array
  mimeType: string
}

export interface ConvertEngine {
  /** pictures several at once, other files one at a time; `progress` paints before each file is read */
  convertFiles(
    jobs: readonly ConvertJob[],
    options: {
      signal?: AbortSignal
      settings?: ConvertSettings
      progress?: (current: number, total: number, name: string) => void
      /** the running file's export progress (pages or frames), when it reports one */
      fileProgress?: (done: number, total?: number) => void
    },
  ): Promise<{
    files: ConvertedFile[]
    skipped: { name: string; reason: string }[]
    /** the files' notes, each text once with how many times it was given */
    notes: { text: string; count: number }[]
    canceled: boolean
  }>
  /** one result as itself, several as `converted.zip`, none as null */
  convertedOutput(files: readonly ConvertedFile[]): Promise<OfficeFile | null>
}

/** the real runner (bc/engine's apps/web/src/convert/runner.ts), loaded with the page */
export const loadConvertEngine = (): Promise<ConvertEngine> => import('./convert/runner')
