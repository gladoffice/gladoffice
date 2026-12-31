// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts (docs/spec/stylepick.md 8.1). Other languages: Sol, reviewed. */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_EN: Record<PageKind, string> = {
  deck: 'presentation',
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
  detail: 'Lines, shapes and images',
  composition: 'Composition',
  pictures: 'Images',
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
  shapes: 'Shapes and image frames',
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
        ? 'images in this shape'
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
      'If you can open web links, study these first: they show this style in use. Match the look (colour, type, lines, texture, composition); never copy their content, words or images. Without web access, skip them.',
    page: 'A live web page in this style',
    picture: 'An image in this style',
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
  designmd: {
    title: '{name} — design system',
    intro:
      'This is the design system of this project. Every screen, page and document in it follows this file: use only these tokens and rules, and never invent new colours, fonts, sizes or effects.',
    colours: 'Colour tokens',
    lightScheme: 'Light scheme',
    darkScheme: 'Dark scheme',
    oneScheme: 'This style has one scheme only: keep these colours in dark mode too.',
    tokens: {
      bg: 'page background',
      surface: 'panels, cards and inputs',
      text: 'body text and headings',
      'text-muted': 'secondary text',
      primary: 'main colour: primary buttons, key shapes, links where they pass',
      secondary: 'second colour, in smaller areas',
      accent: 'third colour, the smallest touches',
      border: 'rules and borders',
      'on-primary': 'text and icons on the main colour',
    },
    css: 'Always use them as CSS custom properties, never as raw values in components:',
    pass: 'Text pairs that pass AA (4.5:1); use text only in these pairs:',
    pair: '{fg} on {bg}: {ratio}:1',
    typography: 'Typography',
    families: 'Use these families for every text:',
    scale: 'Type scale: ratio {ratio} on a 16 px body. Use only these sizes:',
    scaleHead: '| Level | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Heading 1',
      h2: 'Heading 2',
      h3: 'Heading 3',
      h4: 'Heading 4',
      body: 'Body',
      small: 'Small',
      caption: 'Caption',
    },
    weights: 'Weights: headings {heading}, body text {body}, emphasis {bold}.',
    accentWeight: 'Quotes and highlights: weight {accent}.',
    leading:
      'Line heights: headings {heading}, body text {body}, Chinese, Japanese and Korean body text {cjk}.',
    space: 'Space, shape and depth',
    spacing:
      'Spacing scale; the base step is {base} px. Every margin, gap and padding is one of these steps:',
    corners: 'Corners: small {sm}, medium {md}, large {lg}, full {full}.',
    pillCorners:
      'Buttons, inputs and chips are fully round; cards and dialogs use the large corner.',
    border: 'Border: {border}.',
    noBorder: 'Border: none; separate areas with the surface colour and space.',
    shadows: 'Shadows: {one} for raised parts, {two} for dialogs and menus.',
    noShadow: 'Shadows: none; depth comes from colour and borders only.',
    rules: 'Rules: {name} ({detail}).',
    surface: 'Surfaces: flat fills.',
    glass:
      'Surfaces: translucent panels over a blurred background (`backdrop-filter: blur(16px)`), with the border as a highlight.',
    texture: 'Texture: {texture}, over the page background only, never under small text.',
    components: 'Components',
    componentsIntro: 'Build every control from the tokens above. Every control has these states:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Active (pressed): {active}.',
      focus: 'Focus-visible: {focus}; never remove it.',
      disabled: 'Disabled: {disabled}; no hover.',
      selected: 'Selected: {selected}.',
    },
    parts: {
      primary: 'Primary button',
      secondary: 'Secondary button',
      ghost: 'Ghost button',
      input: 'Inputs and selects',
      card: 'Cards',
      nav: 'Navigation bar',
      chip: 'Tags and chips',
      link: 'Links',
      table: 'Tables',
      dialog: 'Dialogs',
      icons: 'Icons',
    },
    layout: 'Layout and responsive',
    patterns: 'Use these page patterns, and vary them from page to page:',
    grid: 'Grid: 12 columns with a {gutter} px gutter; content at most {max} px wide, centred.',
    breakpoints: 'Breakpoints:',
    steps: {
      small:
        'Below 640 px: one column; every heading steps down one level; side margins {margin} px.',
      medium: '640 to 1023 px: up to 6 columns; the navigation collapses into a menu button.',
      large: '1024 to 1279 px: 12 columns and the full navigation bar.',
      wide: '1280 px and wider: the content stays at {max} px; only the space around it grows.',
    },
    pictures: 'Images',
    photos: 'Photo treatment: {photos}.',
    frames: 'Frames: {name} ({detail}).',
    pattern: 'Image prompt for an image model; replace {subject} with what the image shows:',
    materials: 'Other materials',
    slides:
      'Slides: 1920 × 1080 px; titles {title} px (Heading 1 × 2); body text at least 24 px; one idea per slide; vary the page patterns above.',
    documents:
      'Documents: body text {body} pt; headings {h4}, {h3}, {h2} and {h1} pt; the same colours and families.',
    posters:
      'Posters: set the display size first ({display} px at 1080 px wide); everything else clearly smaller.',
    never: 'Never',
    tokensOnly: 'Never use a colour, font, size, corner or shadow that is not a token above.',
    failing: 'Never set {fg} text on {bg}: {ratio}:1 fails AA.',
  },
  forUserKind: (name, kind) => `Design a ${KIND_EN[kind]} in the ${name} style.`,
  video: {
    intro: 'Make a video in the {name} style.',
    motion: 'Motion',
    rules: 'Video',
    personalities: {
      calm: 'Calm: unhurried and soft; nothing bounces. Easing: ease-out.',
      smooth:
        'Smooth: elements glide about 12 px into place and settle without overshoot. Easing: cubic-bezier(0.22, 1, 0.36, 1), a strong ease-out.',
      spring:
        'Springy: elements grow from 96 % with a slight overshoot, then settle. Easing: a spring.',
      'stop-motion':
        'Stop motion: every move in 4 visible steps, as if shot frame by frame; each element lands with a random tilt of up to 1°.',
      showcase:
        'Showcase: one signature move carries the energy; everything else stays quiet. Easing: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Titles and numbers',
      text: 'Text and buttons',
      picture: 'Images',
      other: 'Icons, charts and shapes',
    },
    entrance: '{part} arrive: {effect}, {ms} ms ({frames} frames)',
    stagger:
      'Stagger {ms} ms ({frames} frames), outward from what caused the move; each element starts when the one before is a third done.',
    exit: 'Exits {min}–{max} ms, 40–50 % shorter than the arrival and accelerating, or leaving with the camera; never a fade after a hold.',
    emphasis: 'Emphasis: {effect}, once, on the key number or call to action.',
    noEmphasis: 'Emphasis by size and colour, not by motion.',
    transition:
      "Signature transition, from the style's own medium (paper folds or tears, ink bleeds, a photo opens through an object in it): {effect}, {ms} ms ({frames} frames), at the cut that matters most.",
    effects: {
      fade: 'fade in',
      'fly-up': 'rise into place from below',
      'fly-left': 'slide in from the left',
      zoom: 'grow from slightly smaller',
      wipe: 'wipe on',
      typewriter: 'type on letter by letter',
      pulse: 'one pulse',
      grow: 'grow a little and settle',
      teeter: 'a small rock from side to side',
      spin: 'one full turn',
    },
    transitions: {
      fade: 'the ground colour floods out from an object on screen and clears onto the next shot',
      dissolve: 'a match cut on a shape or colour both shots share',
      push: 'the next shot shoves the old one out in the direction things already move',
      wipe: 'a wipe by a shape of the world (a page edge, a stroke, an object crossing the frame)',
      zoom: 'the camera pushes through an object (a window, a letter, a dot) into the next shot',
      cover: 'the next shot slides in over the old one behind an object crossing the frame',
      uncover: 'the old shot slides away like a page or a card, revealing the next',
      split: 'the frame splits open along a line in the picture',
      morph: 'shared elements travel to their new places',
      circle: 'an iris opening from an object on screen (a sun, a dot, a lens)',
    },
    frame:
      'Frame: 16:9 (1920 × 1080) or 9:16 (1080 × 1920), 30 fps. Keep text and faces in the safe area, 5 % in from every edge; in 9:16 also clear the top 15 % and the bottom 20 %, where apps put their buttons.',
    shots:
      'Shots of {min}–{max} s; each says what the subject does (a verb: "appears" is not one). Vary the layouts above from shot to shot.',
    subject:
      'Film a subject, not a page: {subject} acts in every shot (travels, turns, tips, lands) and carries the eye across the cuts; something turns in at least half the shots.',
    subjects: {
      photo: 'a cut-out of one real thing from the photos (a boat, a cup, a bicycle)',
      painting: 'one painted object (a boat, a fruit, a bird)',
      drawing: 'one line-drawn object that draws itself on',
      print: 'one printed motif, cut like a block or a stamp (a bird, a key, a sun)',
      craft: 'one paper or craft object (a cut-paper bird, a folded boat, a stitched heart)',
      digital: 'one flat vector object or pictogram',
      'art-movement': "one object drawn in the movement's own forms",
      'east-asian': 'one brushed object (a fish, a branch, the moon)',
      'world-folk': 'one folk motif (a bird, a flower, a figure)',
      design:
        'one geometric object that behaves like a thing (a disc and a handle: a pan lifted, tipped and set down)',
      animation: 'one character or prop drawn in the style',
      genre: 'one emblem object of the genre',
      literature: "one object from the story's world (a book, a lamp, a letter)",
      profession: 'one tool or product of the trade',
      'world-contemporary': "one object from that culture's streets and screens",
    },
    craft: {
      photo:
        'Let the lens do the moving: a slow push in, a slide past something near and out of focus, a shift of focus from near to far. A photo that only grows looks like a slide: part the subject from its background and move the two at different speeds. Sound: the place itself (wind, street, room), hands on things, at most one shutter click.',
      print:
        'Build the picture as a press does: one flat ink at a time, a hair out of register, then pressed home; sheets lift, turn and stack under a camera square to the paper. Soft shadows and glows turn ink into light: leave them out, and let a colour arrive whole. Sound: a roller, the thump of the press, paper sliding and tearing.',
      'east-asian':
        'Let the empty part of the picture act: the camera travels along it as a hand unrolls a scroll, and mist, water or bare ground joins two places. Ornament from edge to edge leaves the eye nowhere to go: keep one thing moving in the open part and let it settle before the cut. Sound: one plucked string or wooden knock with silence around it, water, paper.',
      painting:
        'Let paint make the change: a stroke lays in a form, a wash spreads, one colour creeps under its neighbour; the camera drifts close to the surface, be it weave, ridge or gloss. Texture that crawls over a moving shape looks like a filter: fix the grain to the ground and the strokes to their object. Sound: bristles, water, a cloth on the surface.',
      drawing:
        "Let the marks arrive as the hand makes them, line, dot, rub or blot, the main form before its details, the camera close to where they land. A drawing that traces everywhere at once looks machine-made: let one place lead. A living thing's line may tremble from drawing to drawing; the sheet stays still. Sound: the tool on its ground.",
      craft:
        'Move pieces as fingers would: slide, fold, hinge, set down, with a short rest where the hand lets go; the camera stays low and near. A piece that glides without weight looks pasted on: keep one fixed lamp, before or behind it, that answers each move, and let paper crease, thread pull tight, clay dent. Sound: the material touched, folded, tapped.',
      digital:
        'Move by the rule that builds the picture: pixels jump whole cells, characters change in place, outlines bend by their points, solids turn under one fixed light. Pixels or characters that turn or scale smoothly break their grid: redraw them at each step and pan by whole cells; elsewhere the camera may glide. Sound: short clean tones, key clicks, a low hum.',
      'art-movement':
        "Set the movement's own idea in motion: planes shift past each other, dots gather into a form, a modelled figure turns in one raking light. A known canvas under a slow zoom is a museum slide: build a new scene from its kind of shapes and let them act one after another. Sound: the tool on its ground, and one instrument or noise of the period.",
      'world-folk':
        "Let the pattern be made before our eyes: it grows in the order it is woven, stitched, carved or painted, and the camera follows a border, then pulls out to the whole. A motif bent out of shape or mixed with another region's loses its meaning: move it whole and keep its symmetry. Sound: the loom, needle, chisel or brush at work, a courtyard behind.",
      design:
        "Move by construction: parts slide along the layout's own axes, lock, divide, turn about a real pivot; the camera runs straight along an edge or up a wall. When every part moves, the order is lost: move one, let the others answer it, and end the shot on a frame that would stand as a poster. Sound: dry clicks, a latch, wood, glass or steel.",
      animation:
        'Move from pose to pose: a small wind-up, a quick change, then a rest where only eyes, hair or cloth still move, while the background slides at its own pace. A figure eased evenly all over seems to float: let the weight lead and the loose parts trail. With no figure, marks jump and change from frame to frame. Sound: steps, cloth, one exact hit per contact.',
      genre:
        'Let light set the mood before any object does: it sweeps, glints, flickers or fails, and the subject answers it; the camera finds things from behind an edge or along a trail. Every prop of the genre at once is a costume shop: give each shot one clue and leave the rest out of frame. Sound: the room or the weather, then one noise not yet explained.',
      literature:
        'Tell it through what people leave behind: a door ajar, steam over a cup, a lamp going out; the camera goes from a small detail to what it means, and a cut answers a question or delays it. A picture that repeats the words beside it adds nothing: show the moment before or after them. Sound: a page, a pen, steps in the next room, then silence.',
      profession:
        'Show the work in its true order: a tool takes hold, does one exact thing, and the result stays in view; the camera goes from the bench to the point of contact and back. Handshakes and floating icons fit any trade: film the one gesture only this trade makes, in the light of its own workplace. Sound: that tool on its material, the room at work.',
      'world-contemporary':
        'Move as the place does: a sign lights up part by part, a painted panel rolls past, a shutter lifts, a label is slapped on; the camera walks by at eye level and stops at one thing. A heap of national symbols is a souvenir stall: pick one everyday object and let its colours and wear tell the place. Sound: traffic, voices, a radio indoors.',
    },
  },
  check: {
    strongest:
      "Spend the style's strongest moves on the one thing to see first; running text and small details stay plain and readable.",
    share: 'about {pct} %',
    ratio: 'Type scale: each size {ratio} times the one below.',
    tiers: { display: 'Display', heading: 'Headings', label: 'Labels', body: 'Body text' },
    cases: {
      upper: 'all capitals',
      lower: 'lower case',
      title: 'title case',
      sentence: 'sentence case',
      'small-caps': 'small capitals',
    },
    tier: '{tier}: {case}, letter spacing {tracking} em, line height {leading}',
    title: 'Before you finish, check',
    colours: 'Only these colours:',
    shares: 'Only these colours, each in about its share of the area:',
    fonts: 'Only these fonts and weights: {fonts}.',
    pairs: 'Body text only in these colour pairs (4.5:1):',
    large:
      'Text of at least 24 px, or 18.7 px bold, may also use these pairs of at least 3:1 (smaller headings may not):',
    pair: '{fg} on {bg} ({ratio}:1)',
    buttons:
      'Button labels on {bg}: no colour reaches 4.5:1; the best is {fg} at {ratio}:1, so set them large and bold.',
    avoid: 'None of this',
    preview:
      'If you can preview or render your result, look at it and fix anything that breaks this list.',
  },
  never: {
    items: {
      colour: 'Colour sets',
      fonts: 'Font pairings',
      layout: 'Layouts',
      motion: 'Motion',
      texture: 'Textures',
      ornaments: 'Ornaments',
      charts: 'Chart styles',
    },
    hues: 'A main or accent colour in these hues: {hues}',
    hue: {
      red: 'red',
      orange: 'orange',
      yellow: 'yellow',
      green: 'green',
      cyan: 'cyan',
      blue: 'blue',
      purple: 'purple',
      pink: 'pink',
    },
    flags: {
      gradient: 'Gradient fills',
      shadow: 'Shadows of any kind',
      'soft-shadow': 'Soft, blurred shadows (hard offset shadows are fine)',
      glow: 'Glows',
    },
    rounded: 'Rounded corners on cards and pictures',
    radius: 'Card and picture corners rounded more than {pct} % of the shorter side',
  },
  subject:
    'Write each image prompt as this template with `{subject}` replaced by one plain sentence that names every element that must appear, for example: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." No text, logos or faces in images.',
}
