// SPDX-License-Identifier: Apache-2.0
// Paragraph settings may come from a crafted clipboard payload. The ones the writer puts into an
// attribute as they are stay out when a value could end that attribute or is no number
// (docs/spec/docs-document-runtime.md).
import type { ParaFormat } from '../types'

const WRITTEN_AS_IS = ['align', 'textDirection', 'tabStops', 'dropCap', 'frame'] as const
const NUMBER = /Twips$|^(?:pos|lines|hSpace)$/

function sound(value: unknown, key = ''): boolean {
  if (value == null) return true
  if (NUMBER.test(key) || typeof value === 'number') return Number.isFinite(value)
  if (typeof value === 'string') return !/[<>"&]/.test(value)
  return typeof value !== 'object' || Object.entries(value).every(([k, v]) => sound(v, k))
}

export function soundFormat(format: ParaFormat | undefined): ParaFormat | undefined {
  const bad = format && WRITTEN_AS_IS.filter((key) => !sound(format[key]))
  if (!bad?.length) return format
  const rest = { ...format }
  for (const key of bad) delete rest[key]
  return rest
}
