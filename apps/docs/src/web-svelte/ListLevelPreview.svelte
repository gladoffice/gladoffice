<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { formatNumber, type CustomNumberingLevel } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'
  let {
    levels,
    picSrc,
    count = 3,
    lang,
  }: { levels: CustomNumberingLevel[]; picSrc?: string; count?: number; lang: Lang } = $props()
  const first = $derived(levels[0])
</script>

<div class="list-dialog-preview" aria-label={translate(lang, 'ribbonListPreviewCol')}>
  {#each Array.from({ length: count }, (_, row) => row) as row (row)}
    {@const value = (first?.start ?? 1) + row}
    {@const text =
      first?.numFmt === 'bullet'
        ? first.lvlText
        : (first?.lvlText ?? '').replace(/%1/g, formatNumber(value, first?.numFmt ?? 'decimal'))}
    <div class="list-dialog-preview-row">
      {#if picSrc}<img src={picSrc} alt="" class="list-dialog-preview-pic" />
      {:else}<span
          class="list-dialog-preview-marker"
          style:font-family={first?.font ? cssFontFamily(first.font) : undefined}
          style:color={first?.color ? `#${first.color}` : undefined}
          style:font-weight={first?.bold ? 700 : undefined}
          style:font-style={first?.italic ? 'italic' : undefined}
          style:font-size={first?.szHalfPoints ? `${first.szHalfPoints / 2}pt` : undefined}
          >{text}</span
        >{/if}
      <span class="list-gallery-preview-line"></span>
    </div>
  {/each}
</div>
