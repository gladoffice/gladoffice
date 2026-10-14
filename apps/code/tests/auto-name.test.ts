// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { autoName } from '../src/auto-name'

describe('auto-naming a new document', () => {
  it('names a new document from its first heading', () => {
    expect(autoName('# Quarterly report\n\nText')).toBe('Quarterly report.md')
    expect(autoName('\n\n  ## Plan ##  \n')).toBe('Plan.md')
    expect(autoName('---\ntitle: x\n---\n\n# After front matter')).toBe('After front matter.md')
    expect(autoName('# **Bold** and `code` [link](https://x.y) ![pic](a.png)')).toBe(
      'Bold and code link pic.md',
    )
    expect(autoName('# a/b: c*d?  "e" <f>|g\\h.')).toBe('ab cd e fgh.md')
    expect(autoName(`# ${'word '.repeat(30)}`)).toBe(`${'word '.repeat(12).trim()}.md`)
  })

  it('leaves a document without a leading heading untitled', () => {
    expect(autoName('')).toBeNull()
    expect(autoName('Text first\n# Heading')).toBeNull()
    expect(autoName('#hashtag')).toBeNull()
    expect(autoName('#!/bin/sh')).toBeNull()
    expect(autoName('# ...')).toBeNull()
    expect(autoName('```\n# in a fence\n```')).toBeNull()
  })
})
