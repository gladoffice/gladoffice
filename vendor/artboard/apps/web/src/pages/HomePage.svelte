<script lang="ts">
  import {
    confirmDialog,
    downloadBlob,
    locale,
    parseOab,
    t,
    toast,
    type ArtboardDocument,
    SIZE_PRESETS,
  } from '@artboard/editor'
  import {
    FEATURED,
    TEMPLATE_CATEGORIES,
    TEMPLATE_INDEX,
    categoryLabel,
  } from '@artboard/templates'
  import DocThumb from '../components/DocThumb.svelte'
  import SiteFooter from '../components/SiteFooter.svelte'
  import SiteNav from '../components/SiteNav.svelte'
  import TemplateShelf from '../components/TemplateShelf.svelte'
  import {
    deleteDoc,
    exportBackup,
    listDocs,
    newBlankDoc,
    relativeTime,
    saveDoc,
    shouldRemindBackup,
    snoozeBackupReminder,
  } from '../lib/docs'
  import { prefetchCatalogSearch } from '../lib/catalogSearch'
  import { navigate } from '../lib/router.svelte'
  import { pickOnePerCategory, pickShelf } from '../lib/shelves'

  // homepage shelves: one per headline category, then one template from each other kind
  const SHELVES = [
    {
      category: 'presentation',
      title: 'Presentations',
      count: 4,
      columns: 'grid-cols-2 lg:grid-cols-4',
    },
    { category: 'website', title: 'Websites', count: 3, columns: 'grid-cols-1 sm:grid-cols-3' },
    {
      category: 'mobile-app',
      title: 'Mobile apps',
      count: 4,
      columns: 'grid-cols-2 sm:grid-cols-4',
    },
  ] as const
  // "More kinds": one template from every other category, the most-used kinds first
  const POPULAR_FIRST = [
    'social-post',
    'social-story',
    'poster',
    'resume',
    'invitation',
    'business-card',
    'youtube-thumbnail',
    'infographic',
    'flyer',
    'logo',
  ]
  const SHELF_CATEGORIES = new Set<string>(SHELVES.map((s) => s.category))
  const MORE_CATEGORIES = [
    ...POPULAR_FIRST,
    ...TEMPLATE_CATEGORIES.map((c) => c.id as string).filter(
      (id) => !SHELF_CATEGORIES.has(id) && !POPULAR_FIRST.includes(id),
    ),
  ]

  const QUICK_SIZES = [
    'Instagram Post',
    'Instagram Story',
    'Presentation 16:9',
    'Poster 18×24 in',
    'Flyer A4',
    'Resume',
    'Business Card',
    'YouTube Thumbnail',
  ]

  const counts = new Map<string, number>()
  for (const x of TEMPLATE_INDEX) counts.set(x.category, (counts.get(x.category) ?? 0) + 1)

  let recent = $state.raw<ArtboardDocument[]>([])
  let query = $state('')
  let remindDismissed = $state(false)
  let fileInput = $state<HTMLInputElement>()

  listDocs().then((docs) => (recent = docs))

  const remind = $derived(!remindDismissed && shouldRemindBackup(recent.length))

  const shelves = $derived(
    SHELVES.map((s) => ({
      ...s,
      total: counts.get(s.category) ?? 0,
      items: pickShelf(TEMPLATE_INDEX, {
        category: s.category,
        count: s.count,
        locale: locale.current,
        curated: FEATURED[s.category],
      }),
    })),
  )
  const more = $derived(
    pickOnePerCategory(TEMPLATE_INDEX, {
      categories: MORE_CATEGORIES,
      locale: locale.current,
      curated: FEATURED.more,
    }),
  )

  const startBlank = async (width: number, height: number, name?: string) => {
    const doc = newBlankDoc(width, height, name)
    await saveDoc(doc)
    navigate(`/editor/${doc.id}`)
  }

  const openOab = async (file: File) => {
    try {
      const doc = parseOab(await file.text())
      await saveDoc(doc)
      navigate(`/editor/${doc.id}`)
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const backupNow = async () => {
    const { blob, count } = await exportBackup()
    downloadBlob(blob, `artboard-backup-${new Date().toISOString().slice(0, 10)}.json`)
    toast(`${count} ${t('designs backed up')}`)
    remindDismissed = true
  }

  const remove = async (d: ArtboardDocument) => {
    const ok = await confirmDialog({
      title: t('Delete this design?'),
      message: `“${d.name}” ${t('will be removed from this browser. This cannot be undone.')}`,
      confirmLabel: t('Delete'),
      cancelLabel: t('Cancel'),
      danger: true,
    })
    if (ok) {
      await deleteDoc(d.id)
      recent = await listDocs()
    }
  }
</script>

<div class="min-h-screen bg-white">
  <SiteNav />

  <!-- hero -->
  <section class="relative overflow-hidden">
    <div
      class="pointer-events-none absolute inset-0"
      style:background="radial-gradient(640px 320px at 18% 8%, rgba(91,108,244,0.14), transparent 65%), radial-gradient(540px 300px at 85% 20%, rgba(255,110,160,0.12), transparent 60%), radial-gradient(480px 280px at 55% 110%, rgba(255,205,90,0.14), transparent 60%)"
    ></div>
    <div class="relative mx-auto max-w-6xl px-4 pb-14 pt-16 text-center">
      <p
        class="mb-3 inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-3 py-1 text-xs font-semibold text-ink-500"
      >
        <span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
        {t('Free · Open source · Works offline · No account')}
      </p>
      <h1
        class="mx-auto max-w-3xl text-5xl font-extrabold leading-[1.06] tracking-tight text-ink-950 sm:text-6xl"
      >
        {t('Design anything.')}
        <br />
        <span
          class="bg-gradient-to-r from-brand-600 via-purple-500 to-pink-500 bg-clip-text text-transparent"
        >
          {t('Own everything.')}
        </span>
      </h1>
      <p class="mx-auto mt-5 max-w-xl text-lg text-ink-500">
        {t(
          'Posters, presentations, social posts, résumés and more — a beautiful editor with every Google font and a growing library of templates. Your work never leaves your device.',
        )}
      </p>

      <!-- search -->
      <form
        class="mx-auto mt-8 flex max-w-xl items-center gap-2 rounded-2xl border border-ink-200 bg-white p-2 shadow-[0_8px_30px_-12px_rgba(31,35,45,0.25)] focus-within:border-brand-400"
        onsubmit={(e) => {
          e.preventDefault()
          const q = query.trim()
          navigate(q ? `/templates?q=${encodeURIComponent(q)}` : '/templates')
        }}
      >
        <svg
          viewBox="0 0 24 24"
          class="ml-2 h-5 w-5 shrink-0 text-ink-400"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" stroke-linecap="round" />
        </svg>
        <!-- focusing the box means a search is coming: warm the multilingual index now -->
        <input
          bind:value={query}
          onfocus={prefetchCatalogSearch}
          placeholder={t('Search thousands of templates — “birthday”, “minimal resume”, “sale”…')}
          class="w-full bg-transparent py-2 text-[15px] outline-none placeholder:text-ink-400"
        />
        <button
          type="submit"
          class="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {t('Search')}
        </button>
      </form>

      <!-- quick sizes -->
      <div class="mx-auto mt-6 flex max-w-3xl flex-wrap justify-center gap-2">
        {#each QUICK_SIZES as name (name)}
          {@const p = SIZE_PRESETS.find((s) => s.name === name)!}
          <button
            type="button"
            onclick={() => startBlank(p.width, p.height, name)}
            class="rounded-full border border-ink-200 bg-white px-3.5 py-1.5 text-[13px] font-medium text-ink-600 transition-colors hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700"
            title="{p.width} × {p.height}px"
          >
            {t(name)}
          </button>
        {/each}
        <button
          type="button"
          onclick={() => fileInput?.click()}
          class="rounded-full border border-dashed border-ink-300 px-3.5 py-1.5 text-[13px] font-medium text-ink-500 hover:border-brand-400 hover:text-brand-700"
        >
          {t('Open .oab file…')}
        </button>
        <input
          bind:this={fileInput}
          type="file"
          accept=".oab,application/json"
          hidden
          onchange={(e) => {
            const f = e.currentTarget.files?.[0]
            if (f) void openOab(f)
            e.currentTarget.value = ''
          }}
        />
      </div>
    </div>
  </section>

  <!-- recent designs -->
  {#if recent.length > 0}
    <section class="mx-auto max-w-6xl px-4 pt-4">
      {#if remind}
        <div
          class="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <span class="min-w-0 flex-1">
            {t(
              'Your designs live only in this browser. Save a backup file so clearing site data can never erase them.',
            )}
          </span>
          <button
            type="button"
            onclick={() => void backupNow()}
            class="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            {t('Back up now')}
          </button>
          <button
            type="button"
            onclick={() => {
              snoozeBackupReminder()
              remindDismissed = true
            }}
            class="text-xs font-medium text-amber-800 hover:underline"
          >
            {t('Later')}
          </button>
        </div>
      {/if}
      <div class="mb-3 flex items-baseline justify-between">
        <h2 class="text-xl font-bold text-ink-950">{t('Recent designs')}</h2>
        <a href="#/designs" class="text-sm font-semibold text-brand-600 hover:text-brand-700">
          {t('All my designs')} ({recent.length}) →
        </a>
      </div>
      <div class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {#each recent.slice(0, 10) as d (d.id)}
          <div class="group relative">
            <button
              type="button"
              onclick={() => navigate(`/editor/${d.id}`)}
              class="block w-full text-left"
            >
              <div
                class="w-full overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all group-hover:-translate-y-0.5 group-hover:shadow-md"
                style:aspect-ratio="{d.width} / {d.height}"
                style:max-height="260px"
              >
                <DocThumb doc={d} />
              </div>
              <p class="mt-1.5 truncate px-0.5 text-[13px] font-medium text-ink-800">{d.name}</p>
              <p class="px-0.5 text-[11px] text-ink-400">{relativeTime(d.updatedAt)}</p>
            </button>
            <button
              type="button"
              title={t('Delete design')}
              aria-label={t('Delete design')}
              onclick={() => void remove(d)}
              class="absolute right-2 top-2 hidden h-7 w-7 items-center justify-center rounded-lg bg-white/95 text-ink-500 shadow hover:text-red-500 group-hover:flex"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              >
                <path
                  d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"
                />
              </svg>
            </button>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <!-- template shelves -->
  {#each shelves as s (s.category)}
    <TemplateShelf
      title={t(s.title)}
      category={s.category}
      total={s.total}
      items={s.items}
      columns={s.columns}
    />
  {/each}
  <TemplateShelf
    title={t('More kinds of templates')}
    items={more}
    columns="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
    categoryLinks
  />

  <!-- categories with counts -->
  <section aria-labelledby="browse-cats" class="mx-auto max-w-6xl px-4 pt-12">
    <h2 id="browse-cats" class="mb-3 text-xl font-bold text-ink-950">{t('Browse by category')}</h2>
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {#each TEMPLATE_CATEGORIES as c (c.id)}
        <a
          href="#/templates/{c.id}"
          class="flex items-baseline justify-between rounded-xl border border-ink-200 bg-white px-4 py-3 text-sm font-semibold text-ink-700 transition-all hover:-translate-y-0.5 hover:border-brand-400 hover:text-brand-700 hover:shadow-sm"
        >
          <span>{categoryLabel(c.id, locale.current)}</span>
          <span class="text-xs font-medium text-ink-400">{counts.get(c.id) ?? 0}</span>
        </a>
      {/each}
    </div>
  </section>

  <div class="mx-auto max-w-6xl px-4 pb-4 pt-10 text-center">
    <a
      href="#/templates"
      class="inline-block rounded-full bg-ink-950 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
    >
      {t('Browse all')} {TEMPLATE_INDEX.length} →
    </a>
  </div>

  <SiteFooter />
</div>
