<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import type { EditorContextMenuProps } from '../renderer/context-menu-props'
  import { contextMenuClaim } from '../renderer/context-menu-model'
  import ContextMenuPanel from './ContextMenuPanel.svelte'
  let props: EditorContextMenuProps & { lang: Lang } = $props()
</script>

{#key contextMenuClaim(props.menu)}
  <ContextMenuPanel {props} />
{/key}
