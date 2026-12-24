<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { fontStack } from '@gladoffice/fonts/fallback'
  import { themeOf } from '../../utils/theme'
  import { WORDART, wordArtLook } from '../../text/wordArt'

  /** PowerPoint's WordArt gallery in the deck's theme colours (docs/spec/editors.md, WordArt) */
  let {
    onPick,
    commands = false,
  }: {
    onPick: (index: number) => void
    /** each look is a command of the Text panel (docs/spec/command-search.md) */
    commands?: boolean
  } = $props()

  const theme = $derived(themeOf(editor.doc))
</script>

<div class="word-art-gallery" data-wordart-gallery>
  {#each WORDART as _, i (i)}
    {@const look = wordArtLook(i, theme, 30)}
    <button
      type="button"
      data-wordart={i}
      data-command={commands ? `panel.text.wordart.${i}` : undefined}
      title="{t('WordArt')} {i + 1}"
      aria-label="{t('WordArt')} {i + 1}"
      class="look"
      style:font-family={fontStack(theme.fonts.major)}
      style:color={look.color}
      style:-webkit-text-stroke={look.strokeWidth
        ? `${look.strokeWidth}px ${look.strokeColor}`
        : undefined}
      style:text-shadow={look.shadow
        ? `${look.shadow.x}px ${look.shadow.y}px ${look.shadow.blur}px ${look.shadow.color}`
        : undefined}
      onclick={() => onPick(i)}>A</button
    >
  {/each}
</div>

<style>
  .word-art-gallery {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .look {
    display: flex;
    height: 2.75rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-ink-50);
    font-size: 30px;
    line-height: 1;
    font-weight: 700;
  }

  @media (hover: hover) {
    .look:hover {
      border-color: var(--color-brand-400);
    }
  }
</style>
