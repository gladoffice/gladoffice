<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t, watch } from '@/web-svelte/reactive';
  import { openImageTools } from '@/app/editor/open-image-tools';
  import {
    AlignCenter,
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignEndHorizontal,
    AlignEndVertical,
    AlignLeft,
    AlignRight,
    AlignStartHorizontal,
    AlignStartVertical,
    ArrowDownToLine,
    ArrowUpToLine,
    Layers,
    Bold,
    BringToFront,
    CaseSensitive,
    Combine,
    FileOutput,
    FlipHorizontal2,
    FlipVertical2,
    ImagePlus,
    Images,
    Italic,
    Lock,
    LockOpen,
    Replace,
    RotateCcw,
    RotateCw,
    SendToBack,
    Shapes,
    SquareSplitVertical,
    Trash2,
    Type,
    Upload,
    WrapText,
  } from 'lucide';
  import { FEATURE_SVG } from '@gladoffice/platform/features';
  import { linkHost } from '@/app/editor/link-host';
  import RibbonGroup from '../RibbonGroup.svelte';
  import RibbonStack from '../RibbonStack.svelte';
  import RibbonButton from '../RibbonButton.svelte';
  import RibbonMenuButton from '../RibbonMenuButton.svelte';
  import FontFamilySelect from '../FontFamilySelect.svelte';
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte';
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte';
  import ColorButton from '../ColorButton.svelte';
  import { editorStore } from '@/app/editor/editorSession';
  import { deviceFonts, onDeviceFonts } from '@gladoffice/fonts/device';
  import { toolbarController } from '@/app/editor/toolbar-controller';
  import { selectionActions } from '@/app/editor/selection-actions';
  import { editActions } from '@/app/editor/edit-actions';
  import { toCssHex } from '@/engine/text/model/Color';
  import { familyOf, flipBold } from '@/engine/text/util/fontFamily';
  import { viewStore } from '@/app/stores/viewStore';

  const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];

  const view = viewStore;
  const editor = watch(editorStore);
  const selected = watch({
    getState: () => editorStore.selection.value,
    subscribe: (update) => editorStore.selection.subscribe(update),
  });
  const fonts = watch({ getState: deviceFonts, subscribe: onDeviceFonts });
  const state = $derived(editor.current);
  const pages = $derived(state.pages);
  const hasDocument = $derived(state.hasDocument);
  const selection = $derived(selected.current);
  const localFonts = $derived(fonts.current);
  const c = $derived.by(() => {
    void pages;
    void hasDocument;
    void selection;
    void localFonts;
    return toolbarController(editorStore);
  });
  const sel = selectionActions(editorStore);
  const actions = editActions();
  /** the shell's libraries, to insert into this PDF (absent outside the shell) */
  const openLibrary = linkHost.openLibrary;
  const tool = $derived(view.current.tool);
  const setTool = viewStore.getState().setTool;
  const ts = $derived(c.state);
  // The toolbar's family is the run's font id ("base14:Helvetica"); flip its family name.
  const boldTarget = $derived(ts.fontFamily ? flipBold(familyOf(ts.fontFamily), !ts.bold) : null);
  const noRuns = $derived(!c.hasRunSelection);
  const noImages = $derived(!c.hasImageSelection);
</script>

