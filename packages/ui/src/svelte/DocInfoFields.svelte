<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Document properties › Info (docs/spec/document-info.md, Editors): one labelled text field
     per Info field, the content of the Info section in every host's DocumentPropertiesDialog.
     Generic over the fields, so it carries no strings and no reader: each host gives the
     fields in its own language and the values it read, and gets every edit back. -->
<script lang="ts">
  let {
    fields,
    values,
    onChange,
  }: {
    /** in order: the field's id (`data-field`), its label, and whether it takes lines */
    fields: readonly { id: string; label: string; multiline?: boolean }[]
    /** the values the dialog opens with; an absent field is empty */
    values: Readonly<Record<string, string | undefined>>
    /** every edit: all fields' values as they now stand */
    onChange: (values: Record<string, string>) => void
  } = $props()

  const uid = $props.id()
  // the fields as edited; filled once, from the values the dialog opened with
  // svelte-ignore state_referenced_locally
  const edited: Record<string, string> = $state(
    Object.fromEntries(fields.map((field) => [field.id, values[field.id] ?? ''])),
  )
  const changed = () => onChange({ ...edited })
</script>

<div class="doc-info-fields">
  {#each fields as field (field.id)}
    <label for="{uid}-{field.id}">{field.label}</label>
    {#if field.multiline}
      <textarea
        id="{uid}-{field.id}"
        data-field={field.id}
        rows="3"
        bind:value={edited[field.id]}
        oninput={changed}></textarea>
    {:else}
      <input
        id="{uid}-{field.id}"
        type="text"
        data-field={field.id}
        bind:value={edited[field.id]}
        oninput={changed}
      />
    {/if}
  {/each}
</div>

<style>
  .doc-info-fields {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
  .doc-info-fields textarea {
    resize: vertical;
    align-self: stretch;
  }
  .doc-info-fields label:has(+ textarea) {
    align-self: start;
    padding-top: var(--space-1);
  }
</style>
