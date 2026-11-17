<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { fontStack } from '@gladoffice/fonts/fallback'
  import type { FormControlElement } from '../../types'
  import { calcLive } from '../../calc/live.svelte'
  import { isNumberInput } from '../../calc/model'
  import { mediaIsStill } from '../../media/playing.svelte'

  let { el }: { el: FormControlElement } = $props()
  /**
   * In the show a number input takes typing (docs/spec/editors/presentation.md,
   * Interactive slides); thumbnails stay pictures.
   */
  const show = mediaIsStill() ? undefined : calcLive()
  const live = $derived(show && isNumberInput(el) ? show : undefined)
  const id = $derived(`form-${el.id}`)
  const toggle = $derived(el.control === 'checkbox' || el.control === 'radio')
  const fieldStyle = $derived(
    `border-radius:${el.radius}px;box-sizing:border-box;display:block;min-width:0;min-height:0;width:100%;height:100%;flex:1;margin:0;` +
      `padding:.5em .65em;font:inherit;color:inherit;background-color:${el.fill};` +
      `border:${el.strokeWidth}px solid ${el.stroke};` +
      `line-height:1.25;resize:none`,
  )
</script>

<!-- The design is selectable as one element; only an exported page (and a number input in
     the show) accepts form input. `inert` as an attribute: a bound `inert` sets only the
     property. -->
<div
  class="artboard-form"
  {@attach (node) => void node.toggleAttribute('inert', !live)}
  data-show-input={live ? '' : undefined}
  style:width="100%"
  style:height="100%"
  style:pointer-events={live ? 'auto' : 'none'}
  style:font-family={fontStack(el.fontFamily)}
  style:font-size="{el.fontSize}px"
  style:font-weight={el.fontWeight}
  style:line-height="1.25"
  style:color={el.color}
>
  {#if el.control === 'button'}
    <button {id} type="button" name={el.fieldName} value={el.value} style={fieldStyle}
      >{el.label}</button
    >
  {:else}
    <label
      for={id}
      style="display:flex;width:100%;height:100%;gap:.35em;{toggle
        ? 'align-items:center'
        : 'flex-direction:column'}"
    >
      {#if toggle}
        <input
          {id}
          type={el.control}
          name={el.fieldName}
          value={el.value}
          checked={el.checked}
          style="appearance:auto;accent-color:{el.color};width:1em;height:1em;flex-shrink:0;margin:0"
        />
        <span>{el.label}</span>
      {:else}
        <span style="flex-shrink:0">{el.label}</span>
        {#if el.control === 'textarea'}
          <textarea
            {id}
            name={el.fieldName}
            placeholder={el.placeholder}
            value={el.value}
            style={fieldStyle}></textarea>
        {:else if el.control === 'select'}
          <select
            {id}
            name={el.fieldName}
            value={el.options.includes(el.value) ? el.value : el.options[0]}
            style={fieldStyle}
          >
            {#each el.options as option, i (i)}<option value={option}>{option}</option>{/each}
          </select>
        {:else}
          <input
            {id}
            type={el.control}
            name={el.fieldName}
            placeholder={el.placeholder}
            value={live && isNumberInput(el) ? live.value(el) : el.value}
            step={el.control === 'number' ? el.step : undefined}
            min={el.control === 'number' ? el.min : undefined}
            max={el.control === 'number' ? el.max : undefined}
            style="{fieldStyle}{live ? ';cursor:text' : ''}"
            oninput={live
              ? (e) => live.type(el.fieldName, (e.currentTarget as HTMLInputElement).value)
              : undefined}
          />
        {/if}
      {/if}
    </label>
  {/if}
</div>

<style>
  input[type='number']::-webkit-inner-spin-button {
    opacity: 1;
  }
</style>
