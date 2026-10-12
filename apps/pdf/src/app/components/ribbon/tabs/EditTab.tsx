// Modified by GladOffice.
import { openImageTools } from '@/app/editor/open-image-tools';
import { useTranslation } from 'react-i18next';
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
  Italic,
  Lock,
  LockOpen,
  Redo2,
  Replace,
  RotateCcw,
  RotateCw,
  SendToBack,
  SquareSplitVertical,
  Trash2,
  Type,
  Undo2,
  WrapText,
} from 'lucide-react';
import { RibbonGroup, RibbonStack } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';
import { RibbonMenuButton } from '../RibbonMenuButton';
import { FontFamilySelect } from '../FontFamilySelect';
import { ColorButton } from '../ColorButton';
import { editorStore } from '@/app/editor/editorSession';
import { useEditorSelection, useEditorState } from '@/app/editor/hooks/useEditorState';
import { useToolbarController } from '@/app/editor/hooks/useToolbarController';
import { useSelectionActions } from '@/app/editor/hooks/useSelectionActions';
import { useEditActions } from '@/app/editor/hooks/useEditActions';
import { toCssHex } from '@/engine/text/model/Color';
import { flipBold } from '@/engine/text/util/fontFamily';
import { useViewStore } from '@/app/stores/viewStore';

const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];

