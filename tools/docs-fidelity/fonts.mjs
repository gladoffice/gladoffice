// SPDX-License-Identifier: Apache-2.0
/**
 * The reference's fonts (tools/docs-fidelity/README.md, Fonts). This box has no Carlito or
 * Caladea, so LibreOffice would set Calibri, Aptos and Cambria text in a serif or sans of
 * its own choosing while the editor draws them in the bundled Carlito GO and Caladea, and
 * about half of the page-count differences would be the reference's. The harness therefore
 * gives soffice (and only soffice, through FONTCONFIG_FILE) a fontconfig file of its own:
 * the system configuration, plus the font files the editor serves (the TrueType side of the
 * WOFF2 files the browser draws, linked into a folder of the run), plus an alias for each
 * Office name the editor draws with one of them. Nothing is installed.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
/** the font files the editor serves (office.css); the TrueType files sit beside the WOFF2 ones */
export const EDITOR_FONTS = join(ROOT, 'packages/ui/src/fonts')

const APTOS = [
  '',
  ' Display',
  ' Narrow',
  ' Light',
  ' SemiBold',
  ' ExtraBold',
  ' Black',
  ' Mono',
  ' Serif',
]

/**
 * Each bundled face with the Office names the editor draws in it. The faces are the family
 * names inside the files: Carlito GO is Carlito with the Vietnamese diacritics fixed.
 * `packages/fonts/src/metric-compatible.ts` is the editor's own list of the metric-compatible
 * pairs (a test keeps this one in step); `packages/docs-core/src/line-metrics/css-font-family.ts`
 * sends every Calibri-like and Aptos-like name to Carlito GO and Cambria to Caladea. Aptos is
 * drawn there at 106.5 % of Carlito, which fontconfig cannot do for LibreOffice, so a small
 * width difference stays on Aptos files.
 */
export const OFFICE_ALIASES = [
  ['Carlito GO', ['Calibri', 'Calibri Light', 'Carlito', ...APTOS.map((s) => `Aptos${s}`)]],
  ['Caladea', ['Cambria']],
  ['Liberation Sans', ['Arial', 'Helvetica']],
  ['Liberation Serif', ['Times New Roman', 'Times']],
  ['Liberation Mono', ['Courier New', 'Courier']],
]

const xmlEscape = (value) =>
  value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** The fontconfig file: the system one, the editor's TrueType fonts in `fontsDir`, the aliases. */
export function fontconfigXml({ fontsDir, cacheDir }) {
  const alias = ([face, names]) =>
    names
      .map(
        (name) => `  <match target="pattern">
    <test qual="any" name="family"><string>${xmlEscape(name)}</string></test>
    <edit name="family" mode="prepend" binding="same"><string>${xmlEscape(face)}</string></edit>
  </match>`,
      )
      .join('\n')
  return `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<!-- written by tools/docs-fidelity/fonts.mjs: the reference's fonts, for soffice only -->
<fontconfig>
  <cachedir>${xmlEscape(cacheDir)}</cachedir>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <dir>${xmlEscape(fontsDir)}</dir>
${OFFICE_ALIASES.map(alias).join('\n')}
</fontconfig>
`
}

/**
 * Writes `<dir>/fonts.conf`, a folder of links to the editor's TrueType files and a cache folder
 * beside it; resolves with the file's path. The WOFF2 files stay out: soffice cannot embed them.
 */
export function writeFontconfig(dir, { source = EDITOR_FONTS } = {}) {
  const fontsDir = join(dir, 'fonts')
  const cacheDir = join(dir, 'cache')
  mkdirSync(fontsDir, { recursive: true })
  mkdirSync(cacheDir, { recursive: true })
  for (const name of readdirSync(source).filter((n) => n.toLowerCase().endsWith('.ttf')))
    if (!existsSync(join(fontsDir, name))) symlinkSync(join(source, name), join(fontsDir, name))
  const file = join(dir, 'fonts.conf')
  writeFileSync(file, fontconfigXml({ fontsDir, cacheDir }))
  return file
}

/** The environment of a child that should see the harness's fonts. */
export const fontEnv = (file) => ({ ...process.env, FONTCONFIG_FILE: file })

/**
 * Asks fontconfig, with the harness's file, which face each Office name gets; resolves with
 * the names that do not get the face they should (an empty list when all is well).
 */
export function checkFontconfig(file) {
  const wrong = []
  for (const [face, names] of OFFICE_ALIASES)
    for (const name of names) {
      const r = spawnSync('fc-match', ['-f', '%{family[0]}', name], {
        encoding: 'utf8',
        env: fontEnv(file),
      })
      const got = r.status === 0 ? r.stdout.trim() : `fc-match failed: ${r.stderr.trim()}`
      if (got !== face) wrong.push({ name, want: face, got })
    }
  return wrong
}

/**
 * The font names a PDF embeds, from `pdffonts` output, without the subset tag
 * (`ABCDEF+CarlitoGO` becomes `CarlitoGO`), each once, in order.
 */
export function pdfFontNames(output) {
  const names = []
  for (const line of output.split('\n').slice(2)) {
    const name = /^(?:[A-Z]{6}\+)?(\S+)/.exec(line)?.[1]
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}
