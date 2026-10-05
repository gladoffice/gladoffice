import { useState } from 'react'
import { Copy, FilePlus2, Palette, Shuffle, Table2, Trash2 } from 'lucide-react'
import { useCurrentPage, useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { IconBtn, Popover, Segmented, ToolbarDivider } from '../ui'
import { ColorPickerPopover } from '../pickers/ColorPickerPopover'
import { deletePageWithUndo } from '../actions'
import { useUi } from '../uiState'
import {
  designPalette,
  extendedPalette,
  fixTextContrast,
  mapDocColors,
  mappingFn,
  paletteMapping,
  PRESET_PALETTES,
  isNeutral,
  replaceColorFn,
  wholePaletteMapping,
} from '../../utils/recolor'
import { colorKey } from '../../utils/color'

/** Toolbar with nothing selected: page background, whole-design colors, pages, bulk create. */
export function PageControls() {
  const t = useT()
  const page = useCurrentPage()
  const pageIndex = useEditor((s) => s.pageIndex)
  const pageCount = useEditor((s) => s.doc.pages.length)
  const setPageBackground = useEditor((s) => s.setPageBackground)
  const addPage = useEditor((s) => s.addPage)
  const duplicatePage = useEditor((s) => s.duplicatePage)
  const openDialog = useUi((s) => s.openDialog)

  return (
    <>
      <span className="shrink-0 text-xs font-semibold text-ink-400">{t('Background')}</span>
      <ColorPickerPopover
        label="Page background color"
        allowGradient
        value={page.background}
        onChange={(fill) => setPageBackground(fill, { transient: true })}
      />
      <RecolorPopover />

      <ToolbarDivider />
      <span className="shrink-0 text-xs font-medium tabular-nums text-ink-400">
        {t('Page')} {pageIndex + 1}/{pageCount}
      </span>
      <IconBtn label={t('Add page')} onClick={() => addPage()}>
        <FilePlus2 size={15} />
      </IconBtn>
      <IconBtn label={t('Duplicate page')} onClick={() => duplicatePage(pageIndex)}>
        <Copy size={15} />
      </IconBtn>
      <IconBtn
        label={t('Delete page')}
        disabled={pageCount <= 1}
        onClick={() => deletePageWithUndo(pageIndex)}
      >
        <Trash2 size={15} />
      </IconBtn>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          title={t('Fill {{placeholders}} from a spreadsheet to make one page per row')}
          onClick={() => openDialog('bulk')}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
        >
          <Table2 size={14} />
          {t('Bulk create')}
        </button>
      </div>
    </>
  )
}

/** Every color of the design in one place: edit one everywhere, or swap the whole palette. */
function RecolorPopover() {
  const t = useT()
  return (
    <Popover
      width={288}
      trigger={(open) => (
        <button
          type="button"
          title={t('Design colors — change a color everywhere')}
          className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 ${open ? 'ring-2 ring-brand-300' : ''}`}
        >
          <Palette size={14} />
          {t('Colors')}
        </button>
      )}
    >
      <RecolorBody />
    </Popover>
  )
}

function RecolorBody() {
  const t = useT()
  const mapDocument = useEditor((s) => s.mapDocument)
  // swatches stay put while open (keyed by the color they started as), so a
  // picker isn't unmounted mid-drag when its color changes
  const [colors, setColors] = useState(() => designPalette(useEditor.getState().doc))
  // what each swatch's color currently is
  const [live, setLive] = useState<Record<string, string>>({})

  const refresh = () => {
    setColors(designPalette(useEditor.getState().doc))
    setLive({})
  }

  // whole design (backgrounds and neutrals too, text kept readable) or accents only
  const [mode, setMode] = useState<'whole' | 'accents'>('whole')

  const applyPalette = (palette: string[]) => {
    const colorsNow = designPalette(useEditor.getState().doc)
    if (mode === 'accents') {
      const map = paletteMapping(colorsNow, palette)
      if (!map.size) return
      mapDocument((d) => mapDocColors(d, mappingFn(map)))
    } else {
      const map = wholePaletteMapping(colorsNow, palette)
      if (!map.size) return
      mapDocument((d) => {
        mapDocColors(d, mappingFn(map))
        fixTextContrast(d, extendedPalette(palette))
      })
    }
    refresh()
  }

  const shuffle = () => {
    const accents = designPalette(useEditor.getState().doc).filter((c) => !isNeutral(c))
    if (accents.length < 2) return
    const map = new Map(accents.map((c, i) => [c, accents[(i + 1) % accents.length]]))
    mapDocument((d) => mapDocColors(d, mappingFn(map)))
    refresh()
  }

  return (
    <div className="p-3">
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
        {t('Used in this design')}
      </div>
      {colors.length === 0 ? (
        <p className="text-xs text-ink-400">{t('No colors yet')}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {colors.slice(0, 24).map((c) => (
            <ColorPickerPopover
              key={c}
              label="Replace this color everywhere"
              value={live[c] ?? c}
              onChange={(fill) => {
                if (typeof fill !== 'string') return
                const from = colorKey(live[c] ?? c) ?? c
                setLive((prev) => ({ ...prev, [c]: fill }))
                mapDocument((d) => mapDocColors(d, replaceColorFn(from, fill)), {
                  transient: true,
                })
              }}
            />
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] leading-snug text-ink-400">
        {t('Click a swatch to change that color on every page.')}
      </p>

      <div className="mb-2 mt-4 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">
          {t('Try a palette')}
        </span>
        <button
          type="button"
          onClick={shuffle}
          title={t('Shuffle accent colors')}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-brand-600 hover:bg-brand-50"
        >
          <Shuffle size={12} />
          {t('Shuffle')}
        </button>
      </div>
      <div className="mb-2">
        <Segmented
          options={[
            { value: 'whole', label: t('Whole design') },
            { value: 'accents', label: t('Accents only') },
          ]}
          value={mode}
          onChange={setMode}
        />
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {PRESET_PALETTES.map((p) => (
          <button
            key={p.name}
            type="button"
            title={t(p.name)}
            onClick={() => applyPalette(p.colors)}
            className="group flex items-center gap-2 rounded-lg border border-ink-100 p-1.5 text-left transition-colors hover:border-brand-300 hover:bg-brand-50/40"
          >
            <span className="flex overflow-hidden rounded-md">
              {p.colors.map((c) => (
                <span key={c} className="h-5 w-3.5" style={{ background: c }} />
              ))}
            </span>
            <span className="truncate text-[11px] font-medium text-ink-600">{t(p.name)}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] leading-snug text-ink-400">
        {mode === 'whole'
          ? t(
              'Backgrounds follow the palette and text stays readable. Images keep their own colors.',
            )
          : t('Palettes swap the accent colors and keep light and dark neutrals for legibility.')}
      </p>
    </div>
  )
}
