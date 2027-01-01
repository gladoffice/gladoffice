<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# SVG drawings and animations (`svg`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `svg` (SVG drawings and animations, .svg; no `check`).

## Commands

- `gladoffice svg create --out <file.svg> --width <px> --height <px> [--background #rrggbb]` / `gladoffice svg read <file> [--ids a,b] [--time ms]` / `gladoffice svg apply <file> --ops <file> [--dry-run] [--out <file.svg>]` / `gladoffice svg export <file> --format png|webp|pdf|lottie|dotlottie|optimized|gif|apng|animated-webp|mp4|webm|frames --out <file|folder> [--ids a,b | --artboards] [--svgo <json|file>] [--max-bytes n] [--fps n]` / `gladoffice svg assets <query>` / `gladoffice svg insert-asset <file.svg|file.glad> --asset <id> [--id <image-id> | --page n --width px --x px --y px --motion <id>]`: SVG drawings and animations of the SVG Vector editor: `read` lists the artboard, layers (ids, geometry, style, transform), bones, IK and keyframe tracks; `apply` runs every op of the SVG Vector editor (`guide svg <group>`: shapes, style, arrange, path incl. `traceImage` (an embedded picture traced into shapes; with `keepText` its text stays text in the matching font), animate, bones, document) as one batch (strict by default; `--mode best-effort`) and saves an SVG any browser shows and plays; a plain SVG from another tool is imported first; `export` writes a frame (local Chrome; `--max-bytes` lowers the WebP quality to fit), a vector PDF (no browser), the animation as GIF, MP4, WebM or PNG frames (local Chrome), or Lottie/dotLottie, or an Optimized SVG (`--format optimized`, or `convert --to svg`: a smaller plain SVG through SVGO without the editor model, `--svgo` the options as JSON or a JSON file); in png, webp, pdf and optimized `--ids` writes only those layers, cropped to what they draw (one artboard: what it shows), and `--artboards` every artboard as a file named after it, in a folder or a `.zip`; `convert` (and MCP `convert`) takes the same routes; `assets` searches the GladOffice SVG assets and `insert-asset` puts one into a drawing or a .glad design (`--id`: the image element whose picture it becomes; else a new picture on `--page`, `--width` wide, centred unless `--x`/`--y` place its top left; `--motion`: one of the hit's `motions`, as native parts that play it. A walk or run plays in place and answers with `detail.travel`, the px/s its feet cover: move the group by that much each second, with a `keyframes` step on it (`x` from 0 to travel × seconds, linear), or its feet slide)

## Behaviour to know

- Plain SVG layer IDs from `svg_read` can be used in `svg_apply` across repeat reads.
