<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { isData, type Data } from '@gladoffice/site-content/data'
  import { readEntry, same } from '@gladoffice/site-content/entry'
  import { readRichText, SOURCE } from '@gladoffice/site-content/rich-text'
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal } from '@gladoffice/ui/modal'
  import { untrack } from 'svelte'
  import { differencesOf } from './differences'
  import type { EntryForm } from './entry.svelte'
  import { t } from './strings'
  import { mountVisual } from './visual'

  /**
   * The file is another one on GitHub than the one that was edited: both versions as they look
   * (docs/spec/site-content.md, 1, Questions)
   */
  let {
    form,
    title,
    onkeep,
    ondrop,
  }: { form: EntryForm; title: string; onkeep: () => void; ondrop: () => void } = $props()

  const uid = $props.id()
  const { theirs = '', sha } = untrack(() => form.conflict!)
  const { places, content } = untrack(() => form)
  const mine = untrack(() => {
    try {
      return form.written()
    } catch {
      return ''
    }
  })
  /** the values of both; none for a text, or when the other cannot be read */
  const values = untrack(() => {
    if (form.text !== undefined || !isData(form.values)) return undefined
    try {
      const other = readEntry(theirs, content)
      return isData(other) ? { mine: form.values as Data, theirs: other } : undefined
    } catch {
      return undefined
    }
  })
  let source = $state(!values)
  const later = () => (form.conflict = undefined)

  const said = (value: unknown): string => {
    if (typeof value === 'boolean') return t(value ? 'yes' : 'no')
    if (Array.isArray(value) && value.every((each) => typeof each !== 'object'))
      return value.join(', ')
    return typeof value === 'object' && value ? JSON.stringify(value) : String(value ?? '') || '–'
  }
  const { code } = untrack(() => form)
  const both = (name: string, code: string | undefined) =>
    [values?.mine[name], values?.theirs[name]].map((value) =>
      code && isData(value) ? value[code] : value,
    )
  /** all that differs, but for the text that is drawn below */
  const fields = $derived.by(() => {
    const configured = new Map(content.fields.map((field) => [field.name, field]))
    const names = new Set([
      ...configured.keys(),
      ...Object.keys({ ...values?.mine, ...values?.theirs }),
    ])
    return [...names].flatMap((name) => {
      const field = configured.get(name)
      const label = field?.label || name
      const { locales } = content
      const parts =
        field?.localized && locales?.scheme === 'fields'
          ? locales.codes.map((each) => ({ code: each.code, label: `${label} (${each.label})` }))
          : [{ code: undefined, label }]
      return parts.flatMap(({ code: its, label }) => {
        const [mine, theirs] = both(name, its)
        const drawn = name === places.text?.name && (!its || its === code)
        return drawn || same(mine, theirs)
          ? []
          : [{ label, mine: said(mine), theirs: said(theirs) }]
      })
    })
  })

  const documents = untrack(() =>
    places.text && values
      ? Promise.all(
          both(places.text.name, places.text.localized ? code : undefined).map((value) =>
            readRichText(String(value ?? '')),
          ),
        )
      : null,
  )
  /** the text as it looks: nothing of the repository runs */
  const text = (own: 'mine' | 'theirs', label: string) => (element: HTMLElement) => {
    let gone = false
    let made: Awaited<ReturnType<typeof mountVisual>> | undefined
    documents
      ?.then(async ([mine, theirs]) => {
        const [document, other] = (own === 'mine' ? [mine!, theirs!] : [theirs!, mine!]).map(
          (each) => each.document,
        )
        if (gone) return
        made = await mountVisual({
          element,
          document: document!,
          attributes: { 'aria-label': label },
          source: { type: SOURCE, label: t('keptAsSource') },
          picture: (address) => form.site.picture(address, form.files),
          differences: differencesOf(document!, other!),
        })
        if (gone) made.destroy()
      })
      // a text past the limits is shown as it is
      .catch(() => (source = true))
    return () => {
      gone = true
      made?.destroy()
    }
  }
</script>