<RibbonGroup label={t('edit.groups.font')}>
  <div class="font-group">
    <div class="font-row gladoffice-form">
      <FontFamilySelect
        value={ts.fontFamily}
        documentFamilies={c.documentFamilies}
        mixed={ts.mixed.fontFamily}
        disabled={noRuns}
        onChange={c.onChangeFontFamily}
      />
      <!-- the unit sits before the select's chevron; a mixed size ("Mixed") shows none -->
      <UnitBox unit={ts.mixed.fontSize ? '' : 'pt'} class="font-size-box">
        {#snippet children(unitId)}
          <LazySelect
            aria-label={t('edit.font.size')}
            aria-describedby={unitId}
            data-command="ribbon.edit.font.size"
            data-testid="font-size"
            class="font-size"
            value={ts.mixed.fontSize || ts.fontSize === null
              ? ''
              : String(Math.round(ts.fontSize * 10) / 10)}
            options={[
              { value: '', label: ts.mixed.fontSize ? t('edit.font.mixed') : '' },
              ...(ts.fontSize !== null && !FONT_SIZES.includes(ts.fontSize)
                ? [ts.fontSize, ...FONT_SIZES]
                : FONT_SIZES
              ).map((s) => ({
                value: String(Math.round(s * 10) / 10),
                label: String(Math.round(s * 10) / 10),
              })),
            ]}
            disabled={noRuns}
            onchange={(e) =>
              e.currentTarget.value && c.onChangeFontSize(Number(e.currentTarget.value))}
          />
        {/snippet}
      </UnitBox>
    </div>
    <div class="format-row">
      <RibbonButton
        size="small"
        icon={Bold}
        label={t('edit.font.bold')}
        command="ribbon.edit.font.bold"
        active={ts.bold}
        disabled={noRuns || !boldTarget}
        onclick={() => boldTarget && c.onChangeFontFamily(boldTarget)}
      />
      <RibbonButton
        size="small"
        icon={Italic}
        label={t('edit.font.italic')}
        command="ribbon.edit.font.italic"
        active={ts.italic}
        disabled={noRuns || !ts.canItalic}
        onclick={() => void c.onToggleItalic()}
      />
      <ColorButton
        label={t('edit.font.fill')}
        command="ribbon.edit.font.fill"
        value={ts.fill ? toCssHex(ts.fill) : null}
        disabled={noRuns}
        onChange={(hex) => c.onChangeFill(hex)}
        testId="fill-color"
      />
      <ColorButton
        label={t('edit.font.outline')}
        command="ribbon.edit.font.outline"
        value={ts.stroke ? toCssHex(ts.stroke) : null}
        disabled={noRuns}
        onChange={(hex) => c.onChangeOutline(hex, ts.strokeWidth || 0.5)}
      />
    </div>
  </div>
</RibbonGroup>
<RibbonGroup label={t('edit.groups.paragraph')}>
  <RibbonStack>
    <RibbonButton
      size="small"
      icon={AlignLeft}
      label={t('edit.align.left')}
      command="ribbon.edit.align.left"
      disabled={!c.canAlignLines}
      onclick={() => actions.alignLines('left')}
    />
    <RibbonButton
      size="small"
      icon={AlignCenter}
      label={t('edit.align.center')}
      command="ribbon.edit.align.center"
      disabled={!c.canAlignLines}
      onclick={() => actions.alignLines('center')}
    />
    <RibbonButton
      size="small"
      icon={AlignRight}
      label={t('edit.align.right')}
      command="ribbon.edit.align.right"
      disabled={!c.canAlignLines}
      onclick={() => actions.alignLines('right')}
    />
  </RibbonStack>
  <RibbonStack>
    <RibbonButton
      size="small"
      icon={Combine}
      label={t('edit.paragraph.merge')}
      command="ribbon.edit.paragraph.merge"
      disabled={selection.runIds.length < 2}
      onclick={actions.mergeRuns}
    />
    <RibbonButton
      size="small"
      icon={SquareSplitVertical}
      label={t('edit.paragraph.ungroup')}
      command="ribbon.edit.paragraph.ungroup"
      disabled={selection.runIds.length !== 1}
      onclick={actions.ungroupParagraph}
    />
    <RibbonButton
      size="small"
      icon={WrapText}
      label={state.widthMode === 'wrap' ? t('edit.paragraph.wrapOn') : t('edit.paragraph.wrapOff')}
      command="ribbon.edit.paragraph.wrap"
      active={state.widthMode === 'wrap'}
      onclick={() => editorStore.setWidthMode(state.widthMode === 'wrap' ? 'grow' : 'wrap')}
    />
  </RibbonStack>
  <RibbonMenuButton
    icon={CaseSensitive}
    label={t('edit.case.menu')}
    command="ribbon.edit.case.menu"
    disabled={noRuns}
    entries={[
      { label: t('edit.case.upper'), command: 'ribbon-menu.edit.case.upper', onSelect: () => c.onChangeCase('upper') },
      { label: t('edit.case.lower'), command: 'ribbon-menu.edit.case.lower', onSelect: () => c.onChangeCase('lower') },
      { label: t('edit.case.title'), command: 'ribbon-menu.edit.case.title', onSelect: () => c.onChangeCase('title') },
      { label: t('edit.case.sentence'), command: 'ribbon-menu.edit.case.sentence', onSelect: () => c.onChangeCase('sentence') },
    ]}
  />
</RibbonGroup>
<RibbonGroup label={t('edit.groups.insert')}>
  <RibbonButton
    icon={Type}
    label={t('edit.addText')}
    command="ribbon.edit.addText"
    active={tool === 'addText'}
    onclick={() => setTool(tool === 'addText' ? 'edit' : 'addText')}
    testId="edit-type-text"
  />
  <!-- Insert image: Upload image, or a picture or an SVG asset from the shell's libraries,
       which open to insert here (docs/spec/pdf-image-tools.md, Insert image) -->
  <RibbonMenuButton
    icon={ImagePlus}
    label={t('edit.image.insert')}
    command="ribbon.edit.image.insert"
    testId="edit-insert-image"
    entries={[
      {
        icon: Upload,
        label: t('edit.image.upload'),
        command: 'ribbon-menu.edit.image.upload',
        onSelect: () => void actions.insertImage(),
      },
      ...(openLibrary
        ? [
            {
              icon: Images,
              label: t('edit.image.imageLibrary'),
              command: 'ribbon-menu.edit.image.imageLibrary',
              onSelect: () => openLibrary('pictures', { insert: true }),
            },
            ...(FEATURE_SVG
              ? [
                  {
                    icon: Shapes,
                    label: t('edit.image.svgLibrary'),
                    command: 'ribbon-menu.edit.image.svgLibrary',
                    onSelect: () => openLibrary('svg-assets', { insert: true }),
                  },
                ]
              : []),
          ]
        : []),
    ]}
  />
</RibbonGroup>
<RibbonGroup label={t('edit.groups.image')}>
  {#each ['crop', 'cutout', 'opacity'] as const as mode}
    <RibbonButton
      icon={ImagePlus}
      label={t(`imageTools.${mode}`)}
      disabled={noImages || selection.imageIds.length !== 1 || selection.runIds.length > 0}
      onclick={() => openImageTools(mode)}
      testId={`edit-image-${mode}`}
      command={`ribbon.imageTools.${mode}`}
    />
  {/each}
  <RibbonButton
    icon={Replace}
    label={t('edit.image.replace')}
    command="ribbon.edit.image.replace"
    disabled={noImages}
    onclick={() => void actions.replaceSelectedImage(sel.replaceSelectedImage)}
  />
  <RibbonButton
    icon={FileOutput}
    label={t('edit.image.extract')}
    command="ribbon.edit.image.extract"
    disabled={noImages}
    onclick={() => void actions.extractSelectedImage()}
  />
  <RibbonMenuButton
    icon={RotateCw}
    label={t('edit.image.transform')}
    command="ribbon.edit.image.transform"
    disabled={noImages}
    entries={[
      {
        icon: RotateCw,
        label: t('edit.image.rotateCw'), command: 'ribbon-menu.edit.image.rotateCw',
        onSelect: () => c.onTransformImage('rotate-cw'),
      },
      {
        icon: RotateCcw,
        label: t('edit.image.rotateCcw'), command: 'ribbon-menu.edit.image.rotateCcw',
        onSelect: () => c.onTransformImage('rotate-ccw'),
      },
      'separator',
      {
        icon: FlipHorizontal2,
        label: t('edit.image.flipH'), command: 'ribbon-menu.edit.image.flipH',
        onSelect: () => c.onTransformImage('flip-h'),
      },
      {
        icon: FlipVertical2,
        label: t('edit.image.flipV'), command: 'ribbon-menu.edit.image.flipV',
        onSelect: () => c.onTransformImage('flip-v'),
      },
    ]}
  />
</RibbonGroup>
<RibbonGroup label={t('edit.groups.arrange')}>
  <RibbonStack>
    <RibbonButton
      size="small"
      icon={BringToFront}
      label={t('edit.arrange.front')}
      command="ribbon.edit.arrange.front"
      disabled={c.disabled}
      onclick={() => c.onChangeZOrder('to-front')}
    />
    <RibbonButton
      size="small"
      icon={ArrowUpToLine}
      label={t('edit.arrange.forward')}
      command="ribbon.edit.arrange.forward"
      disabled={c.disabled}
      onclick={() => c.onChangeZOrder('forward')}
    />
  </RibbonStack>
  <RibbonStack>
    <RibbonButton
      size="small"
      icon={SendToBack}
      label={t('edit.arrange.back')}
      command="ribbon.edit.arrange.back"
      disabled={c.disabled}
      onclick={() => c.onChangeZOrder('to-back')}
    />
    <RibbonButton
      size="small"
      icon={ArrowDownToLine}
      label={t('edit.arrange.backward')}
      command="ribbon.edit.arrange.backward"
      disabled={c.disabled}
      onclick={() => c.onChangeZOrder('backward')}
    />
  </RibbonStack>
  <RibbonMenuButton
    icon={Layers}
    label={t('edit.arrange.align')}
    command="ribbon.edit.arrange.align"
    disabled={c.selectionCount < 2}
    entries={[
      {
        icon: AlignStartVertical,
        label: t('edit.arrange.alignLeft'), command: 'ribbon-menu.edit.arrange.alignLeft',
        onSelect: () => c.onAlign('left'),
      },
      {
        icon: AlignCenterVertical,
        label: t('edit.arrange.alignCenter'), command: 'ribbon-menu.edit.arrange.alignCenter',
        onSelect: () => c.onAlign('center-h'),
      },
      {
        icon: AlignEndVertical,
        label: t('edit.arrange.alignRight'), command: 'ribbon-menu.edit.arrange.alignRight',
        onSelect: () => c.onAlign('right'),
      },
      'separator',
      {
        icon: AlignStartHorizontal,
        label: t('edit.arrange.alignTop'), command: 'ribbon-menu.edit.arrange.alignTop',
        onSelect: () => c.onAlign('top'),
      },
      {
        icon: AlignCenterHorizontal,
        label: t('edit.arrange.alignMiddle'), command: 'ribbon-menu.edit.arrange.alignMiddle',
        onSelect: () => c.onAlign('middle-v'),
      },
      {
        icon: AlignEndHorizontal,
        label: t('edit.arrange.alignBottom'), command: 'ribbon-menu.edit.arrange.alignBottom',
        onSelect: () => c.onAlign('bottom'),
      },
      'separator',
      {
        label: t('edit.arrange.distributeH'), command: 'ribbon-menu.edit.arrange.distributeH',
        onSelect: () => c.onDistribute('horizontal'),
        disabled: c.selectionCount < 3,
      },
      {
        label: t('edit.arrange.distributeV'), command: 'ribbon-menu.edit.arrange.distributeV',
        onSelect: () => c.onDistribute('vertical'),
        disabled: c.selectionCount < 3,
      },
    ]}
  />
</RibbonGroup>
<RibbonGroup label={t('edit.groups.object')}>
  <RibbonButton
    icon={c.selectionAllLocked ? LockOpen : Lock}
    label={c.selectionAllLocked ? t('edit.object.unlock') : t('edit.object.lock')}
    command="ribbon.edit.object.lock"
    disabled={c.disabled}
    onclick={c.onToggleLock}
  />
  <RibbonButton
    icon={Trash2}
    label={t('edit.object.delete')}
    command="ribbon.edit.object.delete"
    disabled={c.disabled}
    onclick={c.onDelete}
    testId="edit-delete"
  />
</RibbonGroup>

<style>
  .font-group {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding-top: 0.125rem;
  }

  .font-row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  /* the shared Select's trigger, as small as the select was */
  .font-row :global(.font-size) {
    height: 1.5rem;
    min-height: 1.5rem;
    /* room for the unit, drawn between the size and the chevron */
    width: calc(62px + var(--unit-room, 0px));
    border-radius: 0.25rem;
    padding-inline: 0.25rem;
    font-size: 12px;
  }

  .font-row :global(.font-size-box) {
    font-size: 12px;
  }

  /* the unit before the select's chevron, not over it (UnitBox draws it at the field's end) */
  .font-row :global(.font-size-box .gladoffice-unit) {
    inset-inline-end: 22px;
  }

  .format-row {
    display: flex;
    align-items: center;
    gap: 0.125rem;
  }
</style>
