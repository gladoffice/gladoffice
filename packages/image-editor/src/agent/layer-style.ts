// SPDX-License-Identifier: Apache-2.0
/**
 * `layerStyle` of `image_apply` (docs/spec/image-editor.md, Layer styles → Agent; Beta): sets
 * and removes a pixel layer's drop shadow, stroke, outer glow and colour overlay as one step.
 */
import type { PictureDoc } from '../doc'
import { install, setStyle } from '../layers/model'
import { EFFECTS, STYLE_DEFAULTS, type EffectName } from '../layers/style'
import type { LayerStyle } from '../pixels'
import type { OpError } from '@gladoffice/platform/op-catalog'
import type { Field, OpDef } from './catalog'

const pct = (description: string): Field => ({ type: 'number', min: 0, max: 100, description: `${description}, percent` })
const color: Field = { type: 'color', description: '#rrggbb' }
const effect = (fields: Record<string, Field>, defaults: object): Field => ({
  type: 'object',
  fields,
  description: `on with these fields; left out: the layer's current values or ${JSON.stringify(defaults)}`,
})

export const LAYER_STYLE_OP: OpDef = {
  op: 'layerStyle',
  group: 'layer',
  name: 'layerStyle',
  note: "non-destructive effects of a pixel layer, drawn from its pixels: each effect given is set ({} turns it on with its defaults), remove takes effects off; PSD keeps them, other formats save the result",
  fields: {
    layer: { type: 'number', min: 0, integer: true, description: 'layer index from image_read; default the active layer' },
    dropShadow: effect(
      {
        color,
        opacity: pct('opacity'),
        angle: { type: 'number', min: -180, max: 180, description: 'degrees the light comes from (120: upper left)' },
        distance: { type: 'number', min: 0, max: 200, description: 'px' },
        size: { type: 'number', min: 0, max: 100, description: 'softness, px' },
      },
      STYLE_DEFAULTS.dropShadow,
    ),
    stroke: effect(
      {
        color,
        size: { type: 'number', min: 1, max: 50, description: 'px' },
        position: { type: 'enum', values: ['outside', 'inside', 'center'] },
        opacity: pct('opacity'),
      },
      STYLE_DEFAULTS.stroke,
    ),
    outerGlow: effect({ color, opacity: pct('opacity'), size: { type: 'number', min: 1, max: 100, description: 'px' } }, STYLE_DEFAULTS.outerGlow),
    colorOverlay: effect({ color, opacity: pct('opacity') }, STYLE_DEFAULTS.colorOverlay),
    remove: { type: 'array', items: { type: 'enum', values: EFFECTS }, minItems: 1, description: 'effects to take off' },
  },
  examples: ['{"op":"layerStyle","stroke":{"size":4,"color":"#ffffff"},"dropShadow":{}}'],
}

/** what layerStyle gets from `image_apply`: its layer pick and rejection */
interface Helpers {
  pick(): number
  fail(message: string): OpError
}

/** the op applied; its summary line */
export function layerStyleOp(doc: PictureDoc, raw: Record<string, unknown>, h: Helpers): string {
  const i = h.pick()
  const layer = doc.layers[i]!
  if (layer.kind) throw h.fail(`layer #${i} is a ${layer.kind}: only a pixel layer has a style`)
  const given = EFFECTS.filter((name) => raw[name] !== undefined)
  const remove = (raw.remove as EffectName[] | undefined) ?? []
  if (!given.length && !remove.length) throw h.fail('give an effect (dropShadow, stroke, outerGlow, colorOverlay) or remove')
  const style: Record<string, unknown> = { ...layer.style }
  for (const name of given) style[name] = { ...STYLE_DEFAULTS[name], ...(layer.style?.[name] ?? {}), ...(raw[name] as object) }
  for (const name of remove) delete style[name]
  install(doc)
  setStyle(doc, i, style as LayerStyle)
  const on = EFFECTS.filter((name) => style[name])
  return on.length ? `layer #${i} style: ${on.join(', ')}` : `layer #${i} has no style`
}
