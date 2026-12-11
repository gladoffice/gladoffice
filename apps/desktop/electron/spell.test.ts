// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { checkCall } from './commands'
import { spellCommands } from './spell'

function fakeSession(active: string[] = ['en-US']) {
  return {
    availableSpellCheckerLanguages: ['de-DE', 'en-GB', 'en-US'],
    getSpellCheckerLanguages: vi.fn(() => active),
    setSpellCheckerLanguages: vi.fn((languages: string[]) => void (active = languages)),
    addWordToSpellCheckerDictionary: vi.fn(() => true),
  }
}

describe('spelling in the documents editor', () => {
  it('Linux offers no spelling language and sets none', () => {
    const session = fakeSession([])
    const commands = spellCommands(session, 'linux')
    expect(commands.spell_languages()).toEqual({ active: [], available: [] })
    expect(commands.spell_set_languages(['en-US'])).toEqual({ active: [], available: [] })
    expect(session.setSpellCheckerLanguages).not.toHaveBeenCalled()
  })

  it('only available spelling languages are set', () => {
    const session = fakeSession()
    const commands = spellCommands(session, 'win32')
    expect(commands.spell_languages()).toEqual({
      active: ['en-US'],
      available: ['de-DE', 'en-GB', 'en-US'],
    })
    expect(commands.spell_set_languages(['xx', 'de-DE']).active).toEqual(['de-DE'])
    expect(commands.spell_set_languages(['xx']).active).toEqual(['de-DE'])
    expect(session.setSpellCheckerLanguages).toHaveBeenCalledTimes(1)
  })

  it('Add to Dictionary adds the trimmed word', () => {
    const session = fakeSession()
    const commands = spellCommands(session, 'darwin')
    expect(commands.spell_add_word('  Gladoffice ')).toBe(true)
    expect(session.addWordToSpellCheckerDictionary).toHaveBeenCalledWith('Gladoffice')
    expect(commands.spell_add_word('   ')).toBe(false)
  })

  it('the spelling commands are checked at the gate', () => {
    expect(checkCall('spell_set_languages', { languages: ['en-US'] }, undefined)).toEqual([
      ['en-US'],
    ])
    expect(() =>
      checkCall('spell_set_languages', { languages: Array(33).fill('en') }, undefined),
    ).toThrow(/Refused/)
    expect(() => checkCall('spell_add_word', { word: 'x'.repeat(101) }, undefined)).toThrow(
      /Refused/,
    )
  })
})
