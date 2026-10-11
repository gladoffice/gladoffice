<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Template, TemplateMeta } from '../../types'
  import { locale, localized, t } from '../../i18n'
  import { inlineTemplateImages } from '../../utils/inlineImages'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { getEditorConfig } from '../config'
  import { nearView } from '@gladoffice/ui/in-view'
  import { toast } from '../overlays.svelte'
  import { chooseAndApply } from './templates'
  import { cachedTemplate, fetchTemplate } from '../../gallery/templateCache'

  /**
   * A template in the panel: its palette as a placeholder, a live render of its first page
   * while it is near the screen. Scrolled far away it goes back to the placeholder (the
   * template stays cached), so a long scroll does not pile up hundreds of live pages.
   */
  let { meta }: { meta: TemplateMeta } = $props()

  const loadTemplate = getEditorConfig().templates?.load
  let template = $state.raw<Template | null>(untrack(() => cachedTemplate(meta.id)))
  let near = $state(false)
  const loc = $derived(localized(meta, locale.current))
  const placeholder = $derived(
    meta.palette.length >= 2
      ? `linear-gradient(135deg, ${meta.palette.join(', ')})`
      : (meta.palette[0] ?? '#f1f3f8'),
  )

  const load = () => {
    if (!template && loadTemplate)
      fetchTemplate(meta.id, loadTemplate)
        .then((tpl) => (template = tpl))
        .catch(() => undefined)
  }

  const use = async () => {
    if (!loadTemplate) return
    let full: Template
    try {
      full = template ?? (await fetchTemplate(meta.id, loadTemplate))
    } catch {
      toast(t('Could not load template'))
      return
    }
    await chooseAndApply(await inlineTemplateImages(full))
  }
</script>

<button
  {@attach nearView(
    (n) => {
      near = n
      if (n) load()
    },
    { rootMargin: '400px' },
  )}
  type="button"
  title={loc.description ?? loc.name}
  onclick={() => void use()}
  class="group flex min-w-0 flex-col text-left"
>
  <div
    class="relative flex w-full items-center justify-center overflow-hidden rounded-lg border border-ink-100 bg-ink-50 transition-shadow group-hover:shadow-[0_4px_16px_-4px_rgba(31,35,45,0.25)] group-hover:ring-1 group-hover:ring-brand-300"
    style:aspect-ratio="{meta.width} / {meta.height}"
    style:max-height="220px"
  >
    {#if template && near}
      <PageThumbnail
        page={template.pages[0]}
        width={template.width}
        height={template.height}
        targetWidth={132}
      />
    {:else}
      <div class="h-full w-full" style:background={placeholder}></div>
    {/if}
    {#if (meta.pageCount ?? 1) > 1}
      <span
        class="absolute bottom-1 right-1 rounded-full bg-scrim/70 px-1.5 py-0.5 text-[9px] font-semibold text-on-scrim"
      >
        {t('{count} pages', { count: meta.pageCount ?? 1 })}
      </span>
    {/if}
  </div>
  <div class="mt-1 truncate text-[11px] text-ink-500">{loc.name}</div>
</button>
