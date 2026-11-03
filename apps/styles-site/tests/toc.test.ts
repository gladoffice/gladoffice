// SPDX-License-Identifier: Apache-2.0
// A style page's contents (docs/spec/styles-site.md, Style page, Contents).
import { describe, expect, it } from 'vitest'
import { tocFromHtml } from '../src/lib/toc'

describe('style page contents', () => {
  it('the contents list the h2 to h4 headings with an id, in page order', () => {
    const html = `
      <h1 id="style-name">Gouache</h1>
      <section><h2 id="in-gladoffice"><svg class="glad-mark" aria-hidden="true"><circle></circle></svg>In GladOffice</h2>
      <header><h3 id="templates">Templates in this style</h3></header>
      <h4 class="template-group-head" id="tg-poster">Poster <span class="template-group-count">12</span></h4>
      <h3 id="start-blank" class="blank-heading">Start blank in this style</h3></section>
      <h2 id="prompt">Prompt for an AI</h2>
      <h5 id="small">Too deep</h5>
      <h2 id="similar">More styles like this</h2>`
    expect(tocFromHtml(html)).toEqual([
      { id: 'in-gladoffice', label: 'In GladOffice', level: 2 },
      { id: 'templates', label: 'Templates in this style', level: 3 },
      { id: 'tg-poster', label: 'Poster', level: 4, count: '12' },
      { id: 'start-blank', label: 'Start blank in this style', level: 3 },
      { id: 'prompt', label: 'Prompt for an AI', level: 2 },
      { id: 'similar', label: 'More styles like this', level: 2 },
    ])
  })

  it('the contents leave out headings without an id, for screen readers only or marked skip', () => {
    const html = `<h2>No id</h2><h2 class="sr" id="hidden">Hidden</h2>
      <h3 data-toc="skip" id="card">A card</h3><h2 id='kept' class="x">Kept</h2>`
    expect(tocFromHtml(html)).toEqual([{ id: 'kept', label: 'Kept', level: 2 }])
  })

  it('a contents label is the heading text, entities decoded, comments and spaces folded', () => {
    expect(
      tocFromHtml('<h2 id="a">Art &amp; craft <!--[-->&#8220;one&#x201D;\n  two</h2>'),
    ).toEqual([{ id: 'a', label: 'Art & craft “one” two', level: 2 }])
  })
})
