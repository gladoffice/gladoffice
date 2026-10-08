<script lang="ts">
  import type { TemplateMeta } from '@gladoffice/artboard'

  /** a template card without the canvas: what it shows is what the page tests look at */
  let { meta }: { meta: TemplateMeta } = $props()
</script>

<div
  data-testid="card"
  data-cat={meta.category}
  data-author={meta.author}
  data-lang={meta.lang}
  data-photos={meta.photos}
>
  {meta.id}
</div>
