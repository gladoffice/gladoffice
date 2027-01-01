<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '@/web-svelte/reactive';
  import { uiStore } from '@/app/stores/uiStore';
  import {
    Ruler,
    Columns2,
    ArrowRight,
    Circle,
    Eraser,
    Highlighter,
    Image,
    Languages,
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
  import { translatesHere } from '@gladoffice/platform/ai-mode';
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte';
  import { documentAllows, documentStore } from '@/app/stores/documentStore';
  import { viewStore, type Tool } from '@/app/stores/viewStore';
  import { BUILTIN_STAMPS, annotationStore } from '@/app/stores/annotationStore';
  import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';

  const document = documentStore;
  const view = viewStore;
  const annotation = annotationStore;
  const hasDoc = $derived(document.current.doc !== null);
  const tool = $derived(view.current.tool);
  const setTool = viewStore.getState().setTool;
  const leftPanel = $derived(view.current.leftPanel);
  const setLeftPanel = viewStore.getState().setLeftPanel;
  const style = $derived(annotation.current.style);
  const setStyle = annotationStore.getState().setStyle;
  const setStamp = annotationStore.getState().setStamp;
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
    command={`tool.${id}`}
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
      command="ribbon.review.highlightColor"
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
    command="ribbon.compare.title"
    disabled={d}
    onclick={() => uiStore.getState().openDialog('compare')}
    testId="review-compare"
  />
  <span class={['translate', !translatesHere() && 'gladoffice-ai gladoffice-ai-direct']}>
    <RibbonButton
      icon={Languages}
      label={t('ribbon.review.translateDocument')}
      command="ribbon.review.translateDocument"
      disabled={d || !documentAllows('copy') || !documentAllows('modify')}
      onclick={() => uiStore.getState().openDialog('translate')}
    />
  </span>
  {@render btn('note', StickyNote, t('ribbon.review.note'), 'tool-note')}
  {@render btn('textbox', TextCursorInput, t('ribbon.review.textBox'), 'tool-textbox')}
  {@render btn('callout', MessageSquareQuote, t('ribbon.review.callout'))}
  <RibbonButton
    icon={MessageSquare}
    label={t('ribbon.review.comments')}
    command="ribbon.review.comments"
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
    command="ribbon.measure.title"
    disabled={d}
    onclick={() => uiStore.getState().openDialog('measure')}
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
  <div class="style-group">
    <div class="line">
      <ColorButton
        label={t('review.stroke')}
        command="ribbon.review.stroke"
        value={style.strokeColor}
        onChange={(hex) => setStyle({ strokeColor: hex })}
        disabled={d}
      />
      <ColorButton
        label={t('review.fill')}
        command="ribbon.review.fill"
        value={style.fillColor}
        onChange={(hex) => setStyle({ fillColor: hex })}
        disabled={d}
      />
      {#if style.fillColor}
        <button
          type="button"
          class="no-fill"
          data-command="ribbon.review.noFill"
          onclick={() => setStyle({ fillColor: null })}
          >{t('review.noFill')}
        </button>
      {/if}
    </div>
    <div class="stroke-row gladoffice-form">
      <div class="line">
        <span>{t('review.width')}</span>
        <LazySelect
          class="stroke-select"
          data-command="ribbon.review.strokeWidth"
          aria-label={t('review.width')}
          value={style.strokeWidth}
          options={[0.5, 1, 2, 3, 4, 6, 8, 12].map((w) => ({ value: w, label: `${w}pt` }))}
          onchange={(e) => setStyle({ strokeWidth: Number(e.currentTarget.value) })}
          disabled={d}
        />
      </div>
      <div class="line">
        <span>{t('review.opacity')}</span>
        <LazySelect
          class="stroke-select"
          data-command="ribbon.review.opacity"
          aria-label={t('review.opacity')}
          value={style.opacity}
          options={[1, 0.75, 0.5, 0.25].map((o) => ({ value: o, label: `${Math.round(o * 100)}%` }))}
          onchange={(e) => setStyle({ opacity: Number(e.currentTarget.value) })}
          disabled={d}
        />
      </div>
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
    command="ribbon-menu.review.stamps"
    entries={[
      ...BUILTIN_STAMPS.map((s) => ({
        label: t(s.labelKey!),
        command: `ribbon-menu.review.stamps.${s.labelKey!.split('.').pop()}`,
        onSelect: () => {
          setStamp(s);
          setTool('stamp');
        },
      })),
      'separator' as const,
      { icon: Image, label: t('review.customStamp'), command: 'ribbon-menu.review.customStamp', onSelect: () => void pickStampImage() },
    ]}
  />
</RibbonGroup>

<style>
  .translate {
    display: contents;
  }

  .style-group {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding-top: 0.125rem;
  }

  .line {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .no-fill {
    font-size: 11px;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .no-fill:hover {
      text-decoration-line: underline;
    }
  }

  .stroke-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 11px;
    color: var(--text-secondary);
  }

  /* the shared Select's trigger, as small as the select was */
  .stroke-row :global(.stroke-select) {
    height: 1.25rem;
    min-height: 1.25rem;
    border-radius: 0.25rem;
    padding-inline: 0.25rem;
    font-size: 11px;
  }
</style>
