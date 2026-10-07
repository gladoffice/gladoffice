// SPDX-License-Identifier: Apache-2.0
import {
  parse,
  serialize,
  defaultTreeAdapter,
  html as htmlSpec,
  type DefaultTreeAdapterMap,
} from 'parse5'
import inspectorUrl from '../renderer/preview/inspector.js?url&no-inline'

type Node = DefaultTreeAdapterMap['node']
type Element = DefaultTreeAdapterMap['element']

/** Preview-only policy: source bytes are never rewritten by this function. */
export const PREVIEW_CSP =
  "default-src 'none'; script-src 'none'; connect-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
const REMOVE = new Set([
  'script',
  'base',
  'link',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
  'discard',
])
const isElement = (node: Node): node is Element => 'tagName' in node

/** Pure parsing avoids the resource fetches an inert DOMParser document can initiate. */
export function safePreviewHtml(html: string, inspectorVersion?: number): string {
  const trusted =
    typeof inspectorVersion === 'number' &&
    Number.isSafeInteger(inspectorVersion) &&
    inspectorVersion >= 0
  const nonce = trusted
    ? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('')
    : ''
  const policy = trusted
    ? PREVIEW_CSP.replace("script-src 'none'", "script-src 'nonce-" + nonce + "'")
    : PREVIEW_CSP
  const doc = parse(html, { scriptingEnabled: false })
  const walk = (parent: Node) => {
    if (!('childNodes' in parent)) return
    parent.childNodes = parent.childNodes.filter((node) => {
      if (!isElement(node)) return true
      if (REMOVE.has(node.tagName.toLowerCase())) return false
      if (node.tagName === 'meta' && node.attrs.some((a) => a.name === 'http-equiv')) return false
      node.attrs = node.attrs.filter((attr) => {
        const name = attr.name.toLowerCase()
        if (
          name.startsWith('on') ||
          ['ping', 'formaction', 'action', 'target', 'srcdoc', 'autofocus', 'nonce'].includes(name)
        )
          return false
        // CSP does not consistently restrict document navigation. Make preview links inert.
        if ((name === 'href' || name === 'xlink:href') && !attr.value.startsWith('#')) return false
        return true
      })
      walk(node)
      if ('content' in node) walk(node.content as Node)
      return true
    })
  }
  walk(doc)
  const htmlNode = doc.childNodes.find(
    (node): node is Element => isElement(node) && node.tagName === 'html',
  )!
  const head = htmlNode.childNodes.find(
    (node): node is Element => isElement(node) && node.tagName === 'head',
  )!
  const meta = defaultTreeAdapter.createElement('meta', htmlSpec.NS.HTML, [
    { name: 'http-equiv', value: 'Content-Security-Policy' },
    { name: 'content', value: policy },
  ])
  meta.parentNode = head
  head.childNodes.unshift(meta)
  if (trusted) {
    let body = htmlNode.childNodes.find(
      (node): node is Element => isElement(node) && node.tagName === 'body',
    )
    if (!body) {
      body = defaultTreeAdapter.createElement('body', htmlSpec.NS.HTML, [])
      defaultTreeAdapter.appendChild(htmlNode, body)
    }
    const script = defaultTreeAdapter.createElement('script', htmlSpec.NS.HTML, [
      { name: 'src', value: new URL(inspectorUrl, location.href).href },
      { name: 'nonce', value: nonce },
      { name: 'data-gladoffice-version', value: String(inspectorVersion) },
      { name: 'data-gx-inspector', value: '' },
    ])
    defaultTreeAdapter.appendChild(body, script)
  }
  return serialize(doc, { scriptingEnabled: false })
}
