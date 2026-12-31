<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Media } from '@gladoffice/site-content/config'
  import { entriesIn, mediaAddress, newMediaPath } from '@gladoffice/site-content/files'
  import { copyText } from '@gladoffice/platform/error-report'
  import { inputFiles } from '@gladoffice/platform/browser'
  import { inView } from '@gladoffice/ui/in-view'
  import MenuButton from '@gladoffice/ui/svelte/MenuButton.svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import { askConfirm } from '../lib/dialogs.svelte'
  import { notify } from '../lib/notices.svelte'
  import type { EntryForm } from './entry.svelte'
  import { sayFailure, type Site } from './site.svelte'
  import { t } from './strings'

  /** A library's files: a page of its own, or to choose one of (docs/spec/site-content.md, 1, D) */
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

  let query = $state('')
  let drawn = $state(60)
  let refused = $state<string>()
  let working = $state(false)
  const root = $derived(media.input && `${media.input}/`)
  const nameOf = (path: string) => path.slice(root.length)
  const extension = (path: string) => path.split('.').pop()!.toLowerCase()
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
  /** the pictures that came near the screen */
  let near = $state.raw<ReadonlySet<string>>(new Set())

  async function upload(file: File | undefined) {
    if (!file || working) return
    const taken = [...site.content.paths(), ...(form?.files.map(({ path }) => path) ?? [])]
    const path = newMediaPath(file, media, taken)
    if (typeof path !== 'string') return void (refused = site.refusal(path.refused, file, media))
    refused = undefined
    working = true
    try {
      const content = new Uint8Array(await file.arrayBuffer())
      if (form) form.files = [...form.files, { path, content }]
      else await site.save([{ path, content }], `Add ${path}`)
      onpick?.(mediaAddress(path, media)!)
    } catch (error) {
      sayFailure(error)
    } finally {
      working = false
    }
  }

  async function remove(path: string) {
    try {
      const paths = site.contents.flatMap((each) =>
        each.type === 'file'
          ? [each.path]
          : entriesIn(each, site.content.paths()).flatMap((entry) => [
              entry.path,
              ...Object.values(entry.locales),
            ]),
      )
      await site.load(paths)
      const address = mediaAddress(path, media)!
      const count = new Set(
        paths.filter((each) => {
          const text = site.content.textAt(each)
          return text?.includes(address) || text?.includes(encodeURI(address))
        }),
      ).size
      const message = [
        t('removeAsk', { title: nameOf(path) }),
        ...(count ? [t('usedBy', { count })] : []),
      ]
      if (!(await askConfirm({ message: message.join(' '), confirm: t('removeConfirm') }))) return
      await site.save([{ path, base: site.content.shaOf(path) }], `Delete ${path}`)
      notify(() => t('removed', { title: nameOf(path) }), false)
    } catch (error) {
      sayFailure(error)
    }
  }

  const actions = (path: string) => [
    { label: t('copyAddress'), run: () => void copyText(mediaAddress(path, media)!) },
    { label: t('onGithub'), run: () => void open(site.onGithub(path), '_blank', 'noopener') },
    { label: t('remove'), run: () => void remove(path) },
  ]
</script>

<header>
  <h1 tabindex="-1">{media.label}</h1>
  <input type="search" bind:value={query} placeholder={t('search')} aria-label={t('search')} />
  <button
    type="button"
    class="button"
    disabled={working}
    onclick={() =>
      inputFiles({ accept: media.extensions?.map((each) => `.${each}`) }).then(([file]) =>
        upload(file),
      )}
    data-content-upload>{working ? t('saving') : t('upload')}</button
  >
</header>
{#if refused}<p class="failure" role="alert">{refused}</p>{/if}
{#if !files.length}<p>{t('nothingFound')}</p>{/if}
<ul data-content-media>
  {#each files.slice(0, drawn) as path (path)}
    {@const name = nameOf(path)}
    <li {@attach inView(() => (near = new Set([...near, path])), { rootMargin: '200px' })}>
      {#snippet picture()}
        <span class="picture">
          {#if near.has(path) && /^(?:jpe?g|png|gif|webp|avif|svg|bmp|ico)$/.test(extension(path))}
            {#await site.picture(mediaAddress(path, media)!) then address}
              {#if address}<img src={address} alt="" />{/if}
            {/await}
          {/if}
        </span>
        <span class="name">{name}</span>
      {/snippet}
      {#if onpick}
        <button type="button" class="pick" onclick={() => onpick(mediaAddress(path, media)!)}
          >{@render picture()}</button
        >
      {:else}
        {@render picture()}
        <MenuButton
          label="…"
          title={t('actionsFor', { title: name })}
          className="button"
          items={actions(path)}
        />
      {/if}
    </li>
  {/each}
</ul>
{#if drawn < files.length}
  <div {@attach inView(() => (drawn += 60), { rootMargin: '400px', repeat: true })}></div>
{/if}

<style>
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li,
  .pick {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }
  .pick {
    width: 100%;
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: none;
    color: inherit;
  }
  .pick:hover {
    background: var(--hover);
  }
  .picture {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 110px;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }
  img {
    max-width: 100%;
    max-height: 100%;
  }
  .name {
    max-width: 100%;
    overflow-wrap: anywhere;
    text-align: center;
  }
</style>
