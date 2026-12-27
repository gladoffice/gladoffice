// SPDX-License-Identifier: Apache-2.0
/**
 * Jupyter notebooks (nbformat 4; nbformat 3 upgraded on reading; docs/spec/viewers.md,
 * Notebook): cells with their sources, execution counts and outputs. DOM-free.
 */

import { decodeText } from '@gladoffice/platform/text'

export type MimeBundle = Record<string, string>

export type Output =
  | { type: 'stream'; name: string; text: string }
  | { type: 'error'; ename: string; evalue: string; traceback: string[] }
  | { type: 'data'; data: MimeBundle; executionCount: number | null }

export interface Cell {
  type: 'markdown' | 'code' | 'raw'
  source: string
  executionCount: number | null
  outputs: Output[]
  /** pictures a Markdown cell names as `attachment:<name>` */
  attachments: Record<string, MimeBundle>
}

export interface Notebook {
  /** the kernel's language, lower case */
  language: string
  cells: Cell[]
}

type Json = Record<string, unknown>

const text = (value: unknown): string =>
  Array.isArray(value) ? value.map(String).join('') : typeof value === 'string' ? value : ''

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function bundle(value: unknown): MimeBundle {
  const out: MimeBundle = {}
  if (isObject(value))
    for (const [mime, content] of Object.entries(value))
      out[mime] =
        typeof content === 'string' || (Array.isArray(content) && mime !== 'application/json')
          ? text(content)
          : JSON.stringify(content)
  return out
}

/** nbformat 3's short output keys */
const V3_KEYS: Record<string, string> = {
  text: 'text/plain',
  html: 'text/html',
  png: 'image/png',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  latex: 'text/latex',
  markdown: 'text/markdown',
  javascript: 'application/javascript',
  json: 'application/json',
}

function output(raw: Json, v3: boolean): Output | null {
  const kind = String(raw.output_type ?? '')
  if (kind === 'stream')
    return {
      type: 'stream',
      name: String(raw.name ?? raw.stream ?? 'stdout'),
      text: text(raw.text),
    }
  if (kind === 'error' || kind === 'pyerr')
    return {
      type: 'error',
      ename: String(raw.ename ?? ''),
      evalue: String(raw.evalue ?? ''),
      traceback: Array.isArray(raw.traceback) ? raw.traceback.map(String) : [],
    }
  if (kind === 'execute_result' || kind === 'display_data' || kind === 'pyout') {
    let data: MimeBundle
    if (v3) {
      data = {}
      for (const [key, mime] of Object.entries(V3_KEYS)) if (key in raw) data[mime] = text(raw[key])
    } else data = bundle(raw.data)
    const count = raw.execution_count ?? raw.prompt_number
    return { type: 'data', data, executionCount: typeof count === 'number' ? count : null }
  }
  return null
}

function cell(raw: Json, v3: boolean): Cell | null {
  const kind = String(raw.cell_type ?? '')
  const outputs = (Array.isArray(raw.outputs) ? raw.outputs : [])
    .filter(isObject)
    .map((o) => output(o, v3))
    .filter((o): o is Output => o !== null)
  const attachments: Record<string, MimeBundle> = {}
  if (isObject(raw.attachments))
    for (const [name, value] of Object.entries(raw.attachments)) attachments[name] = bundle(value)
  if (kind === 'code') {
    const count = raw.execution_count ?? raw.prompt_number
    return {
      type: 'code',
      source: text(v3 ? raw.input : raw.source),
      executionCount: typeof count === 'number' ? count : null,
      outputs,
      attachments,
    }
  }
  if (kind === 'heading') {
    const level = Math.min(6, Math.max(1, Number(raw.level) || 1))
    return {
      type: 'markdown',
      source: `${'#'.repeat(level)} ${text(raw.source)}`,
      executionCount: null,
      outputs: [],
      attachments,
    }
  }
  if (kind === 'markdown' || kind === 'raw')
    return { type: kind, source: text(raw.source), executionCount: null, outputs: [], attachments }
  return null
}

/** a notebook file's text as a notebook; throws on anything else */
export function parseNotebook(source: string | Uint8Array): Notebook {
  const raw: unknown = JSON.parse(
    typeof source === 'string'
      ? source
      : (decodeText(source)?.text ?? new TextDecoder().decode(source)),
  )
  if (!isObject(raw)) throw new Error('Not a notebook')
  const v3 = raw.nbformat === 3 || Array.isArray(raw.worksheets)
  const list = v3
    ? (Array.isArray(raw.worksheets) ? raw.worksheets : []).flatMap((w: unknown) =>
        isObject(w) && Array.isArray(w.cells) ? w.cells : [],
      )
    : raw.cells
  if (!Array.isArray(list)) throw new Error('Not a notebook')
  const metadata = isObject(raw.metadata) ? raw.metadata : {}
  const kernel = isObject(metadata.kernelspec) ? metadata.kernelspec : {}
  const info = isObject(metadata.language_info) ? metadata.language_info : {}
  const firstV3Language = list.find(
    (c: unknown) => isObject(c) && typeof c.language === 'string',
  ) as Json | undefined
  const language = String(
    kernel.language ?? info.name ?? metadata.language ?? firstV3Language?.language ?? 'python',
  ).toLowerCase()
  return {
    language,
    cells: list
      .filter(isObject)
      .map((c) => cell(c, v3))
      .filter((c): c is Cell => c !== null),
  }
}
