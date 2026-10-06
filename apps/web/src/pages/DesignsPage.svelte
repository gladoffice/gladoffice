<script lang="ts">
  import {
    confirmDialog,
    downloadBlob,
    parseOab,
    safeFileName,
    serializeDoc,
    t,
    toast,
    type ArtboardDocument,
  } from '@artboard/editor'
  import DocThumb from '../components/DocThumb.svelte'
  import SiteFooter from '../components/SiteFooter.svelte'
  import SiteNav from '../components/SiteNav.svelte'
  import {
    daysSinceBackup,
    deleteDoc,
    duplicateDoc,
    exportBackup,
    importBackup,
    listDocs,
    relativeTime,
    renameDocById,
    saveDoc,
  } from '../lib/docs'
  import { navigate } from '../lib/router.svelte'

  /** Every design stored in this browser: find, rename, copy, delete, back up. */
  let docs = $state.raw<ArtboardDocument[] | null>(null)
  let query = $state('')
  let sort = $state<'recent' | 'name'>('recent')
  let renaming = $state<string | null>(null)
  let persisted = $state<boolean | null>(null)
  let restoreInput = $state<HTMLInputElement>()
  let openInput = $state<HTMLInputElement>()

  const refresh = async () => {
    docs = await listDocs()
  }

  void refresh()
  navigator.storage
    ?.persisted?.()
    .then((p) => (persisted = p))
    .catch(() => (persisted = null))

  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase()
    const list = (docs ?? []).filter((d) => !q || d.name.toLowerCase().includes(q))
    return sort === 'name' ? [...list].sort((a, b) => a.name.localeCompare(b.name)) : list
  })

  const backupAge = daysSinceBackup()

  const backupAll = async () => {
    const { blob, count } = await exportBackup()
    downloadBlob(blob, `artboard-backup-${new Date().toISOString().slice(0, 10)}.json`)
    toast(`${count} ${t('designs backed up')}`)
  }

  const restore = async (file: File) => {
    try {
      const { added, skipped } = await importBackup(await file.text())
      toast(
        `${added} ${t('designs restored')}${skipped ? ` · ${skipped} ${t('already up to date')}` : ''}`,
      )
      await refresh()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const openFile = async (file: File) => {
    try {
      const doc = parseOab(await file.text())
      await saveDoc(doc)
      navigate(`/editor/${doc.id}`)
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const remove = async (d: ArtboardDocument) => {
    const ok = await confirmDialog({
      title: t('Delete this design?'),
      message: `“${d.name}” ${t('will be removed from this browser. This cannot be undone.')}`,
      confirmLabel: t('Delete'),
      cancelLabel: t('Cancel'),
      danger: true,
    })
    if (!ok) return
    await deleteDoc(d.id)
    await refresh()
  }

  /** a file input's chosen file, then cleared so the same file can be picked again */
  const takeFile = (e: Event & { currentTarget: HTMLInputElement }, use: (f: File) => void) => {
    const f = e.currentTarget.files?.[0]
    if (f) use(f)
    e.currentTarget.value = ''
  }

  const OUTLINE =
    'rounded-xl border border-ink-200 px-3 py-2 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-50'
  const SMALL =
    'rounded-md border border-ink-200 px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-ink-50'
</script>

<div class="min-h-screen bg-white">
  <SiteNav />
  <main class="mx-auto max-w-6xl px-4 pt-8">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink-950">{t('My designs')}</h1>
        <p class="mt-1 text-sm text-ink-500">
          {docs ? `${docs.length} ${t('designs')}` : '…'} · {t('stored only in this browser')}{persisted
            ? ` · ${t('protected from automatic clean-up')}`
            : ''}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          onclick={() => void backupAll()}
          disabled={!docs?.length}
          class="{OUTLINE} disabled:opacity-50"
        >
          {t('Back up all')}
        </button>
        <button type="button" onclick={() => restoreInput?.click()} class={OUTLINE}>
          {t('Restore backup…')}
        </button>
        <button type="button" onclick={() => openInput?.click()} class={OUTLINE}>
          {t('Open .oab file…')}
        </button>
        <input
          bind:this={restoreInput}
          type="file"
          accept=".json,application/json"
          hidden
          onchange={(e) => takeFile(e, (f) => void restore(f))}
        />
        <input
          bind:this={openInput}
          type="file"
          accept=".oab,application/json"
          hidden
          onchange={(e) => takeFile(e, (f) => void openFile(f))}
        />
      </div>
    </div>

    <div class="mt-3 rounded-xl bg-amber-50 px-4 py-2.5 text-xs leading-relaxed text-amber-900">
      {t(
        'Your designs never leave this device — which also means clearing this site’s data deletes them. Back up now and then to keep a copy you can restore anywhere.',
      )}
      <strong>
        {backupAge === null
          ? t('No backup yet.')
          : backupAge === 0
            ? t('Last backup: today.')
            : `${t('Last backup:')} ${backupAge} ${t('days ago')}.`}
      </strong>
    </div>

    <div class="mt-5 flex flex-wrap items-center gap-2">
      <input
        bind:value={query}
        placeholder={t('Search your designs')}
        aria-label={t('Search your designs')}
        class="min-w-60 flex-1 rounded-xl border border-ink-200 px-3 py-2.5 text-sm outline-none focus:border-brand-400"
      />
      <select
        bind:value={sort}
        aria-label={t('Sort')}
        class="rounded-xl border border-ink-200 bg-white px-3 py-2.5 text-sm text-ink-700 outline-none"
      >
        <option value="recent">{t('Last edited')}</option>
        <option value="name">{t('Name')}</option>
      </select>
    </div>

    {#if docs && docs.length === 0}
      <div class="mt-16 text-center">
        <p class="text-lg font-semibold text-ink-700">{t('No designs yet')}</p>
        <p class="mt-1 text-sm text-ink-400">{t('Start from a template or a blank page.')}</p>
        <a
          href="#/templates"
          class="mt-4 inline-block rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {t('Browse templates')}
        </a>
      </div>
    {:else}
      <div class="mt-5 grid grid-cols-2 items-start gap-5 sm:grid-cols-3 lg:grid-cols-5">
        {#each shown as d (d.id)}
          <div class="group">
            <button
              type="button"
              onclick={() => navigate(`/editor/${d.id}`)}
              class="block w-full overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all group-hover:-translate-y-0.5 group-hover:shadow-md"
              style:aspect-ratio="{d.width} / {d.height}"
              style:max-height="260px"
              aria-label="{t('Open')} {d.name}"
            >
              <DocThumb doc={d} />
            </button>
            {#if renaming === d.id}
              <input
                {@attach (node) => node.focus()}
                value={d.name}
                onfocus={(e) => e.currentTarget.select()}
                onblur={async (e) => {
                  // Escape already ended the rename
                  if (renaming !== d.id) return
                  const name = e.currentTarget.value.trim()
                  renaming = null
                  if (name && name !== d.name) {
                    await renameDocById(d.id, name)
                    await refresh()
                  }
                }}
                onkeydown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') renaming = null
                }}
                class="mt-1.5 w-full rounded-md border border-brand-400 px-1.5 py-0.5 text-[13px] outline-none"
              />
            {:else}
              <button
                type="button"
                onclick={() => (renaming = d.id)}
                title={t('Rename')}
                class="mt-1.5 block w-full truncate px-0.5 text-left text-[13px] font-medium text-ink-800 hover:text-brand-700"
              >
                {d.name}
              </button>
            {/if}
            <p class="px-0.5 text-[11px] text-ink-400">
              {relativeTime(d.updatedAt)} · {d.width}×{d.height}{d.pages.length > 1
                ? ` · ${d.pages.length} ${t('pages')}`
                : ''}
            </p>
            <div
              class="mt-1 flex gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
            >
              <button
                type="button"
                class="{SMALL} text-ink-600"
                onclick={async () => {
                  await duplicateDoc(d, `${t('Copy of')} ${d.name}`)
                  await refresh()
                }}
              >
                {t('Duplicate')}
              </button>
              <button
                type="button"
                class="{SMALL} text-ink-600"
                onclick={() =>
                  downloadBlob(
                    new Blob([serializeDoc(d)], { type: 'application/json' }),
                    `${safeFileName(d.name)}.oab`,
                  )}
              >
                {t('Download')}
              </button>
              <button type="button" class="{SMALL} text-red-600" onclick={() => void remove(d)}>
                {t('Delete')}
              </button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </main>
  <SiteFooter />
</div>
