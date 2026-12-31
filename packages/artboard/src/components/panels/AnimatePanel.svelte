<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Play, Plus, Trash2 } from 'lucide'
  import { refocusMoved } from '@gladoffice/ui/keep-focus'
  import { ANIMATION_CSS } from '../../animation/keyframes'
  import { loadPresetPlayer } from '../../animation/preset-player'
  import { isVideo } from '../../video/model'
  import {
    CATEGORY_TRIGGERS,
    camerasFor,
    effectRow,
    effectsFor,
    motionCategory,
    triggerLabel,
    triggersOf,
    type CatalogueRow,
    type Trigger,
  } from '../../animation/catalogue'
  import {
    animationKind,
    durationOf,
    effectsOf,
    freshEffect,
    motionPaths,
    nextOrder,
    setEffects,
    type AnimationKind,
  } from '../../animation/effects'
  import { stepName } from '../../animation/step-name'
  import { isTurn, setTurnParam } from '../../animation/turn3d'
  import type { ParamValue } from '../../animation/registry'
  import { buildTimeline, listedSteps, moveStep, pageContext } from '../../animation/timeline'
  import { withSimulatedScroll } from '../../animation/scroll'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { getEditorConfig } from '../config'
  import { t } from '../../i18n'
  import type {
    AnimationEffect,
    CanvasElement,
    EffectSound,
    ElementAnimation,
    ElementType,
    Page,
  } from '../../types'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import AutoAnimate from './animate/AutoAnimate.svelte'
  import EffectTiming from './animate/EffectTiming.svelte'
  import MotionPolicy from './animate/MotionPolicy.svelte'
  import PageCamera from './animate/PageCamera.svelte'
  import PageTransition from './animate/PageTransition.svelte'
  import PrintNote from './animate/PrintNote.svelte'
  import SlideTimeline from './animate/SlideTimeline.svelte'
  import { canvasPreview } from './animate/canvasPreview'
  import { openLivingPanel } from './living-open'

  /**
   * The selection's effects (entrance, emphasis, exit; Add Animation for more than one),
   * picked from the motion catalogue with a live preview and their parameters, or the
   * page's animation list, transition, camera and auto-animate (docs/spec/editors.md,
   * Animate panel).
   */
  // the picker, the parameters and the previews load when the panel first shows
  const motionUi = import('./motion')

  const KIND_LABEL: Record<AnimationKind, string> = {
    entrance: 'Entrance',
    emphasis: 'Emphasis',
    exit: 'Exit',
    media: 'Media',
    path: 'Motion paths',
  }

  /** the preview playing on the canvas: a new preview, or closing the pane, ends it */
  const { previewOnCanvas, preview, stop: stopPreview } = canvasPreview()
  $effect(() => () => stopPreview())

  function label(el: CanvasElement): string {
    if (el.type === 'text') return el.text.replace(/\s+/g, ' ').slice(0, 28) || t('Text')
    if (el.type === 'image') return t('Image')
    if (el.type === 'group') return t('Group')
    if (el.type === 'line') return t('Line')
    return t('Shape')
  }
  /** the start of a click step, with the element the click is on */
  function clickLabel(on: string | undefined) {
    const el = on === undefined ? undefined : findElement(page, on)
    return el ? t('On click of {name}', { name: el.name || label(el) }) : t('On click')
  }
  /** an effect as the lists show it: its kind and its name */
  function effectName(step: Pick<ElementAnimation, 'effect' | 'params'>) {
    const { kind, label } = stepName(step)
    return t('{kind}: {effect}', { kind: t(KIND_LABEL[kind]), effect: t(label) })
  }

  // ── scope: what the document is for (its template's category, else its kind)
  const templates = (() => {
    try {
      return getEditorConfig()?.templates
    } catch {
      return undefined
    }
  })()
  const templateCategory = $derived(
    editor.doc.template
      ? templates?.index.find((s) => s.id === editor.doc.template)?.category
      : undefined,
  )
  /** "Show effects anyway" on a print document: the design scope for the session */
  let anyway = $state(false)
  // a slide with a timeline plays as a video's scene: no clicks to wait for
  const found = $derived(
    editor.page.timeline ? 'video' : motionCategory(editor.doc, templateCategory),
  )
  const category = $derived(found === 'print' && anyway ? 'design' : found)

  const ids = $derived(editor.selection)
  const page = $derived(editor.page)
  const types = $derived([
    ...new Set(
      ids.flatMap((id): ElementType[] => {
        const type = findElement(editor.page, id)?.type
        return type ? [type] : []
      }),
    ),
  ])
  // text boxes with several paragraphs can build paragraph by paragraph
  const paragraphed = $derived(
    ids.length > 0 &&
      ids.every((id) => {
        const el = findElement(editor.page, id)
        return el?.type === 'text' && el.text.includes('\n')
      }),
  )
  const PATHS = $derived(motionPaths(editor.doc.width))
  /** a motion path preset at the preview sample's size */
  const samplePath = (path: string) => {
    const id = PATHS.find((p) => p.path === path)?.id
    return motionPaths(320).find((p) => p.id === id)?.path
  }

  // ── selection: its effects, the one being edited, and the trigger the picker lists
  const list = $derived(ids.length ? effectsOf(findElement(page, ids[0]) ?? {}) : [])
  let current = $state(0)
  let adding = $state(false)
  let changing = $state(false)
  let trigger = $state<Trigger>('auto')
  const at = $derived(Math.min(current, Math.max(0, list.length - 1)))
  const anim = $derived(list[at] as ElementAnimation | undefined)
  const row = $derived.by(() => {
    const own = anim ? effectRow(anim.effect) : undefined
    const text = types.every((type) => type === 'text')
    return own?.params && !text ? { ...own, params: own.params.filter((p) => !p.text) } : own
  })
  // a new selection starts on its first effect
  const selected = $derived(ids.join(' '))
  $effect(() => {
    void selected
    current = 0
    adding = false
    changing = false
  })
  const editedEffect = $derived(anim?.effect)
  $effect(() => {
    void at
    void editedEffect
    void adding
    changing = false
  })
  // the picker lists the edited effect's trigger; an edit, which makes the effect anew, keeps
  // the one being browsed
  const editedTrigger = $derived(anim?.trigger)
  $effect(() => {
    void selected
    void at
    void editedEffect
    if (editedTrigger && !adding) trigger = editedTrigger
  })
  /** the triggers offered: the category's, and the edited effect's own */
  const offered = $derived<Trigger[]>([
    ...CATEGORY_TRIGGERS[category],
    ...(anim && !adding && !CATEGORY_TRIGGERS[category].includes(anim.trigger)
      ? [anim.trigger]
      : []),
  ])
  const listTrigger = $derived(offered.includes(trigger) ? trigger : (offered[0] ?? 'auto'))
  const rows = $derived(
    effectsFor({ category, trigger: listTrigger, types }).filter(
      (r) => r.id !== 'keyframes' || (!adding && editedEffect === 'keyframes'),
    ),
  )

  /** change the effects of every selected element */
  const editEffects = (fn: (effects: ElementAnimation[], el: CanvasElement) => void) =>
    editor.updateElements(ids, (el) => {
      const effects = effectsOf(el).map((a) => ({ ...a }))
      fn(effects, el)
      // another start has no element to click on
      for (const a of effects) if (a.trigger !== 'click') delete a.clickOn
      setEffects(el, effects)
    })

  const pick = (picked: CatalogueRow, path?: string) => {
    changing = false
    const effect = picked.id as AnimationEffect
    const fresh = (order: number) => freshEffect(effect, order, listTrigger, path)
    if (adding || !list.length) {
      // Add Animation: one more effect, after everything on the page
      const order = nextOrder(page.elements)
      editEffects((effects) => effects.push(fresh(order)))
      current = list.length
      adding = false
    } else {
      editEffects((effects) => {
        const was = effects[at]
        if (!was) return void (effects[at] = fresh(nextOrder(page.elements)))
        // another effect starts from its own defaults
        const { path: _old, params: _params, ...kept } = was
        effects[at] = {
          ...kept,
          ...(was.effect === effect && was.params ? { params: was.params } : {}),
          effect,
          trigger: listTrigger,
          duration: was.effect === effect ? was.duration : durationOf(effect),
          ...(path ? { path } : {}),
        }
      })
    }
    // Living Photo opens its own panel on the picture (docs/spec/living-photo.md, 4.1)
    if (effect === 'living-photo' && ids.length === 1) return openLivingPanel(ids[0]!)
    preview(ids, { effect, duration: path ? 2000 : durationOf(effect), path })
  }
  const patch = (p: Partial<ElementAnimation>) =>
    editEffects((effects) => {
      if (effects[at]) effects[at] = { ...effects[at]!, ...p }
    })
  /** the edited effect's sound (docs/spec/sound-effects.md, UI); none removes it */
  const setSound = (sound: EffectSound | undefined) =>
    editEffects((effects) => {
      const e = effects[at]
      if (!e) return
      if (sound === undefined) delete e.sound
      else e.sound = sound
    })
  const remove = (i: number) => {
    changing = false
    editEffects((effects) => effects.splice(i, 1))
    current = Math.max(0, i - 1)
    // an equal effect in its place leaves the effect above nothing to follow
    if (!adding && list[at]) trigger = list[at]!.trigger
  }
  /** a trigger: the edited effect takes it when it allows it; the list follows it */
  const setTrigger = (to: Trigger) => {
    trigger = to
    if (anim && !adding && row && triggersOf(row).includes(to)) patch({ trigger: to })
  }
  /** one parameter of the edited effect; a default is removed */
  const setParam = (key: string, value: ParamValue | undefined) => {
    editEffects((effects) => {
      const e = effects[at]
      if (!e) return
      if (editedEffect === 'keyframes' || e.effect === 'keyframes') {
        if (
          e.effect === editedEffect &&
          isTurn(e.params?.kf) &&
          (key === 'turn' || key === 'depth' || key === 'hinge')
        ) {
          e.params = setTurnParam(e.params, key, value)
        }
        return
      }
      const params = { ...e.params }
      if (value === undefined) delete params[key]
      else params[key] = value
      if (Object.keys(params).length) e.params = params
      else delete e.params
    })
    const now = list[at]
    if (now) preview(ids, now)
  }

  // ── page: its animation list, transition and camera
  /** counts up once the player of PowerPoint's own effects is there: compiled again with it */
  let players = $state(0)
  $effect(() => void loadPresetPlayer([page])?.then(() => players++))
  const timeline = $derived.by(() => {
    void players
    return buildTimeline(page, pageContext(editor.doc, page))
  })
  // a By Paragraph build is listed once, by its first paragraph
  const steps = $derived(listedSteps(page))

  const editPage = (fn: (p: Page) => void) =>
    editor.mapDocument((d) => fn(d.pages[editor.pageIndex]))

  /** move a step, with the steps it plays with, one place in the play order */
  const move = (button: HTMLButtonElement, i: number, dir: -1 | 1) => {
    editPage((p) => moveStep(p, i, dir))
    void refocusMoved(button, dir < 0)
  }

  /** sounds are for presentations, and stay editable wherever one is set */
  const sounds = $derived(category === 'presentation')

  const camera = $derived(page.camera)
  const cameraRows = $derived(camerasFor(category))
