<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { copyText } from '@gladoffice/platform/error-report'
  import type { Media } from '@gladoffice/site-content/config'
  import { entriesIn, mediaAddress, shownIn } from '@gladoffice/site-content/files'
  import { listedFile, rowsOf } from '@gladoffice/site-content/list'
  import { inView } from '@gladoffice/ui/in-view'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import MenuButton from '@gladoffice/ui/svelte/MenuButton.svelte'
  import { Ellipsis, Search, Upload, X } from 'lucide'
  import { untrack } from 'svelte'
  import { formatBytes } from '../file-kind'
  import { currentLang } from '../i18n/runtime.svelte'
  import { askConfirm } from '../lib/dialogs.svelte'
  import { notify } from '../lib/notices.svelte'
  import type { EntryForm } from './entry.svelte'
  import { addressOf, sayFailure, type Site } from './site.svelte'
  import { t } from './strings'
  import Thumbnail from './Thumbnail.svelte'

  /** A library's pictures: a page of its own, or to choose one of (docs/spec/site-content.md, 1, D) */
  let {
    site,
    media,
    form,
    onpick,
  }: {
    site: Site
    media: Media
    /** the entry a new file is saved with; without it each upload is a save */
    form?: EntryForm
    onpick?: (address: string) => void
  } = $props()

  // the list begins anew after another page
  untrack(() => {
    if (!onpick) site.list = undefined
  })
  let query = $state('')
  let drawn = $state(60)
  let working = $state(false)
  const root = $derived(media.input && `${media.input}/`)
  const nameOf = (path: string) => path.slice(root.length)
  const extension = (path: string) => path.split('.').pop()!.toLowerCase()
  const addressIn = (path: string) => mediaAddress(path, media)!
  const files = $derived(
    site.content
      .paths()
      .filter(
        (path) =>
          path.startsWith(root) &&
          !nameOf(path)
            .split('/')
            .some((part) => part.startsWith('.')) &&
          (!media.extensions || media.extensions.includes(extension(path))) &&
          nameOf(path).toLowerCase().includes(query.trim().toLowerCase()),
      )
      .sort((a, b) => a.localeCompare(b, currentLang(), { numeric: true })),
  )

  let asked = $state<string>()
  /** the one that is shown large */
  const chosen = $derived(files.find((path) => path === asked))
  let size = $state('')
  const revision = $derived(chosen && site.content.shaOf(chosen))
  const large = $derived(chosen && revision ? site.picture(addressIn(chosen)) : undefined)
  // it reads the articles itself: what comes in is no reason to ask again
  const users = $derived(chosen ? untrack(() => usersOf(chosen)) : undefined)
  function choose(path: string) {
    if (onpick) return onpick(addressIn(path))
    size = ''
    asked = asked === path ? undefined : path
  }

  let grid = $state<HTMLElement>()
  let aside = $state<HTMLElement>()
  function close() {
    if (aside?.contains(document.activeElement))
      grid?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus()
    asked = undefined
  }

  async function upload(given: (File | undefined)[]) {
    if (working) return
    working = true
    let address: string | undefined
    for (const file of given) address = (await site.upload(media, form, file)) ?? address
    working = false
    if (address) onpick?.(address)
  }

  /** the entries that show a file */
  async function usersOf(path: string): Promise<{ title: string; href: string }[]> {
    const all = site.contents.flatMap((each) => {
      const at = { ...site.place, at: each.name }
      if (each.type === 'file')
        return [{ files: [each.path], title: () => each.label, view: { ...at, entry: each.path } }]
      return entriesIn(each, site.content.paths()).map((entry) => ({
        files: [entry.path, ...Object.values(entry.locales)],
        title: () => rowsOf(each, [entry], (file) => site.content.textAt(file))[0]!.title,
        view: { ...at, entry: listedFile(each, entry) },
      }))
    })
    await site.load(all.flatMap((each) => each.files))
    return all
      .filter((each) =>
        each.files.some((file) => {
          const text = site.content.textAt(file)
          return !!text && shownIn(text, [{ path }], [media]).length > 0
        }),
      )
      .map(({ title, view }) => ({ title: title(), href: addressOf(view) }))
  }

  async function remove(path: string) {
    // the picture that was seen, whatever comes while the question stands
    const base = site.content.shaOf(path)
    try {
      const count = (await usersOf(path)).length
      const message = [
        t('removeAsk', { title: nameOf(path) }),
        ...(count ? [t('usedBy', { count })] : []),
      ]
      if (!(await askConfirm({ message: message.join(' '), confirm: t('removeConfirm') }))) return
      await site.save([{ path, base }], `Delete ${path}`)
      notify(() => t('removed', { title: nameOf(path) }), false)
    } catch (error) {
      sayFailure(error)
    }
  }

  const actions = (path: string) => [
    { label: t('copyAddress'), run: () => void copyText(addressIn(path)) },
    { label: t('onGithub'), run: () => void open(site.onGithub(path), '_blank', 'noopener') },
    { label: t('remove'), run: () => void remove(path), attrs: { 'data-content-delete': '' } },
  ]
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) close()
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
  class="media"
  class:chosen
  class:picker={onpick}
  {@attach (node) => keepFocus(node)}
  onclick={(event) => event.target === event.currentTarget && (asked = undefined)}
  ondragover={(event) => event.dataTransfer?.types.includes('Files') && event.preventDefault()}
  ondrop={(event) => {
    const given = [...(event.dataTransfer?.files ?? [])]
    if (!given.length) return
    event.preventDefault()
    void upload(given)
  }}
