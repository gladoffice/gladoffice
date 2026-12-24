// SPDX-License-Identifier: Apache-2.0
// Times a file keeps without their zone (docs/spec/quality.md, Code: The computer's locale)
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { wallTime, wordDate, wordNow, wordTimes } from '../src/wall-time'

const zone = process.env.TZ
beforeEach(() => {
  process.env.TZ = 'Asia/Shanghai'
})
afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
  vi.useRealTimers()
})

it("Word's w:date is the writer's clock time, and comes back as the same moment", () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 18, 30, 5) })
  expect(wallTime(new Date())).toBe('2026-12-25T02:30:05')
  expect(wordNow()).toBe('2026-12-25T02:30:05Z')
  expect(wordDate(wordNow()).getTime()).toBe(Date.now())
})

it('a comment has the clock of its writer, and one true time in every zone', () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 18, 30, 5) })
  const dateUtc = '2026-12-24T18:30:05Z'
  expect(wordTimes()).toEqual({ date: '2026-12-25T02:30:05Z', dateUtc })
  process.env.TZ = 'America/New_York'
  expect(wordTimes()).toEqual({ date: '2026-12-24T13:30:05Z', dateUtc })
})

it('dateUtc is the true time where the file has one', () => {
  // testComment.docx: written at 10:57 in UTC+8
  const read = wordDate('2021-05-20T10:57:00Z', '2021-05-20T02:57:00Z')
  expect(read.toISOString()).toBe('2021-05-20T02:57:00.000Z')
})
