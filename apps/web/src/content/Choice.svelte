<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" generics="T extends string">
  /** One of a few ways, each with a sentence about it (docs/spec/site-content.md, 1, A) */
  let {
    label,
    options,
    value = $bindable(),
  }: {
    label: string
    options: { value: T; title: string; about: string; mark?: string }[]
    value: T
  } = $props()

  const name = $props.id()
</script>

<fieldset aria-label={label}>
  {#each options as option (option.value)}
    <label>
      <input type="radio" {name} value={option.value} bind:group={value} />
      <span>
        <strong>{option.title}</strong>
        {#if option.mark}<span class="mark">{option.mark}</span>{/if}
        <span class="about">{option.about}</span>
      </span>
    </label>
  {/each}
</fieldset>

<style>
  fieldset {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-4);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  label {
    display: flex;
    gap: var(--space-4);
    padding: var(--space-5);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    cursor: pointer;
  }
  label:hover {
    background: var(--hover);
  }
  label:has(:checked) {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  input {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 3px 0 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  strong {
    font-weight: 600;
  }
  .mark {
    /* a run of its own: beside a Latin name in Arabic the gap stays between the two */
    display: inline-block;
    margin-inline-start: var(--space-3);
    color: var(--accent);
    font-size: 12px;
  }
  .about {
    display: block;
    margin-top: var(--space-2);
    color: var(--text-secondary);
  }
  @media (max-width: 760px) {
    fieldset {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
