// SPDX-License-Identifier: Apache-2.0
// The overflow walk through every editor and viewer (docs/testing/overflow.md). A report, not a
// gate: a test fails only when the walk itself cannot run.
import { editorRoot } from '../sweep/clicker'
import { dealt, leave, minutes, openPage, out, say, test, wanted, widths } from './overflow-fixture'
import { targets } from './overflow-samples'
import { Walk } from './overflow-walk'

const mine = dealt()
for (const { id, kind, states, open } of targets().filter(wanted))
  for (const width of widths.filter(mine))
    test(`${id} at ${width}`, async ({ browser, prepared }) => {
      const page = await openPage(browser, prepared, width)
      const fresh = async () => {
        await leave(page)
        await open(page)
        return editorRoot(page, kind)
      }
      const walk = new Walk(page, prepared, out, id, width, fresh, await fresh())
      say(await walk.run(minutes, states))
      await page.context().close()
    })
