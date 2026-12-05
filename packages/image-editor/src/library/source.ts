// SPDX-License-Identifier: Apache-2.0
// The image library for the library browser (docs/spec/image-editor.md, Image library):
// the templates package's library module, loaded on first use as a chunk of its own (never a
// static import: it stays out of the editor's first open and its budget), and the filters the
// browser offers.
import type { PictureType } from '@gladoffice/templates/picture-records'
import type { LibraryKey as Key } from './strings'

export type LibraryModule = typeof import('@gladoffice/templates/picture-library')
type Library = LibraryModule['pictureLibrary']
export type BrowseOptions = Parameters<NonNullable<Library['browse']>>[0]
export type BrowseHit = Awaited<ReturnType<NonNullable<Library['browse']>>>['pictures'][number]
export type PictureKind = BrowseHit['kind']

/** the templates package's image library module */
export const loadLibrary = (): Promise<LibraryModule> =>
  import('@gladoffice/templates/picture-library')

/** a chosen picture: its file name, its URL and its title in the interface language */
export interface LibraryPick {
  name: string
  url: string
  title: string
  /** a native pixel-art picture: drawn with nearest-neighbour pixels at any size (IMAGES.md §12) */
  pixelated?: boolean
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
 * The Type filter's choices (packages/templates/IMAGES.md §12, Type filter), in the library's
 * order, each with its label and whether it is a sub-type of Illustration (all), shown indented;
 * a record, so a type the library adds is a type error here until it has a label.
 */
const TYPE_KEYS: Record<PictureType, [Key, boolean]> = {
  photo: ['mediumPhoto', false],
  '3d': ['medium3d', false],
  illustration: ['mediumIllustration', false],
  painted: ['mediumPainted', true],
  drawn: ['mediumDrawn', true],
  print: ['mediumPrint', true],
  vector: ['mediumVector', true],
  collage: ['mediumCollage', true],
  texture: ['mediumTexture', false],
}
export const TYPES = Object.entries(TYPE_KEYS).map(([id, [key, sub]]) => [id, key, sub]) as [
  PictureType,
  Key,
  boolean,
][]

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
