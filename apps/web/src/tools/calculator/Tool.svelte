<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { readQuery, writeQuery } from '../address'
  import Keypad from './Keypad.svelte'
  import Loan from './Loan.svelte'
  import Percent from './Percent.svelte'
  import { t } from './strings'

  const parts = { calculator: Keypad, percent: Percent, loan: Loan }
  type Part = keyof typeof parts
  const all = Object.keys(parts) as Part[]

  let shown = $state<Part>(all.find((part) => part === readQuery().get('part')) ?? 'calculator')
  const Shown = $derived(parts[shown])

  function show(part: Part) {
    shown = part
    writeQuery({ part: part === 'calculator' ? undefined : part })
  }
</script>

<div class="tool-tabs" role="tablist" aria-label={t('parts')} {@attach tabList}>
  {#each all as part (part)}
    <button
      type="button"
      role="tab"
      id="calculator-tab-{part}"
      aria-selected={shown === part}
      aria-controls="calculator-part"
      onclick={() => show(part)}>{t(part)}</button
    >
  {/each}
</div>
<div id="calculator-part" role="tabpanel" aria-labelledby="calculator-tab-{shown}">
  <Shown />
</div>
