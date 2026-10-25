<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    BPM_RANGE,
    DEFAULT_COMPRESSION,
    MASTER_RANGES,
    MIX_RANGES,
    PRESET_GROUPS,
    REVERB_RANGES,
    effectiveParams,
    paramSpecs,
    type DrumPattern,
    type Track,
  } from '@gladoffice/music-core'
  import type { MusicController } from './controller.svelte'
  import {
    KEYS,
    TIME_SIGNATURES,
    groupLabel,
    keyLabel,
    paramLabel,
    presetLabel,
    roleLabel,
    trackName,
  } from './names'
  import { translate, type MusicKey, type MusicStrings } from './strings'
  import MarksPanel from './MarksPanel.svelte'
  import type { MarkOp, MarkTarget } from './marks'
  import type { Params } from '@gladoffice/i18n'

  let {
    controller,
    strings,
    apply,
    tab = $bindable('tracks'),
    sheet = $bindable(false),
    markTarget,
    runMarks,
  }: {
    controller: MusicController
    strings: MusicStrings
    /** run ops as one undoable step; false when they were refused */
    apply: (ops: unknown[]) => boolean
    tab?: 'tracks' | 'master' | 'song' | 'marks'
    /** narrow screens: the panel is a bottom sheet, open or collapsed to its tabs */
    sheet?: boolean
    /** what the Marks tab edits: the shown track and the selection */
    markTarget: MarkTarget | null
    runMarks: (ops: MarkOp[] | null, refused: MusicKey) => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  let open = $state<Record<string, boolean>>({})
  const doc = $derived(controller.doc)

  const number = (event: Event) => Number((event.currentTarget as HTMLInputElement).value)
  const fixed = (value: number, step: number) =>
    step >= 1 ? String(Math.round(value)) : value.toFixed(step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3)

  function toggleStep(track: Track, step: number) {
    const pattern = track.pattern as DrumPattern
    const steps = pattern.steps.map((v, i) => (i === step ? (v > 0 ? 0 : 1) : v))
    apply([{ op: 'set_track_pattern', track: track.id, pattern: { ...pattern, steps } }])
  }

  let newSection = $state('')
</script>

<aside class="music-panel" class:sheet-open={sheet} aria-label={t('panel')}>
  <div class="music-tabs" role="tablist">
    <button
      type="button"
      class="music-sheet-toggle"
      aria-expanded={sheet}
      aria-label={t('panel')}
      title={t('panel')}
      onclick={() => (sheet = !sheet)}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4" /></svg>
    </button>
    {#each [['tracks', 'tracks'], ['master', 'master'], ['song', 'song'], ['marks', 'marks']] as [id, key] (id)}
      <button
        type="button"
        role="tab"
        class="music-tab"
        aria-selected={tab === id}
        onclick={() => {
          tab = id as typeof tab
          sheet = true
        }}>{t(key as MusicKey)}</button
      >
    {/each}
  </div>

  {#if tab === 'tracks'}
    <div class="music-panel-body" role="tabpanel">
      {#each doc.tracks as track (track.id)}
        {@const specs = paramSpecs(track.instrument.preset)}
        {@const params = effectiveParams(track)}
        <section class="music-track" data-track={track.id}>
          <header class="music-track-head">
            <strong>{trackName(track, strings)}</strong>
            <span class="music-track-kind"
              >{track.kind === 'notes' ? t('kindNotes') : roleLabel(track.role!, strings)}</span
            >
            <button
              type="button"
              class="music-toggle"
              aria-pressed={track.mix.mute}
              title={t('mute')}
              onclick={() =>
                apply([{ op: 'set_track_mix', track: track.id, mute: !track.mix.mute }])}
              >{t('muteShort')}</button
            >
            <button
              type="button"
              class="music-toggle"
              aria-pressed={track.mix.solo}
              title={t('solo')}
              onclick={() =>
                apply([{ op: 'set_track_mix', track: track.id, solo: !track.mix.solo }])}
              >{t('soloShort')}</button
            >
          </header>
          <label class="music-field">
            <span>{t('instrument')}</span>
            <select
              value={track.instrument.preset}
              onchange={(event) =>
                apply([
                  {
                    op: 'set_track_instrument',
                    track: track.id,
                    preset: (event.currentTarget as HTMLSelectElement).value,
                  },
                ])}
            >
              {#each PRESET_GROUPS as { group, presets } (group)}
                <optgroup label={groupLabel(group, strings)}>
                  {#each presets as preset (preset)}
                    <option value={preset}>{presetLabel(preset, strings)}</option>
                  {/each}
                </optgroup>
              {/each}
            </select>
          </label>
          {#each [['gainDb', 'gain', MIX_RANGES.gainDb, 0.5], ['pan', 'pan', MIX_RANGES.pan, 0.05], ['reverbSend', 'reverbSend', MIX_RANGES.reverbSend, 0.05]] as const as [field, key, range, step] (field)}
            <label class="music-field">
              <span>{t(key)}</span>
              <input
                type="range"
                min={range.min}
                max={range.max}
                {step}
                value={track.mix[field]}
                onchange={(event) =>
                  apply([{ op: 'set_track_mix', track: track.id, [field]: number(event) }])}
              />
              <output
                >{field === 'gainDb'
                  ? t('decibels', { value: fixed(track.mix[field], 0.1) })
                  : fixed(track.mix[field], 0.01)}</output
              >
            </label>
          {/each}
          {#if track.pattern?.role === 'drums'}
            <div class="music-steps" role="group" aria-label={t('steps')}>
              {#each track.pattern.steps as velocity, step (step)}
                <button
                  type="button"
                  class="music-step"
                  class:beat={step % 4 === 0}
                  aria-pressed={velocity > 0}
                  title={t('stepN', { n: step + 1 })}
                  onclick={() => toggleStep(track, step)}
                ></button>
              {/each}
            </div>
          {:else if track.pattern?.role === 'arp'}
            {@const pattern = track.pattern}
            <label class="music-field">
              <span>{t('arpRate')}</span>
              <select
                value={String(pattern.rate)}
                onchange={(event) =>
                  apply([
                    {
                      op: 'set_track_pattern',
                      track: track.id,
                      pattern: {
                        ...pattern,
                        rate: Number((event.currentTarget as HTMLSelectElement).value),
                      },
                    },
                  ])}
              >
                <option value="4">{t('durQuarter')}</option>
                <option value="8">{t('durEighth')}</option>
                <option value="16">{t('dur16th')}</option>
              </select>
            </label>
          {/if}
          {#if track.pattern && track.pattern.role !== 'drums'}
            {@const pattern = track.pattern}
            <label class="music-field">
              <span>{t('register')}</span>
              <input
                type="number"
                min="12"
                max="100"
                value={pattern.low}
                onchange={(event) =>
                  apply([
                    {
                      op: 'set_track_pattern',
                      track: track.id,
                      pattern: { ...pattern, low: number(event) },
                    },
                  ])}
              />
            </label>
          {/if}
          <button
            type="button"
            class="music-disclosure"
            aria-expanded={!!open[track.id]}
            onclick={() => (open[track.id] = !open[track.id])}>{t('soundParameters')}</button
          >
          {#if open[track.id]}
            {#each Object.entries(specs) as [name, spec] (name)}
              <label class="music-field">
                <span>{paramLabel(name, strings)}</span>
                <input
                  type="range"
                  min={spec.min}
                  max={spec.max}
                  step={spec.step}
                  value={params[name]}
                  onchange={(event) =>
                    apply([
                      {
                        op: 'set_track_instrument',
                        track: track.id,
                        params: { [name]: number(event) },
                      },
                    ])}
                />
                <output
                  >{fixed(params[name]!, spec.step)}{spec.unit
                    ? ` ${t(`unit_${spec.unit}` as MusicKey)}`
                    : ''}</output
                >
              </label>
            {/each}
          {/if}
        </section>
      {/each}
    </div>
  {:else if tab === 'master'}
    {@const reverb = doc.master.reverb}
    {@const compression = doc.master.compression ?? DEFAULT_COMPRESSION}
    <div class="music-panel-body" role="tabpanel">
      <h3>{t('reverb')}</h3>
      {#each [['decay', 'reverbDecay', 0.05, REVERB_RANGES.decay], ['preDelayMs', 'reverbPreDelay', 1, REVERB_RANGES.preDelayMs], ['damping', 'reverbDamping', 0.01, REVERB_RANGES.damping], ['wet', 'reverbWet', 0.01, REVERB_RANGES.wet]] as const as [field, key, step, range] (field)}
        <label class="music-field">
          <span>{t(key)}</span>
          <input
            type="range"
            min={range.min}
            max={range.max}
            {step}
            value={reverb[field]}
            onchange={(event) => apply([{ op: 'set_master', reverb: { [field]: number(event) } }])}
          />
          <output>{fixed(reverb[field], step)}</output>
        </label>
      {/each}
      <h3>{t('masterOut')}</h3>
      {#each [['driveDb', 'drive', MASTER_RANGES.driveDb], ['gainDb', 'gain', MASTER_RANGES.gainDb]] as const as [field, key, range] (field)}
        <label class="music-field">
          <span>{t(key)}</span>
          <input
            type="range"
            min={range.min}
            max={range.max}
            step="0.5"
            value={doc.master[field]}
            onchange={(event) => apply([{ op: 'set_master', [field]: number(event) }])}
          />
          <output>{t('decibels', { value: fixed(doc.master[field], 0.1) })}</output>
        </label>
      {/each}
      <label class="music-check">
        <input
          type="checkbox"
          checked={doc.master.limiter}
          onchange={(event) =>
            apply([
              { op: 'set_master', limiter: (event.currentTarget as HTMLInputElement).checked },
            ])}
        />
        <span>{t('limiter')}</span>
      </label>
      <label class="music-check">
        <input
          type="checkbox"
          checked={compression > 0}
          onchange={(event) =>
            apply([
              {
                op: 'set_master',
                compression: (event.currentTarget as HTMLInputElement).checked
                  ? DEFAULT_COMPRESSION
                  : 0,
              },
            ])}
        />
        <span>{t('compression')}</span>
      </label>
      {#if compression > 0}
        <label class="music-field">
          <span>{t('compressionAmount')}</span>
          <input
            type="range"
            min="0.1"
            max={MASTER_RANGES.compression.max}
            step="0.1"
            value={compression}
            onchange={(event) => apply([{ op: 'set_master', compression: number(event) }])}
          />
          <output>{fixed(compression, 0.1)}</output>
        </label>
      {/if}
    </div>
  {:else if tab === 'marks'}
    <MarksPanel {strings} target={markTarget} run={runMarks} />
  {:else}
    <div class="music-panel-body" role="tabpanel">
      <label class="music-field wide">
        <span>{t('title')}</span>
        <input
          type="text"
          value={doc.meta.title}
          onchange={(event) =>
            apply([{ op: 'set_meta', title: (event.currentTarget as HTMLInputElement).value }])}
        />
      </label>
      <label class="music-field wide">
        <span>{t('composer')}</span>
        <input
          type="text"
          value={doc.meta.composer ?? ''}
          onchange={(event) =>
            apply([{ op: 'set_meta', composer: (event.currentTarget as HTMLInputElement).value }])}
        />
      </label>
      <label class="music-field">
        <span>{t('tempo')}</span>
        <input
          type="number"
          min={BPM_RANGE.min}
          max={BPM_RANGE.max}
          value={doc.global.bpm}
          onchange={(event) => apply([{ op: 'set_global', bpm: number(event) }])}
        />
      </label>
      <label class="music-field">
        <span>{t('key')}</span>
        <select
          value={doc.global.key}
          onchange={(event) =>
            apply([{ op: 'set_global', key: (event.currentTarget as HTMLSelectElement).value }])}
        >
          {#each KEYS as key (key)}
            <option value={key}>{keyLabel(key, strings)}</option>
          {/each}
        </select>
      </label>
      <label class="music-field">
        <span>{t('timeSignature')}</span>
        <select
          value={doc.global.timeSig.join('/')}
          onchange={(event) =>
            apply([
              {
                op: 'set_global',
                timeSig: (event.currentTarget as HTMLSelectElement).value.split('/').map(Number),
              },
            ])}
        >
          {#each TIME_SIGNATURES as sig (sig)}
            <option value={sig}>{sig}</option>
          {/each}
        </select>
      </label>
      <h3>{t('sections')}</h3>
      {#each doc.sections as section (section.id)}
        <div class="music-section-row">
          <input
            type="text"
            aria-label={t('sectionName')}
            value={section.name}
            onchange={(event) =>
              apply([
                {
                  op: 'rename_section',
                  section: section.id,
                  name: (event.currentTarget as HTMLInputElement).value,
                },
              ])}
          />
          <span class="music-muted">{t('barCount', { count: section.bars.length })}</span>
          <button
            type="button"
            class="music-tool"
            title={t('duplicateSection')}
            onclick={() => apply([{ op: 'duplicate_section', section: section.id }])}>⧉</button
          >
          <button
            type="button"
            class="music-tool"
            title={t('deleteSection')}
            disabled={doc.sections.length < 2}
            onclick={() => apply([{ op: 'delete_section', section: section.id }])}>×</button
          >
        </div>
      {/each}
      <form
        class="music-section-row"
        onsubmit={(event) => {
          event.preventDefault()
          if (newSection.trim() && apply([{ op: 'add_section', name: newSection.trim() }]))
            newSection = ''
        }}
      >
        <input
          type="text"
          aria-label={t('sectionName')}
          placeholder={t('newSection')}
          bind:value={newSection}
        />
        <button type="submit" class="music-tool">{t('addSection')}</button>
      </form>
      <h3>{t('form')}</h3>
      <div class="music-form" role="list">
        {#each doc.form as id, i (i)}
          <span class="music-chip" role="listitem">
            {doc.sections.find((s) => s.id === id)?.name ?? id}
            <button
              type="button"
              title={t('removeFromForm')}
              disabled={doc.form.length < 2}
              onclick={() => apply([{ op: 'set_form', form: doc.form.filter((_, j) => j !== i) }])}
              >×</button
            >
          </span>
        {/each}
        <select
          aria-label={t('addToForm')}
          value=""
          onchange={(event) => {
            const value = (event.currentTarget as HTMLSelectElement).value
            if (value) apply([{ op: 'set_form', form: [...doc.form, value] }])
            ;(event.currentTarget as HTMLSelectElement).value = ''
          }}
        >
          <option value="">{t('addToForm')}</option>
          {#each doc.sections as section (section.id)}
            <option value={section.id}>{section.name}</option>
          {/each}
        </select>
      </div>
    </div>
  {/if}
</aside>
