<script module lang="ts">
  import type { Template } from '@artboard/editor'

  /** loaded template content, shared by every card */
  const cache = new Map<string, Template>()
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import {
    PageThumbnail,
    ensureDocumentFonts,
    fontAvailability,
    inView,
    inlineTemplateImages,
    locale,
    localized,
    t,
    type TemplateMeta,
  } from '@artboard/editor'
  import { categoryLabel, loadTemplate } from '@artboard/templates'
  import { docFromTemplate, saveDoc } from '../lib/docs'
  import { navigate } from '../lib/router.svelte'
  import TemplatePreview from './TemplatePreview.svelte'

  /** Lazy template preview card: palette placeholder until scrolled into view */
  let { meta }: { meta: TemplateMeta } = $props()

  const loc = $derived(localized(meta, locale.current))
  let template = $state.raw<Template | null>(untrack(() => cache.get(meta.id) ?? null))
  let busy = $state(false)
  let previewing = $state(false)
  let width = $state(0)

  const ensureLoaded = async () => {
    const loaded = cache.get(meta.id) ?? (await loadTemplate(meta.id))
    cache.set(meta.id, loaded)
    template ??= loaded
    return loaded
  }

  const loadOnSight = () => {
    if (template) return
    void ensureLoaded().then((tpl) =>
      // make sure the fonts used by the preview are requested
      ensureDocumentFonts({ pages: tpl.pages } as Parameters<typeof ensureDocumentFonts>[0], fontAvailability),
    )
  }

  // stays set once the design is created: the route change has not happened yet, and a
  // second click landing before it would create a second design
  let opening = false
  const use = async () => {
    if (opening) return
    opening = true
    busy = true
    try {
      const doc = docFromTemplate(await inlineTemplateImages(await ensureLoaded()))
      await saveDoc(doc)
      navigate(`/editor/${doc.id}`)
    } catch (err) {
      opening = false
      throw err
    } finally {
      busy = false
    }
  }

  const openPreview = () => {
    previewing = true
    void ensureLoaded()
  }

  const BADGE =
    'rounded-full bg-ink-900/65 px-1.5 py-0.5 text-[9px] font-semibold leading-none text-white backdrop-blur-sm'
</script>

<div
  {@attach inView(loadOnSight, { rootMargin: '300px' })}
  role="button"
  tabindex="0"
  onclick={() => void use()}
  onkeydown={(e) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      void use()
    }
  }}
  data-testid="template-card"
  class="group block w-full cursor-pointer text-left"
  title="{loc.name} — {categoryLabel(meta.category, locale.current)}"
>
  <div
    class="relative w-full overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-lg"
    style:aspect-ratio="{meta.width} / {meta.height}"
    style:max-height="340px"
  >
    {#if template}
      <!-- fill the card box with a scaled live render of page 1 -->
      <div bind:clientWidth={width} class="h-full w-full">
        {#if width > 0}
          <PageThumbnail
            page={template.pages[0]}
            width={template.width}
            height={template.height}
            targetWidth={width}
          />
        {/if}
      </div>
    {:else}
      <div
        class="h-full w-full"
        style:background="linear-gradient(135deg, {meta.palette[0] ?? '#eee'}, {meta
          .palette[1] ??
          meta.palette[0] ??
          '#ddd'})"
      ></div>
    {/if}
    {#if meta.author}
      <span
        class="pointer-events-none absolute left-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[9px] font-semibold leading-none backdrop-blur-sm {/opus/i.test(
          meta.author,
        )
          ? 'bg-brand-600/90 text-white'
          : 'bg-ink-900/65 text-white'}"
        title="{t('Made with')} {meta.author}"
      >
        {meta.author}
      </span>
    {/if}
    {#if (meta.pageCount ?? 1) > 1 || meta.scroll}
      <span class="pointer-events-none absolute right-1.5 top-1.5 flex gap-1">
        {#if meta.scroll}<span class={BADGE}>{t('Long page')}</span>{/if}
        {#if (meta.pageCount ?? 1) > 1}<span class={BADGE}>{meta.pageCount} {t('pages')}</span>{/if}
      </span>
    {/if}
    <div
      class="pointer-events-none absolute inset-0 flex items-end justify-center bg-gradient-to-t from-ink-950/50 via-transparent to-transparent opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
    >
      <span class="mb-3 rounded-full bg-brand-600 px-3 py-1.5 text-xs font-bold text-white shadow">
        {busy ? t('Opening…') : t('Click to edit')}
      </span>
    </div>
    <button
      type="button"
      aria-label={t('Preview')}
      title={t('Preview')}
      onclick={(e) => {
        e.stopPropagation()
        openPreview()
      }}
      onkeydown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation()
          e.preventDefault()
          openPreview()
        }
      }}
      class="absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-ink-700 opacity-0 shadow transition-opacity hover:text-brand-700 focus:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
    >
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </button>
  </div>
  <div class="mt-1.5 px-0.5">
    <p class="truncate text-[13px] font-medium text-ink-800">{loc.name}</p>
    <p class="text-[11px] text-ink-400">{categoryLabel(meta.category, locale.current)}</p>
  </div>
</div>
{#if previewing}
  <TemplatePreview
    {meta}
    {template}
    {busy}
    onUse={() => void use()}
    onClose={() => (previewing = false)}
  />
{/if}
