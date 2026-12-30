// SPDX-License-Identifier: Apache-2.0
// XML as data: an element is an object with its attributes as `@name`, its text as
// `#text` and its child elements by name (repeated names as arrays); an element with only
// text is its string. Comments and processing instructions are not kept.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { isObject } from './csv'
import { ConvertError } from './error'

export function xmlToValue(text: string): Record<string, unknown> {
  const document = new DOMParser().parseFromString(trustedHtml(text), 'application/xml')
  const error = document.getElementsByTagName('parsererror')[0]
  if (error) {
    // Chromium wraps the message ("error on line 2 at column 5: …") in a div of its own
    const message = (error.querySelector('div') ?? error).textContent?.trim()
    throw new ConvertError('parse', { reason: message || 'The XML does not parse' })
  }
  const root = document.documentElement
  return { [root.tagName]: elementValue(root) }
}

function elementValue(element: Element): unknown {
  let text = ''
  for (const node of element.childNodes)
    if (node.nodeType === 3 || node.nodeType === 4) text += node.nodeValue ?? ''
  text = text.trim()
  if (!element.attributes.length && !element.children.length) return text
  const value: Record<string, unknown> = Object.create(null)
  for (const attribute of element.attributes) value[`@${attribute.name}`] = attribute.value
  for (const child of element.children) {
    const name = child.tagName
    const item = elementValue(child)
    const existing = value[name]
    if (existing === undefined) value[name] = item
    else if (Array.isArray(existing)) existing.push(item)
    else value[name] = [existing, item]
  }
  if (text) value['#text'] = text
  return value
}

/**
 * A value as XML: an object with one key is the root element, anything else is wrapped in
 * `<root>`; array items repeat their element (`item` inside an array at the top).
 */
export function valueToXml(value: unknown): string {
  const keys = isObject(value) ? Object.keys(value) : []
  const single =
    isObject(value) &&
    keys.length === 1 &&
    !keys[0]!.startsWith('@') &&
    keys[0] !== '#text' &&
    !Array.isArray(value[keys[0]!])
  const body = single
    ? element(keys[0]!, (value as Record<string, unknown>)[keys[0]!], '')
    : element('root', Array.isArray(value) ? { item: value } : value, '')
  return `<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`
}

// letters, digits, '_', '-', '.' and namespace prefixes; never starting with a digit,
// '-' or '.', nor with "xml" in any case
const NAME = /^(?!xml)[\p{L}_][\p{L}\p{N}_.-]*(?::[\p{L}_][\p{L}\p{N}_.-]*)?$/iu

function element(name: string, value: unknown, indent: string): string {
  if (!NAME.test(name)) throw new ConvertError('xmlName', { name })
  if (Array.isArray(value))
    return value
      .map((item) =>
        Array.isArray(item)
          ? `${indent}<${name}>\n${element('item', item, `${indent}  `)}\n${indent}</${name}>`
          : element(name, item, indent),
      )
      .join('\n')
  if (value === null || value === undefined) return `${indent}<${name}/>`
  if (!isObject(value)) return `${indent}<${name}>${escape(scalar(value))}</${name}>`
  let attributes = ''
  const children: string[] = []
  let text = ''
  for (const [key, item] of Object.entries(value)) {
    if (key.startsWith('@')) {
      const attribute = key.slice(1)
      if (!NAME.test(attribute)) throw new ConvertError('xmlName', { name: attribute })
      attributes += ` ${attribute}="${escape(scalar(item), true)}"`
    } else if (key === '#text') text = escape(scalar(item))
    else children.push(element(key, item, `${indent}  `))
  }
  if (!children.length)
    return text
      ? `${indent}<${name}${attributes}>${text}</${name}>`
      : `${indent}<${name}${attributes}/>`
  const inner = text ? [`${indent}  ${text}`, ...children] : children
  return `${indent}<${name}${attributes}>\n${inner.join('\n')}\n${indent}</${name}>`
}

function scalar(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString()
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function escape(text: string, attribute = false): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r/g, '&#13;')
  return attribute
    ? escaped.replace(/"/g, '&quot;').replace(/\t/g, '&#9;').replace(/\n/g, '&#10;')
    : escaped
}
