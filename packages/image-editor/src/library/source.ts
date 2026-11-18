// SPDX-License-Identifier: Apache-2.0
// The picture library for the library browser (docs/spec/image-editor.md, Picture library):
// the templates package's library module, loaded on first use as a chunk of its own (never a
// static import: it stays out of the editor's first open and its budget), and the filters the
// browser offers.
import type { LibraryKey as Key } from './strings'

export type LibraryModule = typeof import('@gladoffice/templates/picture-library')
type Library = LibraryModule['pictureLibrary']
export type BrowseOptions = Parameters<NonNullable<Library['browse']>>[0]
export type BrowseHit = Awaited<ReturnType<NonNullable<Library['browse']>>>['pictures'][number]
export type PictureKind = BrowseHit['kind']

/** the templates package's picture library module */
export const loadLibrary = (): Promise<LibraryModule> =>
  import('@gladoffice/templates/picture-library')

/** a chosen picture: its file name, its URL and its title in the interface language */
export interface LibraryPick {
  name: string
  url: string
  title: string
}

/** the Kind filter's choices, in the spec's order */
export const KINDS: readonly [PictureKind, Key][] = [
  ['picture', 'kindPicture'],
  ['texture', 'kindTexture'],
  ['pattern', 'kindPattern'],
  ['graphic', 'kindGraphic'],
  ['decoration', 'kindDecoration'],
  ['logo', 'kindLogo'],
]

export const ORIENTATIONS: readonly [NonNullable<BrowseOptions['orientation']>, Key][] = [
  ['landscape', 'orientationLandscape'],
  ['portrait', 'orientationPortrait'],
  ['square', 'orientationSquare'],
]

/**
 * The twelve colour swatches: the library's colour names (packages/templates/IMAGES.md §12),
 * each drawn in a typical shade of it (the colours the filter stands for, not chrome).
 */
export const COLOURS: readonly [string, Key, string][] = [
  ['red', 'colorRed', '#d62828'],
  ['orange', 'colorOrange', '#f28c28'],
  ['yellow', 'colorYellow', '#f2d028'],
  ['green', 'colorGreen', '#3a9d3a'],
  ['teal', 'colorTeal', '#2a9d8f'],
  ['blue', 'colorBlue', '#2f5da8'],
  ['purple', 'colorPurple', '#7b3fa0'],
  ['pink', 'colorPink', '#e86fa6'],
  ['brown', 'colorBrown', '#6b4226'],
  ['black', 'colorBlack', '#111111'],
  ['white', 'colorWhite', '#f7f7f2'],
  ['grey', 'colorGray', '#8a8a8a'],
]

/** pictures a page of the grid adds as it scrolls */
export const PAGE = 60
