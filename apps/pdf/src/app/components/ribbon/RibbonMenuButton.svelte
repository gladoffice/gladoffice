<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { IconNode } from 'lucide';
  import RibbonButton from './RibbonButton.svelte';
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import type { ActionMenuEntry } from '@/web-svelte/action-menu-entry';
  import { ribbonMenuRows } from './ribbon-collapse';
  let {
    icon,
    label,
    entries,
    disabled,
    size = 'large',
    hint,
    testId,
    command,
  }: {
    icon: IconNode;
    label: string;
    entries: ActionMenuEntry[];
    disabled?: boolean;
    size?: 'large' | 'small';
    hint?: string;
    testId?: string;
    command?: string;
  } = $props();
  const id = $props.id();
  // the command search reads the rows (docs/spec/command-search.md)
  const rows = ribbonMenuRows();
  $effect.pre(() => {
    if (rows && command) rows.set(command, () => entries);
  });
  let menu: ActionMenu;
  let open = $state(false);
</script>

<RibbonButton
  {icon}
  {label}
  {size}
  {disabled}
  {hint}
  {testId}
  {command}
  menu
  expanded={open}
  popoverTarget={id}
  onclick={(event) => {
    event.preventDefault();
    if (open) menu.close();
    else menu.open(event.currentTarget as HTMLElement);
  }}
  onkeydown={(event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      menu.open(event.currentTarget as HTMLElement);
    }
  }}
/>
<ActionMenu {id} bind:this={menu} {entries} onOpenChange={(value) => (open = value)} />
