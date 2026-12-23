// SPDX-License-Identifier: Apache-2.0
// What a plain Save writes back as it was opened (docs/spec/svg-editor.md, Imported size and
// Import safety): the root's own size and the address of a picture that is not loaded.
import { describe, expect, it } from 'vitest'
import type { Project } from '../model/types'
import { SetArtboardCommand } from '../store/project-commands'
import { frameSvg } from './png-export'
import { exportStaticSvg } from './svg-export'
import { drawingFromMarkup, readSvgFile, serializeSvgFile } from './svg-file'

const open = (root: string, content = '<rect width="10" height="10"/>') =>
  readSvgFile(`<svg xmlns="http://www.w3.org/2000/svg" ${root}>${content}</svg>`, 'a.svg')
/** the size attributes of the first tag, in the order they are written */
const size = (svg: string) =>
  [...svg.slice(0, svg.indexOf('>')).matchAll(/ ((?:width|height|viewBox)="[^"]*")/g)]
    .map((m) => m[1])
    .join(' ')
const saved = (project: Project) => size(serializeSvgFile(project))

describe("a Save keeps the root's own size", () => {
  it.each([
    'width="100mm" height="50mm" viewBox="0 0 100 50"',
    'width="2.5in" viewBox="0 0 100 50"',
    'width="100%" height="100%" viewBox="0 0 100 50"',
    'width="10em" height="5em" viewBox="0 0 100 50"',
    'width="32" height="32" viewBox="0 0 100 50"',
    'viewBox="0 0 100 50"',
    'width="100%" height="100%"',
    'width="100" height="50" viewBox="0 0 100 50"',
  ])('%s', (root) => {
    const { project } = open(root)
    expect(saved(project)).toBe(root)
    // and again from the saved file, whose markup is its model's own
    const again = readSvgFile(serializeSvgFile(project), 'a.svg')
    expect(again.markupDiffers).toBe(false)
    expect(saved(again.project)).toBe(root)
    // and from its markup alone, as Code mode reads an edit
    expect(saved(again.importMarkup().project)).toBe(root)
  })

  it('a size without a viewBox gets one, and an origin that moved starts at 0', () => {
    expect(saved(open('width="1in" height="2in"').project)).toBe(
      'width="1in" height="2in" viewBox="0 0 96 192"',
    )
    expect(saved(open('width="1in" viewBox="5 5 100 50"').project)).toBe(
      'width="1in" viewBox="0 0 100 50"',
    )
    // a size that shows nothing is not kept
    expect(saved(open('width="0" height="0" viewBox="0 0 100 50"').project)).toBe(
      'viewBox="0 0 100 50"',
    )
  })

  it("a resized artboard scales it, and undo brings the file's own size back", () => {
    const { project } = open('width="100mm" height="50mm" viewBox="0 0 100 50"')
    const resize = SetArtboardCommand({ width: 150 })
    const resized = resize.apply(project)
    expect(saved(resized)).toBe('width="150mm" height="50mm" viewBox="0 0 150 50"')
    const undone = resize.invert(project)
    expect(saved(undone)).toBe('width="100mm" height="50mm" viewBox="0 0 100 50"')
    expect(saved(SetArtboardCommand({ width: 100 }).apply(resized))).toBe(saved(undone))
    const wide = (root: string) => saved(SetArtboardCommand({ width: 200 }).apply(open(root).project))
    expect(wide('width="100%" viewBox="0 0 100 50"')).toBe('width="100%" viewBox="0 0 200 50"')
    expect(wide('width="100%"')).toBe('width="200" height="600" viewBox="0 0 200 600"')
  })

  it("an exported SVG has it too; a drawn frame has the artboard's pixels", () => {
    const { project } = open('width="100mm" height="100mm" viewBox="0 0 100 50"')
    expect(size(exportStaticSvg(project))).toBe('width="100mm" height="100mm" viewBox="0 0 100 50"')
    expect(size(frameSvg(project, 0, null))).toBe('width="100" height="50" viewBox="0 0 100 50"')
  })

  it("a size typed in Code mode becomes the drawing's", () => {
    const { project } = open('width="100" height="50" viewBox="0 0 100 50"')
    const typed = serializeSvgFile(project).replace('width="100"', 'width="20cm"')
    expect(saved(drawingFromMarkup(typed, 'a').project)).toBe(
      'width="20cm" height="50" viewBox="0 0 100 50"',
    )
  })
})
