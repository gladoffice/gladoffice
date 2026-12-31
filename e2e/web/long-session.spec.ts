// SPDX-License-Identifier: Apache-2.0
// An hour of editing in minutes (docs/testing/long-sessions.md). Started by hand: the campaign
// workflow sets GLADOFFICE_LONG_SESSION to the number of edits.
import { writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { allowClipboard, fallbackFileApis } from './helpers'
import { design, slides } from './long-session/artboard'
import { docs } from './long-session/docs'
import { image } from './long-session/image'
import { music } from './long-session/music'
import { pdf } from './long-session/pdf'
import { sheets } from './long-session/sheets'
import { runSession, type Session } from './long-session/session'

const edits = Number(process.env.GLADOFFICE_LONG_SESSION ?? 0)
const minutes = Number(process.env.GLADOFFICE_LONG_MINUTES || 25)
const seed = Number(process.env.GLADOFFICE_LONG_SEED || 1)

const sessions: Session[] = [docs, sheets, slides, pdf, design, image, music]

// wide enough that every ribbon shows its buttons
// and no trace: it would keep thousands of actions
test.use({ viewport: { width: 1920, height: 1080 }, trace: 'off' })

for (const session of sessions)
  test(`${session.kind}: a long session loses nothing and its memory stops growing`, async ({
    page,
    context,
  }, info) => {
    test.skip(!edits || info.project.name !== 'chromium', 'a campaign started by hand')
    test.setTimeout((minutes + 10) * 60_000)
    console.log(`${session.kind}: seed ${seed}, ${edits} edits or ${minutes} minutes`)
    await allowClipboard(context)
    await fallbackFileApis(page)
    await page.goto('/')
    const report = await runSession(page, session, {
      seed,
      edits,
      minutes,
      keep: (name, bytes) => writeFileSync(info.outputPath(name), bytes),
    })
    console.log(JSON.stringify(report))
    await info.attach('report', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    })
    expect(report.faults).toEqual([])
  })
