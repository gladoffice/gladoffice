<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: share style card previews across the Svelte gallery and pane. -->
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
  style:color={css.color}>{label}</span
>
