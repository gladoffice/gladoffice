// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ESM build script, no type declarations
import { build, upToDate } from '../../tools/build-design-skill.mjs'
import { DESIGN_GUIDE, REVIEW_SHEET } from './design-guide'

describe('the GladOffice design skill (docs/spec/ai.md, Design skill)', () => {
  it('the committed design skill is generated from the current guide and rules', () => {
    // fails after a change to design-guide.ts or design-rules.ts: run
    // node packages/artboard/tools/build-design-skill.mjs and commit skills/gladoffice-design
    expect(upToDate()).toBe(true)
  })

  it('carries the full guide, the review sheet, the style prompt and the picture rules', () => {
    const files = build('1.0.0') as Record<string, string>
    expect(files['guide.md']).toContain(DESIGN_GUIDE.trimEnd())
    expect(files['guide.md']).toContain(REVIEW_SHEET.trim())
    const skill = files['SKILL.md']!
    expect(skill).toMatch(/^---\nname: gladoffice-design\ndescription: .{100,1024}\n/)
    expect(skill).toContain('gladoffice.com/styles/<id>')
    expect(skill).toContain('gladoffice guide style <id> --prompt')
    expect(skill).toContain('gladoffice design pictures')
    expect(skill).toContain('{subject}')
    expect(skill).toContain('only when the user asks')
    expect(skill).toContain('gladoffice render')
    expect(skill).toContain('gladoffice design check')
    expect(skill).toContain('(guide.md)')
  })
})
