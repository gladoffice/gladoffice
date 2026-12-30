<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- "Use a recipe" on the Batch convert page (docs/spec/conversions.md, 10.9), loaded when it is
     chosen: the saved recipes, the steps with their options, a recipe's file and link. It
     tells the page what to run with `onchange`; the page runs it. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { OfficeFile } from '@gladoffice/platform'
  import { bytesToDataUrl } from '@gladoffice/platform/base64'
  import { allTargetExtensions, targetsFor } from '@gladoffice/platform/conversions'
  import { copyText } from '@gladoffice/platform/error-report'
  import { localPrefKept, readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
  import { sniffMagic } from '@gladoffice/platform/magic'
  import {
    checkRecipe,
    completeStep,
    incompleteStep,
    isLogo,
    optionRules,
    readRecipe,
    recipeFromLink,
    recipeKind,
    recipeText,
    recipeToLink,
    RECIPE_LIMITS,
    RECIPE_STEPS,
    RECIPE_SUFFIX,
    RECIPE_VERSION,
    RecipeError,
    STEP_NAMES,
    type OptionRule,
    type Recipe,
    type RecipeStep,
    type RecipeValue,
    type StepName,
  } from '@gladoffice/platform/recipes'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { platform } from '@gladoffice/platform'
  import { OCR_LANGUAGES } from '@gladoffice/i18n/ocr-languages'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { targetName } from '../convert-plan'
  import { icon } from '../icons'
  import { saveFormatLabel } from '../save-format-label'
  import { recipeName, recipeWord as w } from './recipe-strings'

  let {
    link,
    disabled = false,
    onchange,
    exportFile,
  }: {
    /** the `recipe` of the page's address */
    link?: string | undefined
    disabled?: boolean
    /** the steps that can run now; undefined while there are none or one lacks its text or logo */
    onchange: (steps: readonly RecipeStep[] | undefined) => void
    exportFile: (file: OfficeFile) => Promise<boolean>
  } = $props()

  const KEY = 'gladoffice.convert.recipes'
  /** the saved recipes; one an older or a damaged storage holds that does not pass is left out */
  function stored(): Recipe[] {
    try {
      const list: unknown = JSON.parse(readLocalPref(KEY) ?? '[]')
      return (Array.isArray(list) ? list : []).flatMap((raw) => {
        try {
          return [checkRecipe(raw)]
        } catch {
          return []
        }
      })
    } catch {
      return []
    }
  }

  let saved = $state.raw(stored())
  let picked = $state('')
  let name = $state('')
  let steps = $state.raw<RecipeStep[]>([])
  /** from a file or a link: said until it is saved or changed for another */
  let outside = $state(false)
  let message = $state('')
  let fileInput = $state<HTMLInputElement>()

  const missing = $derived(incompleteStep(steps))
  const kind = $derived(recipeKind(steps))
  const ends = $derived(steps.at(-1)?.step === 'export')
  const addable = $derived(
    STEP_NAMES.filter((step) => {
      const takes = RECIPE_STEPS[step].kind
      return step === 'export' ? !ends : kind === 'any' || takes === kind
    }),
  )
  const formats = $derived([
    ...new Set(
      kind === 'any'
        ? allTargetExtensions()
        : targetsFor(kind === 'pdf' ? 'a.pdf' : 'a.png').flatMap(({ target }) =>
            target.via === 'ui' ? [] : [target.ext],
          ),
    ),
  ])
  const stepName = (step: StepName) => w(`step ${step}`)

  $effect(() => {
    const ready = steps.length && missing < 0 ? steps : undefined
    untrack(() => onchange(ready))
  })
  $effect(() => {
    const value = link
    if (value) untrack(() => take(() => recipeFromLink(value)))
  })

  function show(recipe: Recipe | undefined, from: 'saved' | 'outside'): void {
    picked = from === 'saved' && recipe ? recipe.name : ''
    name = recipe?.name ?? ''
    steps = recipe?.steps ?? []
    outside = from === 'outside'
    message = ''
  }
  function say(error: unknown): void {
    if (!(error instanceof RecipeError)) throw error
    message = error.code === 'invalid' ? w('invalid', { error: error.message }) : w(error.code)
  }
  function take(read: () => Recipe): void {
    try {
      show(read(), 'outside')
    } catch (error) {
      say(error)
    }
  }

  function add(step: StepName): void {
    const made = completeStep(step)
    if (step === 'export') made.options.to = formats.includes('pdf') ? 'pdf' : formats[0]!
    const at = ends ? steps.length - 1 : steps.length
    steps = [...steps.slice(0, at), made, ...steps.slice(at)]
  }
  /** whether a step may change places with the next one: an export stays last */
  const swaps = (index: number) =>
    index >= 0 && index < steps.length - 1 && steps[index + 1]!.step !== 'export'
  function swap(index: number, focus: 'up' | 'down', button: HTMLElement): void {
    const list = button.closest('ol')!
    const [first, second] = [steps[index]!, steps[index + 1]!]
    steps = [...steps.slice(0, index), second, first, ...steps.slice(index + 2)]
    // the moved step keeps the focus, on its other button when it reached the end
    requestAnimationFrame(() => {
      const row = list.children[focus === 'up' ? index : index + 1]
      const own = row?.querySelector<HTMLButtonElement>(`[data-recipe-${focus}]`)
      const other = row?.querySelector<HTMLButtonElement>(
        `[data-recipe-${focus === 'up' ? 'down' : 'up'}]`,
      )
      ;(own?.disabled ? other : own)?.focus()
    })
  }
  function set(index: number, option: string, value: RecipeValue): void {
    const { step, options } = steps[index]!
    const changed = completeStep(step, { ...options, [option]: value })
    steps = steps.map((entry, at) => (at === index ? changed : entry))
  }
  function setNumber(index: number, option: string, rule: OptionRule, field: HTMLInputElement) {
    if (rule.type !== 'number') return
    const given = field.value.trim() === '' ? NaN : Math.round(Number(field.value))
    const value = Number.isFinite(given)
      ? Math.min(rule.max, Math.max(rule.min, given))
      : (steps[index]!.options[option] as number)
    field.value = String(value)
    set(index, option, value)
  }
  async function setLogo(index: number, field: HTMLInputElement): Promise<void> {
    const file = field.files?.[0]
    field.value = ''
    if (!file) return
    const bytes = file.size <= RECIPE_LIMITS.logo && new Uint8Array(await file.arrayBuffer())
    const type = bytes && sniffMagic(bytes)?.id
    const url = bytes ? bytesToDataUrl(bytes, `image/${type}`) : ''
    message = isLogo(url) ? '' : w('logoRefused')
    if (isLogo(url)) set(index, 'logo', url)
  }

  /** the form as a recipe, or undefined with what is wrong said */
  function recipe(): Recipe | undefined {
    message = ''
    try {
      return checkRecipe({ version: RECIPE_VERSION, name: name.trim() || w('recipe'), steps })
    } catch (error) {
      say(error)
      return undefined
    }
  }
  function store(list: Recipe[]): boolean {
    writeLocalPref(KEY, JSON.stringify(list))
    saved = list
    const kept = localPrefKept(KEY)
    if (!kept) message = w('notStored')
    return kept
  }
  function save(): void {
    const made = recipe()
    if (!made) return
    const others = saved.filter((entry) => entry.name !== made.name)
    if (!store([...others, made])) return
    show(made, 'saved')
    message = w('saved')
  }
  function remove(): void {
    // its steps stay in the form, so a wrong Delete is undone by Save
    store(saved.filter((entry) => entry.name !== picked))
    picked = ''
  }
  async function saveFile(): Promise<void> {
    const made = recipe()
    if (!made) return
    await exportFile({
      id: crypto.randomUUID(),
      name: made.name + RECIPE_SUFFIX,
      bytes: new TextEncoder().encode(recipeText(made)),
      mimeType: 'application/json',
      lastModified: Date.now(),
    })
  }
  async function openFile(): Promise<void> {
    const file = fileInput?.files?.[0]
    if (fileInput) fileInput.value = ''
    if (!file) return
    // its size is checked before it is read
    const text = file.size > RECIPE_LIMITS.bytes ? undefined : await file.text()
    take(() => {
      if (text === undefined) throw new RecipeError('too-large', '')
      return readRecipe(text)
    })
  }
  async function copyLink(): Promise<void> {
    const made = recipe()
    if (!made) return
    const page =
      platform.app === 'desktop'
        ? 'https://gladoffice.com/'
        : `${location.origin}${location.pathname}`
    const copied = await copyText(`${page}#/convert?recipe=${recipeToLink(made)}`)
    const logo = made.steps.some(({ options }) => options.logo)
    message = w(!copied ? 'linkFailed' : logo ? 'linkNoLogo' : 'linkCopied')
  }
</script>

<div class="recipe" data-recipe>
  <div class="recipe-field">
    <span id="recipe-picked">{w('recipe')}</span>
    <Select
      value={picked}
      labelledby="recipe-picked"
      options={[
        { value: '', label: w('newRecipe') },
        ...saved.map((entry) => ({ value: entry.name, label: entry.name })),
      ]}
      {disabled}
      onchange={(event) => {
        const value = event.currentTarget.value
        show(
          saved.find((entry) => entry.name === value),
          'saved',
        )
      }}
      data-recipe-picked=""
    />
    <button
      type="button"
      class="recipe-button"
      {disabled}
      onclick={() => fileInput?.click()}
      data-recipe-open>{w('openFile')}</button
    >
    <input
      bind:this={fileInput}
      type="file"
      accept=".json,application/json"
      hidden
      onchange={openFile}
      data-recipe-file
    />
  </div>
  {#if outside}<p class="recipe-note" data-recipe-outside>{w('fromOutside')}</p>{/if}
  <label class="recipe-field"
    ><span>{w('name')}</span>
    <input
      type="text"
      maxlength={RECIPE_LIMITS.name}
      {disabled}
      bind:value={name}
      data-recipe-name
    /></label
  >
  {#if steps.length}
    <ol class="recipe-steps" aria-label={w('steps')}>
      {#each steps as { step, options }, index (index)}
        <li data-recipe-step={step}>
          <div class="recipe-head">
            <span class="recipe-title">{index + 1}. {stepName(step)}</span>
            <button
              type="button"
              class="icon-button recipe-up"
              disabled={disabled || !swaps(index - 1)}
              aria-label={w('moveUp', { step: stepName(step) })}
              title={w('moveUp', { step: stepName(step) })}
              onclick={(event) => swap(index - 1, 'up', event.currentTarget)}
              data-recipe-up>{@html trustedHtml(icon('arrowLeft'))}</button
            >
            <button
              type="button"
              class="icon-button recipe-down"
              disabled={disabled || !swaps(index)}
              aria-label={w('moveDown', { step: stepName(step) })}
              title={w('moveDown', { step: stepName(step) })}
              onclick={(event) => swap(index, 'down', event.currentTarget)}
              data-recipe-down>{@html trustedHtml(icon('arrowLeft'))}</button
            >
            <button
              type="button"
              class="icon-button"
              {disabled}
              aria-label={w('remove', { step: stepName(step) })}
              title={w('remove', { step: stepName(step) })}
              onclick={() => (steps = steps.filter((_, at) => at !== index))}
              data-recipe-remove>{@html trustedHtml(icon('close'))}</button
            >
          </div>
          {#each Object.entries(optionRules(step)).filter(([option]) => option in options) as [option, rule] (option)}
            {@const id = `recipe-${index}-${option}`}
            {@const value = options[option]!}
            <div class="recipe-field" data-recipe-option={option}>
              <span id="{id}-label">{recipeName('option', option)}</span>
              {#if rule.type === 'number'}
                <UnitBox unit={rule.unit ?? ''}>
                  {#snippet children(unitId)}
                    <input
                      type="number"
                      min={rule.min}
                      max={rule.max}
                      aria-labelledby="{id}-label"
                      aria-describedby={unitId}
                      {disabled}
                      value={value as number}
                      onchange={(event) => setNumber(index, option, rule, event.currentTarget)}
                    />
                  {/snippet}
                </UnitBox>
              {:else if rule.type === 'text'}
                <input
                  type="text"
                  maxlength={rule.max}
                  aria-labelledby="{id}-label"
                  {disabled}
                  value={value as string}
                  oninput={(event) => set(index, option, event.currentTarget.value)}
                />
              {:else if rule.type === 'color'}
                <ColorDropdown
                  label={recipeName('option', option)}
                  value={value as string}
                  live={false}
                  {disabled}
                  onPick={(hex) => hex && set(index, option, hex)}
                />
              {:else if rule.type === 'logo'}
                {#if value}<img class="recipe-logo" src={value as string} alt="" />{/if}
                <!-- a label opens the hidden file field, by pointer and, focused, by keyboard -->
                <label class="recipe-button"
                  >{w('chooseLogo')}<input
                    type="file"
                    class="recipe-pick"
                    accept="image/png,image/jpeg,image/webp"
                    {disabled}
                    onchange={(event) => void setLogo(index, event.currentTarget)}
                  /></label
                >
              {:else if rule.type === 'languages'}
                {@const [first, second = ''] = value as string[]}
                <Select
                  value={first}
                  labelledby="{id}-label"
                  options={OCR_LANGUAGES.map(({ code, name }) => ({ value: code, label: name }))}
                  {disabled}
                  onchange={({ currentTarget }) =>
                    set(index, option, [...new Set([currentTarget.value, second].filter(Boolean))])}
                />
                <Select
                  value={second}
                  label={w('secondLanguage')}
                  options={[
                    { value: '', label: w('none') },
                    ...OCR_LANGUAGES.filter(({ code }) => code !== first).map(({ code, name }) => ({
                      value: code,
                      label: name,
                    })),
                  ]}
                  {disabled}
                  onchange={({ currentTarget }) =>
                    set(index, option, [first!, currentTarget.value].filter(Boolean))}
                />
              {:else}
                <Select
                  value={value as string}
                  labelledby="{id}-label"
                  options={rule.type === 'target'
                    ? formats.map((ext) => ({
                        value: ext,
                        label: targetName(ext, [], saveFormatLabel),
                      }))
                    : rule.values.map((id) => ({ value: id, label: recipeName('value', id) }))}
                  {disabled}
                  onchange={({ currentTarget }) => set(index, option, currentTarget.value)}
                />
              {/if}
            </div>
          {/each}
        </li>
      {/each}
    </ol>
  {/if}
  <div class="recipe-field">
    <Select
      value=""
      action
      label={w('addStep')}
      options={[
        { value: '', label: w('addStep'), disabled: true },
        ...addable.map((step) => ({ value: step, label: stepName(step) })),
      ]}
      disabled={disabled || steps.length >= RECIPE_LIMITS.steps || !addable.length}
      onchange={(event) => add(event.currentTarget.value as StepName)}
      data-recipe-add=""
    />
  </div>
  {#if missing >= 0}
    <p class="recipe-note" data-recipe-missing>{w('incomplete', { n: missing + 1 })}</p>
  {/if}
  <div class="recipe-field">
    {#each [['save', save], ['saveFile', saveFile], ['copyLink', copyLink]] as const as [id, act] (id)}
      <button
        type="button"
        class="recipe-button"
        disabled={disabled || !steps.length}
        onclick={() => void act()}
        data-recipe-act={id}>{w(id)}</button
      >
    {/each}
    {#if picked}
      <button
        type="button"
        class="recipe-button"
        {disabled}
        onclick={remove}
        data-recipe-act="delete">{w('delete')}</button
      >
    {/if}
  </div>
  <p class="recipe-note" role="status" data-recipe-message>{message}</p>
</div>

<style>
  .recipe {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .recipe-field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    max-width: 100%;
  }
  .recipe-field > span:first-child {
    min-width: 96px;
  }
  .recipe-field input[type='text'] {
    flex: 1 1 200px;
    min-width: 0;
    max-width: 360px;
  }
  .recipe-field input[type='number'] {
    width: 6em;
  }
  .recipe-steps {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--border);
    border-radius: 11px;
    background: var(--surface);
  }
  .recipe-steps li {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 6px 6px 10px 12px;
  }
  .recipe-steps li + li {
    border-top: 1px solid var(--border);
  }
  .recipe-head {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .recipe-title {
    flex: 1;
    min-width: 0;
    font-weight: 500;
  }
  .recipe-head .icon-button {
    cursor: pointer;
  }
  .recipe-head .icon-button:disabled {
    cursor: default;
    opacity: 0.35;
  }
  .recipe-up :global(svg) {
    transform: rotate(90deg);
  }
  .recipe-down :global(svg) {
    transform: rotate(-90deg);
  }
  .recipe-button {
    position: relative;
    padding: 6px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .recipe-button:hover:not(:disabled) {
    border-color: var(--border-hover);
    background: var(--bg-hover-subtle);
  }
  .recipe-button:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .recipe-pick {
    position: absolute;
    inset: 0;
    width: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .recipe-logo {
    max-width: 96px;
    max-height: 40px;
    object-fit: contain;
  }
  .recipe-note {
    margin: 0;
    color: var(--text-secondary);
  }
  .recipe-note:empty {
    display: none;
  }
</style>
