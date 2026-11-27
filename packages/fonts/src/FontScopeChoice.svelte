<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- How much of each font goes in (docs/spec/font-embedding.md, 3 and 7): Whole font, Used
     slices or Used characters. Drawn by FontEmbedList and by the Design, Slides and Website &
     App SVG and HTML export options. Carries no translations: its English strings
     (FONT_EMBED_STRINGS) go through `t`. -->
<script lang="ts">
  import { format, type Params } from '@gladoffice/i18n'
  import { FONT_EMBED_SCOPES, type FontEmbedScope } from '@gladoffice/platform/font-embed'
  import { SCOPE_TEXT } from './embed-strings'

  let {
    scope,
    onChange,
    t = format,
    disabled = false,
  }: {
    scope: FontEmbedScope
    onChange: (scope: FontEmbedScope) => void
    /** translates the English strings (FONT_EMBED_STRINGS) */
    t?: (source: string, params?: Params) => string
    disabled?: boolean
  } = $props()

  const propsId = $props.id()
  const id = `font-scope-${propsId}`
</script>

<div class="font-scope" role="radiogroup" aria-labelledby={id} data-scope={scope}>
  <span {id} class="font-scope-label">{t('How much of each font')}</span>
  {#each FONT_EMBED_SCOPES as option (option)}
    <label class="font-scope-option">
      <input
        type="radio"
        name={id}
        value={option}
        checked={scope === option}
        {disabled}
        onchange={() => onChange(option)}
      />
      <span>{t(SCOPE_TEXT[option])}</span>
    </label>
  {/each}
</div>

<style>
  .font-scope {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
  }
  .font-scope-label {
    flex-basis: 100%;
  }
  .font-scope-option {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    cursor: pointer;
  }
</style>
