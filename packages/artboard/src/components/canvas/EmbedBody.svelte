<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { Eye, ExternalLink } from 'lucide'
  import type { EmbedElement } from '../../types'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { canvasHost } from './host'
  import { mediaIsStill } from '../../media/playing.svelte'
  import { contentFrame } from '@gladoffice/ui/content-frame'
  import { EMBED_REFERRER, embedOf, embedPlaceholderSvg, snippetDocument } from '../../embed/embed'
  import {
    canPreviewEmbeds,
    embedPlace,
    embedUi,
    guardedPreview,
    isPreviewing,
    previewable,
  } from '../../embed/preview.svelte'

  /**
   * Embedded content (docs/spec/editors.md, Embeds): its placeholder, never the content,
   * until the user presses Preview on the canvas or in the show. Thumbnails, galleries and
   * every export's renderer only ever draw the placeholder.
   */
  let { el }: { el: EmbedElement } = $props()

  const place = mediaIsStill() ? undefined : embedPlace()
  /** the canvas draws under the show: only the one in front previews */
  const here = $derived(
    place === 'show' ? canvasHost.presenting() : place === 'canvas' && !canvasHost.presenting(),
  )
  const parsed = $derived(place && previewable(el.id) ? embedOf(el) : null)
  const previewing = $derived(here && !!parsed && isPreviewing(el.id))
  const supported = canPreviewEmbeds()
  /** the button's text size in page pixels: it scales with the element, as its placeholder */
  const button = $derived(Math.max(12, Math.min(40, Math.min(el.width, el.height) * 0.055)))

  // on the canvas the preview ends when another element is selected
  $effect(() => {
    if (previewing && place === 'canvas' && !canvasHost.selection().includes(el.id))
      embedUi.previewing = null
  })
  // and when this element leaves the screen (another slide, the editor closed)
  $effect(() => () => {
    if (place && embedUi.previewing === el.id) embedUi.previewing = null
  })

  const keep = (e: Event) => e.stopPropagation()
  const preview = (e: Event) => {
    keep(e)
    if (place === 'canvas') canvasHost.select([el.id])
    embedUi.previewing = el.id
  }

  /** the frame, made by hand: `credentialless` must be set before the address */
  const frame = (box: HTMLElement) => {
    const code = parsed
    if (!code || !supported) return
    const f = document.createElement('iframe')
    if ('credentialless' in f)
      (f as HTMLIFrameElement & { credentialless: boolean }).credentialless = true
    // a snippet's frame is on the content origin and has no origin of its own: never the editor's
    if (code.kind === 'iframe')
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-presentation')
    f.referrerPolicy = EMBED_REFERRER
    if (code.allow) f.setAttribute('allow', code.allow)
    if (code.allowFullscreen) f.allowFullscreen = true
    f.title = el.title || code.host || t('Embed')
    f.dataset.embedFrame = code.kind
    f.style.cssText = 'display:block;width:100%;height:100%;border:0;pointer-events:auto'
    return guardedPreview(code.kind === 'iframe' ? code.src! : null, () => {
      let stop = () => {}
      if (code.kind === 'iframe') f.src = code.src!
      // a snippet runs in the content origin's embed page, whose own policy lets it load its
      // scripts (a srcdoc frame would take the editor's; architecture.md, Outside content)
      else stop = contentFrame('embed', { html: snippetDocument(code.code) })(f)
      box.append(f)
      return () => {
        stop()
        f.remove()
      }
    })
  }
</script>

<div
  class="artboard-embed"
  style:position="relative"
  style:width="100%"
  style:height="100%"
  data-embed={el.kind}
  data-embed-previewing={previewing || undefined}
>
  {#if previewing && supported}
    <div
      style:width="100%"
      style:height="100%"
      {@attach frame}
      onpointerdown={keep}
      onclick={keep}
      role="presentation"
    ></div>
  {:else}
    {@html trustedHtml(
      embedPlaceholderSvg(
        el,
        place && parsed ? t('Embedded content — press Preview to load') : undefined,
      ),
    )}
    {#if here && parsed && !previewing}
      <button
        type="button"
        class="artboard-embed-preview"
        style:font-size="{button}px"
        style:bottom="{button * 0.9}px"
        data-embed-preview
        aria-label={t('Preview')}
        title={t('Preview')}
        onpointerdown={keep}
        onclick={preview}
      >
        <Icon icon={Eye} size={Math.round(button * 1.2)} />
        <span>{t('Preview')}</span>
      </button>
    {:else if previewing}
      <!-- the browser cannot frame another site in the editor (see canPreviewEmbeds) -->
      <div class="artboard-embed-unsupported" data-embed-unsupported>
        <span>{t('This browser cannot preview embedded content in the editor.')}</span>
        {#if parsed?.url}
          <a
            href={parsed.url}
            target="_blank"
            rel="noopener noreferrer"
            onpointerdown={keep}
            onclick={keep}
          >
            <Icon icon={ExternalLink} size={14} />
            {t('Open in a new tab')}
          </a>
        {/if}
      </div>
    {/if}
  {/if}
</div>
