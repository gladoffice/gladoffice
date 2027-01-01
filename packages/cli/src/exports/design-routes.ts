// SPDX-License-Identifier: Apache-2.0
// The design area's headless export routes (exports/types.ts; docs/spec/conversions.md,
// Headless exports): a .glad design or a .pptx deck through the Export dialog's own exports
// in the local browser, and a deck as Slides' project file. Data only, loaded at startup.
import type { ExportArea } from './types'

export const PICTURE_ONLY_SLIDES =
  'Each slide becomes one rasterized PDF page. Slide text cannot be selected, copied or searched in the result.'
export const SLIDES_PDF_NOTE = `When the renderer cannot embed any slide text: ${PICTURE_ONLY_SLIDES} detail.text_in_picture lists families that could not be embedded.`
export const SINGLE_PNG_NOTE =
  'For a single 1080×1080 design, `convert poster.glad --to png --scale 1 --out poster.png` writes exactly one 1080×1080 PNG at that path. The default scale, 2, doubles both dimensions.'

/** what both a design and a deck export to: pages, SVG, website, video, animated pictures, Word */
const DRAWN = [
  'pdf',
  'png',
  'jpg',
  'svg',
  'html',
  'mp4',
  'webm',
  'gif',
  'apng',
  'webp',
  'hyperframes',
  'zip',
  'docx',
]
/** a deck as a website or a video to edit further, a .glad (conversions.md, 14) */
const TURNED = ['site', 'video']
export const DESIGN_EXPORTS: ExportArea = {
  name: 'design',
  routes: {
    // srt, vtt: a video's captions as a subtitle file (Captions › Export subtitles; video.md, 10)
    glad: [
      ...DRAWN,
      'pptx',
      'handouts',
      'astro',
      'hugo',
      'remotion',
      'srt',
      'vtt',
      ...TURNED,
      'deck',
    ],
    // a deck: the design exports of the deck its import opens, and Slides' project file
    pptx: [...DRAWN, 'handouts', 'remotion', 'glad', ...TURNED],
    pptm: ['glad', 'remotion', ...TURNED],
    ppsx: ['glad', 'remotion', ...TURNED],
    potx: ['glad', 'remotion', ...TURNED],
  },
  notes: [
    "glad,pptx → pdf, png, jpg (the app's export, local Chrome; png/jpg: a file per page)",
    'glad,pptx → svg (one page: the file; several: <stem>-svg.zip), docx (Design → Word)',
    'glad,pptx → mp4, webm (video), gif, apng, webp (animated pictures): --fps, --resolution. Rendering takes about 15 s per second of 1080p30 film (the machine and the content change it); progress: `frame n/N` on stderr, with --json `{"event":"progress"}` lines before the result, over MCP notifications/progress when the call sends a progressToken',
    "glad → srt, vtt (a video's captions, as Export subtitles writes them; no browser)",
    'glad → pptx (decks and designs); glad,pptx → html (the website: a folder zip for a site or app, else one file)',
    'glad,pptx → hyperframes: a HyperFrames video composition, not a website; glad → zip is its alias, pptx (pptm, potx) → zip the slide pictures (PNG) in one zip',
    "glad,pptx → handouts: a deck's handouts, a Word table of slide pictures and speaker notes (<name>-handouts.docx)",
    'glad → astro, hugo: a website or app as an Astro or Hugo project (<name>-astro.zip, <name>-hugo.zip)',
    'glad,pptx → remotion: a video or deck as a Remotion project (<name>-remotion.zip; React code to install and render with Remotion); detail.lossy names the motion it leaves out',
    "pptx,pptm,ppsx,potx → glad (Slides' project file, no browser)",
    'glad,pptx,pptm,ppsx,potx, docx, md → site, video: a deck or an outline as a one-page website or a video to edit further (<name>-site.glad, <name>-video.glad; no AI, no browser); speaker notes only with --notes; then --to html or mp4 of that file',
    'glad → deck: a video as a presentation to edit further (<name>-deck.glad; no AI, no browser): each scene is a slide on its own clock; setSlideTimeline adds pause points',
  ],
  load: () => import('./design'),
}
