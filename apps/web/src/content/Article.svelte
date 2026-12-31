<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import DateField from '@gladoffice/ui/svelte/DateField.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import {
    ArrowLeft,
    Bold,
    ChevronRight,
    Code,
    Ellipsis,
    ExternalLink,
    Eye,
    ImagePlus,
    Italic,
    Link,
    List,
    ListOrdered,
    Quote,
    SlidersHorizontal,
    Table,
    X,
    type IconNode,
  } from 'lucide'
  import type { Snippet } from 'svelte'
  import Steps from './Steps.svelte'

  /** An article as a page to write on; what else belongs to it stands at the side (docs/spec/site-content.md, 1, C) */
  let {
    title,
    cover,
    state: own,
    settings = false,
    step,
    children,
  }: {
    title: string
    cover?: string
    state: 'new' | 'draft' | 'live' | 'changed'
    /** the sheet of a phone */
    settings?: boolean
    /** how far the last publishing is */
    step?: 'saved' | 'building' | 'live'
    children: Snippet
  } = $props()

  const said = {
    new: 'Only on this device',
    draft: 'Draft',
    live: 'Published',
    changed: 'Changes not published',
  }
  const published = $derived(own === 'live' || own === 'changed')
  const tools: [string, IconNode][][] = [
    [
      ['Bold', Bold],
      ['Italic', Italic],
      ['Link', Link],
    ],
    [
      ['Bulleted list', List],
      ['Numbered list', ListOrdered],
      ['Quote', Quote],
    ],
    [
      ['Picture', ImagePlus],
      ['Table', Table],
      ['Code', Code],
    ],
  ]
</script>

