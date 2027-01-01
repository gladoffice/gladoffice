// SPDX-License-Identifier: Apache-2.0
// A text box among words stands inside its paragraph's element, but its text starts from the
// page's format, not from the paragraph's (docs/spec/docs-page-pieces.md, Words beside an
// anchored text box; styles-para-frames.css cuts what the paragraph hands down).

const PAGE = '.doc-page'

/** the rules with each one that formats the page itself also written for the boxes among words */
export const withBoxesInText = (rules: string[]): string[] =>
  rules.flatMap((rule) => {
    const open = rule.indexOf('{')
    const ofPage = rule
      .slice(0, open)
      .split(',')
      .map((selector) => selector.trim())
      .filter((selector) => /(?:^|\s)\.doc-page(?::where\(.*\))?$/.test(selector))
    const boxes = ofPage.map((selector) => selector.replace(PAGE, `${PAGE} .doc-box-in-text`))
    return boxes.length ? [rule, `${boxes.join(', ')} ${rule.slice(open)}`] : [rule]
  })
