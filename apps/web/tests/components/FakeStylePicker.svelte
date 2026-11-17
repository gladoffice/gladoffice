<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Stands in for the gallery's style picker in the dock tests. -->
<script lang="ts">
  let {
    docKind,
    onPick,
    onClose,
  }: {
    docKind: string
    onPick: (choice: { id: string; name?: string } | undefined) => void
    onClose: () => void
  } = $props()
</script>

<div data-fake-picker={docKind}>
  <button onclick={() => onPick({ id: 'risograph', name: 'Risograph' })}>Pick Risograph</button>
  <button onclick={onClose}>Close picker</button>
</div>
