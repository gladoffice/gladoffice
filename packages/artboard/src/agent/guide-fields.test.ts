// SPDX-License-Identifier: Apache-2.0
// The in-app guide's op fields (docs/spec/agent-editors.md, Design and Slides): every op's
// "fields" line is its own schema's, also with the video group registered.
import { describe, expect, it } from 'vitest'
import { readGuide } from '@gladoffice/platform/op-catalog'
import { designOpCatalogBody } from './design-ops'
import { artboardGuideTopics } from './tools'
import { dropVideoOps, registerVideoOps } from './video-ops'

/** each op's field names as its guide topic lists them */
function guideFields(): Map<string, string[]> {
  const fields = new Map<string, string[]>()
  const topics = artboardGuideTopics()
  for (const group of designOpCatalogBody().groups) {
    const lines = readGuide(topics, { topic: group.name }).output.split('\n')
    lines.forEach((line, i) => {
      const op = /^(\w+)(:|$)/.exec(line)?.[1]
      const next = lines[i + 1] ?? ''
      if (!op || !next.startsWith('  fields ')) return
      const json = next.slice('  fields '.length).replace(/ required .*$/, '')
      fields.set(op, Object.keys(JSON.parse(json) as object))
    })
  }
  return fields
}

describe('design guide fields', () => {
  it.each([false, true])(
    "every op's guide fields are its own schema's (video ops registered: %s)",
    (video) => {
      if (video) registerVideoOps()
      try {
        const listed = guideFields()
        for (const entry of designOpCatalogBody().ops) {
          const own = Object.keys(entry.schema?.properties ?? {}).filter((k) => k !== 'op')
          expect([entry.op, listed.get(entry.op)]).toEqual([entry.op, own])
        }
        // an evaluation reported setModel3dCamera's fields here (2026-11-13; a misread)
        expect(listed.get('setImageFill')).toEqual(['id', 'picture', 'texture'])
      } finally {
        if (video) dropVideoOps()
      }
    },
  )
})
