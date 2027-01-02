// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out
import type { StyleInfo } from '@gladoffice/docx-engine'
import { expect, it } from 'vitest'
import { firstLineEm } from '../src/editor/para-units'

it("a first-line indent counts letters of the paragraph's size", () => {
  const style = (styleId: string, display: object, isDefault = false) =>
    [styleId, { styleId, name: styleId, type: 'paragraph', isDefault, display }] as const
  const styles = new Map([
    style('Normal', { indentFirstLineTwips: 420, sizeHalfPoints: 21 }, true),
    style('Big', { indentFirstLineTwips: 640, sizeHalfPoints: 32 }),
    style('Plain', {}),
  ]) as unknown as Map<string, StyleInfo>
  const parsed = { styles, docDefaults: { sizeHalfPoints: 24 } }
  const em = (attrs: object, sizeHalfPoints?: number) => {
    const marks = sizeHalfPoints ? [{ type: 'docTextStyle', attrs: { sizeHalfPoints } }] : []
    return firstLineEm(
      { type: 'docParagraph', attrs, content: [{ type: 'text', text: '字', marks }] },
      parsed,
    )
  }
  expect(em({})).toBe(2)
  expect(em({ styleId: 'Big' })).toBe(2)
  expect(em({ styleId: 'Plain' })).toBe(0)
  expect(em({ indentFirstLine: 240 }, 24)).toBe(1)
  expect(em({ indentFirstLine: 0 })).toBe(0)
  expect(em({ indentFirstLine: -420 })).toBe(0)
})
