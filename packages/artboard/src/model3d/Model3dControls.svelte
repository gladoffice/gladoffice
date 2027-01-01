<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Box, Check, Globe, Replace, Rotate3d, ScanEye } from 'lucide'
  import type { Model3dElement } from '../types'
  import { t } from '../i18n'
  import type { MessageKey } from '../i18n/en'
  import { editor } from '../store/editorStore.svelte'
  import { linkHost } from '../media/link-host'
  import { toast } from '../components/overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../components/ui/IconBtn.svelte'
  import Popover from '../components/ui/Popover.svelte'
  import ToolbarDivider from '../components/ui/ToolbarDivider.svelte'
  import type { Model3dView } from './camera'
  import { model3dUi, startOrbit, stopOrbit } from './ui.svelte'
  import { isVideo } from '../video/model'
  import { FEATURE_3D } from '@gladoffice/platform/features'
  import { offersModel3d } from './host'

  /**
   * The 3D model toolbar (docs/spec/scene3d-embed.md, Insert and properties): Turn, the
   * views, On the web (Live 3D on exported websites), in a video Turn speed (video.md, 12),
   * Replace model and Edit in 3D editor. Replace model shows where Insert › 3D model does
   * (`offersModel3d`: Slides and Website & App always, docs/spec/fly-through.md, 3.2); Edit
   * in 3D editor only with the 3D switch on (`with3d`, docs/spec/scene3d.md, Feature switch).
   */
  let { el, with3d = FEATURE_3D }: { el: Model3dElement; with3d?: boolean } = $props()

  const orbiting = $derived(model3dUi.orbiting === el.id)
  const VIEWS: [Model3dView | 'reset', MessageKey][] = [
    ['reset', 'Reset view'],
    ['front', 'Front|3D view'],
    ['left', 'Left|3D view'],
    ['top', 'Top|3D view'],
    ['threeQuarter', 'Three-quarter|3D view'],
  ]
  const setView = async (view: Model3dView | 'reset') => {
    stopOrbit()
    // core's camera maths load on use (scene3d-embed.md, Budgets)
    const { fitCamera } = await import('./camera')
    editor.updateElements([el.id], (e) => {
      if (e.type === 'model3d')
        e.camera = fitCamera(e.bounds, e.width / e.height, view === 'reset' ? 'threeQuarter' : view)
    })
  }

  /** Interactive on the web and Turn by itself: one undo step each */
  const setWeb = (field: 'interactive' | 'autoRotate', on: boolean) =>
    editor.updateElements([el.id], (e) => {
      if (e.type !== 'model3d') return
      if (on) e[field] = true
      else delete e[field]
      if (field === 'interactive' && !on) delete e.autoRotate
    })

  let input = $state<HTMLInputElement>()
  const replace = async (file: File) => {
    stopOrbit()
    // the selection can change while the file is read
    const target = el
    try {
      const { replacedModel } = await import('./insert')
      const next = await replacedModel(target, file)
      editor.updateElements([target.id], (e) => {
        if (e.type !== 'model3d') return
        Object.assign(e, next)
        if (!next.poster) delete e.poster
        if (!next.posterOf) delete e.posterOf
        if (!next.matrix) delete e.matrix
      })
    } catch {
      toast(t('Could not import {name}', { name: file.name }))
    }
  }
  const openLinked = linkHost.openLinked
  // the linked tab's code loads only in a build with 3D on: the off build drops this import()
  const editIn3d = () => {
    if (!FEATURE_3D || !openLinked) return
    stopOrbit()
    void import('./linked').then(({ openLinkedModel3d }) => openLinkedModel3d(openLinked, el.id))
  }
</script>

<IconBtn
  label={orbiting ? t('Done') : t('Turn|3D model')}
  active={orbiting}
  data-model3d-turn
  data-command="model3d.Turn"
  onclick={() => (orbiting ? stopOrbit() : startOrbit(el.id))}
>
  <Icon icon={orbiting ? Check : Rotate3d} size={15} />
</IconBtn>
<Popover width={180}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('View|3D model')}
      active={open}
      data-model3d-views
      data-command="model3d.View|3D model"
    >
      <Icon icon={ScanEye} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="views">
      {#each VIEWS as [view, label] (view)}
        <button
          type="button"
          data-model3d-view={view}
          data-command="model3d.View|3D model"
          class="view"
          onclick={() => {
            setView(view)
            close()
          }}>{t(label)}</button
        >
      {/each}
    </div>
  {/snippet}
</Popover>
<Popover width={240}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('On the web|3D model')}
      active={open || !!el.interactive}
      data-model3d-web
      data-command="model3d.On the web|3D model"
    >
      <Icon icon={Globe} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="web-options">
      <label class="option">
        <input
          type="checkbox"
          class="check"
          data-model3d-interactive
          data-command="model3d.On the web|3D model"
          checked={!!el.interactive}
          onchange={(e) => setWeb('interactive', e.currentTarget.checked)}
        />{t('Interactive on the web')}</label
      >
      {#if el.interactive}
        <label class="option">
          <input
            type="checkbox"
            class="check"
            data-model3d-autorotate
            data-command="model3d.On the web|3D model"
            checked={!!el.autoRotate}
            onchange={(e) => setWeb('autoRotate', e.currentTarget.checked)}
          />{t('Turn by itself')}</label
        >
      {/if}
    </div>
  {/snippet}
</Popover>
{#if isVideo(editor.doc)}
  <!-- a 3D clip's turn speed (docs/spec/video.md, 12), loaded only in a video document -->
  {#await import('../components/video/TurnField.svelte') then field}
    <ToolbarDivider />
    <field.default {el} />
  {/await}
{/if}
{#if offersModel3d(editor.doc, with3d)}
  <ToolbarDivider />
  <IconBtn
    label={t('Replace model')}
    data-model3d-replace
    data-command="model3d.Replace model"
    onclick={() => input?.click()}
  >
    <Icon icon={Replace} size={15} />
  </IconBtn>
  {#if with3d && openLinked}
    <IconBtn
      label={t('Edit in 3D editor')}
      data-model3d-edit
      data-command="model3d.Edit in 3D editor"
      onclick={editIn3d}
    >
      <Icon icon={Box} size={15} />
    </IconBtn>
  {/if}
  <input
    bind:this={input}
    type="file"
    data-command="model3d.Replace model"
    accept=".glb,.gltf,.obj,.stl"
    class="file-input"
    onchange={(e) => {
      const file = e.currentTarget.files?.[0]
      e.currentTarget.value = ''
      if (file) void replace(file)
    }}
  />
{/if}

<style>
  .views {
    display: flex;
    flex-direction: column;
    padding: 0.25rem;
  }

  .view {
    cursor: pointer;
    border-radius: 0.375rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    text-align: start;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .view:hover {
      background-color: var(--color-ink-100);
    }
  }

  .web-options {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-700);
  }

  .option {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
  }

  .check {
    cursor: pointer;
  }

  .file-input {
    display: none;
  }
</style>