>
  <div class="grid" bind:this={grid}>
    <header>
      <h1 tabindex="-1">{media.label}</h1>
      <button
        type="button"
        class="button primary"
        disabled={working}
        onclick={() => void upload([undefined])}
        data-content-upload
        ><Icon icon={Upload} size={17} />{t(working ? 'saving' : 'uploadPicture')}</button
      >
    </header>
    <div class="tools">
      <label class="search">
        <Icon icon={Search} size={17} />
        <input
          type="search"
          bind:value={query}
          placeholder={t('search')}
          aria-label={t('search')}
        />
      </label>
      <p class="note">{t('dropHere')}</p>
    </div>
    <div role="status">
      {#if !files.length}<p>{t('nothingFound')}</p>{/if}
    </div>
    <ul data-content-media>
      {#each files.slice(0, drawn) as path (path)}
        <li>
          <button
            type="button"
            aria-pressed={onpick ? undefined : chosen === path}
            onclick={() => choose(path)}
          >
            <span class="picture"><Thumbnail {site} address={addressIn(path)} /></span>
            <span class="name">{nameOf(path)}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if drawn < files.length}
      <div {@attach inView(() => (drawn += 60), { rootMargin: '400px', repeat: true })}></div>
    {/if}
  </div>
  {#if chosen}
    <aside bind:this={aside} aria-label={nameOf(chosen)} data-content-chosen>
      <div class="top">
        <h2>{nameOf(chosen)}</h2>
        <MenuButton
          label={t('actionsFor', { title: nameOf(chosen) })}
          icon={Ellipsis}
          className="button quiet icon"
          items={actions(chosen)}
        />
        <button
          type="button"
          class="button quiet icon"
          aria-label={t('close')}
          title={t('close')}
          onclick={close}><Icon icon={X} size={18} /></button
        >
      </div>
      {#await large then source}
        {#if source}
          <img
            src={source}
            alt=""
            onload={({ currentTarget: image }) => {
              const bytes = formatBytes(((source.length - 22) * 3) / 4, currentLang())
              const { naturalWidth: width, naturalHeight: height } = image as HTMLImageElement
              size = width ? `${width} × ${height}, ${bytes}` : bytes
            }}
          />
        {/if}
      {/await}
      <p class="note">{size}</p>
      {#await users then found}
        {#if found?.length}
          <div class="used">
            <h3>{t('usedIn')}</h3>
            {#each found as each (each.href)}<a href={each.href}>{each.title}</a>{/each}
          </div>
        {/if}
      {:catch}
        <!-- the picture is here all the same -->
      {/await}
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
  .picker .grid {
    padding: var(--space-3);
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
  .picture {
    width: 100%;
    aspect-ratio: 4 / 3;
    overflow: hidden;
    border-radius: var(--radius-lg);
  }
  li button:hover .name {
    color: var(--text);
  }
  li [aria-pressed='true'] .picture {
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
