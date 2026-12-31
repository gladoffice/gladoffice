<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { translateDialog } from '../renderer/translate-dialog.svelte'
  import { closeMenuOnEscape } from '../renderer/ribbon-focus'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { placesLeft } from '@gladoffice/docs-core/editor/unsettled-changes'
  import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
  import { TRANSLATE_LANGS, ribbonLangKey } from '@gladoffice/docs-core/ai/translate-langs'
  import { AI_REWRITE_ACK_KEY, type ReviewProps } from './review-props'
  import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
  import { platform } from '@gladoffice/platform'
  import { translatesHere } from '@gladoffice/platform/ai-mode'
  import Icon from './ReviewIcon.svelte'
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'
  // the decorative AI mark: its width is held while it loads; a failed load leaves the
  // control without it and shows no toast (ai.md, The AI mark)
  const mark = lazyPart(loadAiMark)
  let markFailed = $state(false)
  let props: ReviewProps = $props()
  const t: TFunc = (key, values) => translate(props.lang, key, values)
  const loaded = $derived(props.hasDoc && !props.editor.isDestroyed)
  const commentWritable = $derived(
    loaded && !props.readOnly && (!props.isProtected || props.commentsAllowed),
  )
  const revisionWritable = $derived(
    loaded && !props.readOnly && !props.isProtected && !props.trackChangesForced,
  )
  const menus: Record<string, HTMLButtonElement | undefined> = {}
  const modes: readonly [RevisionDisplayMode, StringKey][] = [
    ['simple', 'ribbonRevDisplaySimple'],
    ['all', 'ribbonRevDisplayAll'],
    ['none', 'ribbonRevDisplayNone'],
    ['original', 'ribbonRevDisplayOriginal'],
  ]
  const PLACES: Record<string, StringKey> = {
    header: 'ribbonAlsoHeaders',
    footer: 'ribbonAlsoFooters',
    footnotes: 'ribbonAlsoFootnotes',
    endnotes: 'ribbonAlsoEndnotes',
    comments: 'ribbonAlsoComments',
    styles: 'ribbonAlsoStyles',
    numbering: 'ribbonAlsoLists',
    'building blocks': 'ribbonAlsoBlocks',
    body: 'ribbonAlsoBody',
  }
  const alsoIn = $derived(
    props.revisionsElsewhere.map(([place, count]) => `${t(PLACES[place]!)} (${count})`).join(', '),
  )
  const onDevice = translatesHere()
  $effect(() => {
    if (!props.aiAvailable && !onDevice && props.dropdown === 'translate')
      props.setDropdown(() => null)
  })
  const close = () => props.setDropdown(() => null)
  const toggle = (id: string) => props.setDropdown((previous) => (previous === id ? null : id))
  function command(allowed: boolean, run: () => void) {
    if (allowed) run()
    close()
  }
  const escape = (event: KeyboardEvent) =>
    closeMenuOnEscape(event, !!props.dropdown, close, props.dropdown ? menus[props.dropdown] : null)
  /** Trusted dock presets: the `-selection` variant when text is selected. */
  async function rewrite(whole: string, selection: string) {
    if (!props.aiAvailable || !loaded || props.readOnly || props.isProtected) return
    if (!props.editor.state.selection.empty) props.onAiPreset(selection)
    else {
      if (readLocalPref(AI_REWRITE_ACK_KEY) !== '1') {
        if (!(await platform.dialogs.confirm(t('ribbonAiRewriteConfirm')))) return
        writeLocalPref(AI_REWRITE_ACK_KEY, '1')
      }
      props.onAiPreset(whole)
    }
  }
</script>

{#snippet aiMark()}{#if mark.need(() => (markFailed = true))}<mark.component
      lang={props.lang}
    />{:else if !markFailed}<span style="display:inline-block;width:14px" aria-hidden="true"
    ></span>{/if}{/snippet}

{#snippet action(
  label: StringKey,
  tip: string,
  kind: import('svelte').ComponentProps<typeof Icon>['kind'],
  disabled: boolean,
  run: () => void,
  active = false,
)}
  <button
    class:active
    class="rb-big"
    data-review-command={label}
    data-command={`review.${label}`}
    aria-label={t(label)}
    {disabled}
    data-tip={tip}
    aria-pressed={active}
    onclick={() => {
      if (!disabled && loaded) run()
    }}
  >
    <span class="rb-big-icon"><Icon {kind} /></span><span>{t(label)}</span>
  </button>
{/snippet}
{#snippet opener(
  id: string,
  label: StringKey,
  tip: string,
  kind: import('svelte').ComponentProps<typeof Icon>['kind'],
  disabled: boolean,
  active = false,
)}
  <button
    bind:this={menus[id]}
    class:active
    class="rb-big"
    data-review-command={label}
    data-opens={`review.${label}`}
    data-command={`review.${id}`}
    aria-label={t(label)}
    {disabled}
    data-tip={tip}
    aria-expanded={props.dropdown === id}
    aria-haspopup="menu"
    onclick={() => {
      if (!disabled && loaded) toggle(id)
    }}
  >
    <span class="rb-big-icon"><Icon {kind} /><Icon kind="Caret" size={10} /></span><span
      >{t(label)}</span
    >
  </button>
{/snippet}

