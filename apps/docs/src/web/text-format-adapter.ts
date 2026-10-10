// SPDX-License-Identifier: Apache-2.0
import type { JSONContent } from '@tiptap/core'
import { decodeText, encodeText } from '@gladoffice/platform'
import { htmlToMarkdown, markdownToHtml } from '@gladoffice/markdown-docx'
import {
  importMarkdownFile,
  exportMarkdownFile,
  type MarkdownDiagnostic,
} from '../renderer/markdown-files'
import type { MarkdownSessionAdapter } from './markdown-session'

const warning = (code: string, path = 'doc'): MarkdownDiagnostic => ({
  code,
  path,
  severity: 'warning',
})
const error = (code: string, path = 'doc'): MarkdownDiagnostic => ({
  code,
  path,
  severity: 'error',
})
/** Reuse the native source session and shared converter; source bytes stay separate from DOCX. */
export function createTextFormatAdapter(format: 'txt' | 'html'): MarkdownSessionAdapter {
  return {
    async importFile(bytes) {
      const decoded = decodeText(bytes)
      if (!decoded) return { ok: false, diagnostics: [error('invalid-text-encoding')] }
      const diagnostics: MarkdownDiagnostic[] = []
      let markdown = ''
      if (format === 'html') {
        // Detached HTML parsing never mounts authored nodes or fetches resources.
        const template = document.createElement('template')
        template.innerHTML = decoded.text
        const html = template.content
        if (
          [...html.querySelectorAll('[colspan],[rowspan]')].some(
            (node) =>
              Number(node.getAttribute('colspan') ?? 1) > 1 ||
              Number(node.getAttribute('rowspan') ?? 1) > 1,
          )
        )
          return { ok: false, diagnostics: [error('html-merged-table')] }
        diagnostics.push(warning('html-semantic-normalization'))
        if (html.querySelector('style,link[rel="stylesheet"],[style],[class]'))
          diagnostics.push(warning('html-styling-normalized'))
        if (
          html.querySelector('script,iframe,object,embed,form,input,button,video,audio,canvas,svg')
        )
          diagnostics.push(warning('html-active-content-removed'))
        if (html.querySelector('img')) diagnostics.push(warning('html-image-reference'))
        for (const element of html.querySelectorAll(
          'script,style,link,iframe,object,embed,form,input,button,video,audio,canvas,svg',
        ))
          element.remove()
        markdown = await htmlToMarkdown(template.innerHTML)
      }
      const imported = await importMarkdownFile(encodeText(markdown, 'utf-8', false))
      if (!imported.ok) return imported
      imported.source.encoding = decoded.encoding
      imported.source.bom = decoded.bom
      imported.source.newline =
        (/\r\n|\r|\n/.exec(decoded.text)?.[0] as '\r\n' | '\r' | '\n') ?? '\n'
      imported.source.warnings.push(...diagnostics)
      imported.diagnostics.push(...diagnostics)
      if (format === 'txt') {
        imported.document.content = decoded.text.split(/\r\n|\r|\n/).map((text) => ({
          type: 'docParagraph',
          content: text ? [{ type: 'text', text }] : [],
        }))
      }
      return imported
    },
    async exportFile(document, source) {
      if (format === 'html') {
        const exported = await exportMarkdownFile(document, source)
        if (!exported.ok) return exported
        const html = (await markdownToHtml(exported.markdown, ''))
          .replace('charset="utf-8"', `charset="${source.encoding}"`)
          .replace(/\r\n|\r|\n/g, source.newline)
        return { ...exported, bytes: encodeText(html, source.encoding, source.bom) }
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
        bytes: encodeText(text, source.encoding, source.bom),
        markdown: text,
        diagnostics,
      }
    },
  }
}
