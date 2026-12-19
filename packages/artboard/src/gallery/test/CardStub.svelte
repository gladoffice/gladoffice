<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import type { TemplateMeta } from '../../types'
  import { locale, localized } from '../../i18n'

  /** a template card without the canvas: what it shows is what the page tests look at */
  let { meta }: { meta: TemplateMeta } = $props()
</script>

<div
  data-testid="card"
  data-cat={meta.category}
  data-author={meta.author}
  data-lang={meta.lang}
  data-photos={meta.photos}
  data-name={localized(meta, locale.current).name}
>
  {meta.id}
</div>
