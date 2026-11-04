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
  guide: {
    process: 'How to work',
    processLines: [
      '1. Before any layout, note what this is, who uses it where, what they must grasp in three seconds, and the one signature move from this style that people will remember.',
      '2. Picture the version anyone would make, then make a different one: let the style shape the composition, not just recolour a stock layout.',
      '3. Use real, specific content (names, places, dates, prices). No lorem ipsum, Acme or Jane Doe, no invented testimonials, awards or statistics. Leave out a fact you were not given rather than invent it; no blanks or "to be confirmed" notes.',
      '4. Review once before you answer. Blurred, does the main element still read first? Would it fit another subject unchanged? Does every element have a job? Has the style been toned down? Fix it all in one pass, then stop.',
    ],
    craft: 'Craft',
    craftLines: [
      '- Type: only the faces above; each level at least 1.3 times the next; headlines in three lines at most; body line height 1.4 to 1.6 (1.6 to 1.8 for Chinese, Japanese, Korean), 45 to 75 characters a line; emphasis by weight or size, never one recoloured word.',
      '- Space: one scale (4, 8, 16, 24, 32, 48, 64, 96 px); tight within groups, generous between them, more above a heading than below; a few shared alignment edges.',
      '- Colour: the palette roles above. Body text at least 4.5:1 against what is really behind it, large text 3:1; text on a picture only over a quiet area or a scrim.',
      '- Copy: short and concrete, a headline only this subject could carry, buttons that say what they do. No filler (elevate, seamless, unleash, next-gen), no "Not X. Y." slogans.',
      "- Pictures: in the style's own medium and one visual language; few, large, each with a job; single objects as cut-outs; nothing important cropped. No text, logos, real brands or real people in them, nothing assembled from basic shapes. If you cannot make pictures, write a prompt from the pattern above for each and leave a labelled frame.",
      '- Drop the usual AI tells unless the style calls for them: an all-caps label over every heading, decorative "01 —" or "02 / 06", "A · B · C" strips, arrows tacked onto buttons, three identical icon cards in a row, cards in cards, purple-to-blue gradients, glows, emoji icons.',
      '- Variety: change the composition between pages and sections, never one layout twice in a row; no default centred hero, card grid or half-and-half split.',
      "- If you can attach pictures, add two or three of this style's example pictures as a reference for medium, colour and texture, not for their subjects.",
    ],
    kind: {
      site: {
        title: 'For a website',
        lines: [
          '- A working responsive page in HTML and CSS: 320 px wide to large screens with no sideways scrolling, one column on phones; body 16 to 18 px, nothing under 14 px; section headings at least 32 px on desktop.',
          '- The first screen says what this is and offers one main action. Not the reflex hero, three features, testimonials, call to action: each section has its own composition and reason.',
          '- Whatever goes to an address is an <a href> link, even styled as a button; links to other sites open in a new tab (rel="noopener noreferrer"). Every link and button has visible hover and focus states that neither move it nor hide its text, a pointer cursor and a 44 px target.',
          '- With light and dark palette sets, follow prefers-color-scheme and check contrast in both.',
          '- Motion: short (150 to 500 ms, transform and opacity), entrances once, nothing moving endlessly; honour prefers-reduced-motion; content visible without JavaScript.',
          '- Rules, dots, blocks, frames in CSS, not SVG or images; icons from one set, one stroke weight; semantic HTML, alt text, labels above inputs.',
          '- Check it at 320, 390, 768 and 1280 px.',
        ],
      },
      deck: {
        title: 'For a slide deck',
        lines: [
          '- Slides at 16:9 (1920 × 1080). Outline first: for each slide its role, title, one-sentence point and main visual. One idea per slide.',
          '- Titles state the point ("Bookings up 28 % since May", not "Bookings"), in one or two lines.',
          '- At 1920 px wide: titles 56 to 96 px, body at least 28 px, nothing under 20 px, about 40 words per slide at most. Split a crowded slide rather than shrink its text.',
          '- One grid and margin system on every slide; titles and recurring elements stay in the same place.',
          '- At least four layout families in eight slides, never the same layout twice in a row, a quiet slide after a dense one.',
          '- Three or more numbers become a chart with direct labels and the key value highlighted; steps become a flow; one big number can be a whole slide.',
          '- Every slide has speaker notes: two to four sentences of what to say.',
          '- End on a real close: an action, a contact or a date.',
        ],
      },
      poster: {
        title: 'For a poster or flyer',
        lines: [
          '- Hand over a fixed-size artboard (for example A3 portrait or 1080 × 1350 px), not a scrolling page.',
          '- One dominant element, the picture or the headline, and three clear levels: headline, key facts, fine print. It reads in half a second at 300 px wide and from a few metres away.',
          '- A headline of a few words; date, place and how to take part grouped together where the eye ends.',
          '- A visual idea rather than decoration: picture and words form one composition.',
          '- Everything important at least 5 % inside the edges; for print add 3 mm bleed and keep fine print at 8 pt or more.',
          '- No text over busy parts of a picture; contrast that survives printing and daylight.',
        ],
      },
      social: {
        title: 'For a social media post',
        lines: [
          '- Use the platform size: 1080 × 1080, 1080 × 1350, or 1080 × 1920 for a story (keep key text out of the top 220 and bottom 300 px).',
          '- It stops a thumb in half a second: one subject, one message, a headline of three to eight words at 80 px or more, nothing under 24 px.',
          '- A carousel opens with a hook, gives one idea per slide and ends with the next step; one visual system, a different composition on each slide.',
          '- High contrast and few words; no fine print, and no links or QR codes nobody can use in a feed.',
        ],
      },
      doc: {
        title: 'For a document',
        lines: [
          '- A4 or Letter pages with 18 to 25 mm margins; body 10 to 12 pt at about 1.45 line height, lines of 60 to 75 characters; heading levels clearly stepped, so they could form a table of contents.',
          '- The style leads on the cover, headings, rules and accents; body pages stay calm and readable and still print well in greyscale.',
          '- Open with a short lead that states the point; pull one quotation or key figure out large as the focal point of a page.',
          '- Tables with header rows, aligned numbers with units and no vertical rules; figures with captions.',
          '- Headings stay with their text, no single line stranded at the top or bottom of a page; page numbers and a running header.',
          '- In HTML, add print CSS (@page size and margins).',
        ],
      },
      card: {
        title: 'For a card',
        lines: [
          '- A fixed small format (an invitation at 5 × 7 in, a greeting card, a business card at 85 × 55 mm), a front and, if needed, a quieter back.',
          '- One main message; the essentials (names, date, time, place, how to reply) grouped and clearly legible, nothing under 7 pt on a business card or 9 pt elsewhere.',
          '- One signature picture or ornament from the style; centred compositions suit invitations and greetings.',
          '- Keep text 4 mm inside the trim and add 3 mm bleed for print.',
        ],
      },
    },
  },
  subject:
    'Write each picture prompt as this template with `{subject}` replaced by one plain sentence that names every element that must appear, for example: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." No text, logos or faces in pictures.',
}
