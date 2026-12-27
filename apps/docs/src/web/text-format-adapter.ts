// SPDX-License-Identifier: Apache-2.0
import type { JSONContent } from '@tiptap/core'
import { encodeText } from '@gladoffice/platform'
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import {
  decodeAnyText,
  encodeSource,
  importMarkdownFile,
  exportMarkdownFile,
  type MarkdownDiagnostic,
} from '../renderer/markdown-files'
import { INVALID_BYTES } from '../renderer/markdown-metadata'
import type { MarkdownSessionAdapter } from './markdown-session'
import { importHtml } from '../renderer/html-import'
import { writePage } from '../renderer/html-page'

const error = (code: string, path = 'doc'): MarkdownDiagnostic => ({
  code,
  path,
  severity: 'error',
})
/** Reuse the native source session and shared converter; source bytes stay separate from DOCX. */
export function createTextFormatAdapter(
  format: 'txt' | 'html',
  /** the file is only converted: an edited page saved in place would lose what it hides */
  conversion = false,
): MarkdownSessionAdapter {
  return {
    async importFile(bytes) {
      const decoded = await decodeAnyText(bytes, format === 'html')
      if (!decoded) return { ok: false, diagnostics: [error('invalid-text-encoding')] }
      const imported =
        format === 'html'
          ? await importHtml(decoded.text, { dropHidden: conversion })
          : await importMarkdownFile(encodeText('', 'utf-8', false))
      if (!imported.ok) return imported
      if (decoded.lossy)
        imported.diagnostics.push({ code: INVALID_BYTES, path: '', severity: 'warning' })
      imported.source.encoding = decoded.encoding
      imported.source.bom = decoded.bom
      imported.source.newline =
        (/\r\n|\r|\n/.exec(decoded.text)?.[0] as '\r\n' | '\r' | '\n') ?? '\n'
      if (format === 'txt') {
        imported.document.content = decoded.text.split(/\r\n|\r|\n/).map((text) => ({
          type: 'docParagraph',
          attrs: { bidiInferred: firstStrongDir(text) === 'rtl' },
          content: text ? [{ type: 'text', text }] : [],
        }))
      }
      return imported
    },
    async exportFile(document, source) {
      if (format === 'html') {
        const exported = await exportMarkdownFile(document, source)
        if (!exported.ok) return exported
        const { markdownToHtml } = await import('@gladoffice/markdown-docx')
        const page = await markdownToHtml(exported.markdown, '')
        const html = writePage(page, source, exported.diagnostics)
          .replace('charset="utf-8"', `charset="${source.encoding}"`)
          .replace(/\r\n|\r|\n/g, source.newline)
        return { ...exported, bytes: await encodeSource(html, source) }
      }
      if (document.attrs?.markdownId !== source.id)
        return { ok: false, diagnostics: [error('missing-metadata')] }
      const diagnostics: MarkdownDiagnostic[] = [...source.warnings]
      const text = (document.content ?? [])
        .map((node, index) => {
          if (node.type !== 'docParagraph')
            diagnostics.push(error('plain-text-structure', String(index)))
          if (
            Object.entries(node.attrs ?? {}).some(
              ([key, value]) =>
                !['markdown', 'docxIndex', 'aiChanged', 'bidiInferred'].includes(key) &&
                value !== null &&
                value !== undefined &&
                value !== false,
            )
          )
            diagnostics.push(error('plain-text-formatting', String(index)))
          const content = (node.content ?? [])
            .map((child: JSONContent) => {
              if (child.type === 'hardBreak') {
                if (child.attrs?.pageBreak || child.attrs?.colBreak)
                  diagnostics.push(error('plain-text-structure', String(index)))
                return source.newline
              }
              if (child.type !== 'text')
                diagnostics.push(error('plain-text-structure', String(index)))
              if (child.marks?.length)
                diagnostics.push(error('plain-text-formatting', String(index)))
              return child.text ?? ''
            })
            .join('')
          return content
        })
        .join(source.newline)
      if (diagnostics.some((item) => item.severity === 'error')) return { ok: false, diagnostics }
      return {
        ok: true,
        bytes: await encodeSource(text, source),
        markdown: text,
        diagnostics,
      }
    },
  }
}
