<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { useUiStore } from '@/app/stores/uiStore';
  import {
    Ruler,
    Columns2,
    ArrowRight,
    Circle,
    Eraser,
    Highlighter,
    Image,
    MessageSquare,
    MessageSquareQuote,
    Minus,
    Pencil,
    Pentagon,
    Square,
    Stamp,
    StickyNote,
    Strikethrough,
    TextCursorInput,
    Underline,
    Waypoints,
    WrapText,
  } from 'lucide';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonStack from '../RibbonStack.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import RibbonMenuButton from '../RibbonMenuButton.svelte';
  import ColorButton from '../ColorButton.svelte';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore, type Tool } from '@/app/stores/viewStore';
  import { BUILTIN_STAMPS, useAnnotationStore } from '@/app/stores/annotationStore';
  import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';

  const document = watch(useDocumentStore);
  const view = watch(useViewStore);
  const annotation = watch(useAnnotationStore);
  const hasDoc = $derived(document.current.doc !== null);
  const tool = $derived(view.current.tool);
  const setTool = useViewStore.getState().setTool;
  const leftPanel = $derived(view.current.leftPanel);
  const setLeftPanel = useViewStore.getState().setLeftPanel;
  const style = $derived(annotation.current.style);
  const setStyle = useAnnotationStore.getState().setStyle;
  const setStamp = useAnnotationStore.getState().setStamp;
  const stamp = $derived(annotation.current.stamp);
  const d = $derived(!hasDoc);
  const toggle = (next: Tool) => setTool(tool === next ? 'hand' : next);
  const pickStampImage = async () => {
    const file = await pickImageFile();
    if (!file) return;
    const { decoded, jpegBytes } = await decodeImageForEmbed(file);
    setStamp({
      kind: 'image',
      image: { rgba: decoded.rgba, width: decoded.width, height: decoded.height, jpeg: jpegBytes },
      label: file.name,
    });
    setTool('stamp');
  };
</script>

{#snippet btn(id: Tool, icon: typeof Square, label: string, testId?: string)}
  <RibbonButton
    {icon}
    {label}
    disabled={d}
    active={tool === id}
    onclick={() => toggle(id)}
    {testId}
  />
{/snippet}
<RibbonGroup label={t('ribbon.groups.textMarkup')}>
  {@render btn('highlight', Highlighter, t('ribbon.review.highlight'), 'tool-highlight')}
  {@render btn('underline', Underline, t('ribbon.review.underline'))}
  {@render btn('strikeout', Strikethrough, t('ribbon.review.strikeout'))}
  {@render btn('squiggly', WrapText, t('ribbon.review.squiggly'))}
  <RibbonStack>
    <ColorButton
      label={t('review.highlightColor')}
      value={style.highlightColor}
      onChange={(hex) => setStyle({ highlightColor: hex })}
      disabled={d}
    />
  </RibbonStack>
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.comments')}>
  <RibbonButton
    icon={Columns2}
    label={t('compare.title')}
    disabled={d}
    onclick={() => useUiStore.getState().openDialog('compare')}
    testId="review-compare"
  />
  {@render btn('note', StickyNote, t('ribbon.review.note'), 'tool-note')}
  {@render btn('textbox', TextCursorInput, t('ribbon.review.textBox'), 'tool-textbox')}
  {@render btn('callout', MessageSquareQuote, t('ribbon.review.callout'))}
  <RibbonButton
    icon={MessageSquare}
    label={t('ribbon.review.comments')}
    disabled={d}
    active={leftPanel === 'comments'}
    onclick={() => setLeftPanel(leftPanel === 'comments' ? 'pages' : 'comments')}
    testId="panel-comments-btn"
  />
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.shapes')}>
  <RibbonButton
    icon={Ruler}
    label={t('measure.title')}
    disabled={d}
    onclick={() => useUiStore.getState().openDialog('measure')}
    testId="review-measure"
  />
  {@render btn('rect', Square, t('ribbon.review.rectangle'), 'tool-rect')}
  {@render btn('ellipse', Circle, t('ribbon.review.ellipse'))}
  {@render btn('line', Minus, t('ribbon.review.line'))}
  {@render btn('arrow', ArrowRight, t('ribbon.review.arrow'))}
  {@render btn('polygon', Pentagon, t('ribbon.review.polygon'))}
  {@render btn('polyline', Waypoints, t('ribbon.review.polyline'))}
  {@render btn('ink', Pencil, t('ribbon.review.pencil'), 'tool-ink')}
  {@render btn('eraser', Eraser, t('ribbon.review.eraser'))}
  <div class="flex flex-col gap-1 pt-0.5">
    <div class="flex items-center gap-1">
      <ColorButton
        label={t('review.stroke')}
        value={style.strokeColor}
        onChange={(hex) => setStyle({ strokeColor: hex })}
        disabled={d}
      />
      <ColorButton
        label={t('review.fill')}
        value={style.fillColor}
        onChange={(hex) => setStyle({ fillColor: hex })}
        disabled={d}
      />
      {#if style.fillColor}
        <button
          type="button"
          class="text-[11px] text-slate-500 hover:underline"
          onclick={() => setStyle({ fillColor: null })}
          >{t('review.noFill')}
        </button>
      {/if}
    </div>
    <div class="flex items-center gap-2 text-[11px] text-slate-600">
      <label class="flex items-center gap-1"
        >{t('review.width')}
        <select
          class="h-5 rounded border border-slate-300 bg-white"
          value={style.strokeWidth}
          onchange={(e) => setStyle({ strokeWidth: Number(e.currentTarget.value) })}
          disabled={d}
        >
          {#each [0.5, 1, 2, 3, 4, 6, 8, 12] as w}
            <option value={w}>{w}pt </option>
          {/each}
        </select>
      </label>
      <label class="flex items-center gap-1"
        >{t('review.opacity')}
        <select
          class="h-5 rounded border border-slate-300 bg-white"
          value={style.opacity}
          onchange={(e) => setStyle({ opacity: Number(e.currentTarget.value) })}
          disabled={d}
        >
          {#each [1, 0.75, 0.5, 0.25] as o}
            <option value={o}>{Math.round(o * 100)}% </option>
          {/each}
        </select>
      </label>
    </div>
  </div>
</RibbonGroup>
<RibbonGroup label={t('ribbon.groups.stamps')}>
  <RibbonMenuButton
    icon={Stamp}
    label={tool === 'stamp'
      ? stamp.labelKey
        ? t(stamp.labelKey)
        : stamp.label!
      : t('ribbon.review.stamp')}
    disabled={d}
    testId="tool-stamp"
    entries={[
      ...BUILTIN_STAMPS.map((s) => ({
        label: t(s.labelKey!),
        onSelect: () => {
          setStamp(s);
          setTool('stamp');
        },
      })),
      'separator' as const,
      { icon: Image, label: t('review.customStamp'), onSelect: () => void pickStampImage() },
    ]}
  />
</RibbonGroup>
