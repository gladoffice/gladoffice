<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import TemplateGallery from '../TemplateGallery.svelte'
  import { encodeGalleryFilters, type GalleryFilters } from '../galleryUrl'

  /** the gallery as a host binds it, showing the address its filters make */
  let {
    filters: initial,
    ...props
  }: Omit<ComponentProps<typeof TemplateGallery>, 'filters'> & { filters: GalleryFilters } =
    $props()
  // svelte-ignore state_referenced_locally
  let filters = $state(initial)
</script>

<output data-testid="address">{encodeGalleryFilters(filters)}</output>
<TemplateGallery {...props} bind:filters />
