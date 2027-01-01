// SPDX-License-Identifier: Apache-2.0
// The shell registry's Home cards (shell-registry.ts re-exports them), in a module of their own
// so the registry stays under the file-size ceiling (docs/spec/quality.md, Code).
import type { DesignBlank, EditorKind } from '@gladoffice/platform'
import type { FeatureSwitch } from '@gladoffice/platform/features'

/**
 * The format a link starts a document in. `xlsx` and `docx` are Sheets' and Docs' own
 * defaults, so they need nothing more; `pptx` and `md` start Slides and Code & Text on a
 * file in that format. `csv` is `xlsx`: Sheets keeps a workbook and has no CSV start.
 */
export type NewFormat = 'pptx' | 'xlsx' | 'docx' | 'md'

/**
 * A Home create card (docs/spec/shell.md, Home): an editor, or an editor opened on a
 * particular blank. `exports` are the formats its editor writes that are not its own
 * editable file (export menus, lossy Save As copies; docs/spec/shell.md, Format bubbles),
 * every other format it opens and writes being a save. `opens` names fewer formats than its
 * editor opens, for a card on a particular blank. `newTypes` are its new links' types
 * (`#/new/<type>`), the first being the card's own link, each with the format it starts
 * in. Its label, action and description are `label_<id>`, `action_<id>` and
 * `description_<id>`; its tile `fileTile(<id>)`. An entry with a `page` has no card and no
 * description: it is on that page card's page (docs/spec/viewers.md, Shell).
 */
export interface HomeCardEntry {
  /** `movie` is Video, the design editor on a video: `video` is the Video viewer's kind */
  readonly id: EditorKind | 'web' | 'movie'
  readonly kind: EditorKind
  readonly blank?: DesignBlank
  readonly exports: readonly string[]
  /** exports that share their extension with a save, listed in both (a different writer:
   * the SVG editor's Optimized SVG `.svg` drops the model its Save keeps) */
  readonly alsoSaved?: readonly string[]
  readonly opens?: readonly string[]
  readonly newTypes: readonly (readonly [string, NewFormat?])[]
  readonly feature?: FeatureSwitch
  readonly page?: 'viewers'
}

