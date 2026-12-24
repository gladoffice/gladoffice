<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * Groups collapsed into a menu at the preview width (auto-layout.md, Nav) drawn as the
   * export draws them: a burger at the 44 px button the layout gives them. A click opens
   * the menu as a preview, listing the group's links (editors.md, Auto layout and
   * breakpoints). Document content: its colours are the document's, never the chrome's.
   */
  import type { CanvasElement, GroupElement, TextElement } from '../../types'
  import { fontStack } from '@gladoffice/fonts/fallback'
  import { findElement } from '../../store/editorStore.svelte'
  import { fillToCss } from '../../utils/fills'
  import { t } from '../../i18n'
  import { preview } from './preview.svelte'

  const layout = $derived(preview.layout)
  const menus = $derived(
    layout
      ? [...layout.boxes].flatMap(([id, box]) => {
          const el = box.menu ? findElement(layout.page, id) : undefined
          return el?.type === 'group' ? [{ el, box }] : []
        })
      : [],
  )

  /** the links a collapsed group lists: its texts, in order */
  const texts = (g: GroupElement): TextElement[] => {
    const out: TextElement[] = []
    const visit = (els: CanvasElement[]) => {
      for (const el of els) {
        if (el.type === 'text' && el.text.trim()) out.push(el)
        else if (el.type === 'group') visit(el.children)
      }
    }
    visit(g.children)
    return out
  }
  const background = $derived(layout ? fillToCss(layout.page.background) : undefined)
</script>

{#each menus as { el, box } (el.id)}
  {@const links = texts(el)}
  {@const ink = links[0]?.color}
  {@const open = preview.openMenu === el.id}
  <button
    type="button"
    class="artboard-menu-button"
    data-menu-button={el.id}
    aria-expanded={open}
    aria-label={t('Preview the menu')}
    title={t('Preview the menu')}
    style:left="{box.x + (box.width - 44) / 2}px"
    style:top="{box.y + (box.height - 44) / 2}px"
    style:color={ink}
    onpointerdown={(e) => e.stopPropagation()}
    onclick={() => (preview.openMenu = open ? null : el.id)}
  >
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path
        d="M4 7h16M4 12h16M4 17h16"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      />
    </svg>
  </button>
  {#if open}
    <div
      class="artboard-menu-panel"
      data-menu-panel={el.id}
      style:left="{Math.max(0, box.x + box.width - 240)}px"
      style:top="{box.y + box.height + 4}px"
      style:background
      style:color={ink}
    >
      {#each links as link (link.id)}
        <div
          style:font-family={fontStack(link.fontFamily)}
          style:font-weight={link.fontWeight}
          style:font-size="{Math.min(link.fontSize, 22)}px"
        >
          {link.text}
        </div>
      {/each}
    </div>
  {/if}
{/each}

<style>
  .artboard-menu-button {
    position: absolute;
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: 0;
    border-radius: 8px;
    cursor: pointer;
  }
  .artboard-menu-button:focus-visible {
    outline: 2px solid var(--color-brand-500);
  }
  .artboard-menu-panel {
    position: absolute;
    width: 240px;
    padding: 8px 0;
    border-radius: 8px;
    box-shadow: 0 8px 24px color-mix(in srgb, currentColor 18%, transparent);
    z-index: 2;
  }
  .artboard-menu-panel > div {
    padding: 10px 20px;
    line-height: 1.3;
  }
</style>
