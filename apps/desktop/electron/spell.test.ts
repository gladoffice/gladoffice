// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { checkCall } from './commands'
import { spellCommands, spellingNetwork, withoutSpelling } from './spell'

function fakeSession(active: string[] = ['en-US']) {
  return {
    availableSpellCheckerLanguages: ['de-DE', 'en-GB', 'en-US'],
    getSpellCheckerLanguages: vi.fn(() => active),
    setSpellCheckerLanguages: vi.fn((languages: string[]) => void (active = languages)),
    addWordToSpellCheckerDictionary: vi.fn(() => true),
    listWordsInSpellCheckerDictionary: vi.fn(async () => ['gladwerk']),
    setSpellCheckerDictionaryDownloadURL: vi.fn(),
  }
}

describe('spelling in the documents editor', () => {
  it('Linux offers and sets the languages our own dictionaries serve, keeping the one in use', async () => {
    const session = fakeSession(['en-US'])
    const commands = spellCommands(session, 'linux')
    // nothing downloads before the no-network switch is read
    expect(session.setSpellCheckerLanguages).toHaveBeenCalledWith([])
    expect((await commands.spell_languages()).active).toEqual([])
    commands.resume()
    expect(await commands.spell_languages()).toEqual({
      active: ['en-US'],
      available: ['de-DE', 'en-GB', 'en-US'],
      words: ['gladwerk'],
    })
    expect(commands.spell_set_languages(['de-DE']).active).toEqual(['de-DE'])
  })

  it('Hunspell dictionaries come from our own site only, on Windows as on Linux', () => {
    for (const platform of ['linux', 'win32'] as const) {
      const session = fakeSession()
      spellCommands(session, platform)
      expect(session.setSpellCheckerDictionaryDownloadURL).toHaveBeenCalledWith(
        'https://font0.gladoffice.com/dict/',
      )
    }
  })

  it('a session that shows no page loads no dictionary', () => {
    const session = fakeSession()
    expect(withoutSpelling(session)).toBe(session)
    expect(session.setSpellCheckerLanguages).toHaveBeenCalledWith([])
    expect(session.setSpellCheckerDictionaryDownloadURL).toHaveBeenCalledWith(
      'https://font0.gladoffice.com/dict/',
    )
  })

  it('with no network a dictionary is asked for at no site, by any session', () => {
    const [page, updates] = [fakeSession(), fakeSession()]
    const asked = (session: typeof page) =>
      session.setSpellCheckerDictionaryDownloadURL.mock.lastCall as unknown as [string]
    spellCommands(page, 'linux')
    spellingNetwork(page, false)
    // a session made later sets the address again, and Chromium keeps one for all of them
    withoutSpelling(updates)
    expect(asked(page)[0]).toMatch(/^gladoffice-offline:/)
    expect(asked(updates)).toEqual(asked(page))
    spellingNetwork(page, true)
    expect(asked(page)).toEqual(['https://font0.gladoffice.com/dict/'])
  })

  it('a word added or a language set tells every open tab to check again', () => {
    const changed = vi.fn()
    const commands = spellCommands(fakeSession(), 'win32', changed)
    commands.spell_add_word('  ')
    expect(changed).not.toHaveBeenCalled()
    commands.spell_add_word('Gladoffice')
    commands.spell_set_languages(['en-GB'])
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('macOS offers no language menu, as its checker picks the language itself', async () => {
    const commands = spellCommands(fakeSession(), 'darwin')
    expect(await commands.spell_languages()).toEqual({
      active: [],
      available: [],
      words: ['gladwerk'],
    })
  })

  it('only available spelling languages are set', async () => {
    const session = fakeSession()
    const commands = spellCommands(session, 'win32')
    expect(await commands.spell_languages()).toMatchObject({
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
