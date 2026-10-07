// SPDX-License-Identifier: Apache-2.0
/** Source inventory, not a substitute for the web bundler's graph gate. */
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const findings = []
async function visit(directory) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    if (
      [
        'node_modules',
        'target',
        'dist',
        'out',
        'vendor',
        '.git',
        '.tools',
        'generated',
        'profiles',
        'results',
        'tests',
      ].includes(item.name)
    )
      continue
    const file = path.join(directory, item.name)
    if (item.isDirectory()) {
      await visit(file)
      continue
    }
    if (!/\.(?:[cm]?[jt]sx?|rs)$/.test(item.name)) continue
    const source = await readFile(file, 'utf8')
    const matches = [
      ...source.matchAll(
        /(?:from\s*|import\s*\(|require\s*\()\s*['"](node:[^'"]+|electron(?:\/[^'"]+)?|harfbuzzjs[^'"]*|@embedpdf\/pdfium[^'"]*)['"]/g,
      ),
    ]
    for (const match of matches)
      findings.push({
        file: path.relative(root, file),
        dependency: match[1],
        line: source.slice(0, match.index).split('\n').length,
      })
  }
}
await visit(path.join(root, 'apps'))
await visit(path.join(root, 'packages'))
const decisions = [
  {
    capability: 'XLSX parsing/conversion/recalculation',
    source: 'apps/sheets/native/xlsx-engine',
    disposition:
      'Ported shared Rust parser, Calamine and IronCalc to wasm-bindgen; memory I/O; dedicated Worker; no WASI',
  },
  {
    capability: 'ZIP archive save',
    source: 'apps/sheets/native/xlsx-engine/src/archive.rs',
    disposition:
      'Byte-only worker adapter; clean byte-identical export; raw compressed copy for untouched entries; bounded decompression',
  },
  {
    capability: 'Slides complex-script shaping',
    source: 'apps/slides/src/main/shaped-metrics.ts',
    disposition:
      'Browser Canvas/FontFace replacement; no separate HarfBuzz module; renderer owner verifies visual fidelity',
  },
  {
    capability: 'System font discovery',
    source: 'packages/font-metrics/src',
    disposition:
      'Excluded Node filesystem scanning; embedded fonts and lazy browser-loaded fonts; CJK subset assets unavailable',
  },
  {
    capability: 'Desktop whole-filesystem text index',
    source: 'apps/shell/src/main/file-index/store.ts',
    disposition:
      'Excluded node:sqlite index; web platform browser-local recent files and per-editor search only; no whole-device crawler',
  },
  {
    capability: 'PDF render codecs',
    source: 'pdfjs-dist/wasm',
    disposition:
      'Keep lazy OpenJPEG, JBIG2, QCMS in PDF.js Worker; QuickJS excluded because document scripting is disabled',
  },
  {
    capability: 'PDF existing-content rewrite / PDF-to-Word',
    source: 'apps/pdf/src/main/text-edit.ts,packages/pdf2docx',
    disposition:
      'Excluded PDFium and HarfBuzz subsetter path; PDF.js/pdf-lib handles rendering, forms, annotations and supported page edits; content rewrite and secure redaction explicitly unsupported',
  },
  {
    capability: 'Native OCR',
    source: 'packages/pdf2docx/ocr-helper',
    disposition:
      'Dropped Swift Vision and Windows OCR helpers; no optional OCR bundle because language models would add substantial cost without measured need',
  },
  {
    capability: 'Native office CLI, update, menus, processes',
    source: 'packages/cli,apps/*/src/main',
    disposition:
      'Excluded from browser graph; browser tabs/in-app UI/platform operations replace applicable desktop capabilities',
  },
  {
    capability: 'Desktop AI tool subprocess',
    source: 'packages/ai-search/src/gsk.ts',
    disposition: 'Excluded; direct user-initiated BYOK browser adapters replace provider access',
  },
]
const result = {
  purpose:
    'Inventory includes intentionally retained desktop source; these findings are not necessarily in the web graph.',
  findings,
  decisions,
}
const destination = path.join(root, 'packages/xlsx-wasm/results')
await mkdir(destination, { recursive: true })
await writeFile(path.join(destination, 'native-audit.json'), JSON.stringify(result, null, 2) + '\n')
console.log(
  JSON.stringify(
    {
      nativeImportCount: findings.length,
      files: new Set(findings.map((v) => v.file)).size,
      decisions,
    },
    null,
    2,
  ),
)