</script>

<!-- the previews' keyframes, while the pane is open (the show brings its own) -->
<svelte:head>
  {@html trustedHtml(`<style>${ANIMATION_CSS}</style>`)}
</svelte:head>

{#if types.includes('unknown')}
  <p>{t('Needs a newer GladOffice')}</p>
{:else if ids.length}
  <div class="animate-selection" data-animate-selection>
    {#if list.length}
      <!-- the element's effects in play order on it; the highlighted one is edited below -->
      <ol class="effects" data-effects>
        {#each list as a, i (i)}
          {@const name = effectName(a)}
          <li class="effect" class:on={i === at && !adding}>
            <button
              type="button"
              data-effect={a.effect}
              aria-pressed={i === at && !adding}
              onclick={() => {
                current = i
                adding = false
              }}
              class="effect-name"
              title={name}
            >
              <span class="step-number">{i + 1}.</span>{name}
            </button>
            <button
              type="button"
              aria-label={t('Remove animation')}
              onclick={() => remove(i)}
              class="remove-effect"
            >
              <Icon icon={Trash2} size={12} />
            </button>
          </li>
        {/each}
      </ol>
      <button
        type="button"
        data-add-animation
        data-command="panel.animate.Add animation"
        aria-pressed={adding}
        onclick={() => {
          adding = !adding
          // an added effect waits for a click where clicks are offered
          if (adding) trigger = offered.includes('click') ? 'click' : (offered[0] ?? 'auto')
        }}
        class="add-animation"
        class:on={adding}
      >
        <Icon icon={Plus} size={13} />
        {t('Add animation')}
      </button>
    {/if}

    {#if category === 'print' && !list.length}
      <PrintNote onShowAnyway={() => (anyway = true)} />
    {:else if offered.length > 1}
      <div class="stack" data-trigger>
        <span class="stack-label">{t('Starts')}</span>
        <Segmented
          value={listTrigger}
          onChange={setTrigger}
          picker
          options={offered.map((v) => ({
            value: v,
            label: t(triggerLabel(v, category)),
            command: `panel.animate.trigger.${v}`,
          }))}
        />
        {#if !adding && anim?.trigger === 'click' && anim.clickOn}
          <p class="hint">{clickLabel(anim.clickOn)}</p>
        {/if}
      </div>
    {/if}

    {#if anim && !adding}
      {#if paragraphed && animationKind(anim.effect) !== 'media' && anim.effect !== 'path'}
        <!-- PowerPoint's Effect Options › Sequence -->
        <div class="stack" data-sequence>
          <span class="stack-label">{t('Sequence')}</span>
          <Segmented
            value={anim.byParagraph ? 'paragraph' : 'one'}
            picker
            onChange={(v) =>
              editEffects((effects) => {
                const e = effects[at]
                if (e && v === 'paragraph') e.byParagraph = true
                else if (e) delete e.byParagraph
              })}
            options={[
              {
                value: 'one',
                label: t('As one object'),
                command: 'panel.animate.sequence.one',
              },
              {
                value: 'paragraph',
                label: t('By paragraph'),
                command: 'panel.animate.sequence.paragraph',
              },
            ]}
          />
        </div>
      {/if}
      <EffectTiming
        {anim}
        {row}
        {sounds}
        motion={motionUi}
        onPatch={patch}
        onSound={setSound}
        onParam={setParam}
        onPreview={() => preview(ids, anim)}
      />
      <button
        type="button"
        data-change-effect
        data-command="panel.animate.Change effect"
        aria-expanded={changing}
        onclick={() => (changing = !changing)}
        class="add-animation change-effect"
      >
        <Icon icon={changing ? ChevronDown : ChevronRight} size={13} />
        {t('Change effect')}
      </button>
    {/if}
    {#if (category !== 'print' || list.length) && (!anim || adding || changing)}
      {#await motionUi then m}
        <m.MotionPicker
          mode="effect"
          command="panel.animate.effect"
          {rows}
          value={adding ? undefined : anim?.effect}
          path={adding ? undefined : anim?.path}
          paths={PATHS}
          sample={(r, path) => m.effectSample(r, undefined, path ? samplePath(path) : undefined)}
          onPick={pick}
        />
      {/await}
    {/if}
    {#if adding}
      <p class="hint">{t('Pick the effect to add.')}</p>
    {:else if !anim && category !== 'print'}
      <p class="hint">{t('Pick an effect to animate the selection.')}</p>
    {/if}
  </div>
{:else}
  <div class="page-motion">
    <div class="stack">
      <AutoAnimate />
    </div>

    <div class="stack">
      <div class="steps-head">
        <span class="steps-title"
          >{isVideo(editor.doc) ? t('In this scene') : t('On this page')}</span
        >
        {#if steps.length > 0}
          <button
            type="button"
            onclick={() => previewOnCanvas(withSimulatedScroll(timeline, editor.doc.height), true)}
            data-command="panel.animate.Preview page"
            class="preview-page"
          >
            <Icon icon={Play} size={12} />
            {isVideo(editor.doc) ? t('Preview scene') : t('Preview page')}
          </button>
        {/if}
      </div>
      {#if steps.length === 0}
        <p class="hint">
          {t('Nothing animates yet. Select an element to give it an entrance.')}
        </p>
      {:else}
        <ol class="effects">
          {#each steps as s, i (`${s.id}:${s.index ?? 0}`)}
            {@const el = findElement(page, s.id)}
            {@const step = el && effectsOf(el)[s.index ?? 0]}
            {@const name = el ? label(el) : s.id}
            {@const effect = `${effectName(step ?? s)}${s.click ? ` · ${clickLabel(s.on)}` : ''}`}
            <li class="step">
              <button
                type="button"
                onclick={() => editor.select([s.id])}
                class="step-name"
                title="{name} · {effect}"
              >
                <!-- inline: spaces between these would show -->
                <span class="step-number">{i + 1}.</span>{name}<span class="step-effect"
                  >· {effect}</span
                >
              </button>
              <button
                type="button"
                aria-label={t('Move up')}
                onclick={(event) => move(event.currentTarget, i, -1)}
                disabled={i === 0 || s.on !== steps[i - 1]!.on}
                class="move"
              >
                <Icon icon={ArrowUp} size={12} />
              </button>
              <button
                type="button"
                aria-label={t('Move down')}
                onclick={(event) => move(event.currentTarget, i, 1)}
                disabled={i === steps.length - 1 || s.on !== steps[i + 1]!.on}
                class="move"
              >
                <Icon icon={ArrowDown} size={12} />
              </button>
            </li>
          {/each}
        </ol>
      {/if}
    </div>

    <div class="stack">
      <span class="stack-label"
        >{isVideo(editor.doc) ? t('Scene transition') : t('Page transition')}</span
      >
      <PageTransition
        {category}
        {sounds}
        motion={motionUi}
        {editPage}
        onShowAnyway={() => (anyway = true)}
      />
    </div>

    {#if cameraRows.length || camera}
      <div class="stack" data-page-camera>
        <span class="stack-label">{t('Camera')}</span>
        <PageCamera {camera} rows={cameraRows} motion={motionUi} {editPage} />
      </div>
    {/if}

    {#if editor.doc.kind === 'deck'}
      <div class="stack"><SlideTimeline /></div>
    {/if}

    {#if category !== 'print'}
      <fieldset class="stack" data-motion-policy>
        <MotionPolicy />
      </fieldset>
    {/if}
  </div>
{/if}

<style>
  /* the selection's effects */
  .animate-selection > :global(:not(:last-child)) {
    margin-block-end: 1rem;
  }

  .animate-selection,
  .page-motion {
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .effects > :global(:not(:last-child)) {
    margin-block-end: 0.25rem;
  }

  .effect,
  .step {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
  }

  .effect.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
  }

  .effect-name,
  .step-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
    color: var(--color-ink-700);
  }

  .step-number {
    margin-right: 0.25rem;
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }

  .remove-effect,
  .move {
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .remove-effect:hover,
    .move:hover {
      background-color: var(--color-ink-100);
    }

    .remove-effect:hover {
      color: var(--color-danger);
    }
  }

  /* Add animation, and None for transitions and camera moves: pressed or not */
  .add-animation,
  .page-motion :global(.none-choice) {
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .add-animation {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-weight: 600;
  }

  .change-effect {
    color: var(--color-ink-500);
    font-weight: 500;
  }

  .page-motion :global(.none-choice) {
    width: 100%;
    border-radius: 0.375rem;
    padding-inline: 0.375rem;
    padding-block: 0.375rem;
    font-weight: 500;
  }

  .add-animation.on,
  .page-motion :global(.none-choice.on) {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .add-animation:not(.on):hover,
    .page-motion :global(.none-choice:not(.on):hover) {
      background-color: var(--color-ink-50);
    }
  }

  .stack > :global(:not(:last-child)) {
    margin-block-end: 0.5rem;
  }

  .stack-label {
    display: block;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .hint {
    color: var(--color-ink-400);
  }

  /* the page's motion: auto-animate, its steps, transition, camera, viewers */
  .page-motion > :global(:not(:last-child)) {
    margin-block-end: 1.25rem;
  }

  .steps-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .steps-title {
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .preview-page {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.375rem;
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-weight: 600;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .preview-page:hover {
      background-color: var(--color-brand-50);
    }

    .step-name:hover {
      color: var(--color-brand-600);
    }
  }

  .step-effect {
    margin-left: 0.25rem;
    color: var(--color-ink-400);
  }
</style>
