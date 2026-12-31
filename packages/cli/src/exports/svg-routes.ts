// SPDX-License-Identifier: Apache-2.0
// The svg area's headless export routes (exports/types.ts): data only, loaded at startup.
// The SVG Vector editor's own exporters (docs/spec/svg-editor.md, Samples, (f)).
import type { ExportArea } from './types'

export const SVG_EXPORTS: ExportArea = {
  name: 'svg',
  routes: {
    svg: [
      ...[
        'pdf',
        'png',
        'webp',
        'jpg',
        'tif',
        'bmp',
        'gif',
        'apng',
        'mp4',
        'webm',
        'zip',
        'json',
        'lottie',
      ],
      'svg',
    ],
  },
  notes: [
    'svg → pdf (vector, no browser; a picture where vectors would look different; --page-size), png/webp/jpg/tif/bmp (a frame; --quality for jpg; webp --animated: the animation), gif/apng/mp4/webm/zip (the animation; zip = PNG frames) (local Chrome), json (Lottie), lottie (dotLottie), svg (Optimized SVG through SVGO, --svgo <json>): `svg export` with its options (--time, --width, --height, --scale, --fps, --background, --max-bytes; --resolution sets the height)',
  ],
  load: () => import('./svg'),
}
