// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import { NO_BACKGROUND } from '../model/background'
import { SetArtboardCommand } from './project-commands'

describe('SetArtboardCommand', () => {
  it('sets the artboard size and background, at least 1 px, and inverts to the old project', () => {
    const before = createBlankProject()
    const command = SetArtboardCommand({ width: 0.2, height: 300.4, background: NO_BACKGROUND })
    const after = command.apply(before)
    expect(after).toMatchObject({ width: 1, height: 300.4, background: NO_BACKGROUND })
    expect(command.invert(before)).toBe(before)
    // nothing changes: the same project
    expect(SetArtboardCommand({ width: before.width }).apply(before)).toBe(before)
    expect(SetArtboardCommand({ width: 640 }, 'artboard-width-1').mergeKey).toBe('artboard-width-1')
  })
})
