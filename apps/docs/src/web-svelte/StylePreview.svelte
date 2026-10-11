<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { StyleInfo, DocDefaults } from '@gladoffice/docx-engine'
  import { stylePreviewCss } from '../renderer/style-gallery'
  let { info, defaults, label }: { info: StyleInfo; defaults?: DocDefaults; label: string } =
    $props()
  const css = $derived(stylePreviewCss(info, defaults))
</script>

<span
  class="style-card-preview"
  style:font-family={css.fontFamily}
  style:font-size={css.fontSize}
  style:font-weight={css.fontWeight}
  style:font-style={css.fontStyle}
  style:text-decoration={css.textDecoration}
  style:font-variant={css.fontVariant}
  style:text-transform={css.textTransform}
  style:--style-ink={css.color}
  style:--style-ink-dark={css.darkColor}>{label}</span
>
