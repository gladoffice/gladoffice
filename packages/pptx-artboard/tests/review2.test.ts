// SPDX-License-Identifier: Apache-2.0
// Fixes from the second motion review pass (2026-10-22): each test pins one bug that was found.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { createDocument, createPage } from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx } from '../src/index'
import { NATIVE_TRANSITIONS } from '../src/transitions'

describe('the schema gate', () => {
  it.skipIf(!xmllintAvailable())(
    'checks what an mc:Choice holds, not only its Fallback',
    async () => {
      const doc = createDocument({ width: 1920, height: 1080, name: 'Choice' })
      doc.pages = [
        createPage(),
        { ...createPage(), transition: { effect: 'ripple', duration: 1200 } },
      ]
      const { bytes } = await exportPptx(doc)
      expect(await validatePptx(bytes)).toEqual([])
      // the Choice's own transition gets a speed PresentationML does not have
      const zip = await JSZip.loadAsync(bytes)
      const name = 'ppt/slides/slide2.xml'
      const xml = await zip.file(name)!.async('string')
      const broken = xml.replace(
        /(<mc:Choice\b[\s\S]*?<p:transition\b[^>]*?)spd="\w+"/,
        '$1spd="warp"',
      )
      expect(broken).not.toBe(xml)
      zip.file(name, broken)
      const problems = await validatePptx(await zip.generateAsync({ type: 'uint8array' }))
      expect(problems.some((p) => p.part === name && /spd/.test(p.message))).toBe(true)
    },
  )

  it.skipIf(!xmllintAvailable())(
    'every native transition validates in its Choice too',
    async () => {
      const doc = createDocument({ width: 1920, height: 1080, name: 'Native' })
      doc.pages = [
        createPage(),
        ...Object.keys(NATIVE_TRANSITIONS).map((effect) => ({
          ...createPage(),
          transition: { effect, duration: 1000 } as never,
        })),
      ]
      expect(await validatePptx((await exportPptx(doc)).bytes)).toEqual([])
    },
  )
})
