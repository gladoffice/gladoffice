import { ArrowDown, ArrowUp, Play, Sparkles, Trash2 } from 'lucide-react'
import { ANIMATION_CSS, ANIMATION_EFFECTS } from '../../animation/keyframes'
import { autoAnimate } from '../../animation/auto'
import { oabPlayer } from '../../animation/player'
import { buildTimeline, type Timeline } from '../../animation/timeline'
import { findElement, useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import type {
  AnimationEffect,
  CanvasElement,
  ElementAnimation,
  Page,
  PageTransition,
} from '../../types'
import { pageHeight } from '../../utils/pages'
import { NumberField, Segmented } from '../ui'

/** Entrance animations for the selection, or the page's animation list, transition and auto-animate. */

const EFFECT_LABEL: Record<AnimationEffect, string> = {
  fade: 'Fade',
  'fly-up': 'Fly up',
  'fly-down': 'Fly down',
  'fly-left': 'Fly in from left',
  'fly-right': 'Fly in from right',
  zoom: 'Zoom',
  wipe: 'Wipe',
  typewriter: 'Typewriter',
}

const DEFAULT_DURATION: Record<AnimationEffect, number> = {
  fade: 500,
  'fly-up': 600,
  'fly-down': 600,
  'fly-left': 600,
  'fly-right': 600,
  zoom: 700,
  wipe: 700,
  typewriter: 1200,
}

/** play a timeline on the canvas (the editor's own page view), then settle */
function previewOnCanvas(timeline: Timeline) {
  const root = document.querySelector<HTMLElement>('.oab-viewport')
  if (!root) return
  if (!document.getElementById('oab-anim-css')) {
    const style = document.createElement('style')
    style.id = 'oab-anim-css'
    style.textContent = ANIMATION_CSS
    document.head.appendChild(style)
  }
  const player = oabPlayer(root, timeline)
  player.reset()
  void player.playAuto().then(() => {
    const step = () => {
      if (player.next()) setTimeout(step, 900)
      else setTimeout(() => player.finish(), 900)
    }
    step()
  })
}

function label(el: CanvasElement, t: (k: string) => string): string {
  if (el.type === 'text') return el.text.replace(/\s+/g, ' ').slice(0, 28) || t('Text')
  if (el.type === 'image') return t('Image')
  if (el.type === 'group') return t('Group')
  if (el.type === 'line') return t('Line')
  return t('Shape')
}

export function AnimatePanel() {
  const selection = useEditor((s) => s.selection)
  return selection.length > 0 ? <ElementAnimation ids={selection} /> : <PageAnimation />
}

function ElementAnimation({ ids }: { ids: string[] }) {
  const t = useT()
  const page = useEditor((s) => s.doc.pages[s.pageIndex])
  const updateElements = useEditor((s) => s.updateElements)
  const first = findElement(page, ids[0])
  const anim = first?.animation

  const nextOrder = () => Math.max(-1, ...page.elements.map((e) => e.animation?.order ?? -1)) + 1

  const setEffect = (effect: AnimationEffect) => {
    const order = anim?.order ?? nextOrder()
    updateElements(ids, (el) => {
      el.animation = {
        effect,
        duration: anim && anim.effect === effect ? anim.duration : DEFAULT_DURATION[effect],
        delay: el.animation?.delay ?? 0,
        trigger: el.animation?.trigger ?? 'auto',
        order: el.animation?.order ?? order,
      }
    })
    previewOnCanvas({
      auto: ids.map((id) => ({ id, effect, duration: DEFAULT_DURATION[effect], delay: 0 })),
      clicks: [],
    })
  }
  const patch = (p: Partial<ElementAnimation>) =>
    updateElements(ids, (el) => {
      if (el.animation) el.animation = { ...el.animation, ...p }
    })

  return (
    <div className="space-y-4 px-3 pb-4 text-xs">
      <div className="grid grid-cols-2 gap-1.5">
        {ANIMATION_EFFECTS.map((effect) => (
          <button
            key={effect}
            type="button"
            aria-pressed={anim?.effect === effect}
            onClick={() => setEffect(effect)}
            className={`rounded-lg border px-2 py-2 text-left font-medium transition-colors ${
              anim?.effect === effect
                ? 'border-brand-400 bg-brand-50 text-brand-700'
                : 'border-ink-200 text-ink-700 hover:border-ink-300 hover:bg-ink-50'
            }`}
          >
            {t(EFFECT_LABEL[effect])}
          </button>
        ))}
      </div>

      {anim ? (
        <>
          <div className="space-y-2">
            <span className="block font-semibold text-ink-500">{t('Starts')}</span>
            <Segmented
              value={anim.trigger}
              onChange={(trigger) => patch({ trigger })}
              options={[
                { value: 'auto', label: t('With the page') },
                { value: 'click', label: t('On click') },
              ]}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <NumberField
              width={40}
              label={t('Duration')}
              suffix="ms"
              min={100}
              max={5000}
              step={100}
              value={anim.duration}
              onCommit={(duration) => patch({ duration })}
            />
            <NumberField
              width={40}
              label={t('Delay')}
              suffix="ms"
              min={0}
              max={10000}
              step={100}
              value={anim.delay}
              onCommit={(delay) => patch({ delay })}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                previewOnCanvas({
                  auto: ids.map((id) => ({
                    id,
                    effect: anim.effect,
                    duration: anim.duration,
                    delay: 0,
                  })),
                  clicks: [],
                })
              }
              className="flex items-center gap-1.5 rounded-lg bg-ink-100 px-3 py-2 font-semibold text-ink-700 hover:bg-ink-200"
            >
              <Play size={13} /> {t('Preview')}
            </button>
            <button
              type="button"
              onClick={() =>
                updateElements(ids, (el) => {
                  delete el.animation
                })
              }
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 font-semibold text-ink-500 hover:bg-ink-50 hover:text-red-600"
            >
              <Trash2 size={13} /> {t('Remove animation')}
            </button>
          </div>
        </>
      ) : (
        <p className="text-ink-400">{t('Pick an effect to animate the selection.')}</p>
      )}
    </div>
  )
}