{#snippet version(own: 'mine' | 'theirs', name: string, note: string)}
  <section>
    <h3>{name} <span class="note">{note}</span></h3>
    {#if source}
      {@const [text, other] = own === 'mine' ? [mine, theirs] : [theirs, mine]}
      {@const known = new Set(other.split(/\r?\n/))}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <pre
        class="paper code"
        tabindex="0">{#each text.split(/\r?\n/) as line, i (i)}{#if known.has(line)}{line}{:else}<mark
              >{line}</mark
            >{/if}<br />{/each}</pre>
    {:else}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="paper" tabindex="0" role="region" aria-label={name}>
        {#each fields as field (field.label)}
          <p class="value">
            <span class="note">{field.label}</span><mark><bdi>{field[own]}</bdi></mark>
          </p>
        {/each}
        {#if places.text}<div {@attach text(own, name)}></div>{/if}
      </div>
    {/if}
  </section>
{/snippet}

<dialog
  use:modal={later}
  {@attach dialogFrameStyles}
  class="gladoffice-dialog"
  aria-labelledby="{uid}-title"
  aria-describedby="{uid}-about"
  data-content-conflict
>
  <h2 id="{uid}-title">{t(sha ? 'othersChanged' : 'othersDeleted', { title })}</h2>
  <p class="about" id="{uid}-about">{t(sha ? 'othersChangedAbout' : 'othersDeletedAbout')}</p>
  {#if sha}
    <div class="versions">
      {@render version('mine', t('yourVersion'), t('notPublishedYet'))}
      {@render version('theirs', t('otherVersion'), t('onGithubNow'))}
    </div>
  {/if}
  <div class="actions">
    {#if sha && values}
      <button type="button" class="link" onclick={() => (source = !source)} data-content-source
        >{t(source ? 'hideSource' : 'showSource')}</button
      >
    {/if}
    <span></span>
    <button type="button" class="button quiet" data-autofocus onclick={later}
      >{t('decideLater')}</button
    >
    <button
      type="button"
      class="button"
      data-content-theirs
      onclick={sha ? () => form.takeTheirs() : ondrop}
      >{t(sha ? 'useTheirs' : 'discardMine')}</button
    >
    <button type="button" class="button primary" data-content-mine onclick={onkeep}
      >{t(sha ? 'useMine' : 'saveAgain')}</button
    >
  </div>
  {#if sha}<p class="note">{t('mineStays')}</p>{/if}
</dialog>

<style>
  dialog {
    width: min(1000px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    padding: 28px;
    overflow: auto;
  }
  .about {
    margin: var(--space-3) 0 var(--space-6);
    color: var(--text-secondary);
  }
  .versions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-5);
  }
  section {
    min-width: 0;
  }
  h3 {
    margin: 0 0 var(--space-3);
    font-size: 14px;
    font-weight: 600;
  }
  h3 .note {
    margin-inline-start: var(--space-3);
    font-weight: 400;
  }
  .paper {
    box-sizing: border-box;
    height: min(46vh, 420px);
    margin: 0;
    padding: var(--space-5) 20px;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    font-size: 15px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  .code {
    font-size: 13px;
    white-space: pre-wrap;
  }
  .value {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    margin: 0 0 var(--space-4);
  }
  .paper :global {
    :is(p, ul, ol, blockquote, pre, table) {
      margin: 0 0 0.9em;
    }
    :is(h1, h2, h3, h4) {
      margin: 1em 0 0.4em;
    }
    img {
      max-width: 100%;
    }
    :is(mark, [data-differs]) {
      padding: 1px 3px;
      margin-inline: -3px;
      border-radius: 3px;
      background: color-mix(in srgb, var(--search-hit-bg) 60%, transparent);
      box-decoration-break: clone;
      color: inherit;
    }
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-6) 0 var(--space-4);
  }
  .actions .link {
    align-self: center;
  }
  .actions span {
    flex: 1;
  }
  .actions + .note {
    text-align: end;
  }
  @media (max-width: 760px) {
    dialog {
      padding: 20px;
    }
    .versions {
      grid-template-columns: 1fr;
    }
    .paper {
      height: auto;
      max-height: 24dvh;
    }
    /* the choice stays in view under the two texts */
    .actions {
      position: sticky;
      bottom: -20px;
      flex-direction: column-reverse;
      align-items: stretch;
      margin: var(--space-4) -20px -20px;
      padding: var(--space-4) 20px 20px;
      border-top: 1px solid var(--border);
      background: var(--surface);
    }
    .actions span,
    .actions + .note {
      display: none;
    }
  }
</style>
