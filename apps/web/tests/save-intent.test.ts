// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { SaveFormat } from '@gladoffice/platform'
import {
  currentSaveFormat,
  fontEmbedStateFrom,
  needsFreshSaveGesture,
  needsSaveFormatChoice,
  saveFormatList,
} from '../src/save-intent'

describe('native save activation', () => {
  it('requests a real continuation click when slow serialization exhausts activation', () => {
    expect(needsFreshSaveGesture(true, { isActive: false })).toBe(true)
  })
  it('does not interrupt an active gesture or the download fallback', () => {
    expect(needsFreshSaveGesture(true, { isActive: true })).toBe(false)
    expect(needsFreshSaveGesture(false, { isActive: false })).toBe(false)
    expect(needsFreshSaveGesture(true, undefined)).toBe(false)
  })
})

describe('save as type', () => {
  const formats: SaveFormat[] = [
    { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
    { id: 'md', extensions: ['md', 'markdown'], mimeType: 'text/markdown', notice: 'lossy' },
    { id: 'txt', extensions: ['txt'], mimeType: 'text/plain', notice: 'lossy' },
  ]
  it('the save format chooser preselects the current format by extension', () => {
    expect(currentSaveFormat(formats, 'Report.DOCX')?.id).toBe('docx')
    expect(currentSaveFormat(formats, 'notes.markdown')?.id).toBe('md')
    expect(currentSaveFormat(formats, 'Untitled')).toBeUndefined()
    expect(currentSaveFormat(formats, undefined)).toBeUndefined()
  })
  it('Save As starts on the folder type for a file opened from a folder', () => {
    for (const ext of ['glad', 'gladdoc', 'gladsheet']) {
      const pair = [
        { id: ext, extensions: [ext], mimeType: 'x' },
        { id: `${ext}_folder`, extensions: [ext], mimeType: 'x', folder: true as const },
      ]
      expect(currentSaveFormat(pair, `Plan.${ext}`)?.id).toBe(ext)
      expect(currentSaveFormat(pair, `Plan.${ext}`, 'folder')?.id).toBe(`${ext}_folder`)
    }
    // a format without a folder type stays on its own type
    expect(currentSaveFormat(formats, 'Report.docx', 'folder')?.id).toBe('docx')
  })
  it('asks for a type only on Save As with more than one format', () => {
    expect(needsSaveFormatChoice(true, formats)).toBe(true)
    expect(needsSaveFormatChoice(false, formats)).toBe(false)
    expect(needsSaveFormatChoice(true, formats.slice(0, 1))).toBe(false)
    expect(needsSaveFormatChoice(true, undefined)).toBe(false)
  })
  it('accepts only well-formed format lists from an editor frame', () => {
    expect(saveFormatList(formats)).toEqual(formats)
    expect(saveFormatList([{ id: 'docx', extensions: [], mimeType: 'x' }])).toBeUndefined()
    expect(saveFormatList([{ id: 'a b', extensions: ['a'], mimeType: 'x' }])).toBeUndefined()
    expect(saveFormatList([{ id: 'a', extensions: ['../a'], mimeType: 'x' }])).toBeUndefined()
    expect(
      saveFormatList([{ id: 'a', extensions: ['a'], mimeType: 'x', notice: 'other' }]),
    ).toBeUndefined()
    // an export format (an icon too small for the picture) keeps its flag, and only `true`
    const icon = { id: 'ico', extensions: ['ico'], mimeType: 'image/x-icon', export: true as const }
    expect(saveFormatList([icon])).toEqual([icon])
    expect(saveFormatList([{ ...icon, export: 'yes' }])).toBeUndefined()
    expect(saveFormatList('docx')).toBeUndefined()
    expect(saveFormatList([])).toBeUndefined()
  })

  it('a format list keeps the macros caution', () => {
    // a .docm as .odt: the converter notice, and the macros dropped too (conversions.md, 11)
    const odt = {
      id: 'odt',
      extensions: ['odt'],
      mimeType: 'application/vnd.oasis.opendocument.text',
      notice: 'converter' as const,
      macros: true as const,
    }
    expect(saveFormatList([odt])).toEqual([odt])
    expect(saveFormatList([{ ...odt, macros: 'yes' }])).toBeUndefined()
  })

  it('a folder format is kept only where the platform can write folders (docs/spec/gladdoc.md)', () => {
    const file = { id: 'gladdoc', extensions: ['gladdoc'], mimeType: 'application/zip' }
    const folder = { ...file, id: 'gladdoc_folder', folder: true as const }
    expect(saveFormatList([file, folder], true)).toEqual([file, folder])
    expect(saveFormatList([file, folder])).toEqual([file])
    expect(saveFormatList([file, { ...folder, folder: 'yes' }], true)).toBeUndefined()
    // .gladsheet's folder form the same way (docs/spec/gladsheet.md)
    const sheet = { id: 'gladsheet', extensions: ['gladsheet'], mimeType: 'application/zip' }
    const sheetFolder = { ...sheet, id: 'gladsheet_folder', folder: true as const }
    expect(saveFormatList([sheet, sheetFolder], true)).toEqual([sheet, sheetFolder])
    expect(saveFormatList([sheet, sheetFolder])).toEqual([sheet])
  })

  it('a format list keeps the project mark of an editor’s own project (.gladaudio)', () => {
    const project = {
      id: 'gladaudio',
      extensions: ['gladaudio'],
      mimeType: 'application/vnd.gladoffice.audio+zip',
      project: true as const,
    }
    expect(saveFormatList([project])).toEqual([project])
    expect(saveFormatList([{ ...project, project: 'yes' }])).toBeUndefined()
  })
})

describe('font embedding answers', () => {
  it('keeps `fonts` on a format and checks an editor frame font list', () => {
    const docx = { id: 'docx', extensions: ['docx'], mimeType: 'x', fonts: true as const }
    expect(saveFormatList([docx])).toEqual([docx])
    expect(saveFormatList([{ ...docx, fonts: 'yes' }])).toBeUndefined()
    const row = {
      family: 'Lora',
      status: 'hosted',
      selectable: true,
      checked: true,
      star: false,
      styles: ['regular'],
    }
    const setting = { embed: true, scope: 'characters', families: null }
    for (const scope of ['font', 'slices', 'characters']) {
      const state = { rows: [row], setting: { ...setting, scope } }
      expect(fontEmbedStateFrom(state)).toEqual(state)
    }
    expect(
      fontEmbedStateFrom({ rows: [row], setting: { ...setting, scope: 'all' } }),
    ).toBeUndefined()
    expect(
      fontEmbedStateFrom({ rows: [row], setting: { ...setting, scope: undefined } }),
    ).toBeUndefined()
    expect(fontEmbedStateFrom({ rows: [{ ...row, status: 'other' }], setting })).toBeUndefined()
    expect(
      fontEmbedStateFrom({ rows: [row], setting: { ...setting, families: [1] } }),
    ).toBeUndefined()
    expect(fontEmbedStateFrom(undefined)).toBeUndefined()
  })
})