export function EditTab() {
  const { t } = useTranslation();
  const state = useEditorState();
  const selection = useEditorSelection();
  const c = useToolbarController(editorStore, state, selection);
  const sel = useSelectionActions(editorStore);
  const actions = useEditActions();
  const tool = useViewStore((s) => s.tool);
  const setTool = useViewStore((s) => s.setTool);
  const ts = c.state;
  const boldTarget = ts.fontFamily ? flipBold(ts.fontFamily, !ts.bold) : null;
  const noRuns = !c.hasRunSelection;
  const noImages = !c.hasImageSelection;

  return (
    <>
      <RibbonGroup label={t('edit.groups.history')}>
        <RibbonButton
          icon={Undo2}
          label={t('edit.undo')}
          onClick={c.onUndo}
          disabled={!c.canUndo}
          testId="edit-undo"
        />
        <RibbonButton
          icon={Redo2}
          label={t('edit.redo')}
          onClick={c.onRedo}
          disabled={!c.canRedo}
          testId="edit-redo"
        />
      </RibbonGroup>
      <RibbonGroup label={t('edit.groups.font')}>
        <div className="flex flex-col gap-1 pt-0.5">
          <div className="flex items-center gap-1">
            <FontFamilySelect
              value={ts.fontFamily}
              documentFamilies={c.documentFamilies}
              mixed={ts.mixed.fontFamily}
              disabled={noRuns}
              onChange={c.onChangeFontFamily}
            />
            <select
              aria-label={t('edit.font.size')}
              data-testid="font-size"
              className="h-6 w-[62px] rounded border border-slate-300 bg-white px-1 text-[12px] disabled:opacity-50"
              value={
                ts.mixed.fontSize || ts.fontSize === null
                  ? ''
                  : String(Math.round(ts.fontSize * 10) / 10)
              }
              disabled={noRuns}
              onChange={(e) => e.target.value && c.onChangeFontSize(Number(e.target.value))}
            >
              <option value="">{ts.mixed.fontSize ? t('edit.font.mixed') : ''}</option>
              {(ts.fontSize !== null && !FONT_SIZES.includes(ts.fontSize)
                ? [ts.fontSize, ...FONT_SIZES]
                : FONT_SIZES
              ).map((s) => (
                <option key={s} value={String(Math.round(s * 10) / 10)}>
                  {Math.round(s * 10) / 10}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-0.5">
            <RibbonButton
              size="small"
              icon={Bold}
              label={t('edit.font.bold')}
              active={ts.bold}
              disabled={noRuns || !boldTarget}
              onClick={() => boldTarget && c.onChangeFontFamily(boldTarget)}
            />
            <RibbonButton
              size="small"
              icon={Italic}
              label={t('edit.font.italic')}
              active={ts.italic}
              disabled={noRuns || !ts.canItalic}
              onClick={() => void c.onToggleItalic()}
            />
            <ColorButton
              label={t('edit.font.fill')}
              value={ts.fill ? toCssHex(ts.fill) : null}
              disabled={noRuns}
              onChange={(hex) => c.onChangeFill(hex)}
              testId="fill-color"
            />
            <ColorButton
              label={t('edit.font.outline')}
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
            disabled={!c.canAlignLines}
            onClick={() => actions.alignLines('left')}
          />
          <RibbonButton
            size="small"
            icon={AlignCenter}
            label={t('edit.align.center')}
            disabled={!c.canAlignLines}
            onClick={() => actions.alignLines('center')}
          />
          <RibbonButton
            size="small"
            icon={AlignRight}
            label={t('edit.align.right')}
            disabled={!c.canAlignLines}
            onClick={() => actions.alignLines('right')}
          />
        </RibbonStack>
        <RibbonStack>
          <RibbonButton
            size="small"
            icon={Combine}
            label={t('edit.paragraph.merge')}
            disabled={selection.runIds.length < 2}
            onClick={actions.mergeRuns}
          />
          <RibbonButton
            size="small"
            icon={SquareSplitVertical}
            label={t('edit.paragraph.ungroup')}
            disabled={selection.runIds.length !== 1}
            onClick={actions.ungroupParagraph}
          />
          <RibbonButton
            size="small"
            icon={WrapText}
            label={
              state.widthMode === 'wrap' ? t('edit.paragraph.wrapOn') : t('edit.paragraph.wrapOff')
            }
            active={state.widthMode === 'wrap'}
            onClick={() => editorStore.setWidthMode(state.widthMode === 'wrap' ? 'grow' : 'wrap')}
          />
        </RibbonStack>
        <RibbonMenuButton
          icon={CaseSensitive}
          label={t('edit.case.menu')}
          disabled={noRuns}
          entries={[
            { label: t('edit.case.upper'), onSelect: () => c.onChangeCase('upper') },
            { label: t('edit.case.lower'), onSelect: () => c.onChangeCase('lower') },
            { label: t('edit.case.title'), onSelect: () => c.onChangeCase('title') },
            { label: t('edit.case.sentence'), onSelect: () => c.onChangeCase('sentence') },
          ]}
        />
      </RibbonGroup>
      <RibbonGroup label={t('edit.groups.insert')}>
        <RibbonButton
          icon={Type}
          label={t('ribbon.home.typeText')}
          active={tool === 'addText'}
          onClick={() => setTool(tool === 'addText' ? 'edit' : 'addText')}
          testId="edit-type-text"
        />
        <RibbonButton
          icon={ImagePlus}
          label={t('edit.image.insert')}
          onClick={() => void actions.insertImage()}
          testId="edit-insert-image"
        />
      </RibbonGroup>
      <RibbonGroup label={t('edit.groups.image')}>
        {(['crop', 'cutout', 'opacity'] as const).map((mode) => (
          <RibbonButton
            key={mode}
            icon={ImagePlus}
            label={t(`imageTools.${mode}`)}
            disabled={noImages || selection.imageIds.length !== 1 || selection.runIds.length > 0}
            onClick={() => openImageTools(mode)}
            testId={`edit-image-${mode}`}
          />
        ))}
        <RibbonButton
          icon={Replace}
          label={t('edit.image.replace')}
          disabled={noImages}
          onClick={() => void actions.replaceSelectedImage(sel.replaceSelectedImage)}
        />
        <RibbonButton
          icon={FileOutput}
          label={t('edit.image.extract')}
          disabled={noImages}
          onClick={() => void actions.extractSelectedImage()}
        />
        <RibbonMenuButton
          icon={RotateCw}
          label={t('edit.image.transform')}
          disabled={noImages}
          entries={[
            {
              icon: RotateCw,
              label: t('edit.image.rotateCw'),
              onSelect: () => c.onTransformImage('rotate-cw'),
            },
            {
              icon: RotateCcw,
              label: t('edit.image.rotateCcw'),
              onSelect: () => c.onTransformImage('rotate-ccw'),
            },
            'separator',
            {
              icon: FlipHorizontal2,
              label: t('edit.image.flipH'),
              onSelect: () => c.onTransformImage('flip-h'),
            },
            {
              icon: FlipVertical2,
              label: t('edit.image.flipV'),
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
            disabled={c.disabled}
            onClick={() => c.onChangeZOrder('to-front')}
          />
          <RibbonButton
            size="small"
            icon={ArrowUpToLine}
            label={t('edit.arrange.forward')}
            disabled={c.disabled}
            onClick={() => c.onChangeZOrder('forward')}
          />
        </RibbonStack>
        <RibbonStack>
          <RibbonButton
            size="small"
            icon={SendToBack}
            label={t('edit.arrange.back')}
            disabled={c.disabled}
            onClick={() => c.onChangeZOrder('to-back')}
          />
          <RibbonButton
            size="small"
            icon={ArrowDownToLine}
            label={t('edit.arrange.backward')}
            disabled={c.disabled}
            onClick={() => c.onChangeZOrder('backward')}
          />
        </RibbonStack>
        <RibbonMenuButton
          icon={Layers}
          label={t('edit.arrange.align')}
          disabled={c.selectionCount < 2}
          entries={[
            {
              icon: AlignStartVertical,
              label: t('edit.arrange.alignLeft'),
              onSelect: () => c.onAlign('left'),
            },
            {
              icon: AlignCenterVertical,
              label: t('edit.arrange.alignCenter'),
              onSelect: () => c.onAlign('center-h'),
            },
            {
              icon: AlignEndVertical,
              label: t('edit.arrange.alignRight'),
              onSelect: () => c.onAlign('right'),
            },
            'separator',
            {
              icon: AlignStartHorizontal,
              label: t('edit.arrange.alignTop'),
              onSelect: () => c.onAlign('top'),
            },
            {
              icon: AlignCenterHorizontal,
              label: t('edit.arrange.alignMiddle'),
              onSelect: () => c.onAlign('middle-v'),
            },
            {
              icon: AlignEndHorizontal,
              label: t('edit.arrange.alignBottom'),
              onSelect: () => c.onAlign('bottom'),
            },
            'separator',
            {
              label: t('edit.arrange.distributeH'),
              onSelect: () => c.onDistribute('horizontal'),
              disabled: c.selectionCount < 3,
            },
            {
              label: t('edit.arrange.distributeV'),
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
          disabled={c.disabled}
          onClick={c.onToggleLock}
        />
        <RibbonButton
          icon={Trash2}
          label={t('edit.object.delete')}
          disabled={c.disabled}
          onClick={c.onDelete}
          testId="edit-delete"
        />
      </RibbonGroup>
    </>
  );
}
