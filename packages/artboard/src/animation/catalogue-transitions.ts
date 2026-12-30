// SPDX-License-Identifier: Apache-2.0
// The Animate panel's page transitions (docs/spec/editors.md, Animate panel), re-exported by
// catalogue.ts.
import type { CatalogueRow } from './catalogue'
import { choice, from } from './catalogue-params'

const tr = (
  id: string,
  label: string,
  description: string,
  more: Partial<CatalogueRow> = {},
): CatalogueRow => ({ id, group: 'transition', label, description, ...more })

export const TRANSITION_ROWS: readonly CatalogueRow[] = [
  tr('fade', 'Fade', 'The new page fades in.', {
    params: [
      choice('through', 'Through', [
        { value: 'none', label: 'None' },
        { value: 'black', label: 'Black' },
      ]),
    ],
  }),
  tr('push', 'Push', 'The new page pushes the old one off.', { params: [from()] }),
  tr('wipe', 'Wipe', 'A straight edge sweeps the new page in.', { params: [from()] }),
  tr('split', 'Split', 'The new page opens from the center outwards.'),
  tr('zoom', 'Zoom', 'The new page zooms in from slightly smaller.'),
  tr('circle', 'Circle', 'A growing circle shows the new page.'),
  tr('cover', 'Cover', 'The new page slides over the old one.', { params: [from()] }),
  tr('uncover', 'Uncover', 'The old page slides away to show the new one.', {
    params: [from()],
  }),
  tr('dissolve', 'Dissolve', 'The new page appears in coarse speckles.'),
  tr('random', 'Random', 'A different classic transition each time.'),
  tr('morph', 'Morph', 'What both pages share moves into its new place.'),
  tr(
    'parallax-push',
    'Parallax push',
    'A push in which near and far layers travel at their own speeds.',
  ),
  tr('zoom-through', 'Zoom through', 'Zooms into the old page to arrive at the new one.'),
  tr('page-curl', 'Page curl', 'The page curls away like paper.'),
  tr('curtains', 'Curtains', 'Theater curtains part to show the new page.'),
  tr('ripple', 'Ripple', 'A ring of ripples spreads from the center.'),
  tr('gallery', 'Gallery', 'Pages slide past like frames on a gallery wall.'),
  tr('conveyor', 'Conveyor', 'Pages ride past on a conveyor belt.'),
  tr('cube', 'Cube', 'The page turns like the face of a cube.'),
  tr('press', 'Press', 'The old page lifts off like a print pulled from the block.'),
  tr('pop-up-page', 'Pop-up page', 'The new page stands up like a pop-up book.'),
  tr('brush-wipe', 'Brush wipe', 'A broad brush stroke paints the new page across.'),
  tr('ink-wipe', 'Ink blot', 'An ink blot spreads to fill the screen.'),
  tr('torn-paper', 'Torn paper', 'The old page is torn away along a jagged line.'),
  tr(
    'plate-slide',
    'Print plates',
    'The new page slides in as color plates that lock into register.',
  ),
  tr('eraser-wipe', 'Eraser', 'An eraser sweeps across and leaves the new page.'),
  tr('grid-push', 'Grid columns', 'Columns of the new page rise into place one by one.'),
  tr('seam', 'Seam', 'A stitched seam opens to show the new page.'),
  tr('shutter', 'Shutter', 'A camera aperture opens on the new page.'),
  tr('pixel-dissolve', 'Pixels', 'The new page appears block by block.'),
  tr('scroll-roll', 'Scroll', 'The old page rolls up like a hand scroll.'),
  tr('whip-pan', 'Whip pan', 'A fast pan with motion blur.'),
  tr(
    'shared-axis',
    'Shared axis',
    'Slides and fades along one axis, as apps move between screens.',
    {
      params: [
        choice('axis', 'Axis', [
          { value: 'x', label: 'Horizontal' },
          { value: 'y', label: 'Vertical' },
          { value: 'z', label: 'Depth' },
        ]),
      ],
    },
  ),
  tr(
    'container-transform',
    'Container transform',
    'The new screen grows out of the card that was tapped.',
  ),
  tr('fade-through', 'Fade through', 'The old screen fades out, then the new one fades in.'),
  tr('film-burn', 'Film burn', 'A warm light leak burns through to the new page.'),
  tr('checkerboard', 'Checkerboard', 'A checkerboard of squares, as in the early 2000s.', {
    categories: ['presentation', 'video', 'design', 'app', 'website'],
  }),
  tr('blinds-tr', 'Blinds', 'Bars grow down like window blinds, as in the early 2000s.', {
    categories: ['presentation', 'video', 'design', 'app', 'website'],
  }),
  tr('newsflash', 'Newsflash', 'The new page spins in from the center like a breaking headline.', {
    categories: ['presentation', 'video', 'design', 'app', 'website'],
  }),
]
