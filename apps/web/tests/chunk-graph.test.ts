// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { findSourceChunk, hasLazyProvenance, type SourceChunk } from '../config/chunk-graph'

function chunk(fileName: string, patch: Partial<SourceChunk> = {}): SourceChunk {
  return {
    fileName,
    facadeModuleId: null,
    modules: {},
    imports: [],
    dynamicImports: [],
    isDynamicEntry: false,
    ...patch,
  }
}

describe('production chunk provenance', () => {
  it('finds a normal dynamic editor facade', () => {
    const editor = chunk('docs.js', {
      facadeModuleId: '/repo/apps/docs/src/web/index.ts',
      isDynamicEntry: true,
    })
    expect(findSourceChunk([editor], '/apps/docs/src/web/index.ts')).toBe(editor)
    expect(hasLazyProvenance([editor], 'docs.js')).toBe(true)
  })
  it('finds the actual editor module after Rollup chooses a shared facade', () => {
    const shared = chunk('shared.js', { modules: { '/repo/apps/sheets/src/web/index.ts': {} } })
    const entry = chunk('lazy.js', { isDynamicEntry: true, imports: ['shared.js'] })
    expect(findSourceChunk([entry, shared], '/apps/sheets/src/web/index.ts')).toBe(shared)
    expect(hasLazyProvenance([entry, shared], 'shared.js')).toBe(true)
  })
  it('does not treat an arbitrary similarly named or eager chunk as a lazy editor', () => {
    const eager = chunk('sheets.js', { facadeModuleId: '/repo/apps/sheets/src/renderer/index.ts' })
    expect(findSourceChunk([eager], '/apps/sheets/src/web/index.ts')).toBeUndefined()
    expect(hasLazyProvenance([eager], 'sheets.js')).toBe(false)
  })
  it('handles Vite query suffixes without losing source identity', () => {
    const editor = chunk('slides.js', {
      facadeModuleId: '/repo/apps/slides/src/web/index.ts?commonjs-entry',
    })
    expect(findSourceChunk([editor], '/apps/slides/src/web/index.ts')).toBe(editor)
  })
})
