<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: retain the password validation message in Svelte. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import Icon from './PasswordIcon.svelte'
  let { children }: { children: Snippet } = $props()
</script>

<span class="fld-error" role="alert"><Icon kind="Alert" size={13} />{@render children()}</span>
