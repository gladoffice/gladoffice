<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  export type Tab = 'recommended' | 'all' | 'favourites' | 'recent'
  const TABS: { id: Tab; label: string }[] = [
    { id: 'recommended', label: 'Recommended' },
    { id: 'all', label: 'All styles' },
    { id: 'favourites', label: 'Favorites' },
    { id: 'recent', label: 'Recently used' },
  ]
</script>

<script lang="ts">
  import { ArrowLeft, RotateCcw } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { t } from '../i18n'

  /**
   * The style picker's bar above the lists: Any style, then the tabs, a search's count, or
   * Back from More styles like this and Not sure?
   */
  let {
    mode,
    anyStyle,
    onAny,
    similarName,
    onBackSimilar,
    onCloseSession,
    sessionDone,
    count,
    tab,
    onTab,
  }: {
    mode: 'session' | 'similar' | 'search' | 'filtered' | 'tab'
    /** whether no style is chosen */
    anyStyle: boolean
    onAny: () => void
    /** the style More styles like this started from */
    similarName: string | undefined
    onBackSimilar: () => void
    onCloseSession: () => void
    /** whether Not sure? has its result */
    sessionDone: boolean
    /** the number of styles listed */
    count: number
    tab: Tab
    onTab: (tab: Tab) => void
  } = $props()
</script>

<div class="list-bar artboard-scroll">
  {#if mode !== 'similar' && mode !== 'session'}
    <!-- Any style: no style filter -->
    <button
      type="button"
      class="any-style"
      class:on={anyStyle}
      aria-pressed={anyStyle}
      onclick={onAny}
      data-any-style
      data-command="stylepicker.list.Any style"
    >
      <Icon icon={RotateCcw} size={13} />{t('Any style')}
    </button>
    <span class="divider" aria-hidden="true"></span>
  {/if}
  {#if mode === 'similar'}
    <button type="button" class="back" data-command="stylepicker.list.Back" onclick={onBackSimilar}
      ><Icon icon={ArrowLeft} size={14} mirrors />{t('Back')}</button
    >
    <p class="list-title" data-list-title>
      {t('More like {name}', { name: similarName! })}
    </p>
  {:else if mode === 'session'}
    <button type="button" class="back" data-command="stylepicker.list.Back" onclick={onCloseSession}
      ><Icon icon={ArrowLeft} size={14} mirrors />{t('Back')}</button
    >
    <p class="list-title" data-list-title>
      {sessionDone ? t('Styles for you') : t('Which do you like more?')}
    </p>
  {:else if mode === 'search' || mode === 'filtered'}
    <p class="style-count" data-style-count>
      {count === 1 ? t('1 style') : t('{count} styles', { count })}
    </p>
  {:else}
    <div role="tablist" class="tablist" aria-label={t('Styles')} {@attach tabList}>
      {#each TABS as item (item.id)}
        <button
          type="button"
          role="tab"
          aria-selected={tab === item.id}
          class="tab"
          class:on={tab === item.id}
          onclick={() => onTab(item.id)}>{t(item.label)}</button
        >
      {/each}
    </div>
  {/if}
</div>

<style>
  .list-bar {
    display: flex;
    min-height: 2.75rem;
    align-items: center;
    gap: 0.25rem;
    overflow-x: auto;
    padding-inline: 1rem;
    padding-top: 0.5rem;
    padding-bottom: 0.25rem;
  }

  .any-style {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    white-space: nowrap;
    color: var(--color-ink-700);
  }

  .any-style.on {
    border-color: var(--color-brand-500);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .divider {
    margin-inline: 0.25rem;
    height: 1.25rem;
    width: 1px;
    flex-shrink: 0;
    background-color: var(--color-ink-200);
  }

  .back {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  .list-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .style-count {
    padding-inline: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-500);
  }

  .tablist {
    display: flex;
    gap: 0.25rem;
  }

  .tab {
    flex-shrink: 0;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    white-space: nowrap;
    color: var(--color-ink-600);
  }

  .tab.on {
    background-color: var(--color-ink-900);
    color: var(--color-surface);
  }

  @media (hover: hover) {
    .any-style:not(.on):hover {
      background-color: var(--color-ink-50);
    }

    .back:hover {
      background-color: var(--color-ink-100);
    }

    .tab:not(.on):hover {
      background-color: var(--color-ink-200);
    }
  }
</style>
