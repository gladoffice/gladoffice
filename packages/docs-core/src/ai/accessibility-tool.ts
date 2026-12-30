// SPDX-License-Identifier: Apache-2.0
// check_accessibility (docs/spec/document-accessibility.md, Part A): what the Review panel lists,
// for the assistant, with the op that settles each finding. Loaded with the other more-ops.
import type { Editor } from '@tiptap/core'
import { cutText } from '@gladoffice/platform/cut-text'
import { checkEditor, type AccessibilityFinding } from '../accessibility'
import { blockNumber } from './block-numbers'
import type { AiInfoAccess } from './info-tool'

const LISTED = 100

export async function accessibilityReport(
  editor: Editor,
  info: AiInfoAccess | undefined,
  pageColor: string | null | undefined,
): Promise<string> {
  const values = await info?.read()
  const found = checkEditor(editor, {
    title: values?.title,
    languages: values?.language,
    pageColor,
  }).filter((f) => values || (f.rule !== 'no_title' && f.rule !== 'no_language'))
  if (!found.length) return 'Nothing found.'
  const { doc } = editor.state
  const line = ({ rule, block, picture, text, message, fix }: AccessibilityFinding) => {
    const at = block === undefined ? undefined : blockNumber(doc, block)
    const place = at === undefined ? 'document' : `block ${at}`
    const op = fix && at !== undefined ? { ...fix, target: { blockIndexes: [at] } } : fix
    return [
      `- ${place}${picture === undefined ? '' : ` pictureIndex ${picture}`} [${rule}]`,
      ...(text ? [JSON.stringify(cutText(text, 80))] : []),
      message,
      ...(op ? [`fix: ${JSON.stringify(op)}`] : []),
    ].join(' ')
  }
  const more = found.length - LISTED
  return [
    `${found.length} finding(s):`,
    ...found.slice(0, LISTED).map(line),
    ...(more > 0 ? [`… ${more} more; settle these first, then check again`] : []),
  ].join('\n')
}
