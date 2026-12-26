<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Lyrics menu of the Marks tab (docs/spec/music/editor.md, Lyrics entry › Lyric versions). -->
<script lang="ts">
  import type { MusicDoc } from '@gladoffice/music-core'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import {
    LYRIC_LANGS,
    languageName,
    lyricLangOf,
    newVersionOps,
    versionLabel,
  } from './lyric-versions'
  import type { MusicKey } from './strings'

  let {
    doc,
    lang,
    t,
    apply,
  }: {
    doc: MusicDoc
    /** the interface language: the languages' names, a new version's first language */
    lang: string
    t: (key: MusicKey) => string
    /** run ops as one undoable step; false when they were refused */
    apply: (ops: unknown[]) => boolean
  } = $props()
  const uid = $props.id()

  const versions = $derived(Object.entries(doc.lyrics?.versions ?? {}))
  const shown = $derived(doc.lyrics?.default ?? '')
  /**
   * the form under the menu: a new version, or a version renamed (its id kept from when the
   * form opened); it closes when another version is shown
   */
  let editing = $state<{ kind: 'new' } | { kind: 'rename'; version: string } | null>(null)
  let formLang = $state('')
  /** the language chosen in the form (the list keeps the one it opened with) */
  let chosenLang = $state('')
  let formName = $state('')
  $effect(() => {
    if (editing?.kind === 'rename' && editing.version !== shown) editing = null
  })

  // the actions' values start with ":", which no version id has (Lyric versions)
  function choose(event: Event & { currentTarget: HTMLButtonElement }): void {
    // an action Select: the menu always shows the version shown; an action is not a place to stay
    const value = event.currentTarget.value
    if (value === ':new' || value === ':rename') {
      const current = doc.lyrics?.versions[shown]
      editing = value === ':rename' ? { kind: 'rename', version: shown } : { kind: 'new' }
      formLang = value === ':rename' && current ? current.lang : lyricLangOf(lang)
      chosenLang = formLang
      formName = value === ':rename' ? (current?.name ?? '') : ''
    } else if (value === ':delete') {
      if (doc.lyrics) apply([{ op: 'deleteLyricVersion', version: shown }])
    } else if (value && value !== shown) apply([{ op: 'selectLyricVersion', version: value }])
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault()
    if (!editing) return
    const form = event.currentTarget as HTMLFormElement
    const name = form.querySelector('input')!.value
    if (editing.kind === 'new') {
      if (!apply(newVersionOps(doc, chosenLang, name))) return
    } else if (name !== formName || chosenLang !== formLang) {
      const op = {
        op: 'renameLyricVersion',
        version: editing.version,
        ...(chosenLang !== formLang && { lang: chosenLang }),
        ...(name !== formName && { name: name.trim() || null }),
      }
      if (!apply([op])) return
    }
    editing = null
  }

  /** the form's languages: the interface languages, and the shown version's own */
  const langs = $derived(LYRIC_LANGS.includes(formLang) ? LYRIC_LANGS : [formLang, ...LYRIC_LANGS])
</script>

<div class="music-field wide">
  <span id="{uid}-versions">{t('lyricsVersions')}</span>
  <LazySelect
    action
    class="music-lyric-versions"
    labelledby="{uid}-versions"
    value={shown}
    options={[
      ...(versions.length ? [] : [{ value: '', label: '—', disabled: true }]),
      ...versions.map(([id, version]) => ({ value: id, label: versionLabel(version, lang) })),
      { value: ':new', label: t('lyricsNewVersion') },
      ...(versions.length
        ? [
            { value: ':rename', label: t('lyricsRenameVersion') },
            { value: ':delete', label: t('lyricsDeleteVersion') },
          ]
        : []),
    ]}
    onchange={choose}
    data-command="music.lyricVersions"
  />
</div>
{#if editing}
  <form class="music-lyric-version-form" onsubmit={submit}>
    <div class="music-field wide">
      <span id="{uid}-lang">{t('lyricsVersionLanguage')}</span>
      <LazySelect
        bind:value={chosenLang}
        labelledby="{uid}-lang"
        options={langs.map((code) => ({ value: code, label: languageName(code, lang) }))}
      />
    </div>
    <label class="music-field wide">
      <span>{t('lyricsVersionName')}</span>
      <input type="text" maxlength="64" value={formName} />
    </label>
    <div class="music-marks-row">
      <button type="submit" class="music-tool">{t('apply')}</button>
      <button type="button" class="music-tool" onclick={() => (editing = null)}
        >{t('cancel')}</button
      >
    </div>
  </form>
{/if}
