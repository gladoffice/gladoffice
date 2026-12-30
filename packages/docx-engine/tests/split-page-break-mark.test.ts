// SPDX-License-Identifier: Apache-2.0
/** settings w:splitPgBreakAndParaMark (docs/spec/docs-word-fidelity.md, section 4). */
import { expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const withCompat = async (compat: string) =>
  parseDocx(
    await buildDocx({
      bodyXml: '<w:p><w:r><w:t>x</w:t></w:r></w:p>',
      extraParts: [
        {
          path: 'word/settings.xml',
          xml:
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
            `<w:compat>${compat}</w:compat></w:settings>`,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
        },
      ],
    }),
  )

it('the splitPgBreakAndParaMark compat flag is read from the settings', async () => {
  expect((await withCompat('<w:splitPgBreakAndParaMark/>')).splitPgBreakAndParaMark).toBe(true)
  expect((await withCompat('')).splitPgBreakAndParaMark).toBeUndefined()
})
