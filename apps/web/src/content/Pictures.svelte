<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Ellipsis, Search, Upload, X } from 'lucide'

  /** A library's pictures, and a large look at one of them (docs/spec/site-content.md, 1, D) */
  let {
    label,
    files,
    chosen,
  }: {
    label: string
    files: { name: string; src: string }[]
    chosen?: { name: string; src: string; about: string; used: string[] }
  } = $props()
</script>

<div class="media" class:chosen>
  <div class="grid">
    <header>
      <h1 tabindex="-1">{label}</h1>
      <button type="button" class="button primary" data-content-upload
        ><Icon icon={Upload} size={17} />Upload</button
      >
    </header>
    <div class="tools">
      <label class="search">
        <Icon icon={Search} size={17} />
        <input type="search" placeholder="Search" aria-label="Search" />
      </label>
      <p class="note">You can also drop pictures anywhere here.</p>
    </div>
    <ul data-content-media>
      {#each files as { name, src } (name)}
        <li>
          <button type="button" aria-pressed={chosen?.name === name}>
            <img {src} alt="" />
            <span class="name">{name}</span>
          </button>
        </li>
      {/each}
    </ul>
  </div>
  {#if chosen}
    <aside aria-label={chosen.name}>
      <div class="top">
        <h2>{chosen.name}</h2>
        <button type="button" class="button quiet icon" aria-label="Actions for {chosen.name}"
          ><Icon icon={Ellipsis} size={18} /></button
        >
        <button type="button" class="button quiet icon" aria-label="Close"
          ><Icon icon={X} size={18} /></button
        >
      </div>
      <img src={chosen.src} alt="" />
      <p class="note">{chosen.about}</p>
      <div class="used">
        <h3>Used in</h3>
        {#each chosen.used as each (each)}<a href="#one">{each}</a>{/each}
      </div>
    </aside>
  {/if}
</div>

<style>
  .media {
    display: flex;
    height: 100%;
  }
  .grid {
    flex: 1;
    box-sizing: border-box;
    min-width: 0;
    padding: 40px max(48px, (100% - 1084px) / 2);
    overflow: auto;
  }
  header,
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .tools {
    margin: var(--space-6) 0;
  }
  .search {
    max-width: 360px;
  }
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
    gap: 20px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li button {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    width: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    text-align: start;
  }
  li img {
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: var(--radius-lg);
    background: var(--surface-subtle);
    object-fit: cover;
  }
  li button:hover .name {
    color: var(--text);
  }
  li [aria-pressed='true'] img {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
  .name {
    max-width: 100%;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  aside {
    flex: none;
    box-sizing: border-box;
    width: 340px;
    padding: 40px var(--space-6) var(--space-6);
    overflow: auto;
    border-inline-start: 1px solid var(--border);
  }
  .top {
    display: flex;
    align-items: center;
    margin-bottom: var(--space-4);
  }
  .top h2 {
    flex: 1;
    min-width: 0;
    font-size: 15px;
    overflow-wrap: anywhere;
  }
  aside img {
    display: block;
    width: 100%;
    margin-bottom: var(--space-4);
    border-radius: var(--radius-md);
  }
  .used {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin-top: var(--space-6);
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .used a {
    color: var(--accent);
  }
  @media (max-width: 760px) {
    .grid {
      padding: var(--space-6) var(--space-5);
    }
    .tools {
      margin: var(--space-5) 0;
    }
    .tools .note {
      display: none;
    }
    ul {
      grid-template-columns: 1fr 1fr;
      gap: var(--space-5) var(--space-4);
    }
    .media {
      height: auto;
    }
    .chosen::before {
      content: '';
      position: fixed;
      z-index: 3;
      inset: 0;
      background: var(--color-bg-overlay);
    }
    aside {
      position: fixed;
      z-index: 3;
      inset: auto 0 0;
      width: auto;
      max-height: 78dvh;
      padding: var(--space-4) var(--space-5) var(--space-6);
      border: 0;
      border-radius: 14px 14px 0 0;
      background: var(--surface);
      box-shadow: var(--shadow-menu);
    }
  }
</style>
