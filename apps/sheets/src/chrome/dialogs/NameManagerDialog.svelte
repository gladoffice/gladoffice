<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- The Name Manager, minimal: list, add, edit (name and refers-to) and delete.
     Scope is chosen at creation and cannot change afterwards. -->
<script lang="ts">
  import type { DefinedNameAction, DefinedNameRow } from '../../renderer/dialog-models'
  import { getChrome } from '../context'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import Dialog from './Dialog.svelte'

  const chrome = getChrome()
  const t = $derived(chrome.t)
  let data = $state.raw(chrome.actions.definedNames())
  let selected: DefinedNameRow | null = $state.raw(null)
  let name = $state('')
  let ref = $state('')
  let scope = $state('')
  let error: string | null = $state(null)

  function pick(row: DefinedNameRow): void {
    selected = row
    name = row.name
    ref = row.ref
    error = null
  }
  function reset(): void {
    selected = null
    name = ''
    ref = ''
  }
  function run(action: DefinedNameAction): void {
    error = chrome.actions.definedNameAction(action)
    data = chrome.actions.definedNames()
    if (error === null) reset()
  }
</script>

<Dialog
  label={t('dlgNmTitle')}
  className="name-manager-dialog"
  onClose={chrome.closeDialog}
  title={t('dlgNmTitle')}
>
  <section class="dialog-body">
    <table class="name-manager-table">
      <thead>
        <tr>
          <th>{t('dlgNmName')}</th>
          <th>{t('dlgNmRefersTo')}</th>
          <th>{t('dlgNmScope')}</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#if data.names.length === 0}
          <tr><td colspan="4" class="name-manager-empty">{t('dlgNmNoNames')}</td></tr>
        {/if}
        {#each data.names as row (`${row.scopeSheetId ?? ''}!${row.name}`)}
          {@const isSelected =
            selected?.name === row.name && selected.scopeSheetId === row.scopeSheetId}
          <!-- The name is the row's keyboard control; a click elsewhere on the row picks it too. -->
          <tr class:selected={isSelected} onclick={() => pick(row)}>
            <td
              ><button
                type="button"
                class="name-manager-pick"
                title={row.name}
                aria-pressed={isSelected}>{row.name}</button
              ></td
            >
            <td title={row.ref}>{row.ref}</td>
            <td>{row.scopeLabel}</td>
            <td>
              <button
                data-tip={t('dlgNmDeleteName')}
                aria-label={t('dlgNmDeleteName')}
                onclick={(event) => {
                  event.stopPropagation()
                  run({ kind: 'remove', name: row.name, scopeSheetId: row.scopeSheetId })
                }}>🗑</button
              >
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="dialog-grid">
      <label>
        {t('dlgNmName')}
        <input bind:value={name} placeholder="MyRange" />
      </label>
      <label>
        {t('dlgNmRefersTo')}
        <input bind:value={ref} placeholder="=Sheet1!$A$1:$B$9" />
      </label>
      {#if selected === null}
        <label>
          {t('dlgNmScope')}
          <Dropdown
            ariaLabel={t('dlgNmScope')}
            value={scope}
            options={[
              { value: '', label: t('dlgNmWorkbook') },
              ...data.sheets.map((sheet) => ({ value: sheet.id, label: sheet.name })),
            ]}
            onPick={(value) => (scope = value)}
          />
        </label>
      {/if}
    </div>
    {#if error}<p class="dialog-note dialog-error" role="alert">{error}</p>{/if}
  </section>
  <footer class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgClose')}</button>
    {#if selected !== null}
      <button
        onclick={() => {
          reset()
          error = null
        }}>{t('dlgNmNew')}</button
      >
    {/if}
    <button
      class="gladoffice-dialog-primary"
      disabled={name.trim() === '' ||
        ref.trim() === '' ||
        (selected && name === selected.name && ref === selected.ref)}
      onclick={() =>
        run(
          selected === null
            ? { kind: 'add', name: name.trim(), ref: ref.trim(), sheetId: scope || null }
            : {
                kind: 'update',
                originalName: selected.name,
                scopeSheetId: selected.scopeSheetId,
                name: name.trim(),
                ref: ref.trim(),
              },
        )}
    >
      {selected === null ? t('dlgNmAdd') : t('dlgNmUpdate')}
    </button>
  </footer>
</Dialog>
