<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { readLinks, type PageLink } from '@/engine/pdfium/links';
  import { rectToDevice, type DeviceRect } from '@/engine/pdfium/coords';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { getPlatform } from '@/platform';

  import { t } from '@/web-svelte/reactive';
  const documentState = documentStore;

  /** Clickable hot-spots for the page's link annotations (viewer mode). */
  let {
    pageIndex,
    zoom,
    revision,
  }: {
    pageIndex: number;
    zoom: number;
    revision: number;
  } = $props();
  const doc = $derived(documentState.current.doc);
  // Reading the links is synchronous and cheap, so derive rather than sync via
  // an effect. `revision` is part of the key: the page's annotations may change.
  const links = $derived.by((): (PageLink & { device: DeviceRect })[] => {
    if (!doc || doc.isDisposed || revision < 0) return [];
    try {
      return readLinks(doc, pageIndex).map((l) => ({
        ...l,
        device: rectToDevice(doc, pageIndex, l.rect, zoom),
      }));
    } catch {
      return [];
    }
  });
</script>

{#each links as l (l.index)}
  <a
    href={l.uri && /^(https?|mailto):/i.test(l.uri) ? l.uri : '#'}
    title={l.uri ??
      (l.pageIndex !== undefined ? t('view.pageLabel', { page: l.pageIndex + 1 }) : undefined)}
    data-testid={`link-${pageIndex}-${l.index}`}
    class="link"
    style:left={`${l.device.left}px`}
    style:top={`${l.device.top}px`}
    style:width={`${l.device.width}px`}
    style:height={`${l.device.height}px`}
    onclick={(e) => {
      e.preventDefault();
      e.stopPropagation();
      if (l.uri) void getPlatform().openExternal(l.uri);
      else if (l.pageIndex !== undefined) viewStore.getState().goToPage(l.pageIndex);
    }}
  ></a>
{/each}

<style>
  .link {
    position: absolute;
    display: block;
    cursor: pointer;
    border-radius: var(--radius-sm);
  }

  @media (hover: hover) {
    .link:hover {
      background-color: color-mix(in oklab, var(--accent) 10%, transparent);
    }
  }
</style>
