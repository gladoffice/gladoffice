// SPDX-License-Identifier: Apache-2.0
import { htmlPolicy } from '@gladoffice/platform/trusted-types';
import createDOMPurify, { type Config } from 'dompurify';
import { jpegSize } from '../imagesToPdf';
import { fromBase64 } from '@gladoffice/platform/base64';
const TAGS =
  'a abbr b bdi bdo blockquote br caption center code col colgroup dd del details div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img ins kbd li main mark ol p pre s samp section small span strong style sub summary sup table tbody td tfoot th thead tr u ul'.split(
    ' ',
  );
const PROPERTIES = new Set(
  'color background-color font font-family font-size font-style font-weight font-variant line-height letter-spacing word-spacing text-align text-decoration text-transform text-indent text-overflow white-space word-break overflow-wrap vertical-align display width height min-width min-height max-width max-height margin margin-top margin-right margin-bottom margin-left padding padding-top padding-right padding-bottom padding-left border border-width border-style border-color border-top border-right border-bottom border-left border-radius border-collapse border-spacing box-sizing opacity float clear list-style-type list-style-position flex flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items align-self align-content justify-content gap row-gap column-gap grid-template-columns grid-template-rows grid-column grid-row break-before break-after break-inside page-break-before page-break-after page-break-inside'.split(
    ' ',
  ),
);
/** CSS is not covered by DOMPurify. Retain only layout/typography without resource or dynamic values. */
export function safeStyle(source: string): string {
  const style = document.createElement('span').style;
  style.cssText = source;
  const out: string[] = [];
  for (let i = 0; i < style.length; i++) {
    const key = style.item(i),
      value = style.getPropertyValue(key);
    if (
      PROPERTIES.has(key) &&
      !/[\\@<>]/.test(value) &&
      !/(?:url|image-set|cross-fade|element|paint|var|env|attr|expression)\s*\(/i.test(value) &&
      value.length < 2000
    )
      out.push(`${key}:${value}`);
  }
  return out.join(';');
}
function safeStylesheet(source: string): string {
  // Constructable stylesheets don't execute imports; only style/media rules survive.
  if (typeof CSSStyleSheet === 'undefined' || !CSSStyleSheet.prototype.replaceSync) return '';
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(source);
    const rules = (items: CSSRuleList, depth = 0): string => {
      if (depth > 8) return '';
      return Array.from(items)
        .slice(0, 2000)
        .map((rule) => {
          if (rule.type === CSSRule.STYLE_RULE) {
            const s = rule as CSSStyleRule;
            return `${s.selectorText}{${safeStyle(s.style.cssText)}}`;
          }
          if (rule.type === CSSRule.MEDIA_RULE) {
            const m = rule as CSSMediaRule;
            return `@media ${m.conditionText}{${rules(m.cssRules, depth + 1)}}`;
          }
          return '';
        })
        .join('\n');
    };
    // CSSOM serialization unescapes \3c: a selector or media condition could close
    // the style element. A CSS escape keeps every '<' inside the stylesheet.
    return rules(sheet.cssRules).replace(/</g, '\\3c ');
  } catch {
    return '';
  }
}
function safeImage(source: string): boolean {
  const match = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(source);
  if (!match) return false;
  try {
    const bytes = fromBase64(match[2]!.replace(/[\r\n]/g, ''));
    let size: { width: number; height: number } | null = null;
    if (/^jpe?g$/i.test(match[1]!)) size = jpegSize(bytes);
    else if (
      bytes.length >= 24 &&
      bytes[0] === 137 &&
      bytes[1] === 80 &&
      bytes[2] === 78 &&
      bytes[3] === 71
    ) {
      const v = new DataView(bytes.buffer);
      size = { width: v.getUint32(16), height: v.getUint32(20) };
    }
    return !!size && size.width > 0 && size.height > 0 && size.width * size.height <= 16_000_000;
  } catch {
    return false;
  }
}
export function sanitizeHtml(html: string): string {
  if (html.length > 5 * 1024 * 1024) throw new Error('HTML input must be at most 5 MB');
  const purifier = createDOMPurify(window);
  purifier.addHook('uponSanitizeAttribute', (node, data) => {
    if (data.attrName === 'src' && (node.nodeName !== 'IMG' || !safeImage(data.attrValue)))
      data.keepAttr = false;
    if (data.attrName === 'style') data.attrValue = safeStyle(data.attrValue);
  });
  const fragment = purifier.sanitize(html, {
    // our one policy, not a new 'dompurify' policy for every instance
    TRUSTED_TYPES_POLICY: htmlPolicy() as Config['TRUSTED_TYPES_POLICY'],
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: [
      'style',
      'class',
      'id',
      'title',
      'alt',
      'width',
      'height',
      'src',
      'colspan',
      'rowspan',
      'start',
      'type',
      'align',
      'dir',
      'lang',
    ],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    FORCE_BODY: true,
    RETURN_DOM_FRAGMENT: true,
  });
  // DOMPurify answers null when the parsed document has no body; an HTML parse always
  // makes one, so this is only a type guard, with nothing left to show
  if (!fragment) return '';
  if (fragment.querySelectorAll('*').length > 20_000)
    throw new Error('HTML input has too many elements');
  for (const style of fragment.querySelectorAll('style'))
    style.textContent = safeStylesheet(style.textContent ?? '');
  const container = document.createElement('div');
  container.append(fragment);
  return container.innerHTML;
}
export function htmlDocument(clean: string): string {
  // Scripts cannot run even if sanitization is later weakened. Network resources,
  // navigations and forms have no place in an offline conversion document.
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data:; font-src data: blob:; connect-src 'none'; frame-src 'self' about:; base-uri 'none'; form-action 'none'"><style>html,body{margin:0;padding:0;background:white;color:#111;font:16px/1.5 Arial,sans-serif}*{box-sizing:border-box}body{overflow-wrap:anywhere}img,table{max-width:100%}img{height:auto}pre{white-space:pre-wrap}table{border-collapse:collapse}td,th{padding:4px;border:1px solid #aaa}</style></head><body>${clean}</body></html>`;
}
