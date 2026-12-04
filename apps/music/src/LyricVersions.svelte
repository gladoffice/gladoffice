<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Lyrics menu of the Marks tab (docs/spec/music/editor.md, Lyrics entry › Lyric versions). -->
<script lang="ts">
  import type { MusicDoc } from '@gladoffice/music-core'
  import {
    LYRIC_LANGS,
    languageName,
    lyricLangOf,
    newVersionOps,
    renameVersionOps,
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

  const versions = $derived(Object.entries(doc.lyrics?.versions ?? {}))
  const shown = $derived(doc.lyrics?.default ?? '')
  /**
   * the form under the menu: a new version, or a version renamed (its id kept from when the
   * form opened); it closes when another version is shown
   */
  let editing = $state<{ kind: 'new' } | { kind: 'rename'; version: string } | null>(null)
  let formLang = $state('')
  let formName = $state('')
  $effect(() => {
    if (editing?.kind === 'rename' && editing.version !== shown) editing = null
  })

  // the actions' values start with ":", which no version id has (Lyric versions)
  function choose(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement
    const value = select.value
    // the menu always shows the version shown; an action is not a place to stay
    select.value = shown
    if (value === ':new' || value === ':rename') {
      const current = doc.lyrics?.versions[shown]
      editing = value === ':rename' ? { kind: 'rename', version: shown } : { kind: 'new' }
      formLang = value === ':rename' && current ? current.lang : lyricLangOf(lang)
      formName = value === ':rename' ? (current?.name ?? '') : ''
    } else if (value === ':delete') {
      if (doc.lyrics) apply([{ op: 'deleteLyricVersion', version: shown }])
    } else if (value && value !== shown) apply([{ op: 'selectLyricVersion', version: value }])
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault()
    if (!editing) return
    const form = event.currentTarget as HTMLFormElement
    const chosen = form.querySelector('select')!.value
    const name = form.querySelector('input')!.value
    const ops =
      editing.kind === 'rename'
        ? renameVersionOps(editing.version, chosen, name)
        : newVersionOps(doc, chosen, name)
    if (apply(ops)) editing = null
  }

  /** the form's languages: the interface languages, and the shown version's own */
  const langs = $derived(LYRIC_LANGS.includes(formLang) ? LYRIC_LANGS : [formLang, ...LYRIC_LANGS])
</script>

<label class="music-field wide">
  <span>{t('lyricsVersions')}</span>
  <select
    class="music-lyric-versions"
    value={shown}
    onchange={choose}
    data-command="music.lyricVersions"
  >
    {#if !versions.length}
      <option value="" disabled>—</option>
    {/if}
    {#each versions as [id, version] (id)}
      <option value={id}>{versionLabel(version, lang)}</option>
    {/each}
    <option value=":new">{t('lyricsNewVersion')}</option>
    {#if versions.length}
      <option value=":rename">{t('lyricsRenameVersion')}</option>
      <option value=":delete">{t('lyricsDeleteVersion')}</option>
    {/if}
  </select>
</label>
{#if editing}
  <form class="music-lyric-version-form" onsubmit={submit}>
    <label class="music-field wide">
      <span>{t('lyricsVersionLanguage')}</span>
      <select value={formLang}>
        {#each langs as code (code)}
          <option value={code}>{languageName(code, lang)}</option>
        {/each}
      </select>
    </label>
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
