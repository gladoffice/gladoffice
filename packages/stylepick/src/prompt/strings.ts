// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts (docs/spec/stylepick.md 8.1). Other languages: Sol, reviewed. */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_EN: Record<PageKind, string> = {
  deck: 'slide deck',
  poster: 'poster',
  site: 'website',
  doc: 'document',
  social: 'social media post',
  card: 'card',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`

export const PROMPT_EN: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'The look',
  palette: 'Palette',
  type: 'Type',
  detail: 'Lines, shapes and pictures',
  composition: 'Composition',
  pictures: 'Pictures',
  avoid: 'Avoid',
  accentOnly: 'As a light touch',
  picture: {
    lead: '{name} style',
    palette: 'Palette',
    roles: {
      ground: 'ground',
      text: 'foreground marks',
      primary: 'main colour',
      accent: 'accent',
      accent2: 'smallest colour touches',
    },
    aspect: 'Aspect ratio: 3:2 (change as needed)',
    avoid: 'Avoid',
    exclusions: {
      text: 'text or lettering',
      logos: 'logos',
      watermarks: 'watermarks',
      brands: 'real brands',
      people: 'real people',
    },
  },
  forKind: (name, kind) => `Make a ${KIND_EN[kind]} template in the ${name} style.`,
  forUser: (name) => `Design in the ${name} style.`,
  forAi: (name) => `Style: ${name}. Make the design in this style.`,
  reference:
    'Treat this as a reference, not a rule book: keep its spirit and adapt the details to the content.',
  roles: {
    ground: 'page ground',
    surface: 'panels and cards',
    text: 'text',
    muted: 'secondary text',
    primary: 'main colour: headings, key shapes, buttons',
    accent: 'second colour, in smaller areas',
    accent2: 'third colour, the smallest touches',
    line: 'rules and borders',
  },
  lightSet: 'Light pages',
  darkSet: 'Dark pages',
  voiceLabel: 'Copy voice',
  cjk: 'For Chinese, Japanese and Korean text',
  heading: 'Headings',
  body: 'Body text',
  accentFace: 'Quotes and highlights',
  lines: 'Lines',
  shapes: 'Shapes and picture frames',
  photos: 'Photo treatment',
  icons: 'Icons',
  density: 'Density',
  lineDetail: (l) =>
    [
      l.compound &&
        { dbl: 'double', thickThin: 'thick and thin', thinThick: 'thin and thick', tri: 'triple' }[
          l.compound
        ],
      l.dash,
      `${l.px} px rules`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'pictures in this shape'
        : s.corners === 0
          ? 'square corners'
          : `corners rounded ${Math.round(s.corners * 100)} % of the short side`,
      s.shadow && 'soft shadow',
      s.glow && 'glow',
      s.outlined && 'outlined cards',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Layouts to vary between:',
  plan: {
    deck: (l) =>
      `Plan the slides: the cover as ${l[0]}, section breaks as ${l[1] ?? l[0]}, and content slides that alternate ${list(l)}. Never use the same layout on two slides in a row; give each slide one clear focal point.`,
    poster: (l) =>
      `Choose one layout, ${l[0]}${l[1] ? ` or ${l[1]}` : ''}, and commit to it: one dominant element, everything else clearly smaller.`,
    site: (l) =>
      `The hero as ${l[0]}; the sections below alternate ${list(l.slice(1).length ? l.slice(1) : l)} over one consistent grid.`,
    doc: (l) =>
      `The cover as ${l[0]}; inner pages as ${l[1] ?? l[0]}, with ${l[2] ?? l[0]} for feature pages.`,
    social: (l) => `One layout per post, ${l[0]}; across a series, rotate ${list(l)}.`,
    card: (l) => `The front as ${l[0]}; the back quieter, as ${l[1] ?? l[0]}.`,
  },
  examples: {
    title: 'Examples to study',
    intro:
      'If you can open web links, study these first: they show this style in use. Match the look (colour, type, lines, texture, composition); never copy their content, words or pictures. Without web access, skip them.',
    page: 'A live web page in this style',
    picture: 'A picture in this style',
    preview: 'A design in this style',
    colon: ': ',
  },
  fonts: {
    title: 'Fonts',
    roles: {
      heading: 'Headings',
      body: 'Body text',
      accent: 'Quotes and highlights',
      'zh-heading': 'Chinese headings',
      'zh-body': 'Chinese body text',
      'ja-heading': 'Japanese headings',
      'ja-body': 'Japanese body text',
      'ko-heading': 'Korean headings',
      'ko-body': 'Korean body text',
    },
    gladoffice:
      "Load each font from the GladOffice font site: put its line in the page's <head>, then set its font-family in CSS.",
    google:
      "Load the fonts from Google Fonts: put this line in the page's <head>, then set each font-family in CSS.",
    googleMissing:
      'Not on Google Fonts, so load these from the GladOffice font site instead, each with its own line in the <head>:',
    download: 'Serve the font files with the page. For each font below:',
    steps: [
      '1. Download each of its zips and unzip them all into its folder next to the page; keep the licence file in it (every zip holds the same one).',
      "2. Put its lines in the page's <head>.",
      '3. Set its font-family in CSS.',
    ],
    zip: 'Zip',
    folder: 'Folder',
    fallback:
      'If a font fails to load, fall back to the nearest generic family (serif, sans-serif, monospace or cursive, as fits), never to another named font.',
    colon: ': ',
  },
  forUserKind: (name, kind) => `Design a ${KIND_EN[kind]} in the ${name} style.`,
  subject:
    'Write each picture prompt as this template with `{subject}` replaced by one plain sentence that names every element that must appear, for example: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." No text, logos or faces in pictures.',
}
