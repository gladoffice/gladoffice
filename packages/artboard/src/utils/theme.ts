// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument, DocTheme, ThemeColorSlot } from '../types'

/** Office's theme (PowerPoint 2013–2024): what a deck without its own theme uses */
export const OFFICE_THEME: DocTheme = {
  name: 'Office',
  colors: {
    dk1: '#000000',
    lt1: '#ffffff',
    dk2: '#44546a',
    lt2: '#e7e6e6',
    accent1: '#4472c4',
    accent2: '#ed7d31',
    accent3: '#a5a5a5',
    accent4: '#ffc000',
    accent5: '#5b9bd5',
    accent6: '#70ad47',
    hlink: '#0563c1',
    folHlink: '#954f72',
  },
  fonts: { major: 'Calibri Light', minor: 'Calibri' },
}

export const THEME_SLOTS: readonly ThemeColorSlot[] = [
  'dk1',
  'lt1',
  'dk2',
  'lt2',
  'accent1',
  'accent2',
  'accent3',
  'accent4',
  'accent5',
  'accent6',
  'hlink',
  'folHlink',
]

/** the deck's theme, or Office's */
export const themeOf = (doc: Pick<ArtboardDocument, 'theme'>): DocTheme => doc.theme ?? OFFICE_THEME
