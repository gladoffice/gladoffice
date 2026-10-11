<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import {
    Eye,
    EyeOff,
    Group,
    Image as ImageIcon,
    Lock,
    LockOpen,
    Minus,
    Shapes,
    Table,
    ChartColumnBig,
    Film,
    Type,
  } from 'lucide'
  import type { CanvasElement } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { shownName, t } from '../../i18n'
  import { shapeById } from '../../data/shapes'
  import Icon from '../ui/Icon.svelte'

  /** Layer list for the current page, topmost first. Drag to reorder. */
  const LAYER_ICONS = {
    text: Type,
    image: ImageIcon,
    shape: Shapes,
    line: Minus,
    group: Group,
    table: Table,
    chart: ChartColumnBig,
    media: Film,
  }

  function layerLabel(el: CanvasElement): string {
    if (el.name) return shownName(el.name)
    if (el.type === 'text') {
      const text = el.text.trim().replace(/\s+/g, ' ')
      if (!text) return t('Text')
      return text.length > 24 ? `${text.slice(0, 24)}…` : text
    }
    if (el.type === 'shape') return t(shapeById(el.shapeId).name)
    if (el.type === 'image') return t('Image')
    if (el.type === 'line') return t('Line')
    if (el.type === 'table') return t('Table')
    if (el.type === 'chart') return t('Chart')
    if (el.type === 'media') return el.kind === 'video' ? t('Video') : t('Audio')
    return t('Group')
  }

  let renamingId = $state<string | null>(null)
  let draft = $state('')
  let dragId = $state<string | null>(null)
  let dropIndex = $state<number | null>(null)

  // displayed topmost-first; the store keeps bottom-first order
  const display = $derived([...editor.page.elements].reverse())

  const commitRename = (id: string) => {
    const name = draft.trim()
    editor.updateElements([id], (el) => {
      el.name = name || undefined
    })
    renamingId = null
  }

  const finishDrag = () => {
    dragId = null
    dropIndex = null
  }

  const onDrop = () => {
    const from = display.findIndex((e) => e.id === dragId)
    if (from >= 0 && dropIndex !== null) {
      const next = [...display]
      const [moved] = next.splice(from, 1)
      next.splice(from < dropIndex ? dropIndex - 1 : dropIndex, 0, moved)
      // store expects bottom-first (topmost last)
      editor.setElementOrder(next.reverse().map((e) => e.id))
    }
    finishDrag()
  }

  const toggle = (id: string, key: 'hidden' | 'locked') =>
    editor.updateElements([id], (el) => {
      el[key] = !el[key] || undefined
    })

  const ROW_BTN =
    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-400 transition-all hover:bg-ink-100 hover:text-ink-700'
</script>

{#snippet indicator()}
  <div class="mx-2 -my-px h-0.5 rounded-full bg-brand-500"></div>
{/snippet}

{#if !display.length}
  <div class="px-6 py-10 text-center text-xs text-ink-400">{t('No elements yet')}</div>
{:else}
  <div
    role="list"
    class="flex flex-col gap-0.5 py-2"
    ondragover={(e) => {
      if (dragId) e.preventDefault()
    }}
    ondrop={(e) => {
      e.preventDefault()
      onDrop()
    }}
  >
    {#each display as el, i (el.id)}
      {@const selected = editor.selection.includes(el.id)}
      <div role="listitem">
        {#if dropIndex === i}{@render indicator()}{/if}
        <div
          role="button"
          tabindex="0"
          draggable={renamingId !== el.id}
          ondragstart={(e) => {
            dragId = el.id
            e.dataTransfer?.setData('text/plain', el.id)
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
          }}
          ondragend={finishDrag}
          ondragover={(e) => {
            if (!dragId) return
            e.preventDefault()
            const rect = e.currentTarget.getBoundingClientRect()
            dropIndex = i + (e.clientY > rect.top + rect.height / 2 ? 1 : 0)
          }}
          onclick={(e) => editor.select([el.id], { additive: e.shiftKey })}
          onkeydown={(e) => {
            if (e.key === 'Enter' && e.target === e.currentTarget) editor.select([el.id])
          }}
          class="group mx-2 flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition-colors {selected
            ? 'bg-brand-50 ring-1 ring-brand-200'
            : 'hover:bg-ink-50'} {el.hidden ? 'opacity-50' : ''}"
        >
          <span class={selected ? 'text-brand-600' : 'text-ink-400'}>
            <Icon icon={LAYER_ICONS[el.type]} size={14} />
          </span>
          {#if renamingId === el.id}
            <input
              type="text"
              bind:value={draft}
              {@attach (node) => node.focus()}
              onfocus={(e) => e.currentTarget.select()}
              onblur={() => commitRename(el.id)}
              onkeydown={(e) => {
                if (e.key === 'Enter') commitRename(el.id)
                if (e.key === 'Escape') renamingId = null
              }}
              onclick={(e) => e.stopPropagation()}
              class="min-w-0 flex-1 rounded border border-brand-300 bg-surface px-1 py-0.5 text-xs text-ink-900 outline-none"
            />
          {:else}
            <span
              role="presentation"
              class="min-w-0 flex-1 truncate text-xs text-ink-700"
              ondblclick={(e) => {
                e.stopPropagation()
                renamingId = el.id
                draft = el.name ?? layerLabel(el)
              }}
            >
              {layerLabel(el)}
            </span>
          {/if}
          <button
            type="button"
            title={el.hidden ? t('Show') : t('Hide')}
            aria-label={el.hidden ? t('Show') : t('Hide')}
            onclick={(e) => {
              e.stopPropagation()
              toggle(el.id, 'hidden')
            }}
            class="{ROW_BTN} {el.hidden ? '' : 'opacity-0 group-hover:opacity-100'}"
          >
            <Icon icon={el.hidden ? EyeOff : Eye} size={13} />
          </button>
          <button
            type="button"
            title={el.locked ? t('Unlock') : t('Lock')}
            aria-label={el.locked ? t('Unlock') : t('Lock')}
            onclick={(e) => {
              e.stopPropagation()
              toggle(el.id, 'locked')
            }}
            class="{ROW_BTN} {el.locked ? '' : 'opacity-0 group-hover:opacity-100'}"
          >
            <Icon icon={el.locked ? Lock : LockOpen} size={13} />
          </button>
        </div>
      </div>
    {/each}
    {#if dropIndex === display.length}{@render indicator()}{/if}
  </div>
{/if}