<!-- The ribbon host owns outside-click dismissal and selection preservation. -->
<svelte:window onkeydown={escape} />
<div class="ribbon-group">
  <div class="ribbon-group-items">
    {#if props.aiAvailable}
      <button
        class="rb-big gladoffice-ai"
        data-command="review.editor"
        aria-label={t('ribbonEditorBtn')}
        disabled={!loaded || props.readOnly || props.isProtected}
        data-tip={`${t('ribbonEditorTip')} — ${t('ribbonAiCreditNote')}`}
        onclick={() => void rewrite('docs.proofread', 'docs.proofread-selection')}
      >
        <span class="rb-big-icon"
          ><span class="ai-feature-icon" aria-hidden="true"
            ><svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              ><path
                d="M16.6 4.4a1.9 1.9 0 0 1 2.7 0l.3.3a1.9 1.9 0 0 1 0 2.7L9 18l-4 1 1-4L16.6 4.4z"
              /><path d="M14.5 6.5l3 3" /><path
                d="M6 2l.26.7c.34.91.5 1.37.84 1.7.33.33.79.5 1.7.84l.7.26-.7.26c-.91.34-1.37.5-1.7.84-.34.33-.5.79-.84 1.7L6 9l-.26-.7c-.34-.91-.5-1.37-.84-1.7-.33-.34-.79-.5-1.7-.84l-.7-.26.7-.26c.91-.34 1.37-.5 1.7-.84.34-.33.5-.79.84-1.7L6 2z"
              /></svg
            ></span
          ></span
        ><span>{t('ribbonEditorBtn')}{@render aiMark()}</span>
      </button>
    {/if}
    {@render action(
      'ribbonSpellcheckBtn',
      t('ribbonSpellcheckTip'),
      'Spellcheck',
      !loaded,
      () => props.onSpellcheck(!props.spellcheck),
      props.spellcheck,
    )}
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupProofing')}</div>
</div>
<div class="ribbon-sep"></div>
{#if props.aiAvailable || onDevice}
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-split-wrap" class:gladoffice-ai={!onDevice}>
        <button
          bind:this={menus.translate}
          class="rb-big"
          disabled={!loaded}
          data-tip={props.aiAvailable
            ? `${t('ribbonTranslateTip')} — ${t('ribbonAiCreditNote')}`
            : t('ribbonTranslateDocument')}
          aria-expanded={props.dropdown === 'translate'}
          data-opens="review.translate"
          data-command="review.translate"
          aria-label={t('ribbonTranslate')}
          aria-haspopup="menu"
          onclick={() => {
            if (loaded) toggle('translate')
          }}
        >
          <span class="rb-big-icon"
            ><span class={props.aiAvailable ? 'ai-feature-icon' : ''} aria-hidden="true"
              ><svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                ><path d="M11 4h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6" /><path
                  d="M9.5 17l3.5-9 3.5 9M10.7 14h4.6"
                />{#if props.aiAvailable}<path
                    d="M6 2l.26.7c.34.91.5 1.37.84 1.7.33.33.79.5 1.7.84l.7.26-.7.26c-.91.34-1.37.5-1.7.84-.34.33-.5.79-.84 1.7L6 9l-.26-.7c-.34-.91-.5-1.37-.84-1.7-.33-.34-.79-.5-1.7-.84l-.7-.26.7-.26c.91-.34 1.37-.5 1.7-.84.34-.33.5-.79.84-1.7L6 2z"
                  />{/if}</svg
              ></span
            ><Icon kind="Caret" size={10} /></span
          ><span
            >{t('ribbonTranslate')}{#if props.aiAvailable}{@render aiMark()}{/if}</span
          >
        </button>
        {#if props.dropdown === 'translate'}
          <div data-rb-panel="" class="layout-menu">
            {#each props.aiAvailable ? TRANSLATE_LANGS : [] as { code } (code)}
              <button
                data-command="review.translate"
                data-value={code}
                disabled={!loaded || props.readOnly || props.isProtected}
                onclick={() => {
                  close()
                  void rewrite(`docs.translate:${code}`, `docs.translate-selection:${code}`)
                }}>{t('ribbonTranslateTo', { lang: t(ribbonLangKey(code)) })}</button
              >
            {/each}
            <!-- without the device it asks the provider itself, which a local agent has not (ai.md) -->
            <button
              class={onDevice ? '' : 'gladoffice-ai-direct'}
              data-command="review.translate-document"
              disabled={!loaded}
              onclick={() => {
                close()
                translateDialog.open = true
              }}>{t('ribbonTranslateDocument')}</button
            >
          </div>
        {/if}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupLanguage')}</div>
  </div>
  <div class="ribbon-sep"></div>
{/if}
<div class="ribbon-group">
  <div class="ribbon-group-items">
    {@render action(
      'ribbonNewComment',
      t(props.canComment ? 'ribbonNewCommentTip' : 'ribbonNewCommentSelectTip'),
      'Comment',
      !commentWritable || !props.canComment,
      props.onNewComment,
    )}
    <div class="rb-split-wrap">
      {@render opener(
        'deleteComment',
        'ribbonDeleteComment',
        t('ribbonDeleteCommentTip'),
        'Trash',
        !commentWritable || props.commentCount === 0,
      )}
      {#if props.dropdown === 'deleteComment'}
        <div data-rb-panel="" class="layout-menu">
          <button
            data-command="review.ribbonDeleteComment"
            disabled={!commentWritable || !props.commentAtCaret}
            onclick={() => command(commentWritable && props.commentAtCaret, props.onDeleteComment)}
            >{t('ribbonDeleteComment')}</button
          >
          <button
            data-command="review.delete-resolved-comments"
            disabled={!commentWritable || props.resolvedCommentCount === 0}
            onclick={() =>
              command(commentWritable && props.resolvedCommentCount > 0, () =>
                props.onDeleteAllComments(true),
              )}>{t('ribbonDeleteResolvedComments')}</button
          >
          <button
            data-command="review.delete-all-comments"
            disabled={!commentWritable || props.commentCount === 0}
            onclick={() =>
              command(commentWritable && props.commentCount > 0, () =>
                props.onDeleteAllComments(false),
              )}>{t('ribbonDeleteAllComments')}</button
          >
        </div>
      {/if}
    </div>
    {@render action(
      'ribbonPrevComment',
      t('ribbonPrevCommentTip'),
      'CommentPrev',
      !loaded || props.openCommentCount === 0,
      () => props.onGotoComment(-1),
    )}
    {@render action(
      'ribbonNextComment',
      t('ribbonNextCommentTip'),
      'CommentNext',
      !loaded || props.openCommentCount === 0,
      () => props.onGotoComment(1),
    )}
    {@render action(
      'ribbonShowComments',
      t('ribbonShowCommentsTip', { count: props.commentCount }),
      'Comments',
      !loaded,
      props.onShowComments,
    )}
    {#if props.aiAvailable}
      <button
        class="rb-big gladoffice-ai"
        data-command="review.ai-comments"
        aria-label={t('ribbonAiComments')}
        disabled={!commentWritable || props.openCommentCount === 0}
        data-tip={`${t('ribbonAiCommentsTip', { count: props.openCommentCount })} — ${t('ribbonAiCreditNote')}`}
        onclick={() => {
          if (props.aiAvailable && commentWritable && props.openCommentCount > 0)
            props.onAiPreset('docs.comments')
        }}
      >
        <span class="rb-big-icon"
          ><span class="ai-feature-icon" aria-hidden="true"
            ><svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              ><path
                d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 3V11.5a7.5 7.5 0 0 1 7.5-7.5h2A7.5 7.5 0 0 1 20 11.5z"
              /><path
                d="M17 14l.26.7c.34.91.5 1.37.84 1.7.33.33.79.5 1.7.84l.7.26-.7.26c-.91.34-1.37.5-1.7.84-.34.33-.5.79-.84 1.7L17 21l-.26-.7c-.34-.91-.5-1.37-.84-1.7-.33-.34-.79-.5-1.7-.84l-.7-.26.7-.26c.91-.34 1.37-.5 1.7-.84.34-.33.5-.79.84-1.7L17 14z"
              /></svg
            ></span
          ></span
        ><span>{t('ribbonAiComments')}{@render aiMark()}</span>
      </button>
    {/if}
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupComments')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    {@render action(
      'ribbonTrackChanges',
      t('ribbonTrackChangesTip'),
      'TrackChanges',
      !revisionWritable,
      () => props.onTrackChanges(!props.trackChanges),
      props.trackChanges,
    )}
    <div class="rb-split-wrap">
      {@render opener(
        'revDisplay',
        'ribbonRevDisplay',
        t('ribbonRevDisplayTip'),
        'Book',
        !loaded,
        props.revisionDisplay === 'none' || props.revisionDisplay === 'original',
      )}
      {#if props.dropdown === 'revDisplay'}
        <div data-rb-panel="" class="layout-menu">
          {#each modes as [mode, label] (mode)}
            <button
              data-command="review.ribbonRevDisplay"
              data-value={mode}
              disabled={!loaded}
              onclick={() => command(loaded, () => props.onRevisionDisplay(mode))}
              >{t(label)}{props.revisionDisplay === mode ? ' ✓' : ''}</button
            >
          {/each}
        </div>
      {/if}
    </div>
    {#each ['accept', 'reject'] as kind (kind)}
      {@const revise = kind === 'accept' ? props.onAcceptRevision : props.onRejectRevision}
      <div class="rb-split-wrap">
        {@render opener(
          `${kind}Rev`,
          kind === 'accept' ? 'ribbonAccept' : 'ribbonReject',
          t(kind === 'accept' ? 'ribbonAcceptTip' : 'ribbonRejectTip', {
            count: props.revisionCount,
          }),
          kind === 'accept' ? 'Accept' : 'Reject',
          !revisionWritable || (props.revisionCount === 0 && !alsoIn),
        )}
        {#if props.dropdown === `${kind}Rev`}
          <div data-rb-panel="" class="layout-menu">
            {#each [false, true] as all (all)}
              <button
                data-command={`review.${kind}-${all ? 'all' : 'one'}`}
                disabled={!revisionWritable || (props.revisionCount === 0 && !(all && alsoIn))}
                onclick={() => command(revisionWritable, () => revise(all, placesLeft))}
                >{t(
                  kind === 'accept'
                    ? all
                      ? 'ribbonAcceptAll'
                      : 'ribbonAcceptOne'
                    : all
                      ? 'ribbonRejectAll'
                      : 'ribbonRejectOne',
                )}</button
              >
            {/each}
            {#if alsoIn}<p class="also-in">{t('ribbonAlsoIn', { places: alsoIn })}</p>{/if}
          </div>
        {/if}
      </div>
    {/each}
    {@render action(
      'ribbonPrevChange',
      t('ribbonPrevChangeTip'),
      'Undo',
      !loaded || props.revisionCount === 0,
      () => props.onGotoRevision(-1),
    )}
    {@render action(
      'ribbonNextChange',
      t('ribbonNextChangeTip'),
      'Redo',
      !loaded || props.revisionCount === 0,
      () => props.onGotoRevision(1),
    )}
    {#if props.aiAvailable}
      <button
        class="rb-big gladoffice-ai"
        data-command="review.ai-revisions"
        aria-label={t('ribbonAiRevisions')}
        disabled={!loaded || props.revisionCount === 0}
        data-tip={`${t('ribbonAiRevisionsTip', { count: props.revisionCount })} — ${t('ribbonAiCreditNote')}`}
        onclick={() => {
          if (props.aiAvailable && loaded && props.revisionCount > 0)
            props.onAiPreset('docs.revisions')
        }}
      >
        <span class="rb-big-icon"
          ><span class="ai-feature-icon" aria-hidden="true"
            ><svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              ><path d="M4 5h16M4 9h12M4 13h9M4 17h7" /><path
                d="M17 14l.26.7c.34.91.5 1.37.84 1.7.33.33.79.5 1.7.84l.7.26-.7.26c-.91.34-1.37.5-1.7.84-.34.33-.5.79-.84 1.7L17 21l-.26-.7c-.34-.91-.5-1.37-.84-1.7-.33-.34-.79-.5-1.7-.84l-.7-.26.7-.26c.91-.34 1.37-.5 1.7-.84.34-.33.5-.79.84-1.7L17 14z"
              /><path d="M19.5 4.5l-7 7-2 .5.5-2 7-7z" /></svg
            ></span
          ></span
        ><span>{t('ribbonAiRevisions')}{@render aiMark()}</span>
      </button>
    {/if}
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupTracking')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    {@render action('ribbonCompare', t('ribbonCompareTip'), 'Compare', !loaded, props.onCompare)}
  </div>
  <div class="ribbon-group-label">{t('ribbonCompare')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    {@render action(
      'ribbonAccessibility',
      t('ribbonAccessibilityTip'),
      'Accessibility',
      !loaded,
      props.onAccessibility,
    )}
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupAccessibility')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    {@render action(
      'ribbonProtectDoc',
      t('ribbonProtectDocTip'),
      'Lock',
      !loaded,
      props.onProtectDoc,
      props.protectActive,
    )}
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupProtect')}</div>
</div>

<style>
  .also-in {
    max-width: 260px;
    margin: 4px 10px;
    color: var(--text-muted);
  }
</style>
