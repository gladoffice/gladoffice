<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { notesTracks, type Issue } from '@gladoffice/music-core'
  import type { Params } from '@gladoffice/i18n'
  import { translate, type MusicKey, type MusicStrings } from './strings'
  import type { MusicController } from './controller.svelte'
  import { formatIssue } from './names'
  import { fitOverlay, showPopover } from './overlay'
  import { displayBars } from './loop'

  let {
    controller,
    focusScore,
    strings,
    selectBars,
    onPanel,
  }: {
    controller: MusicController
    focusScore: () => void
    strings: MusicStrings
    selectBars: (index: number, extend: boolean, toggle: boolean) => void
    onPanel: (tab: 'master' | 'tracks') => void
  } = $props()
  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const uid = $props.id()
  const issueText = $derived(
    controller.issues.map((i) => formatIssue(i, controller.doc, strings)).join('\n'),
  )
  let issuesAt = $state<{ x: number; y: number; gap: number } | null>(null)
  function goToIssue(issue: Issue): void {
    issuesAt = null
    focusScore()
    if (issue.section && issue.bar) {
      if (
        issue.note &&
        issue.track &&
        notesTracks(controller.doc).some((t) => t.id === issue.track)
      ) {
        controller.track = issue.track
        controller.select({
          section: issue.section,
          bar: issue.bar,
          note: issue.note,
          ...(issue.voice ? { voice: issue.voice } : {}),
        })
        return
      }
      const index = displayBars(controller.doc).findIndex(
        (b) => b.section === issue.section && b.bar === issue.bar,
      )
      if (index >= 0) selectBars(index, false, false)
    } else if (issue.scope === 'master' || issue.scope === 'reverb') {
      onPanel('master')
    } else if (issue.scope === 'instrument' || issue.scope === 'mix') {
      onPanel('tracks')
    }
  }
</script>

{#if controller.issues.length}
  <!-- a button: keyboard and screen-reader users reach the list (Problems list) -->
  <button
    type="button"
    class="music-issues"
    title={issueText}
    aria-describedby="{uid}-issues"
    aria-haspopup="dialog"
    aria-expanded={!!issuesAt}
    onclick={(event) => {
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
      // below the count when there is room, else above it
      issuesAt = issuesAt
        ? null
        : { x: box.left, y: (box.top + box.bottom) / 2, gap: box.height / 2 + 4 }
    }}>{t('issueCount', { count: controller.issues.length })}</button
  >
  <span id="{uid}-issues" hidden>{issueText}</span>
{/if}
{#if issuesAt}
  <!-- an auto popover: Escape and a press outside close it -->
  <div
    class="music-popover music-list-popover music-issue-list"
    popover="auto"
    role="dialog"
    aria-label={t('issuesList')}
    tabindex="-1"
    use:showPopover
    use:fitOverlay={issuesAt}
    ontoggle={(event) => event.newState === 'closed' && (issuesAt = null)}
  >
    <ul>
      {#each controller.issues as issue, index (index)}
        <li>
          <button type="button" onclick={() => goToIssue(issue)}
            >{formatIssue(issue, controller.doc, strings)}</button
          >
        </li>
      {/each}
    </ul>
  </div>
{/if}
