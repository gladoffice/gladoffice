// SPDX-License-Identifier: Apache-2.0
import { SVG_ASSET_CATEGORIES, SVG_ASSET_STYLES } from '@gladoffice/platform/library-search-tools'
import { BATCH_OPTIONS } from '../batch'
import type { CommandDef } from '../registry'

export const svgCommand: CommandDef = {
  name: 'svg',
  summary:
    "Read, edit, create and export SVG drawings (.svg) with the GladOffice SVG Vector editor's operations: shapes, style, arrange, paths and booleans, keyframes, bones and IK. Saves the editor's own file, an SVG any browser plays; plain SVGs are imported. Export: a frame as PNG/WebP (local Chrome) or vector PDF; the animation as GIF, APNG, animated WebP, MP4, WebM or PNG frames (local Chrome), Lottie or dotLottie; an optimized plain SVG through SVGO. Assets: search the GladOffice SVG assets and insert one into a drawing or a .glad design.",
  usage:
    'svg read <file.svg> [--ids a,b] [--time ms] | svg apply <file.svg> --ops <file|-> [--dry-run] [--out <file.svg>] [--force] | svg create --out <file.svg> --width <px> --height <px> [--background #rrggbb] [--force] | svg export <file.svg> --format png|webp|pdf|lottie|dotlottie|optimized|gif|apng|animated-webp|mp4|webm|frames --out <file|folder> [--ids a,b | --artboards] [--svgo <json|file>] [--text embed|outline|names] [--time ms] [--width px | --height px | --scale n] [--fps n] [--background #rrggbb|none] [--max-bytes n] [--force] | svg assets <query> [--lang code] [--limit n] [--style <style>] [--category <category>] | svg insert-asset <file.svg|file.glad> --asset <id> [--id <image-id>] [--page n] [--width px] [--x px] [--y px] [--motion <id>] [--lang code] [--dry-run] [--out <path>] [--force]',
  options: [
    {
      name: 'asset',
      value: 'id',
      description: 'insert-asset: the asset, an id from `svg assets`',
    },
    {
      name: 'id',
      value: 'id',
      description: 'insert-asset into a .glad: the image element whose picture it becomes',
    },
    {
      name: 'page',
      value: 'n',
      description: 'insert-asset into a .glad: the 0-based page of a new picture (default 0)',
    },
    {
      name: 'x',
      value: 'px',
      description: "insert-asset into a .glad: a new picture's left edge (default centred)",
    },
    {
      name: 'y',
      value: 'px',
      description: "insert-asset into a .glad: a new picture's top edge (default centred)",
    },
    {
      name: 'motion',
      value: 'id',
      description:
        "insert-asset into a .glad: one of the asset's ready motions (`svg assets` lists them); it goes in as native parts that play it, not as a picture",
    },
    {
      name: 'lang',
      value: 'code',
      description:
        "assets, insert-asset: the reader's language (en, fr, zh, zh-TW, ja…) for names and tags (default en)",
    },
    {
      name: 'limit',
      value: 'n',
      description: 'assets: at most this many hits, 1 to 20 (default 8)',
    },
    {
      name: 'style',
      value: 'style',
      description: `assets: only this style (${SVG_ASSET_STYLES.join(', ')})`,
    },
    {
      name: 'category',
      value: 'category',
      description: `assets: only this category (${SVG_ASSET_CATEGORIES.join(', ')})`,
    },
    {
      name: 'ids',
      value: 'a,b',
      description:
        'read: only these layers (comma-separated ids), with their path data in full; export png|webp|pdf|optimized: only these layers, cropped to what they draw, or what one artboard shows',
    },
    {
      name: 'artboards',
      description:
        'export png|webp|pdf|optimized: every artboard as a file named after it, in the --out folder or .zip',
    },
    {
      name: 'time',
      value: 'ms',
      description: 'the time in ms (export: default 0)',
    },
    {
      name: 'format',
      value: 'png|webp|pdf|lottie|dotlottie|optimized|gif|apng|animated-webp|mp4|webm|frames',
      description:
        'export: a frame as PNG/WebP/PDF; the animation as Lottie/dotLottie, GIF, APNG (.apng or .png), animated WebP (.webp; APNG and WebP keep transparency), MP4, WebM or frames (PNGs in the --out folder, or a .zip); optimized: a smaller plain SVG through SVGO, without the editor model',
    },
    {
      name: 'svgo',
      value: 'json|file',
      description:
        'export --format optimized: the Export dialog\'s options as JSON, such as {"floatPrecision": 2, "multipass": true, "plugins": {"removeTitle": true}}',
    },
    {
      name: 'text',
      value: 'embed|outline|names',
      description:
        "export --format optimized: the text with its fonts embedded, as outlines, or font names only (default), the Export dialog's Text",
    },
    {
      name: 'scale',
      value: 'n',
      description:
        'export png|webp|gif|apng|animated-webp|mp4|webm|frames: size times n, 0 < n <= 4',
    },
    {
      name: 'fps',
      value: 'n',
      description:
        "export gif|apng|animated-webp|mp4|webm|frames: frames per second, 1-120 (default the drawing's)",
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply, insert-asset: validate without writing' },
    ...BATCH_OPTIONS,
    {
      name: 'out',
      value: 'path',
      description: 'the output path (create: required; apply, insert-asset: else in place)',
    },
    {
      name: 'width',
      value: 'px',
      description:
        "create: artboard width; export: output width; insert-asset into a .glad: a new picture's width (default 40 % of the page)",
    },
    {
      name: 'height',
      value: 'px',
      description: 'create: artboard height; export: output height',
    },
    {
      name: 'background',
      value: 'color',
      description: '#rrggbb (export: or none)',
    },
    {
      name: 'max-bytes',
      value: 'n',
      description: 'export png|webp: at most n bytes (webp: quality 80 down to 50, then lossless)',
    },
    { name: 'force', description: 'overwrite the output file' },
  ],
  run: (args, ctx) => import('./svg-run').then((m) => m.run(args, ctx)),
}
