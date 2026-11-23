<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { autoAnimate, modeForKind } from '../../../animation/auto'
  import { resolveKind } from '../../../export/html/kind'
  import { isVideo, sceneLength, videoLength } from '../../../video/model'
  import { editor } from '../../../store/editorStore.svelte'
  import { t } from '../../../i18n'
  import { locale } from '../../../i18n/locale.svelte'
  import { toast } from '../../overlays.svelte'
  import { pageHeight } from '../../../utils/pages'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { AnimateIcon } from '../../ui/animate-icon'

  /** Auto-animate this page (scene), or all of them; the Animate panel holds the stack. */

  /** the length auto-animate may change: the scene's, or the whole video's */
  const lengthOf = (all: boolean) =>
    !isVideo(editor.doc) ? 0 : all ? videoLength(editor.doc) : sceneLength(editor.page)
  /** Auto-animate; in a video it may time the scene, and says so (docs/spec/video.md, 2). */
  function animateAll(all: boolean) {
    const before = lengthOf(all)
    autoAnimateDoc(all)
    const after = lengthOf(all)
    if (after === before) return
    const seconds = new Intl.NumberFormat(locale.current, { maximumFractionDigits: 1 }).format(
      after / 1000,
    )
    toast(
      all
        ? t('Video length is now {seconds} s', { seconds })
        : t('Scene length is now {seconds} s', { seconds }),
    )
  }
  const autoAnimateDoc = (all: boolean) =>
    editor.mapDocument((d) => {
      d.pages = d.pages.map((p, i) =>
        all || i === editor.pageIndex
          ? autoAnimate(
              p,
              modeForKind(resolveKind(d)),
              { width: d.width, height: pageHeight(d, p) },
              i,
              d.pages[i - 1],
            )
          : p,
      )
    })
</script>

<button
  type="button"
  data-command="panel.animate.Auto-animate this page"
  onclick={() => animateAll(false)}
  class="auto-animate"
>
  <Icon icon={AnimateIcon} size={14} />
  {isVideo(editor.doc) ? t('Auto-animate this scene') : t('Auto-animate this page')}
</button>
<button
  type="button"
  data-command="panel.animate.Auto-animate all pages"
  onclick={() => animateAll(true)}
  class="auto-animate-all"
>
  {isVideo(editor.doc) ? t('Auto-animate all scenes') : t('Auto-animate all pages')}
</button>

<style>
  .auto-animate {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  .auto-animate-all {
    width: 100%;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .auto-animate-all:hover {
      background-color: var(--color-ink-200);
    }

    .auto-animate:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