/** Home's create cards, in the spec's order. */
export const homeCardRegistry = [
  {
    id: 'docs',
    kind: 'docs',
    exports: ['.pdf', '.html', '.png', '.md', '.txt', '.epub'],
    newTypes: [['doc'], ['docs'], ['docx', 'docx'], ['word', 'docx'], ['document']],
  },
  {
    id: 'sheets',
    kind: 'sheets',
    // the text formats keep the active sheet's values, written as copies (Save As)
    exports: ['.pdf', '.csv', '.tsv', '.html', '.json'],
    newTypes: [
      ['sheet'],
      ['sheets'],
      ['xlsx', 'xlsx'],
      ['csv', 'xlsx'],
      ['xls', 'xlsx'],
      ['excel', 'xlsx'],
      ['spreadsheet'],
    ],
  },
  {
    id: 'slides',
    kind: 'slides',
    exports: [
      '.pdf',
      '.html',
      '.mp4',
      '.png',
      '.jpg',
      '.svg',
      '.webm',
      '.gif',
      '.apng',
      '.webp',
      '.docx',
    ],
    newTypes: [
      ['slides'],
      ['slide'],
      ['pptx', 'pptx'],
      ['ppt', 'pptx'],
      ['powerpoint', 'pptx'],
      ['presentation'],
    ],
  },
  {
    id: 'design',
    kind: 'design',
    // a new design opens A4 portrait (docs/spec/editors/presentation.md, New-document sizes)
    blank: { kind: 'design', width: 794, height: 1123 },
    exports: [
      '.png',
      '.jpg',
      '.pdf',
      '.svg',
      '.html',
      '.pptx',
      '.docx',
      '.mp4',
      '.webm',
      '.gif',
      '.apng',
      '.webp',
    ],
    newTypes: [['design']],
  },
  {
    id: 'web',
    kind: 'design',
    blank: { kind: 'site', width: 1440, height: 1024 },
    // Visio and Publisher files open as a design
    opens: ['.glad'],
    exports: ['.html', '.png', '.pdf', '.jpg', '.svg'],
    newTypes: [['site'], ['app'], ['website'], ['web'], ['mobile']],
  },
  // videos with a timeline and sound (docs/spec/video.md, 2); the Video viewer's link is `player`
  {
    id: 'movie',
    kind: 'design',
    blank: { kind: 'video', width: 1920, height: 1080 },
    opens: ['.glad'],
    exports: ['.mp4', '.webm', '.gif', '.apng', '.webp', '.html', '.png', '.jpg', '.pdf', '.svg'],
    newTypes: [['video'], ['movie'], ['clip']],
    feature: 'video',
  },
  {
    id: 'pdf',
    kind: 'pdf',
    exports: ['.docx', '.pptx', '.xlsx', '.png', '.jpg', '.txt'],
    newTypes: [['pdf']],
  },
  // an icon holds at most 256 px: written as a copy (image-editor.md, ICO out)
  { id: 'image', kind: 'image', exports: ['.ico'], newTypes: [['image'], ['picture'], ['photo']] },
  {
    id: 'svg',
    kind: 'svg',
    // File › Export: PNG, PDF, Optimized SVG, Lottie JSON, dotLottie, video, animated GIF
    // (svg-editor.md); the frame sequence's .zip is a viewer's format, which no card shows
    exports: '.png .pdf .svg .json .lottie .mp4 .webm .gif .apng .webp'.split(' '),
    alsoSaved: ['.svg'],
    newTypes: [['svg'], ['vector'], ['drawing']],
    feature: 'svg',
  },
  {
    id: 'code',
    kind: 'code',
    // Markdown and HTML as a document or a book; Save As's data and subtitle conversions,
    // copies that can lose comments, value types or cue numbers (shell.md, Format bubbles:
    // a format that can lose data is an export)
    exports: ['.docx', '.epub', '.json', '.yaml', '.toml', '.xml', '.csv', '.tsv', '.srt', '.vtt'],
    newTypes: [['text'], ['txt'], ['md', 'md'], ['markdown', 'md'], ['code']],
  },
  // every format Music's Export menu writes: Ogg and M4A where the browser has the encoder
  // (docs/spec/music.md, Audio); Music opens no audio file, Audio does. Save writes
  // .gladmusic only: an opened MusicXML, MIDI or ABC file becomes a new song
  {
    id: 'music',
    kind: 'music',
    exports: [
      '.musicxml',
      '.mid',
      '.abc',
      '.mp3',
      '.wav',
      '.ogg',
      '.m4a',
      '.flac',
      '.pdf',
      '.svg',
      '.png',
    ],
    newTypes: [['music'], ['sound'], ['song'], ['score'], ['scores']],
  },
  // every format Audio writes it also opens and saves (docs/spec/audio.md, Formats)
  { id: 'audio', kind: 'audio', exports: [], newTypes: [['audio'], ['wav'], ['recording']] },
  // every subtitle format it opens it also saves; what one cannot hold is named first
  // (docs/spec/subtitles.md, 9)
  {
    id: 'subtitles',
    kind: 'subtitles',
    exports: [],
    newTypes: [['subtitles'], ['captions']],
    page: 'viewers',
  },
  {
    id: 'scene3d',
    kind: 'scene3d',
    // OBJ and STL lose the scene (scene3d.md, Save As and Export); Render image's pictures;
    // Export video's films (scene3d.md, Export video)
    exports: ['.obj', '.stl', '.png', '.jpg', '.webp', '.mp4', '.webm', '.gif'],
    newTypes: [['3d'], ['scene'], ['glb']],
    feature: '3d',
  },
] as const satisfies readonly HomeCardEntry[]

/**
 * Home's page cards (docs/spec/shell.md, Tools card): each a link to a page shown in
 * Home's place. Home, its hidden items, the layout's card list (home-layout.ts) and the
 * command palette read this list through `pageCards` (page-cards.ts); nothing else names
 * them. Each has `label_<id>` and `description_<id>`, and its tile is the glyph `icon`
 * (icons.ts). `after`: the create card it follows, else it is one of the last. `needs`: it is
 * there only once this device knows a website. `palette`: the command palette offers it after
 * the New entries.
 */
export const homePageCards = [
  {
    id: 'content',
    route: '#/content',
    icon: 'newspaper',
    after: 'web',
    needs: 'website',
    palette: true,
  },
  { id: 'viewers', route: '#/viewers', icon: 'eye' },
  { id: 'tools', route: '#/tools', icon: 'wrench', palette: true },
] as const satisfies readonly {
  id: string
  route: `#/${string}`
  icon: string
  after?: HomeCardEntry['id']
  needs?: 'website'
  palette?: true
}[]
/** a page card's id, which is also its route's name */
export type HomePageId = (typeof homePageCards)[number]['id']
/** a page in Home's place: a card's, or Batch convert, which Tools leads to (tools.md) */
export type PageId = HomePageId | 'convert'
