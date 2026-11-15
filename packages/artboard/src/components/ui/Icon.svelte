<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The design editor's lucide icon: the shared one (@gladoffice/ui/svelte/Icon.svelte). The
     editor's components can import that directly; this path stays for the ones not moved yet. -->
<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'

  let props: ComponentProps<typeof Icon> = $props()
</script>

<Icon {...props} />
