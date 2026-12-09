// SPDX-License-Identifier: Apache-2.0
// The platform of an editor no one sees (docs/spec/music/interchange.md: a report there is a note).
import { describe, expect, it, vi } from 'vitest'
import { platform } from '../src'
import { quietPlatform } from '../src/quiet-platform'

describe('quiet platform', () => {
  it("quietPlatform writes nothing and keeps an alert's title and message as one note", async () => {
    const set = vi.spyOn(platform.settings, 'set')
    const notes: string[] = []
    const quiet = quietPlatform(notes, { storedSettings: false })
    await quiet.dialogs.alert('Dropped: lyrics', 'Conversion report')
    await quiet.dialogs.alert('Plain')
    expect(notes).toEqual(['Conversion report\n\nDropped: lyrics', 'Plain'])
    expect(await quiet.dialogs.confirm('Replace?')).toBe(true)
    await quiet.settings.set('a', 1)
    expect(set).not.toHaveBeenCalled()
    expect(await quiet.settings.get('a', 7)).toBe(7)
    expect(await quiet.files.open()).toEqual([])
    expect(await quiet.autosave.list()).toEqual([])
  })

  it('quietPlatform reads the stored settings when asked', async () => {
    const get = vi.spyOn(platform.settings, 'get').mockResolvedValue(3)
    expect(await quietPlatform([], { storedSettings: true }).settings.get('a', 7)).toBe(3)
    expect(get).toHaveBeenCalledWith('a', 7)
  })
})