{#snippet folded(name: string, content: Snippet)}
  <details class="part">
    <summary><Icon icon={ChevronRight} size={16} />{name}</summary>
    <div class="fields">{@render content()}</div>
  </details>
{/snippet}
{#snippet texts()}
  <label class="field"
    ><span class="label">Description</span><textarea rows="3"
      >Everything I wish somebody had told me before my first loaf.</textarea
    ><span class="note">Shown in search results and in lists.</span></label
  >
  <label class="field"><span class="label">Introduction</span><textarea rows="3"></textarea></label>
{/snippet}
{#snippet details()}
  <dl>
    <dt>File</dt>
    <dd>src/content/posts/sourdough-for-beginners.md</dd>
    <dt>Last change</dt>
    <dd><a href="#commit">4f2a91c</a>, 28 December 2026</dd>
  </dl>
  <a href="#github">Open on GitHub</a>
  <button type="button" class="link">Rename the file…</button>
  <button type="button" class="link">Edit as Markdown</button>
  <button type="button" class="link">Keyboard shortcuts</button>
{/snippet}

<div class="desk" class:settings>
  <header>
    <a class="button quiet back" href="#list" data-content-back
      ><Icon icon={ArrowLeft} size={18} /><span>Articles</span></a
    >
    <span class="state {own}" role="status" data-content-state>{said[own]}</span>
    <span class="space"></span>
    <button type="button" class="button quiet wide"><Icon icon={Eye} size={18} />Preview</button>
    {#if !published}<button type="button" class="button wide">Save draft</button>{/if}
    <button
      type="button"
      class="button primary"
      disabled={own === 'live' && !step}
      data-content-save>{published ? 'Update' : 'Publish'}</button
    >
    <button type="button" class="button quiet icon narrow" aria-label="Settings"
      ><Icon icon={SlidersHorizontal} size={18} /></button
    >
    <button type="button" class="button quiet icon" aria-label="More"
      ><Icon icon={Ellipsis} size={18} /></button
    >
    {#if step}<div class="progress"><Steps {step} address="adasbakery.example" /></div>{/if}
  </header>

  <div class="page">
    <div class="bar" role="group" aria-label="Formatting">
      <div class="tools">
        <Select
          label="Paragraph style"
          value={0}
          options={[
            { value: 0, label: 'Text' },
            { value: 2, label: 'Heading' },
            { value: 3, label: 'Subheading' },
          ]}
        />
        {#each tools as group, i (i)}
          <span class="group">
            {#each group as [name, icon] (name)}
              <button type="button" class="button quiet icon" aria-label={name} title={name}
                ><Icon {icon} size={18} /></button
              >
            {/each}
          </span>
        {/each}
      </div>
    </div>
    <article data-content-entry>
      <textarea class="title" rows="1" aria-label="Title" placeholder="Title" value={title}
      ></textarea>
      {#if cover}
        <figure>
          <img src={cover} alt="" />
          <div class="over">
            <button type="button" class="button">Change</button>
            <button type="button" class="button">Remove</button>
          </div>
        </figure>
        <input
          class="alt"
          aria-label="Describe the picture"
          placeholder="Describe the picture for people who cannot see it"
          value="A loaf on a wooden peel in front of an old stone oven"
        />
      {:else}
        <button type="button" class="nocover"
          ><Icon icon={ImagePlus} size={20} strokeWidth={1.75} />Add a cover picture</button
        >
      {/if}
      <div class="text">{@render children()}</div>
    </article>
  </div>

  <aside aria-label="Settings">
    <div class="grip">
      <h2>Settings</h2>
      <button type="button" class="button quiet icon" aria-label="Close"
        ><Icon icon={X} size={18} /></button
      >
    </div>
    <section class="part">
      <div class="fields">
        {#if published}
          <p class="address">
            <a href="https://adasbakery.example" target="_blank" rel="noopener noreferrer"
              >View on the website<Icon icon={ExternalLink} size={14} /></a
            >
          </p>
        {/if}
        <div class="field">
          <label class="label" for="date">Date</label>
          <DateField
            id="date"
            value="2026-12-28"
            lang="en"
            label="Date"
            labels={{ choose: 'Choose', previousMonth: 'Previous', nextMonth: 'Next' }}
          />
        </div>
        <label class="field"
          ><span class="label">Category</span><input
            type="text"
            value={own === 'new' ? '' : 'Bread'}
          /></label
        >
        <div class="field">
          <label class="label" for="tags">Tags</label>
          <div class="chips">
            {#each own === 'new' ? [] : ['Sourdough', 'Beginners'] as tag (tag)}
              <span
                >{tag}<button type="button" aria-label="Remove {tag}"
                  ><Icon icon={X} size={13} /></button
                ></span
              >
            {/each}
            <input id="tags" type="text" placeholder="Add" />
          </div>
        </div>
        <label class="field"
          ><span class="label">Author</span><input type="text" value="Ada Moreau" /></label
        >
      </div>
    </section>
    {@render folded('Short texts', texts)}
    {@render folded('Details', details)}
  </aside>
</div>

<style>
  .desk {
    display: grid;
    grid-template: auto 1fr / minmax(0, 1fr) 320px;
    height: 100%;
  }
  header {
    position: relative;
    z-index: 2;
    display: flex;
    grid-column: 1 / -1;
    align-items: center;
    gap: var(--space-3);
    padding: 10px var(--space-5);
    border-bottom: 1px solid var(--border);
  }
  .back {
    padding-inline: var(--space-3) var(--space-4);
  }
  .back :global(svg:dir(rtl)) {
    scale: -1 1;
  }
  .state {
    margin-inline-start: var(--space-3);
  }
  .space {
    flex: 1;
  }
  .desk header .narrow {
    display: none;
  }
  .progress {
    position: absolute;
    top: calc(100% + 8px);
    inset-inline-end: var(--space-5);
  }
  .page {
    min-width: 0;
    overflow: auto;
    scroll-padding-top: 60px;
  }
  .bar {
    position: sticky;
    z-index: 1;
    top: 0;
    padding: var(--space-3) var(--space-6);
    background: var(--surface);
  }
  .tools {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    max-width: 704px;
    margin: 0 auto;
  }
  .bar .tools > :global(button[role='combobox']) {
    flex: none;
    width: 124px;
    border-color: transparent;
  }
  .group {
    display: flex;
    gap: 2px;
  }
  .group + .group {
    padding-inline-start: var(--space-3);
    border-inline-start: 1px solid var(--border);
  }
  article {
    box-sizing: content-box;
    max-width: 680px;
    margin: 0 auto;
    padding: 40px var(--space-6) 120px;
  }
  .title {
    display: block;
    width: 100%;
    min-height: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    background: none;
    field-sizing: content;
    font-size: 42px;
    font-weight: 700;
    letter-spacing: -0.028em;
    line-height: 1.12;
    resize: none;
  }
  .title:focus {
    outline: none;
  }
  figure {
    position: relative;
    margin: 28px 0 0;
  }
  figure img {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-lg);
    object-fit: cover;
  }
  .over {
    position: absolute;
    top: var(--space-4);
    display: flex;
    gap: var(--space-3);
    inset-inline-end: var(--space-4);
  }
  .alt {
    width: 100%;
    margin-top: var(--space-3);
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    font-size: 13px;
  }
  .nocover {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    width: 100%;
    height: 96px;
    margin-top: 28px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text-secondary);
  }
  .nocover:hover {
    background: var(--hover);
  }
  .text {
    margin-top: 28px;
    font-size: 18px;
    line-height: 1.7;
  }
  .text :global {
    :is(p, ul, ol, blockquote) {
      margin: 0 0 1.1em;
    }
    h2 {
      margin: 1.7em 0 0.5em;
      font-size: 26px;
      letter-spacing: -0.02em;
      line-height: 1.25;
    }
    li {
      margin-bottom: 0.35em;
    }
    blockquote {
      padding-inline-start: 1.1em;
      border-inline-start: 3px solid var(--border-strong);
      color: var(--text-secondary);
    }
  }
  aside {
    overflow: auto;
    border-inline-start: 1px solid var(--border);
  }
  .grip {
    display: none;
  }
  .part {
    padding: 20px var(--space-6);
  }
  .part + .part {
    border-top: 1px solid var(--border);
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  summary {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: -8px 0 -8px -4px;
    padding: 8px 0;
    font-weight: 600;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary > :global(svg) {
    color: var(--text-secondary);
    transition: rotate 0.15s;
  }
  summary > :global(svg:dir(rtl)) {
    rotate: 180deg;
  }
  details[open] > summary > :global(svg) {
    rotate: 90deg;
  }
  details .fields {
    padding-top: var(--space-5);
  }
  .address {
    margin: 0;
  }
  aside a {
    color: var(--accent);
  }
  .address :global(svg) {
    margin-inline-start: 5px;
    vertical-align: -2px;
  }
  aside textarea {
    padding: 8px 10px;
    field-sizing: content;
    line-height: 1.5;
    resize: vertical;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    box-sizing: border-box;
    min-height: 36px;
    padding: 4px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  .chips span {
    display: inline-flex;
    align-items: center;
    min-height: 26px;
    padding-inline-start: 9px;
    border-radius: var(--radius-sm);
    background: var(--bg-hover-strong);
    font-size: 13px;
  }
  .chips button {
    display: grid;
    width: 24px;
    height: 26px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    place-items: center;
  }
  .chips input {
    flex: 1;
    min-width: 60px;
    min-height: 26px;
    border: 0;
    background: none;
  }
  dl {
    margin: 0;
    font-size: 13px;
  }
  dt {
    color: var(--text-secondary);
  }
  dd {
    margin: 0 0 var(--space-4);
    overflow-wrap: anywhere;
  }
  .link {
    align-self: flex-start;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    text-decoration: underline;
  }
  @media (max-width: 1000px) {
    .desk {
      grid-template-columns: minmax(0, 1fr);
    }
    .desk header .narrow {
      display: inline-flex;
    }
    aside {
      position: absolute;
      z-index: 3;
      display: none;
    }
    .settings::before {
      content: '';
      position: fixed;
      z-index: 3;
      inset: 0;
      background: var(--color-bg-overlay);
    }
    .settings aside {
      position: fixed;
      inset: auto 0 0;
      display: block;
      max-height: 78dvh;
      border: 0;
      border-radius: 14px 14px 0 0;
      background: var(--surface);
      box-shadow: var(--shadow-menu);
    }
    .grip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-4) var(--space-4) 0 var(--space-6);
    }
    .grip + .part {
      padding-top: var(--space-4);
    }
  }
  @media (max-width: 760px) {
    header {
      gap: var(--space-1);
      padding: var(--space-3);
    }
    .back span,
    .desk header .wide {
      display: none;
    }
    .desk header .back {
      width: 44px;
      padding: 0;
    }
    .desk header .state {
      margin: 0;
      line-height: 1.25;
      white-space: normal;
    }
    .bar {
      padding: var(--space-2) var(--space-3);
      overflow: auto;
      border-bottom: 1px solid var(--border);
    }
    .tools {
      gap: var(--space-1);
      width: max-content;
      margin: 0;
    }
    article {
      padding: 24px var(--space-5) 80px;
    }
    .title {
      font-size: 32px;
    }
    figure,
    .nocover,
    .text {
      margin-top: 20px;
    }
    .text {
      font-size: 17px;
    }
  }
</style>
