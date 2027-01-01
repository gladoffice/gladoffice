<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A number typed as the interface language writes it, and what is wrong with it. -->
<script lang="ts">
  import { readNumber } from '@gladoffice/tools-core/calc'
  import { currentLang } from '../../i18n/runtime.svelte'
  import { t } from './strings'

  let {
    label,
    value = $bindable(),
    example,
    problem = '',
  }: {
    label: string
    value: string
    /** shown while the field is empty */
    example: string
    /** what is wrong with a number that can be read */
    problem?: string
  } = $props()

  const id = $props.id()
  const wrong = $derived(
    value.trim() && !readNumber(value, currentLang()) ? t('notANumber') : problem,
  )
</script>

<div class="tool-field">
  <label for={id}>{label}</label>
  <input
    {id}
    type="text"
    inputmode="decimal"
    dir="ltr"
    autocomplete="off"
    placeholder={example}
    aria-invalid={wrong ? true : undefined}
    aria-describedby="{id}-problem"
    bind:value
  />
  <p class="tool-failure" id="{id}-problem">{wrong}</p>
</div>

<style>
  input {
    width: 100%;
    font-variant-numeric: tabular-nums;
  }
  :global([dir='rtl']) input {
    text-align: right;
  }
  p {
    font-size: 14px;
  }
  p:empty {
    display: none;
  }
</style>
