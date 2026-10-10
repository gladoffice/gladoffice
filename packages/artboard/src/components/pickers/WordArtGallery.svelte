<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { themeOf } from '../../utils/theme'
  import { WORDART, wordArtLook } from '../../text/wordArt'

  /** PowerPoint's WordArt gallery in the deck's theme colours (docs/spec/editors.md, WordArt) */
  let { onPick }: { onPick: (index: number) => void } = $props()

  const theme = $derived(themeOf(editor.doc))
</script>

<div class="grid grid-cols-4 gap-1.5" data-wordart-gallery>
  {#each WORDART as _, i (i)}
    {@const look = wordArtLook(i, theme, 30)}
    <button
      type="button"
      data-wordart={i}
      title="{t('WordArt')} {i + 1}"
      aria-label="{t('WordArt')} {i + 1}"
      class="flex h-11 items-center justify-center rounded-md border border-ink-200 bg-ink-50 text-[30px] font-bold leading-none hover:border-brand-400"
      style:font-family="'{theme.fonts.major}', sans-serif"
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
