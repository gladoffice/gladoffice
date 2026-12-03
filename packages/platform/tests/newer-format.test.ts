// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { NewerFormatError, newerFormatOf } from '../src/newer-format'

describe('newer format', () => {
  it('a newer major is one structured error with the format and both versions', () => {
    const error = new NewerFormatError({ format: 'gladdoc', fileSchema: 2, appSchema: 1 })
    expect(error).toMatchObject({ code: 'newer_format', format: 'gladdoc', fileSchema: 2 })
    expect(error.message).toBe(
      'This document was made with a newer GladOffice (file schema 2; this version reads 1). Update GladOffice to open it.',
    )
    expect(newerFormatOf(error)).toEqual({ format: 'gladdoc', fileSchema: 2, appSchema: 1 })
  })

  it('is found behind an editor’s worded error and in a plain copy', () => {
    const inner = new NewerFormatError({ format: 'gladmusic', fileSchema: 3, appSchema: 2 })
    expect(newerFormatOf(new Error('Could not open', { cause: inner }))).toMatchObject({
      format: 'gladmusic',
    })
    expect(newerFormatOf(structuredClone({ ...inner }))).toMatchObject({ fileSchema: 3 })
    expect(newerFormatOf(new Error('schema is not 6'))).toBeUndefined()
    expect(newerFormatOf({ code: 'newer_format', format: 'glad' })).toBeUndefined()
  })
})