function PageAnimation() {
  const t = useT()
  const doc = useEditor((s) => s.doc)
  const pageIndex = useEditor((s) => s.pageIndex)
  const mapDocument = useEditor((s) => s.mapDocument)
  const select = useEditor((s) => s.select)
  const page = doc.pages[pageIndex]
  const timeline = buildTimeline(page)
  const steps = [
    ...timeline.auto.map((s) => ({ ...s, click: false })),
    ...timeline.clicks.flat().map((s) => ({ ...s, click: true })),
  ]

  const editPage = (fn: (p: Page) => void) =>
    mapDocument((d) => {
      fn(d.pages[pageIndex])
    })

  /** swap the play order of two steps (orders are renumbered so ties can't stick) */
  const move = (i: number, dir: -1 | 1) => {
    const ordered = [...timeline.auto, ...timeline.clicks.flat()].map((s) => s.id)
    const j = i + dir
    if (j < 0 || j >= ordered.length) return
    ;[ordered[i], ordered[j]] = [ordered[j], ordered[i]]
    editPage((p) => {
      ordered.forEach((id, order) => {
        const el = findElement(p, id)
        if (el?.animation) el.animation.order = order
      })
    })
  }

  const animateAll = (all: boolean) =>
    mapDocument((d) => {
      d.pages = d.pages.map((p, i) =>
        all || i === pageIndex ? autoAnimate(p, { width: d.width, height: pageHeight(d, p) }) : p,
      )
    })

  const transition = page.transition
  const setTransition = (next: PageTransition | undefined) =>
    editPage((p) => {
      if (next) p.transition = next
      else delete p.transition
    })

  return (
    <div className="space-y-5 px-3 pb-4 text-xs">
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => animateAll(false)}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 font-semibold text-white hover:bg-brand-600"
        >
          <Sparkles size={14} /> {t('Auto-animate this page')}
        </button>
        <button
          type="button"
          onClick={() => animateAll(true)}
          className="w-full rounded-lg bg-ink-100 px-3 py-2 font-semibold text-ink-700 hover:bg-ink-200"
        >
          {t('Auto-animate all pages')}
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-ink-500">{t('On this page')}</span>
          {steps.length > 0 && (
            <button
              type="button"
              onClick={() => previewOnCanvas(timeline)}
              className="flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-brand-600 hover:bg-brand-50"
            >
              <Play size={12} /> {t('Preview page')}
            </button>
          )}
        </div>
        {steps.length === 0 ? (
          <p className="text-ink-400">
            {t('Nothing animates yet. Select an element to give it an entrance.')}
          </p>
        ) : (
          <ol className="space-y-1">
            {steps.map((s, i) => {
              const el = findElement(page, s.id)
              return (
                <li
                  key={s.id}
                  className="flex items-center gap-1 rounded-lg border border-ink-100 px-2 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => select([s.id])}
                    className="min-w-0 flex-1 truncate text-left text-ink-700 hover:text-brand-600"
                  >
                    <span className="mr-1 tabular-nums text-ink-400">{i + 1}.</span>
                    {el ? label(el, t) : s.id}
                    <span className="ml-1 text-ink-400">
                      · {t(EFFECT_LABEL[s.effect])}
                      {s.click ? ` · ${t('On click')}` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={t('Move up')}
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    className="rounded p-1 text-ink-400 hover:bg-ink-100 disabled:opacity-30"
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label={t('Move down')}
                    onClick={() => move(i, 1)}
                    disabled={i === steps.length - 1}
                    className="rounded p-1 text-ink-400 hover:bg-ink-100 disabled:opacity-30"
                  >
                    <ArrowDown size={12} />
                  </button>
                </li>
              )
            })}
          </ol>
        )}
      </div>

      <div className="space-y-2">
        <span className="block font-semibold text-ink-500">{t('Page transition')}</span>
        <Segmented
          value={transition?.effect ?? 'none'}
          onChange={(effect) =>
            setTransition(
              effect === 'none' ? undefined : { effect, duration: transition?.duration ?? 600 },
            )
          }
          options={[
            { value: 'none', label: t('None') },
            { value: 'fade', label: t('Fade') },
            { value: 'push', label: t('Push') },
            { value: 'zoom', label: t('Zoom') },
          ]}
        />
        {transition && (
          <NumberField
            label={t('Duration')}
            suffix="ms"
            min={100}
            max={3000}
            step={100}
            value={transition.duration}
            onCommit={(duration) => setTransition({ ...transition, duration })}
          />
        )}
      </div>
    </div>
  )
}
