// SPDX-License-Identifier: Apache-2.0
// The live preview's copy in preview/ (docs/spec/styles-site.md, The preview bar): the
// export's own scheme toggle hidden, and a listener that takes the scheme from the page's
// bar. The frame is sandboxed without allow-same-origin, so the page can only post to it.

/** sets the export's own `data-theme` from `{ type: 'gladoffice-scheme', scheme }` sent by the parent */
const PREVIEW_SCHEME = `(function(){var r=document.documentElement;addEventListener('message',function(e){var d=e.data;if(e.source!==parent||!d||d.type!=='gladoffice-scheme')return;if(d.scheme==='light'||d.scheme==='dark')r.setAttribute('data-theme',d.scheme)})})()`

const INJECT = `<style data-preview-bar>.gc-scheme{display:none!important}</style><script data-preview-bar>${PREVIEW_SCHEME}</script>`

/**
 * The exported website with the bar's listener first in its <head>; once only.
 * @param {string} html
 * @returns {string}
 */
export function withPreviewBar(html) {
  if (html.includes('<script data-preview-bar>')) return html
  const head = /<head\b[^>]*>/i.exec(html)
  if (!head) throw new Error('the preview has no <head>')
  const at = head.index + head[0].length
  return html.slice(0, at) + INJECT + html.slice(at)
}
