#!/usr/bin/env node
/**
 * Reproducible source for the 50-template GPT 5.6 Sol max batch.
 *
 * This script deliberately emits an apply_patch payload instead of writing files.
 * Usage: node scripts/generate-gpt56-sol-max-50.mjs <start> <count>
 */

const AUTHOR = 'GPT 5.6 Sol max'

const dimensions = {
  'social-post': [1080, 1080],
  'social-story': [1080, 1920],
  presentation: [1920, 1080],
  poster: [1296, 1728],
  flyer: [794, 1123],
  'business-card': [525, 300],
  resume: [816, 1056],
  invitation: [1000, 1400],
  menu: [794, 1123],
  newsletter: [816, 1056],
  'youtube-thumbnail': [1280, 720],
  infographic: [800, 2000],
  logo: [500, 500],
  announcement: [1080, 1350],
  brochure: [1123, 794],
  'mobile-video': [1080, 1920],
  'photo-collage': [1080, 1080],
  website: [1440, 1024],
}

const categoryNames = {
  'social-post': ['social post', '社交帖子', 'publication sociale'],
  'social-story': ['story', '社交故事', 'story'],
  presentation: ['presentation', '演示文稿', 'présentation'],
  poster: ['poster', '海报', 'affiche'],
  flyer: ['flyer', '传单', 'flyer'],
  'business-card': ['business card', '名片', 'carte de visite'],
  resume: ['resume', '简历', 'CV'],
  invitation: ['invitation', '邀请函', 'invitation'],
  menu: ['menu', '菜单', 'menu'],
  newsletter: ['newsletter', '简报', 'newsletter'],
  'youtube-thumbnail': ['YouTube thumbnail', 'YouTube 封面', 'miniature YouTube'],
  infographic: ['infographic', '信息图', 'infographie'],
  logo: ['logo', '标志', 'logo'],
  announcement: ['announcement', '公告', 'annonce'],
  brochure: ['brochure', '宣传册', 'brochure'],
  'mobile-video': ['mobile video', '竖版视频', 'vidéo verticale'],
  'photo-collage': ['photo collage', '照片拼贴', 'pêle-mêle photo'],
  website: ['website', '网页', 'site web'],
}

const languageNames = {
  ar: ['Arabic', '阿拉伯语', 'arabe'],
  bn: ['Bengali', '孟加拉语', 'bengali'],
  de: ['German', '德语', 'allemand'],
  el: ['Greek', '希腊语', 'grec'],
  en: ['English', '英语', 'anglais'],
  es: ['Spanish', '西班牙语', 'espagnol'],
  fr: ['French', '法语', 'français'],
  hi: ['Hindi', '印地语', 'hindi'],
  it: ['Italian', '意大利语', 'italien'],
  ja: ['Japanese', '日语', 'japonais'],
  ko: ['Korean', '韩语', 'coréen'],
  pt: ['Portuguese', '葡萄牙语', 'portugais'],
  sw: ['Swahili', '斯瓦希里语', 'swahili'],
  th: ['Thai', '泰语', 'thaï'],
  vi: ['Vietnamese', '越南语', 'vietnamien'],
  'zh-CN': ['Simplified Chinese', '简体中文', 'chinois simplifié'],
  'zh-TW': ['Traditional Chinese', '繁体中文', 'chinois traditionnel'],
}

const neutralFilters = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  hueRotate: 0,
}

const r = (value) => Math.round(value)
const glyphUnits = (char) => {
  if (/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/.test(char)) return 1
  if (/[؀-ۿ]/.test(char)) return 0.56
  if (/[A-ZÀ-Þ]/.test(char)) return 0.72
  if (/[a-zà-ÿ]/.test(char)) return 0.56
  if (/\s/u.test(char)) return 0.32
  return 0.6
}

function fittedFontSize(value, width, requestedSize, letterSpacing = 0) {
  const tokens = String(value)
    .split(/\s+/u)
    .filter(Boolean)
    .filter((token) => !/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/u.test(token))
  const longest = Math.max(
    0,
    ...tokens.map((token) => [...token].reduce((sum, char) => sum + glyphUnits(char), 0)),
  )
  if (!longest) return requestedSize
  const limit = width * 0.88
  const natural = longest * requestedSize * (1 + letterSpacing)
  return natural > limit ? Math.max(6, requestedSize * (limit / natural)) : requestedSize
}

function wrapText(value, width, fontSize, letterSpacing = 0) {
  const maxUnits = (width * 0.92) / (fontSize * (1 + letterSpacing))
  const unitLength = (lineText) => [...lineText].reduce((sum, char) => sum + glyphUnits(char), 0)
  const wrapHard = (lineText) => {
    const lines = []
    let current = ''
    let units = 0
    for (const char of lineText) {
      const next = glyphUnits(char)
      if (current && units + next > maxUnits) {
        lines.push(current.trimEnd())
        current = char.trimStart()
        units = glyphUnits(current)
      } else {
        current += char
        units += next
      }
    }
    if (current) lines.push(current.trimEnd())
    return lines
  }
  const wrapLine = (lineText) => {
    if (unitLength(lineText) <= maxUnits) return [lineText]
    if (!/\s/u.test(lineText.trim())) {
      return /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/u.test(lineText) ? wrapHard(lineText) : [lineText]
    }
    const result = []
    let current = ''
    for (const word of lineText.trim().split(/\s+/u)) {
      const candidate = current ? `${current} ${word}` : word
      if (unitLength(candidate) <= maxUnits) {
        current = candidate
        continue
      }
      if (current) result.push(current)
      if (unitLength(word) > maxUnits && /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/u.test(word)) {
        const hard = wrapHard(word)
        result.push(...hard.slice(0, -1))
        current = hard.at(-1) ?? ''
      } else {
        current = word
      }
    }
    if (current) result.push(current)
    return result
  }
  return String(value).split('\n').flatMap(wrapLine).join('\n')
}

const gradient = (a, b, angle = 135, middle) => ({
  type: 'linear',
  angle,
  stops: middle
    ? [
        { color: a, offset: 0 },
        { color: middle, offset: 0.52 },
        { color: b, offset: 1 },
      ]
    : [
        { color: a, offset: 0 },
        { color: b, offset: 1 },
      ],
})

function shape(id, shapeId, x, y, width, height, fill, options = {}) {
  return {
    id,
    type: 'shape',
    shapeId,
    x: r(x),
    y: r(y),
    width: r(width),
    height: r(height),
    rotation: options.rotation ?? 0,
    opacity: options.opacity ?? 1,
    fill,
    strokeWidth: options.strokeWidth ?? 0,
    ...(options.stroke ? { stroke: options.stroke } : {}),
    ...(options.strokeStyle ? { strokeStyle: options.strokeStyle } : {}),
    ...(options.shadow ? { shadow: options.shadow } : {}),
  }
}

function line(id, x, y, width, rotation, stroke, options = {}) {
  return {
    id,
    type: 'line',
    x: r(x),
    y: r(y),
    width: r(width),
    height: options.height ?? 2,
    rotation,
    opacity: options.opacity ?? 1,
    stroke,
    strokeWidth: options.strokeWidth ?? 2,
    strokeStyle: options.strokeStyle ?? 'solid',
    startCap: options.startCap ?? 'none',
    endCap: options.endCap ?? 'none',
  }
}

function text(
  id,
  value,
  x,
  y,
  width,
  height,
  fontFamily,
  fontSize,
  fontWeight,
  color,
  options = {},
) {
  const resolvedFontSize = fittedFontSize(value, width, fontSize, options.letterSpacing ?? 0)
  return {
    id,
    type: 'text',
    x: r(x),
    y: r(y),
    width: r(width),
    height: r(height),
    rotation: options.rotation ?? 0,
    opacity: options.opacity ?? 1,
    text: wrapText(value, width, resolvedFontSize, options.letterSpacing ?? 0),
    fontFamily,
    fontSize: r(resolvedFontSize),
    fontWeight,
    italic: options.italic ?? false,
    underline: options.underline ?? false,
    strike: options.strike ?? false,
    align: options.align ?? 'left',
    lineHeight: options.lineHeight ?? 1.2,
    letterSpacing: options.letterSpacing ?? 0,
    color,
    autoHeight: true,
    ...(options.shadow ? { shadow: options.shadow } : {}),
    ...(options.backgroundColor ? { backgroundColor: options.backgroundColor } : {}),
    ...(options.strokeColor ? { strokeColor: options.strokeColor } : {}),
    ...(options.strokeWidth ? { strokeWidth: options.strokeWidth } : {}),
  }
}

function image(id, x, y, width, height, options = {}) {
  return {
    id,
    type: 'image',
    x: r(x),
    y: r(y),
    width: r(width),
    height: r(height),
    rotation: options.rotation ?? 0,
    opacity: options.opacity ?? 1,
    src: '',
    cropX: options.cropX ?? 0.5,
    cropY: options.cropY ?? 0.5,
    cropScale: options.cropScale ?? 1,
    radius: options.radius ?? 0,
    flipH: options.flipH ?? false,
    flipV: options.flipV ?? false,
    filters: { ...neutralFilters, ...(options.filters ?? {}) },
    ...(options.shadow ? { shadow: options.shadow } : {}),
    ...(options.borderColor ? { borderColor: options.borderColor } : {}),
    ...(options.borderWidth ? { borderWidth: options.borderWidth } : {}),
  }
}

function displayText(spec, id, value, x, y, width, height, size, color, options = {}) {
  return text(
    id,
    value,
    x,
    y,
    width,
    height,
    spec.fonts[0],
    size,
    options.fontWeight ?? spec.weights[0],
    color,
    { lineHeight: 0.98, letterSpacing: -0.02, align: spec.align ?? 'left', ...options },
  )
}

function bodyText(spec, id, value, x, y, width, height, size, color, options = {}) {
  return text(
    id,
    value,
    x,
    y,
    width,
    height,
    spec.fonts[1],
    size,
    options.fontWeight ?? spec.weights[1],
    color,
    { lineHeight: 1.35, align: spec.align ?? 'left', ...options },
  )
}

function motifField(spec, W, H, prefix, options = {}) {
  const count = options.count ?? 7
  const size = Math.min(W, H) * (options.scale ?? 0.045)
  const result = []
  for (let i = 0; i < count; i++) {
    const side = i % 2
    const x = side ? W - size * (1.3 + (i % 3) * 0.55) : size * (0.4 + (i % 3) * 0.52)
    const y = H * (0.1 + (i / Math.max(1, count - 1)) * 0.8)
    result.push(
      shape(
        `${prefix}-${i + 1}`,
        spec.motif,
        x,
        y,
        size * (0.72 + (i % 3) * 0.16),
        size,
        i % 2 ? spec.palette[2] : spec.palette[3],
        {
          rotation: (i * 29 + spec.variant * 11) % 180,
          opacity: 0.28 + (i % 3) * 0.1,
        },
      ),
    )
  }
  return result
}

function makeGenericPage(spec, W, H) {
  const p = spec.palette
  const margin = W * 0.07
  const tall = H / W > 1.35
  const wide = W / H > 1.4
  const titleSize = tall ? W * 0.105 : wide ? H * 0.105 : W * 0.09
  const bodySize = tall ? W * 0.029 : wide ? H * 0.035 : W * 0.025
  const align = spec.align ?? 'left'
  const v = spec.variant % 8
  let background = p[0]
  const els = []

  if (v === 0) {
    background = gradient(p[0], p[4], 150)
    els.push(shape('color-plane', 'rect', W * 0.59, 0, W * 0.41, H, p[1]))
    els.push(
      shape('motif-large', spec.motif, W * 0.48, H * 0.05, W * 0.26, W * 0.26, p[2], {
        rotation: 18,
        opacity: 0.9,
      }),
    )
    els.push(
      image('hero-photo', W * 0.57, H * 0.16, W * 0.35, H * 0.5, {
        radius: spec.radius ?? r(W * 0.02),
        shadow: { x: 0, y: 16, blur: 34, color: 'rgba(0,0,0,0.22)' },
      }),
    )
    els.push(
      shape('photo-keyline', 'frame-border', W * 0.55, H * 0.14, W * 0.35, H * 0.5, 'transparent', {
        stroke: p[3],
        strokeWidth: 3,
      }),
    )
    els.push(
      bodyText(
        spec,
        'kicker',
        spec.kicker,
        margin,
        H * 0.1,
        W * 0.46,
        H * 0.05,
        bodySize * 0.62,
        p[2],
        { letterSpacing: 0.16, align },
      ),
    )
    els.push(
      displayText(spec, 'title', spec.title, margin, H * 0.2, W * 0.48, H * 0.32, titleSize, p[1], {
        align,
      }),
    )
    els.push(
      bodyText(
        spec,
        'subtitle',
        spec.subtitle,
        margin,
        H * 0.57,
        W * 0.44,
        H * 0.13,
        bodySize,
        p[1],
        { align },
      ),
    )
    els.push(line('rule', margin, H * 0.75, W * 0.36, 0, p[2], { strokeWidth: 3 }))
    els.push(
      bodyText(
        spec,
        'detail-a',
        spec.details[0],
        margin,
        H * 0.79,
        W * 0.28,
        H * 0.08,
        bodySize * 0.72,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-b',
        spec.details[1],
        W * 0.34,
        H * 0.79,
        W * 0.2,
        H * 0.08,
        bodySize * 0.72,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-c',
        spec.details[2],
        W * 0.64,
        H * 0.78,
        W * 0.28,
        H * 0.09,
        bodySize * 0.7,
        p[4],
        { align: spec.align === 'right' ? 'right' : 'left' },
      ),
    )
  } else if (v === 1) {
    background = p[4]
    els.push(shape('top-field', 'rect', 0, 0, W, H * 0.64, p[0]))
    els.push(
      shape('sun-disc', 'circle', W * 0.69, -W * 0.12, W * 0.42, W * 0.42, p[2], { opacity: 0.9 }),
    )
    els.push(
      image('hero-photo', W * 0.11, H * 0.16, W * 0.78, H * 0.43, {
        radius: spec.radius ?? r(W * 0.16),
        filters: { saturate: 88, contrast: 106 },
        shadow: { x: 0, y: 18, blur: 42, color: 'rgba(0,0,0,0.2)' },
      }),
    )
    els.push(shape('lower-band', 'rect', 0, H * 0.61, W, H * 0.39, p[1]))
    els.push(...motifField(spec, W, H, 'edge', { count: 6, scale: 0.035 }))
    els.push(
      bodyText(
        spec,
        'kicker',
        spec.kicker,
        margin,
        H * 0.07,
        W * 0.7,
        H * 0.04,
        bodySize * 0.62,
        p[3],
        { letterSpacing: 0.18, align },
      ),
    )
    els.push(
      displayText(
        spec,
        'title',
        spec.title,
        margin,
        H * 0.65,
        W * 0.86,
        H * 0.18,
        titleSize * 0.9,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'subtitle',
        spec.subtitle,
        margin,
        H * 0.82,
        W * 0.62,
        H * 0.1,
        bodySize * 0.92,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-a',
        spec.details[0],
        W * 0.7,
        H * 0.83,
        W * 0.22,
        H * 0.06,
        bodySize * 0.67,
        p[2],
        { align: spec.align === 'right' ? 'right' : 'left' },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-b',
        spec.details[1],
        W * 0.7,
        H * 0.89,
        W * 0.22,
        H * 0.05,
        bodySize * 0.63,
        p[4],
        { align: spec.align === 'right' ? 'right' : 'left' },
      ),
    )
  } else if (v === 2) {
    background = gradient(p[0], p[1], 125, p[4])
    els.push(
      shape('slash-shadow', 'parallelogram', W * 0.49, -H * 0.08, W * 0.46, H * 1.15, p[1], {
        rotation: -8,
        opacity: 0.95,
      }),
    )
    els.push(
      shape('slash-accent', 'parallelogram', W * 0.46, -H * 0.06, W * 0.08, H * 1.15, p[2], {
        rotation: -8,
      }),
    )
    els.push(
      image('photo-a', W * 0.58, H * 0.12, W * 0.31, H * 0.34, {
        radius: spec.radius ?? 0,
        rotation: 3,
        filters: { contrast: 112, saturate: 82 },
      }),
    )
    els.push(
      image('photo-b', W * 0.62, H * 0.5, W * 0.25, H * 0.27, {
        radius: spec.radius ?? 0,
        rotation: -3,
        filters: { contrast: 108, saturate: 72 },
      }),
    )
    els.push(
      shape('motif-stamp', spec.motif, W * 0.76, H * 0.78, W * 0.16, W * 0.16, p[3], {
        rotation: 12,
      }),
    )
    els.push(
      bodyText(
        spec,
        'kicker',
        spec.kicker,
        margin,
        H * 0.09,
        W * 0.43,
        H * 0.06,
        bodySize * 0.64,
        p[2],
        { letterSpacing: 0.15, align },
      ),
    )
    els.push(
      displayText(
        spec,
        'title',
        spec.title,
        margin,
        H * 0.2,
        W * 0.49,
        H * 0.33,
        titleSize * 1.05,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'subtitle',
        spec.subtitle,
        margin,
        H * 0.58,
        W * 0.42,
        H * 0.13,
        bodySize,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-a',
        spec.details[0],
        margin,
        H * 0.79,
        W * 0.4,
        H * 0.06,
        bodySize * 0.72,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-b',
        spec.details[1],
        margin,
        H * 0.86,
        W * 0.4,
        H * 0.06,
        bodySize * 0.68,
        p[3],
        { align },
      ),
    )
  } else if (v === 3) {
    background = p[4]
    els.push(shape('grid-a', 'rect', 0, 0, W * 0.34, H, p[1]))
    els.push(shape('grid-b', 'rect', W * 0.34, 0, W * 0.66, H * 0.24, p[2]))
    els.push(shape('grid-c', 'rect', W * 0.72, H * 0.24, W * 0.28, H * 0.76, p[0]))
    els.push(
      image('photo-main', W * 0.39, H * 0.3, W * 0.29, H * 0.48, {
        radius: spec.radius ?? 0,
        filters: { grayscale: 18, contrast: 112 },
        borderColor: p[1],
        borderWidth: 3,
      }),
    )
    els.push(
      shape('motif-top', spec.motif, W * 0.8, H * 0.07, W * 0.14, W * 0.14, p[1], { rotation: 16 }),
    )
    els.push(
      shape('motif-bottom', spec.motif, W * 0.05, H * 0.76, W * 0.17, W * 0.17, p[3], {
        rotation: -18,
        opacity: 0.8,
      }),
    )
    els.push(
      bodyText(
        spec,
        'kicker',
        spec.kicker,
        margin * 0.65,
        H * 0.08,
        W * 0.25,
        H * 0.08,
        bodySize * 0.64,
        p[4],
        { letterSpacing: 0.12, align },
      ),
    )
    els.push(
      displayText(
        spec,
        'title',
        spec.title,
        margin * 0.65,
        H * 0.21,
        W * 0.28,
        H * 0.38,
        titleSize * 0.88,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'subtitle',
        spec.subtitle,
        W * 0.39,
        H * 0.82,
        W * 0.52,
        H * 0.1,
        bodySize * 0.9,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-a',
        spec.details[0],
        W * 0.75,
        H * 0.36,
        W * 0.21,
        H * 0.1,
        bodySize * 0.66,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-b',
        spec.details[1],
        W * 0.75,
        H * 0.56,
        W * 0.21,
        H * 0.1,
        bodySize * 0.66,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-c',
        spec.details[2],
        W * 0.75,
        H * 0.76,
        W * 0.21,
        H * 0.1,
        bodySize * 0.66,
        p[4],
        { align },
      ),
    )
  } else if (v === 4) {
    background = p[1]
    els.push(
      shape('orbit-outer', 'ring', W * 0.48, H * 0.08, W * 0.56, W * 0.56, p[2], {
        opacity: 0.5,
        rotation: 18,
      }),
    )
    els.push(shape('orbit-inner', 'circle', W * 0.58, H * 0.17, W * 0.36, W * 0.36, p[0]))
    els.push(
      image('photo-orbit', W * 0.62, H * 0.21, W * 0.28, W * 0.28, {
        radius: 'circle',
        filters: { contrast: 108, saturate: 85 },
      }),
    )
    els.push(
      shape('small-moon', spec.motif, W * 0.76, H * 0.57, W * 0.13, W * 0.13, p[3], {
        rotation: -12,
      }),
    )
    els.push(...motifField(spec, W, H, 'constellation', { count: 5, scale: 0.025 }))
    els.push(
      bodyText(
        spec,
        'kicker',
        spec.kicker,
        margin,
        H * 0.09,
        W * 0.4,
        H * 0.05,
        bodySize * 0.64,
        p[2],
        { letterSpacing: 0.16, align },
      ),
    )
    els.push(
      displayText(
        spec,
        'title',
        spec.title,
        margin,
        H * 0.22,
        W * 0.56,
        H * 0.31,
        titleSize,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'subtitle',
        spec.subtitle,
        margin,
        H * 0.58,
        W * 0.48,
        H * 0.12,
        bodySize,
        p[4],
        { align },
      ),
    )
    els.push(line('orbit-rule', margin, H * 0.75, W * 0.42, 0, p[3], { strokeWidth: 3 }))
    els.push(
      bodyText(
        spec,
        'detail-a',
        spec.details[0],
        margin,
        H * 0.8,
        W * 0.3,
        H * 0.06,
        bodySize * 0.7,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-b',
        spec.details[1],
        W * 0.36,
        H * 0.8,
        W * 0.24,
        H * 0.06,
        bodySize * 0.7,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-c',
        spec.details[2],
        W * 0.65,
        H * 0.82,
        W * 0.27,
        H * 0.06,
        bodySize * 0.68,
        p[2],
        { align },
      ),
    )
  } else if (v === 5) {
    background = p[4]
    els.push(
      shape(
        'fine-frame',
        'frame-border',
        margin * 0.55,
        margin * 0.55,
        W - margin * 1.1,
        H - margin * 1.1,
        'transparent',
        { stroke: p[1], strokeWidth: 2, opacity: 0.72 },
      ),
    )
    els.push(shape('ink-column', 'rect', W * 0.67, 0, W * 0.33, H, p[1]))
    els.push(
      image('editorial-photo', W * 0.57, H * 0.15, W * 0.34, H * 0.55, {
        radius: spec.radius ?? 2,
        filters: { grayscale: 38, contrast: 110, sepia: 4 },
      }),
    )
    els.push(shape('accent-tab', 'rect', W * 0.57, H * 0.12, W * 0.12, H * 0.035, p[2]))
    els.push(
      bodyText(
        spec,
        'kicker',
        spec.kicker,
        margin,
        H * 0.1,
        W * 0.43,
        H * 0.05,
        bodySize * 0.58,
        p[3],
        { letterSpacing: 0.2, align },
      ),
    )
    els.push(
      displayText(
        spec,
        'title',
        spec.title,
        margin,
        H * 0.22,
        W * 0.49,
        H * 0.3,
        titleSize * 0.95,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'subtitle',
        spec.subtitle,
        margin,
        H * 0.58,
        W * 0.43,
        H * 0.12,
        bodySize * 0.92,
        p[1],
        { align },
      ),
    )
    els.push(
      line('fine-rule', margin, H * 0.75, W * 0.38, 0, p[1], { strokeWidth: 1, opacity: 0.55 }),
    )
    els.push(
      bodyText(
        spec,
        'detail-a',
        spec.details[0],
        margin,
        H * 0.79,
        W * 0.25,
        H * 0.08,
        bodySize * 0.65,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-b',
        spec.details[1],
        W * 0.34,
        H * 0.79,
        W * 0.2,
        H * 0.08,
        bodySize * 0.65,
        p[1],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-c',
        spec.details[2],
        W * 0.7,
        H * 0.78,
        W * 0.22,
        H * 0.1,
        bodySize * 0.65,
        p[4],
        { align },
      ),
    )
  } else if (v === 6) {
    background = p[0]
    els.push(...motifField(spec, W, H, 'folk', { count: 10, scale: 0.04 }))
    els.push(
      shape(
        'central-shadow',
        'rounded-rect',
        W * 0.1 + 10,
        H * 0.09 + 12,
        W * 0.8,
        H * 0.82,
        p[1],
        { opacity: 0.3 },
      ),
    )
    els.push(
      shape('central-paper', 'rounded-rect', W * 0.1, H * 0.09, W * 0.8, H * 0.82, p[4], {
        stroke: p[1],
        strokeWidth: 3,
      }),
    )
    els.push(
      shape('crest', spec.motif, W * 0.42, H * 0.13, W * 0.16, W * 0.16, p[2], { rotation: 8 }),
    )
    els.push(
      bodyText(
        spec,
        'kicker',
        spec.kicker,
        W * 0.2,
        H * 0.29,
        W * 0.6,
        H * 0.05,
        bodySize * 0.62,
        p[3],
        { letterSpacing: 0.14, align: 'center' },
      ),
    )
    els.push(
      displayText(
        spec,
        'title',
        spec.title,
        W * 0.16,
        H * 0.38,
        W * 0.68,
        H * 0.22,
        titleSize * 0.88,
        p[1],
        { align: 'center' },
      ),
    )
    els.push(
      bodyText(
        spec,
        'subtitle',
        spec.subtitle,
        W * 0.2,
        H * 0.62,
        W * 0.6,
        H * 0.1,
        bodySize * 0.9,
        p[1],
        { align: 'center' },
      ),
    )
    els.push(line('folk-rule', W * 0.3, H * 0.75, W * 0.4, 0, p[2], { strokeWidth: 3 }))
    els.push(
      bodyText(
        spec,
        'detail-a',
        spec.details[0],
        W * 0.18,
        H * 0.79,
        W * 0.22,
        H * 0.06,
        bodySize * 0.64,
        p[3],
        { align: 'center' },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-b',
        spec.details[1],
        W * 0.4,
        H * 0.79,
        W * 0.22,
        H * 0.06,
        bodySize * 0.64,
        p[1],
        { align: 'center' },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-c',
        spec.details[2],
        W * 0.62,
        H * 0.79,
        W * 0.2,
        H * 0.06,
        bodySize * 0.64,
        p[3],
        { align: 'center' },
      ),
    )
  } else {
    background = p[1]
    els.push(
      shape('shadow-word-block', 'rect', -W * 0.08, H * 0.22, W * 0.86, H * 0.28, p[3], {
        rotation: -5,
      }),
    )
    els.push(
      shape('accent-word-block', 'rect', -W * 0.04, H * 0.18, W * 0.86, H * 0.28, p[2], {
        rotation: -5,
      }),
    )
    els.push(
      shape('corner-a', 'quarter-circle', W * 0.72, -W * 0.08, W * 0.36, W * 0.36, p[0], {
        rotation: 90,
      }),
    )
    els.push(
      shape('corner-b', spec.motif, W * 0.72, H * 0.67, W * 0.22, W * 0.22, p[3], { rotation: 18 }),
    )
    els.push(
      image('cutout-photo', W * 0.58, H * 0.5, W * 0.3, H * 0.35, {
        radius: spec.radius ?? r(W * 0.02),
        rotation: 3,
        filters: { contrast: 118, saturate: 110 },
      }),
    )
    els.push(
      bodyText(
        spec,
        'kicker',
        spec.kicker,
        margin,
        H * 0.08,
        W * 0.55,
        H * 0.05,
        bodySize * 0.66,
        p[4],
        { letterSpacing: 0.16, align },
      ),
    )
    els.push(
      displayText(
        spec,
        'title-shadow',
        spec.title,
        margin + 8,
        H * 0.23 + 9,
        W * 0.78,
        H * 0.27,
        titleSize * 1.1,
        p[1],
        { align, opacity: 0.55 },
      ),
    )
    els.push(
      displayText(
        spec,
        'title',
        spec.title,
        margin,
        H * 0.23,
        W * 0.78,
        H * 0.27,
        titleSize * 1.1,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'subtitle',
        spec.subtitle,
        margin,
        H * 0.55,
        W * 0.44,
        H * 0.14,
        bodySize,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-a',
        spec.details[0],
        margin,
        H * 0.76,
        W * 0.28,
        H * 0.07,
        bodySize * 0.72,
        p[2],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-b',
        spec.details[1],
        margin,
        H * 0.84,
        W * 0.34,
        H * 0.07,
        bodySize * 0.68,
        p[4],
        { align },
      ),
    )
    els.push(
      bodyText(
        spec,
        'detail-c',
        spec.details[2],
        W * 0.62,
        H * 0.9,
        W * 0.28,
        H * 0.05,
        bodySize * 0.62,
        p[4],
        { align },
      ),
    )
  }

  return { id: 'p1', background, elements: els }
}

function makeThumbnail(spec, W, H) {
  const p = spec.palette
  const v = spec.variant % 4
  const els = []
  let background = p[0]
  if (v === 0) {
    background = gradient(p[0], p[1], 120)
    els.push(image('hero', W * 0.55, 0, W * 0.45, H, { filters: { contrast: 116, saturate: 106 } }))
    els.push(shape('scrim', 'rect', W * 0.43, 0, W * 0.3, H, gradient('rgba(0,0,0,0)', p[1], 90)))
    els.push(
      shape('burst', spec.motif, W * 0.72, H * 0.09, H * 0.42, H * 0.42, p[2], { rotation: 12 }),
    )
    els.push(
      bodyText(spec, 'kicker', spec.kicker, 70, 62, W * 0.46, 42, 23, p[2], {
        letterSpacing: 0.16,
      }),
    )
    els.push(displayText(spec, 'title', spec.title, 66, 138, W * 0.55, H * 0.38, 84, p[4]))
    els.push(bodyText(spec, 'subtitle', spec.subtitle, 70, 470, W * 0.46, 90, 28, p[4]))
    els.push(shape('label', 'rounded-rect', 70, 610, W * 0.28, 56, p[2]))
    els.push(
      bodyText(spec, 'detail', spec.details[0], 88, 625, W * 0.24, 30, 19, p[1], {
        align: 'center',
        fontWeight: 700,
      }),
    )
  } else if (v === 1) {
    background = p[4]
    els.push(shape('left', 'rect', 0, 0, W * 0.38, H, p[2]))
    els.push(
      image('hero', W * 0.35, H * 0.08, W * 0.58, H * 0.84, {
        radius: 24,
        rotation: -2,
        filters: { contrast: 115, saturate: 82 },
      }),
    )
    els.push(
      shape('photo-frame', 'frame-border', W * 0.38, H * 0.05, W * 0.58, H * 0.84, 'transparent', {
        stroke: p[1],
        strokeWidth: 4,
      }),
    )
    els.push(shape('badge', spec.motif, W * 0.78, H * 0.04, 150, 150, p[3], { rotation: 10 }))
    els.push(
      bodyText(spec, 'kicker', spec.kicker, 55, 65, W * 0.29, 60, 21, p[1], {
        letterSpacing: 0.12,
      }),
    )
    els.push(displayText(spec, 'title', spec.title, 52, 155, W * 0.48, H * 0.45, 78, p[1]))
    els.push(bodyText(spec, 'subtitle', spec.subtitle, 55, 520, W * 0.28, 100, 24, p[1]))
    els.push(
      bodyText(spec, 'detail', spec.details[0], W * 0.7, H * 0.83, W * 0.22, 44, 19, p[4], {
        align: 'right',
      }),
    )
  } else if (v === 2) {
    background = p[1]
    els.push(shape('stripe-a', 'parallelogram', -80, 90, W * 0.74, 250, p[2], { rotation: -4 }))
    els.push(shape('stripe-b', 'parallelogram', 40, 390, W * 0.65, 180, p[3], { rotation: 5 }))
    els.push(
      image('hero', W * 0.66, 40, W * 0.3, H * 0.88, {
        radius: 180,
        filters: { contrast: 122, saturate: 108 },
        shadow: { x: -14, y: 16, blur: 0, color: p[2] },
      }),
    )
    els.push(shape('orbit', 'ring', W * 0.74, H * 0.06, 220, 220, p[4], { opacity: 0.5 }))
    els.push(
      bodyText(spec, 'kicker', spec.kicker, 64, 54, W * 0.56, 44, 22, p[4], {
        letterSpacing: 0.18,
      }),
    )
    els.push(
      displayText(spec, 'title-shadow', spec.title, 70, 160, W * 0.64, 270, 92, p[1], {
        opacity: 0.6,
      }),
    )
    els.push(displayText(spec, 'title', spec.title, 62, 150, W * 0.64, 270, 92, p[4]))
    els.push(bodyText(spec, 'subtitle', spec.subtitle, 68, 500, W * 0.48, 92, 27, p[4]))
    els.push(
      bodyText(spec, 'detail', spec.details[0], 70, 626, W * 0.5, 38, 20, p[2], {
        letterSpacing: 0.08,
      }),
    )
  } else {
    background = p[0]
    els.push(
      image('hero', 0, 0, W, H, { filters: { brightness: 74, contrast: 118, saturate: 68 } }),
    )
    els.push(
      shape(
        'photo-wash',
        'rect',
        0,
        0,
        W,
        H,
        gradient('rgba(0,0,0,0.08)', 'rgba(0,0,0,0.72)', 180),
      ),
    )
    els.push(
      shape('frame', 'frame-border', 34, 34, W - 68, H - 68, 'transparent', {
        stroke: p[2],
        strokeWidth: 4,
      }),
    )
    els.push(shape('corner-mark', spec.motif, W * 0.77, H * 0.11, 150, 150, p[2], { rotation: 18 }))
    els.push(
      bodyText(spec, 'kicker', spec.kicker, 70, 66, W * 0.5, 44, 21, p[2], { letterSpacing: 0.16 }),
    )
    els.push(
      displayText(spec, 'title', spec.title, 66, 150, W * 0.72, 300, 91, p[4], {
        shadow: { x: 5, y: 7, blur: 0, color: p[1] },
      }),
    )
    els.push(bodyText(spec, 'subtitle', spec.subtitle, 70, 520, W * 0.56, 90, 28, p[4]))
    els.push(
      bodyText(spec, 'detail', spec.details[0], W * 0.7, 620, W * 0.23, 40, 20, p[2], {
        align: 'right',
      }),
    )
  }
  return { id: 'p1', background, elements: els }
}

function makeInfographic(spec, W, H) {
  const p = spec.palette
  const els = [
    shape('side-field', 'rect', 0, 610, W * 0.19, H - 610, p[1]),
    shape('top-orbit', spec.motif, W * 0.69, -W * 0.08, W * 0.35, W * 0.35, p[2], {
      rotation: 12,
      opacity: 0.9,
    }),
    bodyText(spec, 'kicker', spec.kicker, 60, 90, W * 0.75, 45, 22, p[2], { letterSpacing: 0.14 }),
    displayText(spec, 'title', spec.title, 60, 170, W * 0.82, 230, 74, p[1]),
    bodyText(spec, 'subtitle', spec.subtitle, 60, 420, W * 0.78, 110, 29, p[1]),
    line('title-rule', 60, 570, W * 0.72, 0, p[2], { strokeWidth: 4 }),
  ]
  const steps = spec.steps
  const startY = 650
  const pitch = 245
  steps.forEach((step, i) => {
    const y = startY + i * pitch
    const x = i % 2 === 0 ? 120 : 210
    const fill = i % 2 === 0 ? p[2] : p[3]
    els.push(
      shape(`node-${i}`, i % 2 === 0 ? spec.motif : 'circle', x, y, 92, 92, fill, {
        rotation: i * 13,
      }),
    )
    if (i < steps.length - 1)
      els.push(
        line(`connector-${i}`, x + 45, y + 95, pitch - 62, 90, p[1], {
          strokeStyle: 'dotted',
          strokeWidth: 3,
          opacity: 0.45,
        }),
      )
    els.push(
      displayText(spec, `step-title-${i}`, step[0], x + 125, y - 2, W - x - 175, 66, 38, p[1], {
        lineHeight: 1.05,
      }),
    )
    els.push(
      bodyText(spec, `step-body-${i}`, step[1], x + 125, y + 70, W - x - 175, 105, 23, p[1], {
        lineHeight: 1.45,
      }),
    )
  })
  els.push(shape('footer-band', 'rect', W * 0.19, H - 150, W * 0.81, 150, p[1]))
  els.push(
    bodyText(spec, 'footer-note', spec.details[0], W * 0.27, H - 105, W * 0.63, 55, 22, p[4], {
      align: spec.align ?? 'left',
    }),
  )
  return { id: 'p1', background: p[4], elements: els }
}

function makeResume(spec, W, H) {
  const p = spec.palette
  const cv = spec.resume
  const align = spec.align ?? 'left'
  const els = [
    shape('rail', 'rect', 0, 0, W * 0.31, H, p[1]),
    shape('rail-accent', 'rect', W * 0.31, 0, 10, H, p[2]),
    shape('portrait-halo', spec.motif, 55, 58, 190, 190, p[3], { rotation: 12, opacity: 0.8 }),
    image('portrait', 72, 74, 156, 156, {
      radius: 'circle',
      filters: { grayscale: 34, contrast: 112 },
      borderColor: p[4],
      borderWidth: 4,
    }),
    displayText(spec, 'name', cv.name, W * 0.37, 74, W * 0.55, 94, 50, p[1], { align }),
    bodyText(spec, 'role', cv.role, W * 0.37, 174, W * 0.52, 60, 21, p[2], {
      letterSpacing: 0.08,
      align,
    }),
    bodyText(spec, 'profile-label', cv.profileLabel, W * 0.37, 274, W * 0.53, 40, 17, p[3], {
      letterSpacing: 0.15,
      align,
    }),
    bodyText(spec, 'profile', cv.profile, W * 0.37, 322, W * 0.53, 118, 18, p[1], {
      lineHeight: 1.55,
      align,
    }),
    line('profile-rule', W * 0.37, 456, W * 0.53, 0, p[1], { strokeWidth: 1, opacity: 0.4 }),
    bodyText(spec, 'experience-label', cv.experienceLabel, W * 0.37, 485, W * 0.53, 40, 17, p[3], {
      letterSpacing: 0.15,
      align,
    }),
  ]
  cv.experience.forEach((item, i) => {
    const y = 535 + i * 138
    els.push(
      shape(`job-mark-${i}`, spec.motif, W * 0.37, y + 3, 28, 28, i % 2 ? p[3] : p[2], {
        rotation: i * 18,
      }),
    )
    els.push(
      bodyText(spec, `job-title-${i}`, item[0], W * 0.42, y, W * 0.47, 50, 19, p[1], {
        fontWeight: 700,
        align,
      }),
    )
    els.push(
      bodyText(spec, `job-meta-${i}`, item[1], W * 0.42, y + 50, W * 0.47, 34, 15, p[3], { align }),
    )
    els.push(
      bodyText(spec, `job-body-${i}`, item[2], W * 0.42, y + 82, W * 0.47, 52, 15, p[1], {
        lineHeight: 1.4,
        align,
      }),
    )
  })
  els.push(
    bodyText(spec, 'contact-label', cv.contactLabel, 42, 294, W * 0.22, 35, 15, p[2], {
      letterSpacing: 0.13,
      align,
    }),
  )
  els.push(
    bodyText(spec, 'contact', cv.contact, 42, 345, W * 0.22, 130, 15, p[4], {
      lineHeight: 1.65,
      align,
    }),
  )
  els.push(
    bodyText(spec, 'skills-label', cv.skillsLabel, 42, 530, W * 0.22, 35, 15, p[2], {
      letterSpacing: 0.13,
      align,
    }),
  )
  cv.skills.forEach((skill, i) => {
    els.push(
      shape(
        `skill-mark-${i}`,
        i % 2 ? 'diamond' : 'circle',
        44,
        590 + i * 62,
        16,
        16,
        i % 2 ? p[3] : p[2],
      ),
    )
    els.push(
      bodyText(spec, `skill-${i}`, skill, 72, 579 + i * 62, W * 0.17, 42, 15, p[4], { align }),
    )
  })
  return { id: 'p1', background: p[4], elements: els }
}

function makeLogo(spec, W, H) {
  const p = spec.palette
  const mark = spec.logo
  const els = [
    shape('field', 'rounded-rect', 28, 28, W - 56, H - 56, p[4], { stroke: p[1], strokeWidth: 2 }),
    shape('mark-shadow', mark.base, 155, 78, 190, 190, p[1], {
      rotation: mark.rotation + 5,
      opacity: 0.24,
    }),
    shape('mark-base', mark.base, 148, 70, 190, 190, p[2], { rotation: mark.rotation }),
    shape('mark-cut-a', mark.cutA, 190, 104, 108, 108, p[4], { rotation: mark.rotation * -1 }),
    shape('mark-cut-b', mark.cutB, 220, 126, 64, 64, p[3], { rotation: mark.rotation + 18 }),
    shape('spark-a', spec.motif, 110, 128, 34, 34, p[3], { rotation: -12 }),
    shape('spark-b', spec.motif, 350, 170, 26, 26, p[1], { rotation: 18, opacity: 0.7 }),
    displayText(spec, 'wordmark', spec.title, 54, 300, W - 108, 74, 45, p[1], {
      align: 'center',
      lineHeight: 1.1,
    }),
    bodyText(spec, 'tagline', spec.subtitle, 70, 378, W - 140, 45, 17, p[3], {
      align: 'center',
      letterSpacing: 0.08,
    }),
    line('baseline', 145, 438, 210, 0, p[2], { strokeWidth: 3 }),
  ]
  return { id: 'p1', background: p[0], elements: els }
}

function makeBusinessCard(spec, W, H) {
  const p = spec.palette
  const c = spec.card
  const align = spec.align ?? 'left'
  return [
    {
      id: 'p1',
      background: p[1],
      elements: [
        shape('front-plane', 'parallelogram', -80, -40, W * 0.58, H * 1.3, p[2], { rotation: -7 }),
        shape('front-frame', 'frame-border', 14, 14, W - 28, H - 28, 'transparent', {
          stroke: p[4],
          strokeWidth: 1,
          opacity: 0.42,
        }),
        shape('front-mark-a', c.base, 310, 58, 135, 135, p[3], { rotation: 12 }),
        shape('front-mark-b', c.cut, 345, 87, 70, 70, p[1], { rotation: -8 }),
        shape('front-detail', spec.motif, 438, 220, 34, 34, p[2], { rotation: 18 }),
        displayText(spec, 'front-name', c.studio, 38, 92, 275, 72, 34, p[4], { align }),
        bodyText(spec, 'front-tag', c.tagline, 40, 176, 260, 48, 15, p[4], {
          align,
          letterSpacing: 0.04,
        }),
        line('front-rule', 40, 248, 160, 0, p[3], { strokeWidth: 2 }),
      ],
    },
    {
      id: 'p2',
      background: p[4],
      elements: [
        shape('back-rail', 'rect', 0, 0, 22, H, p[2]),
        shape('back-frame', 'frame-border', 14, 14, W - 28, H - 28, 'transparent', {
          stroke: p[1],
          strokeWidth: 1,
          opacity: 0.28,
        }),
        shape('back-mark', c.base, 386, 38, 100, 100, p[2], { rotation: 10, opacity: 0.82 }),
        displayText(spec, 'person', c.name, 44, 46, 330, 52, 28, p[1], { align }),
        bodyText(spec, 'role', c.role, 44, 106, 300, 36, 15, p[3], { align, letterSpacing: 0.06 }),
        line('back-rule', 44, 158, 290, 0, p[1], { strokeWidth: 1, opacity: 0.42 }),
        bodyText(spec, 'contact', c.contact, 44, 182, 320, 78, 14, p[1], {
          align,
          lineHeight: 1.55,
        }),
        bodyText(spec, 'site', c.site, 360, 244, 125, 24, 12, p[3], { align: 'right' }),
      ],
    },
  ]
}

function makeInvitation(spec, W, H) {
  const p = spec.palette
  const inv = spec.invitation
  const align = spec.align ?? 'center'
  const els = [
    shape('outer-frame', 'frame-border', 45, 45, W - 90, H - 90, 'transparent', {
      stroke: p[1],
      strokeWidth: 3,
    }),
    shape('inner-frame', 'frame-border', 68, 68, W - 136, H - 136, 'transparent', {
      stroke: p[2],
      strokeWidth: 1,
      opacity: 0.8,
    }),
    ...motifField(spec, W, H, 'inv-motif', { count: 10, scale: 0.05 }),
    shape('crest', spec.motif, W * 0.41, H * 0.09, W * 0.18, W * 0.18, p[2], { rotation: 12 }),
    bodyText(spec, 'kicker', spec.kicker, W * 0.18, H * 0.24, W * 0.64, 55, 22, p[3], {
      align,
      letterSpacing: 0.14,
    }),
    displayText(spec, 'title', spec.title, W * 0.13, H * 0.32, W * 0.74, 230, 74, p[1], {
      align,
      lineHeight: 1.08,
    }),
    bodyText(spec, 'subtitle', spec.subtitle, W * 0.19, H * 0.51, W * 0.62, 100, 27, p[1], {
      align,
      lineHeight: 1.5,
    }),
    line('date-rule', W * 0.29, H * 0.63, W * 0.42, 0, p[2], { strokeWidth: 3 }),
    displayText(spec, 'date', inv.date, W * 0.18, H * 0.67, W * 0.64, 90, 38, p[3], { align }),
    bodyText(spec, 'place', inv.place, W * 0.18, H * 0.76, W * 0.64, 100, 24, p[1], {
      align,
      lineHeight: 1.55,
    }),
    shape('rsvp-field', 'rounded-rect', W * 0.25, H * 0.87, W * 0.5, 72, p[1]),
    bodyText(spec, 'rsvp', inv.rsvp, W * 0.28, H * 0.885, W * 0.44, 42, 19, p[4], {
      align: 'center',
    }),
  ]
  return { id: 'p1', background: gradient(p[0], p[4], 180), elements: els }
}

function makeMenu(spec, W, H) {
  const p = spec.palette
  const menu = spec.menu
  const align = spec.align ?? 'left'
  const els = [
    shape('header-field', 'rect', 0, 0, W, H * 0.28, p[1]),
    shape('header-orbit', spec.motif, W * 0.72, -40, 220, 220, p[2], {
      rotation: 14,
      opacity: 0.85,
    }),
    bodyText(spec, 'kicker', spec.kicker, 58, 55, W * 0.7, 42, 18, p[3], {
      align,
      letterSpacing: 0.14,
    }),
    displayText(spec, 'title', spec.title, 56, 112, W * 0.78, 112, 58, p[4], { align }),
    bodyText(spec, 'subtitle', spec.subtitle, 58, 232, W * 0.66, 55, 21, p[4], { align }),
    line('menu-rule', 58, 340, W - 116, 0, p[2], { strokeWidth: 3 }),
  ]
  menu.sections.forEach((section, col) => {
    const x = 58 + col * (W * 0.47)
    els.push(
      displayText(spec, `section-${col}`, section[0], x, 382, W * 0.39, 54, 29, p[3], { align }),
    )
    section[1].forEach((item, i) => {
      const y = 465 + i * 135
      els.push(
        bodyText(spec, `item-${col}-${i}`, item[0], x, y, W * 0.34, 42, 20, p[1], {
          align,
          fontWeight: 700,
        }),
      )
      els.push(
        bodyText(spec, `desc-${col}-${i}`, item[1], x, y + 48, W * 0.34, 70, 15, p[1], {
          align,
          lineHeight: 1.4,
          opacity: 0.78,
        }),
      )
      els.push(
        bodyText(spec, `price-${col}-${i}`, item[2], x + W * 0.31, y, W * 0.07, 34, 16, p[2], {
          align: 'right',
        }),
      )
    })
  })
  els.push(shape('footer-mark', spec.motif, 58, H - 135, 74, 74, p[2], { rotation: -12 }))
  els.push(
    bodyText(spec, 'footer', spec.details[0], 154, H - 120, W - 212, 60, 16, p[3], { align }),
  )
  return { id: 'p1', background: p[4], elements: els }
}

function makePresentation(spec, W, H) {
  const p = spec.palette
  return spec.slides.map((slide, index) => {
    const els = []
    const v = (spec.variant + index) % 4
    let background = index === 3 ? p[1] : p[4]
    if (v === 0) {
      els.push(shape('side-field', 'rect', W * 0.63, 0, W * 0.37, H, p[1]))
      els.push(
        shape('accent-orbit', spec.motif, W * 0.75, H * 0.08, 340, 340, p[2], { rotation: 12 }),
      )
      els.push(
        image('hero', W * 0.58, H * 0.2, W * 0.34, H * 0.64, {
          radius: spec.radius ?? 32,
          filters: { contrast: 110, saturate: 86 },
        }),
      )
      els.push(
        bodyText(spec, 'brand', spec.kicker, 110, 82, W * 0.46, 42, 20, p[3], {
          letterSpacing: 0.16,
        }),
      )
      els.push(displayText(spec, 'title', slide.title, 106, 225, W * 0.5, 300, 92, p[1]))
      els.push(bodyText(spec, 'subtitle', slide.subtitle, 110, 590, W * 0.44, 140, 29, p[1]))
      els.push(line('rule', 110, 800, W * 0.34, 0, p[2], { strokeWidth: 4 }))
      els.push(bodyText(spec, 'point-a', slide.points[0], 110, 850, W * 0.23, 80, 21, p[3]))
      els.push(bodyText(spec, 'point-b', slide.points[1], 380, 850, W * 0.23, 80, 21, p[1]))
    } else if (v === 1) {
      els.push(shape('top-band', 'rect', 0, 0, W, 190, p[1]))
      els.push(
        shape('grid-a', 'rounded-rect', 110, 300, W * 0.35, 560, p[0], {
          stroke: p[1],
          strokeWidth: 2,
        }),
      )
      els.push(shape('grid-b', 'rounded-rect', W * 0.49, 300, W * 0.19, 240, p[2]))
      els.push(shape('grid-c', 'rounded-rect', W * 0.7, 300, W * 0.23, 560, p[3]))
      els.push(shape('grid-d', 'rounded-rect', W * 0.49, 570, W * 0.19, 290, p[1]))
      els.push(shape('motif', spec.motif, W * 0.54, 625, 150, 150, p[4], { rotation: 16 }))
      els.push(
        bodyText(spec, 'brand', spec.kicker, 110, 68, W * 0.42, 42, 19, p[2], {
          letterSpacing: 0.14,
        }),
      )
      els.push(displayText(spec, 'title', slide.title, 110, 112, W * 0.72, 82, 55, p[4]))
      els.push(bodyText(spec, 'subtitle', slide.subtitle, 110, 225, W * 0.75, 70, 26, p[1]))
      els.push(displayText(spec, 'point-a', slide.points[0], 150, 360, W * 0.28, 130, 43, p[1]))
      els.push(bodyText(spec, 'point-b', slide.points[1], W * 0.72, 370, W * 0.18, 140, 24, p[4]))
      els.push(bodyText(spec, 'point-c', slide.points[2], W * 0.72, 650, W * 0.18, 120, 22, p[4]))
    } else if (v === 2) {
      els.push(shape('path', 'rect', 150, H * 0.54, W - 300, 8, p[1], { opacity: 0.35 }))
      els.push(shape('path-accent', 'rect', 150, H * 0.54, W * 0.5, 8, p[2]))
      els.push(
        shape('large-mark', spec.motif, W * 0.74, 90, 280, 280, p[2], {
          rotation: -12,
          opacity: 0.76,
        }),
      )
      els.push(
        bodyText(spec, 'brand', spec.kicker, 110, 80, W * 0.4, 42, 19, p[3], {
          letterSpacing: 0.14,
        }),
      )
      els.push(displayText(spec, 'title', slide.title, 108, 175, W * 0.68, 220, 78, p[1]))
      els.push(bodyText(spec, 'subtitle', slide.subtitle, 112, 420, W * 0.7, 92, 27, p[1]))
      slide.points.slice(0, 3).forEach((point, i) => {
        const x = 150 + i * W * 0.28
        els.push(
          shape(
            `node-${i}`,
            i === 1 ? spec.motif : 'circle',
            x,
            H * 0.49,
            100,
            100,
            i === 1 ? p[2] : p[1],
            { rotation: i * 18 },
          ),
        )
        els.push(
          bodyText(
            spec,
            `point-${i}`,
            point,
            x - 15,
            H * 0.66,
            W * 0.22,
            130,
            25,
            i === 1 ? p[3] : p[1],
            { fontWeight: 700 },
          ),
        )
      })
    } else {
      background = p[1]
      els.push(
        shape('close-orbit', 'ring', W * 0.62, -160, 650, 650, p[2], {
          rotation: 18,
          opacity: 0.65,
        }),
      )
      els.push(
        shape('close-mark', spec.motif, W * 0.73, H * 0.56, 250, 250, p[3], { rotation: 22 }),
      )
      els.push(
        image('close-photo', W * 0.65, H * 0.2, W * 0.26, H * 0.45, {
          radius: spec.radius ?? 130,
          filters: { grayscale: 28, contrast: 112 },
        }),
      )
      els.push(
        bodyText(spec, 'brand', spec.kicker, 110, 82, W * 0.5, 42, 20, p[2], {
          letterSpacing: 0.16,
        }),
      )
      els.push(displayText(spec, 'title', slide.title, 105, 250, W * 0.58, 280, 90, p[4]))
      els.push(bodyText(spec, 'subtitle', slide.subtitle, 110, 590, W * 0.48, 130, 29, p[4]))
      els.push(line('close-rule', 110, 790, W * 0.34, 0, p[2], { strokeWidth: 4 }))
      els.push(bodyText(spec, 'point-a', slide.points[0], 110, 840, W * 0.3, 80, 22, p[2]))
      els.push(bodyText(spec, 'point-b', slide.points[1], 430, 840, W * 0.27, 80, 22, p[4]))
    }
    return { id: `p${index + 1}`, background, elements: els }
  })
}

function makeBrochure(spec, W, H) {
  const p = spec.palette
  const b = spec.brochure
  const align = spec.align ?? 'right'
  const col = W / 3
  const pages = []
  for (let pageIndex = 0; pageIndex < 2; pageIndex++) {
    const els = []
    for (let i = 0; i < 3; i++) {
      els.push(shape(`panel-${i}`, 'rect', i * col, 0, col + 1, H, i === 1 ? p[0] : p[4]))
      if (i > 0) els.push(shape(`fold-${i}`, 'rect', i * col, 0, 2, H, p[1], { opacity: 0.18 }))
    }
    const panels = pageIndex === 0 ? b.outside : b.inside
    panels.forEach((panel, i) => {
      const x = i * col + 38
      els.push(
        shape(
          `panel-mark-${i}`,
          spec.motif,
          x + col - 115,
          40 + i * 14,
          66,
          66,
          i % 2 ? p[3] : p[2],
          { rotation: i * 18 },
        ),
      )
      if (panel.image)
        els.push(
          image(`panel-image-${i}`, x, 112, col - 76, 235, {
            radius: spec.radius ?? 18,
            filters: { contrast: 108, saturate: 80 },
          }),
        )
      els.push(
        displayText(
          spec,
          `panel-title-${i}`,
          panel.title,
          x,
          panel.image ? 382 : 130,
          col - 76,
          120,
          36,
          p[1],
          { align, lineHeight: 1.1 },
        ),
      )
      els.push(
        bodyText(
          spec,
          `panel-body-${i}`,
          panel.body,
          x,
          panel.image ? 520 : 285,
          col - 76,
          150,
          17,
          p[1],
          { align, lineHeight: 1.55 },
        ),
      )
      els.push(line(`panel-rule-${i}`, x, 695, col - 76, 0, p[2], { strokeWidth: 2 }))
      els.push(
        bodyText(spec, `panel-foot-${i}`, panel.foot, x, 720, col - 76, 42, 13, p[3], { align }),
      )
    })
    pages.push({ id: `p${pageIndex + 1}`, background: p[4], elements: els })
  }
  return pages
}

function makeWebsite(spec, W, _H) {
  const p = spec.palette
  const web = spec.website
  const els = [
    shape('nav', 'rect', 0, 0, W, 84, p[4]),
    shape('logo-mark', spec.motif, 48, 22, 40, 40, p[2], { rotation: 12 }),
    displayText(spec, 'brand', web.brand, 102, 24, 270, 38, 27, p[1]),
    bodyText(spec, 'nav-items', web.nav, 790, 31, 570, 28, 16, p[1], {
      align: 'right',
      letterSpacing: 0.04,
    }),
    shape('hero-field', 'rounded-rect', 36, 108, W - 72, 555, p[0]),
    shape('hero-orbit', 'circle', W * 0.7, 78, 430, 430, p[2], { opacity: 0.75 }),
    image('hero-photo', W * 0.61, 158, W * 0.31, 430, {
      radius: 215,
      filters: { contrast: 106, saturate: 84 },
      shadow: { x: 0, y: 18, blur: 38, color: 'rgba(0,0,0,0.2)' },
    }),
    bodyText(spec, 'kicker', spec.kicker, 100, 175, W * 0.43, 42, 18, p[3], {
      letterSpacing: 0.14,
    }),
    displayText(spec, 'title', spec.title, 96, 245, W * 0.5, 190, 64, p[1]),
    bodyText(spec, 'subtitle', spec.subtitle, 100, 470, W * 0.44, 90, 24, p[1]),
    shape('cta', 'rounded-rect', 100, 575, 220, 58, p[1]),
    bodyText(spec, 'cta-label', web.cta, 122, 591, 176, 28, 17, p[4], { align: 'center' }),
    displayText(spec, 'section-title', web.sectionTitle, 54, 720, W * 0.48, 72, 40, p[1]),
  ]
  web.features.forEach((feature, i) => {
    const x = 54 + i * 450
    els.push(
      shape(`feature-field-${i}`, 'rounded-rect', x, 815, 410, 150, i === 1 ? p[1] : p[4], {
        stroke: i === 1 ? p[1] : p[2],
        strokeWidth: 2,
      }),
    )
    els.push(
      shape(
        `feature-mark-${i}`,
        i === 1 ? spec.motif : 'circle',
        x + 24,
        840,
        52,
        52,
        i === 1 ? p[2] : p[3],
        { rotation: i * 18 },
      ),
    )
    els.push(
      bodyText(spec, `feature-${i}`, feature, x + 98, 836, 280, 82, 18, i === 1 ? p[4] : p[1], {
        fontWeight: 700,
      }),
    )
  })
  return { id: 'p1', background: p[4], elements: els }
}

function makeNewsletter(spec, W, _H) {
  const p = spec.palette
  const news = spec.newsletter
  const els = [
    shape('masthead', 'rect', 0, 0, W, 190, p[1]),
    shape('mast-mark', spec.motif, W - 160, 34, 110, 110, p[2], { rotation: 14 }),
    bodyText(spec, 'issue', spec.kicker, 46, 40, W * 0.55, 34, 16, p[3], { letterSpacing: 0.15 }),
    displayText(spec, 'mast-title', spec.title, 44, 86, W * 0.74, 70, 45, p[4]),
    image('lead-photo', 46, 235, W - 92, 310, {
      radius: 4,
      filters: { grayscale: 30, contrast: 112 },
    }),
    shape('lead-tab', 'rect', 46, 510, 190, 48, p[2]),
    bodyText(spec, 'lead-tab-text', news.leadTag, 58, 522, 166, 24, 14, p[1], {
      align: 'center',
      letterSpacing: 0.08,
    }),
    displayText(spec, 'lead-title', news.leadTitle, 46, 588, W * 0.62, 110, 38, p[1]),
    bodyText(spec, 'lead-body', news.leadBody, 46, 712, W * 0.56, 100, 17, p[1], {
      lineHeight: 1.5,
    }),
    shape('side-field', 'rect', W * 0.67, 588, W * 0.27, 345, p[0]),
    bodyText(spec, 'side-title', news.sideTitle, W * 0.71, 632, W * 0.2, 70, 22, p[3], {
      fontWeight: 700,
    }),
    bodyText(spec, 'side-body', news.sideBody, W * 0.71, 724, W * 0.2, 130, 16, p[1], {
      lineHeight: 1.55,
    }),
    line('footer-rule', 46, 960, W - 92, 0, p[1], { strokeWidth: 1, opacity: 0.45 }),
    bodyText(spec, 'footer', spec.details[0], 46, 984, W - 92, 38, 14, p[3]),
  ]
  return { id: 'p1', background: p[4], elements: els }
}

function makePhotoCollage(spec, W, H) {
  const p = spec.palette
  const c = spec.collage
  const frames = [
    [70, 74, 360, 280, -3],
    [460, 55, 510, 345, 2],
    [58, 395, 300, 405, 2],
    [390, 440, 330, 250, -2],
    [750, 430, 275, 390, 4],
    [350, 730, 360, 270, 1],
  ]
  const els = [
    shape('paper-frame', 'frame-border', 34, 34, W - 68, H - 68, 'transparent', {
      stroke: p[1],
      strokeWidth: 2,
    }),
    shape('title-field', 'rounded-rect', 74, 835, 245, 160, p[1]),
    shape('title-mark', spec.motif, 270, 800, 105, 105, p[2], { rotation: 16 }),
  ]
  frames.forEach((f, i) => {
    els.push(
      shape(`photo-shadow-${i}`, 'rect', f[0] + 8, f[1] + 10, f[2], f[3], p[1], {
        rotation: f[4],
        opacity: 0.18,
      }),
    )
    els.push(
      image(`photo-${i}`, f[0], f[1], f[2], f[3], {
        radius: 2,
        rotation: f[4],
        filters: { grayscale: i % 2 ? 22 : 8, contrast: 108, saturate: 84 },
      }),
    )
  })
  els.push(displayText(spec, 'title', spec.title, 92, 864, 210, 78, 34, p[4], { lineHeight: 1.06 }))
  els.push(
    bodyText(spec, 'subtitle', spec.subtitle, 760, 875, 245, 86, 20, p[1], { align: 'right' }),
  )
  els.push(bodyText(spec, 'caption-a', c.captions[0], 400, 706, 280, 38, 14, p[3]))
  els.push(
    bodyText(spec, 'caption-b', c.captions[1], 740, 834, 275, 38, 14, p[3], { align: 'right' }),
  )
  return { id: 'p1', background: p[4], elements: els }
}

function buildPages(spec, W, H) {
  if (spec.category === 'presentation') return makePresentation(spec, W, H)
  if (spec.category === 'youtube-thumbnail') return [makeThumbnail(spec, W, H)]
  if (spec.category === 'infographic') return [makeInfographic(spec, W, H)]
  if (spec.category === 'resume') return [makeResume(spec, W, H)]
  if (spec.category === 'logo') return [makeLogo(spec, W, H)]
  if (spec.category === 'business-card') return makeBusinessCard(spec, W, H)
  if (spec.category === 'invitation') return [makeInvitation(spec, W, H)]
  if (spec.category === 'menu') return [makeMenu(spec, W, H)]
  if (spec.category === 'brochure') return makeBrochure(spec, W, H)
  if (spec.category === 'website') return [makeWebsite(spec, W, H)]
  if (spec.category === 'newsletter') return [makeNewsletter(spec, W, H)]
  if (spec.category === 'photo-collage') return [makePhotoCollage(spec, W, H)]
  return [makeGenericPage(spec, W, H)]
}

const specs = [
  {
    id: 'social-post-sichuan-solar-terms-spring-feast',
    name: 'Sichuan Solar Terms Spring Feast',
    zhName: '川蜀二十四味春宴',
    frName: 'Banquet Printanier des Saisons du Sichuan',
    category: 'social-post',
    lang: 'zh-CN',
    title: '二十四味\n川蜀春宴',
    subtitle: '花椒新芽、春笋与江河鲜味，在一席之间醒来。',
    kicker: '春分食单  2026',
    details: ['四月十八日', '锦江小院', '需提前预约'],
    fonts: ['Noto Serif SC', 'Noto Sans SC'],
    weights: [700, 500],
    palette: ['#D8E2D1', '#282E2A', '#A73532', '#4F7661', '#F7F4EA'],
    variant: 0,
    motif: 'flower-8',
    radius: 6,
    topic: ['seasonal Sichuan dining', '川蜀时令餐饮', 'gastronomie saisonnière du Sichuan'],
    region: ['Chengdu', '成都', 'Chengdu'],
    style: ['woodblock editorial', '木刻感编辑设计', 'éditorial gravure sur bois'],
    mood: [
      'celadon, lacquer red and ink',
      '青瓷绿、漆红与墨色',
      'vert céladon, rouge laqué et encre',
    ],
    composition: [
      'an offset menu column beside a framed food photograph',
      '错位菜单栏与框景餐食照片',
      'une colonne de menu décalée face à une photographie culinaire encadrée',
    ],
    tags: ['food', 'restaurant', 'solar terms', 'spring menu'],
  },
  {
    id: 'social-post-lyon-repair-cafe-civic-modern',
    name: 'Lyon Repair Café Civic Modern',
    zhName: '里昂社区维修咖啡馆',
    frName: 'Café Réparation de Lyon',
    category: 'social-post',
    lang: 'fr',
    title: 'RÉPARER\nENSEMBLE',
    subtitle: 'Petits appareils, vélos et textiles. On apprend, on partage, on prolonge.',
    kicker: 'ATELIER DE QUARTIER',
    details: ['SAM. 23 MAI', '10 H - 17 H', 'ENTRÉE LIBRE'],
    fonts: ['Bricolage Grotesque', 'Instrument Sans'],
    weights: [800, 500],
    palette: ['#DDE9E5', '#173731', '#E05B47', '#76A797', '#F8FBF8'],
    variant: 3,
    motif: 'gear',
    radius: 8,
    topic: ['community repair workshop', '社区维修工坊', 'atelier de réparation solidaire'],
    region: ['Lyon', '里昂', 'Lyon'],
    style: ['civic modernism', '市民现代主义', 'modernisme civique'],
    mood: ['eucalyptus green and vermilion', '桉树绿与朱红', 'vert eucalyptus et vermillon'],
    composition: [
      'a modular civic grid with a practical workshop portrait',
      '模块化市民网格与维修工坊照片',
      'une grille civique modulaire avec un portrait d’atelier concret',
    ],
    tags: ['sustainability', 'nonprofit', 'repair', 'community'],
  },
  {
    id: 'social-post-seoul-suncare-chrome-editorial',
    name: 'Seoul Suncare Chrome Editorial',
    zhName: '首尔轻盈防晒编辑帖',
    frName: 'Soin Solaire Séoul Éditorial Chrome',
    category: 'social-post',
    lang: 'ko',
    title: '햇빛 아래\n피부의 리듬',
    subtitle: '매일 바르는 가벼운 선 케어. 피부에는 편안함만 남겨요.',
    kicker: 'MORNING SKIN NOTE',
    details: ['가벼운 밀착', '산뜻한 마무리', '매일의 루틴'],
    fonts: ['Hahmlet', 'Noto Sans KR'],
    weights: [700, 500],
    palette: ['#DCE6EB', '#172B3A', '#2E64C8', '#8CA3AF', '#F7FAFB'],
    variant: 5,
    motif: 'sparkle',
    radius: 180,
    topic: ['daily suncare routine', '日常防晒护理', 'routine solaire quotidienne'],
    region: ['Seoul', '首尔', 'Séoul'],
    style: ['cool chrome editorial', '冷调铬银编辑风', 'éditorial chrome froid'],
    mood: ['silver mist and cobalt', '银雾与钴蓝', 'brume argentée et cobalt'],
    composition: [
      'a fine editorial frame with an oval skincare portrait',
      '细线编辑框与椭圆护肤照片',
      'un cadre éditorial fin autour d’un portrait beauté ovale',
    ],
    tags: ['beauty', 'skincare', 'wellness', 'product launch'],
  },
  {
    id: 'social-post-dubai-women-founders-finance-lab',
    name: 'Dubai Women Founders Finance Lab',
    zhName: '迪拜女性创业者财务实验室',
    frName: 'Laboratoire Finance des Fondatrices à Dubaï',
    category: 'social-post',
    lang: 'ar',
    title: 'مختبر\nالمال الجريء',
    subtitle: 'ورشة عملية للمؤسسات: التسعير، التدفق النقدي، والقرار الواثق.',
    kicker: 'رائدات يصنعن المستقبل',
    details: ['الخميس 14 مايو', 'من 6 إلى 9 مساءً', 'المقاعد محدودة'],
    fonts: ['Noto Kufi Arabic', 'Cairo'],
    weights: [700, 500],
    palette: ['#DCE9E4', '#123D3A', '#D65A4A', '#75A89A', '#F7FAF8'],
    variant: 4,
    motif: 'octagon',
    radius: 180,
    align: 'right',
    topic: ['founder finance workshop', '创业者财务工坊', 'atelier financier pour fondatrices'],
    region: ['Dubai', '迪拜', 'Dubaï'],
    style: ['mashrabiya modernism', '现代马什拉比亚格栅风', 'modernisme moucharabieh'],
    mood: ['deep teal and coral', '深青绿与珊瑚红', 'bleu sarcelle profond et corail'],
    composition: [
      'an orbital geometry that frames a confident founder portrait',
      '环形几何框住自信创业者肖像',
      'une géométrie orbitale encadrant un portrait de fondatrice assuré',
    ],
    tags: ['finance', 'entrepreneurship', 'workshop', 'women in business'],
  },
  {
    id: 'social-post-salvador-capoeira-open-roda',
    name: 'Salvador Capoeira Open Roda',
    zhName: '萨尔瓦多卡波耶拉公开课',
    frName: 'Roda Ouverte de Capoeira à Salvador',
    category: 'social-post',
    lang: 'pt',
    title: 'GINGA\nNA PRAÇA',
    subtitle: 'Uma roda aberta para mover, escutar o berimbau e aprender em comunidade.',
    kicker: 'CAPOEIRA PARA TODOS',
    details: ['DOM. 7 JUN', 'FAROL DA BARRA', 'AULA GRATUITA'],
    fonts: ['Saira', 'Archivo'],
    weights: [800, 500],
    palette: ['#F3E95C', '#123D69', '#E65C3E', '#16836D', '#FFFBEA'],
    variant: 7,
    motif: 'circle',
    radius: 24,
    topic: ['capoeira open class', '卡波耶拉公开课', 'cours ouvert de capoeira'],
    region: ['Salvador da Bahia', '萨尔瓦多', 'Salvador de Bahia'],
    style: ['tropical modernist poster art', '热带现代主义海报风', 'affiche moderniste tropicale'],
    mood: [
      'sun yellow, Atlantic blue and coral',
      '日光黄、大西洋蓝与珊瑚红',
      'jaune soleil, bleu Atlantique et corail',
    ],
    composition: [
      'oversized kinetic type balanced by a circular movement portrait',
      '超大动感字体与圆形运动照片平衡',
      'une typographie cinétique surdimensionnée équilibrée par un portrait en mouvement',
    ],
    tags: ['sports', 'dance', 'community', 'Brazilian culture'],
  },
  {
    id: 'social-post-mumbai-monsoon-pet-adoption',
    name: 'Mumbai Monsoon Pet Adoption',
    zhName: '孟买雨季宠物领养日',
    frName: 'Adoption Animale de la Mousson à Mumbai',
    category: 'social-post',
    lang: 'hi',
    title: 'बारिश में\nएक घर',
    subtitle: 'एक मुलाक़ात, एक दोस्ती, और किसी के लिए हमेशा का सुरक्षित घर।',
    kicker: 'गोद लेने का दिन',
    details: ['रविवार 19 जुलाई', 'बांद्रा सामुदायिक हॉल', 'प्रवेश निःशुल्क'],
    fonts: ['Eczar', 'Mukta'],
    weights: [700, 500],
    palette: ['#BFD8E6', '#17324A', '#E89B32', '#D95F75', '#FFF8E8'],
    variant: 6,
    motif: 'heart',
    topic: ['pet adoption day', '宠物领养日', 'journée d’adoption animale'],
    region: ['Mumbai', '孟买', 'Mumbai'],
    style: ['monsoon cut paper', '雨季剪纸插画风', 'papier découpé de mousson'],
    mood: ['rain blue, marigold and rose', '雨蓝、金盏花黄与玫瑰红', 'bleu pluie, souci et rose'],
    composition: [
      'a warm central notice surrounded by playful shelter motifs',
      '温暖中央告示被活泼的收容所图形环绕',
      'un avis central chaleureux entouré de motifs joyeux de refuge',
    ],
    tags: ['pets', 'nonprofit', 'adoption', 'animal shelter'],
  },
  {
    id: 'story-tokyo-tanabata-night-museum',
    name: 'Tokyo Tanabata Night Museum',
    zhName: '东京七夕夜间美术馆',
    frName: 'Musée Nocturne de Tanabata à Tokyo',
    category: 'social-story',
    lang: 'ja',
    title: '星にひらく\n夜の美術館',
    subtitle: '七夕の夜、光と工芸の展示を静かにめぐる特別開館。',
    kicker: '七夕ナイト  2026',
    details: ['7月7日', '18:00 - 23:00', '浴衣で入館無料'],
    fonts: ['Shippori Mincho', 'Noto Sans JP'],
    weights: [700, 500],
    palette: ['#14233C', '#0A1326', '#B8D6CC', '#D7B35A', '#F4F1E8'],
    variant: 4,
    motif: 'crescent',
    radius: 180,
    topic: ['Tanabata museum night', '七夕夜间美术馆', 'nuit de musée pour Tanabata'],
    region: ['Tokyo', '东京', 'Tokyo'],
    style: ['indigo Japanese minimalism', '靛蓝日式留白', 'minimalisme japonais indigo'],
    mood: [
      'indigo, moon silver and muted gold',
      '靛蓝、月银与哑金',
      'indigo, argent lunaire et or mat',
    ],
    composition: [
      'celestial rings and quiet negative space around a circular artwork',
      '天体圆环与留白环抱圆形艺术照片',
      'des anneaux célestes et un vide calme autour d’une œuvre circulaire',
    ],
    tags: ['festival', 'museum', 'art', 'Tanabata'],
  },
  {
    id: 'story-seville-flamenco-rooftop-soiree',
    name: 'Seville Flamenco Rooftop Soirée',
    zhName: '塞维利亚屋顶弗拉门戈之夜',
    frName: 'Soirée Flamenco sur les Toits de Séville',
    category: 'social-story',
    lang: 'es',
    title: 'AZOTEA\nEN ROJO',
    subtitle: 'Baile, guitarra y una cena tardía bajo el cielo cálido de Sevilla.',
    kicker: 'FLAMENCO AL ANOCHECER',
    details: ['SÁBADO 20 JUN', 'PUERTAS 20:30', 'TRIANA'],
    fonts: ['Bodoni Moda', 'Instrument Sans'],
    weights: [800, 500],
    palette: ['#E9C7B7', '#3B1520', '#C92F3E', '#30548C', '#FFF5EC'],
    variant: 2,
    motif: 'flower-5',
    radius: 4,
    topic: ['flamenco rooftop event', '屋顶弗拉门戈活动', 'soirée flamenco en toiture'],
    region: ['Seville', '塞维利亚', 'Séville'],
    style: [
      'cinematic Spanish editorial',
      '电影感西班牙编辑风',
      'éditorial espagnol cinématographique',
    ],
    mood: [
      'garnet, dusk blue and blush',
      '石榴红、暮蓝与浅粉',
      'grenat, bleu crépuscule et rose poudré',
    ],
    composition: [
      'slanted color planes cut through two intimate performance photographs',
      '倾斜色块切入两张亲密演出照片',
      'des aplats obliques traversant deux photographies intimes de scène',
    ],
    tags: ['music', 'dance', 'nightlife', 'event'],
  },
  {
    id: 'story-bangkok-floating-market-breakfast',
    name: 'Bangkok Floating Market Breakfast',
    zhName: '曼谷水上市场早餐之旅',
    frName: 'Petit Déjeuner au Marché Flottant de Bangkok',
    category: 'social-story',
    lang: 'th',
    title: 'เช้าริมคลอง',
    subtitle: 'ชิมโจ๊ก กาแฟโบราณ และผลไม้สดจากเรือลำเล็กในยามเช้า',
    kicker: 'ทริปอาหารเช้า',
    details: ['อาทิตย์ 5 ก.ค.', 'เริ่ม 06:30 น.', 'จองล่วงหน้า'],
    fonts: ['Pridi', 'Bai Jamjuree'],
    weights: [700, 500],
    palette: ['#F0C84B', '#21483E', '#DD6548', '#77A88B', '#FFF7DF'],
    variant: 1,
    motif: 'flower-8',
    radius: 150,
    topic: [
      'floating market breakfast tour',
      '水上市场早餐之旅',
      'visite matinale d’un marché flottant',
    ],
    region: ['Bangkok', '曼谷', 'Bangkok'],
    style: [
      'Thai hand-painted market label',
      '泰式手绘市集标签风',
      'étiquette de marché thaï peinte à la main',
    ],
    mood: [
      'turmeric yellow, leaf green and coral',
      '姜黄、叶绿与珊瑚红',
      'jaune curcuma, vert feuille et corail',
    ],
    composition: [
      'a rounded market photograph anchored by a deep green story panel',
      '圆角市集照片由深绿色故事区稳住',
      'une photographie de marché arrondie ancrée par un panneau vert profond',
    ],
    tags: ['travel', 'food', 'market', 'breakfast'],
  },
  {
    id: 'story-berlin-urban-cycling-challenge',
    name: 'Berlin Urban Cycling Challenge',
    zhName: '柏林城市骑行挑战',
    frName: 'Défi Cycliste Urbain de Berlin',
    category: 'social-story',
    lang: 'de',
    title: 'STADT\nIN BEWEGUNG',
    subtitle: 'Sieben Tage. Neue Wege. Gemeinsam sicher und emissionsfrei durch Berlin.',
    kicker: 'RADWOCHE BERLIN',
    details: ['8 - 14 JUNI', 'OFFENE ROUTEN', 'TEAM ODER SOLO'],
    fonts: ['Space Grotesk', 'IBM Plex Sans'],
    weights: [700, 500],
    palette: ['#E8E2CE', '#18243A', '#C64D3C', '#2D64B3', '#F7F4E9'],
    variant: 3,
    motif: 'circle',
    radius: 0,
    topic: ['urban cycling challenge', '城市骑行挑战', 'défi de cyclisme urbain'],
    region: ['Berlin', '柏林', 'Berlin'],
    style: ['Bauhaus utility graphics', '包豪斯实用图形', 'graphisme utilitaire Bauhaus'],
    mood: [
      'navy, brick red and transit blue',
      '海军蓝、砖红与交通蓝',
      'marine, rouge brique et bleu transport',
    ],
    composition: [
      'a strict modular grid with a documentary cycling photograph',
      '严谨模块网格与纪实骑行照片',
      'une grille modulaire stricte avec une photographie cycliste documentaire',
    ],
    tags: ['sports', 'sustainability', 'cycling', 'challenge'],
  },
  {
    id: 'story-taipei-moonlit-tea-practice',
    name: 'Taipei Moonlit Tea Practice',
    zhName: '台北月下習茶會',
    frName: 'Pratique du Thé au Clair de Lune à Taipei',
    category: 'social-story',
    lang: 'zh-TW',
    title: '月下習茶\n一席清心',
    subtitle: '從溫器、候湯到聞香，在安靜的夜裡練習一盞茶。',
    kicker: '夏夜茶席',
    details: ['六月二十六日', '大稻埕茶間', '八席限定'],
    fonts: ['LXGW WenKai TC', 'Noto Sans TC'],
    weights: [700, 500],
    palette: ['#D8E0D3', '#26372F', '#A56B4F', '#718C78', '#F5F2E8'],
    variant: 5,
    motif: 'leaf',
    radius: 4,
    topic: ['moonlit tea workshop', '月下習茶會', 'atelier de thé au clair de lune'],
    region: ['Taipei', '台北', 'Taipei'],
    style: ['contemporary ink restraint', '當代水墨留白', 'retenue contemporaine à l’encre'],
    mood: ['tea green, charcoal and copper', '茶綠、炭灰與銅色', 'vert thé, charbon et cuivre'],
    composition: [
      'a narrow tea photograph set inside a calm literary frame',
      '窄幅茶席照片置於安靜的文人氣框架中',
      'une photographie étroite du thé dans un cadre littéraire apaisé',
    ],
    tags: ['tea', 'wellness', 'workshop', 'Taiwanese culture'],
  },
  {
    id: 'mobile-video-saigon-night-market-bites',
    name: 'Saigon Night Market Bites Reel',
    zhName: '西贡夜市小吃竖版视频',
    frName: 'Reel des Saveurs Nocturnes de Saïgon',
    category: 'mobile-video',
    lang: 'vi',
    title: 'ĂN ĐÊM\nSÀI GÒN',
    subtitle: 'Một vòng chợ đêm với bánh tráng nướng, ốc và ly sâm lạnh.',
    kicker: '60 GIÂY ĐI ĂN',
    details: ['CHỢ HỒ THỊ KỶ', '19:30', 'LƯU LẠI ĐỂ ĐI'],
    fonts: ['Be Vietnam Pro', 'Be Vietnam Pro'],
    weights: [800, 500],
    palette: ['#F3B449', '#19283A', '#E84E3A', '#19A17E', '#FFF4D8'],
    variant: 7,
    motif: 'burst-16',
    radius: 20,
    topic: ['Saigon night market food', '西贡夜市美食', 'cuisine de marché nocturne à Saïgon'],
    region: ['Ho Chi Minh City', '胡志明市', 'Hô Chi Minh-Ville'],
    style: ['kinetic street typography', '动感街头字体风', 'typographie de rue cinétique'],
    mood: [
      'saffron, night navy and chili red',
      '藏红花黄、夜蓝与辣椒红',
      'safran, marine nocturne et rouge piment',
    ],
    composition: [
      'oversized type collides with an energetic street-food cutout',
      '超大字体与充满能量的街头美食照片碰撞',
      'une typographie géante heurtant un découpage culinaire plein d’énergie',
    ],
    tags: ['food', 'travel', 'street market', 'reel'],
  },
  {
    id: 'mobile-video-milan-slow-fashion-atelier',
    name: 'Milan Slow Fashion Atelier Reel',
    zhName: '米兰慢时尚工坊竖版视频',
    frName: 'Reel Atelier de Mode Durable à Milan',
    category: 'mobile-video',
    lang: 'it',
    title: 'VESTIRE\nCON CURA',
    subtitle: 'Taglio, prova e rammendo. Un capo prende forma senza fretta.',
    kicker: 'DIARIO D’ATELIER',
    details: ['LINO LOCALE', 'FATTO A MILANO', 'PICCOLE SERIE'],
    fonts: ['Bodoni Moda', 'Instrument Sans'],
    weights: [800, 500],
    palette: ['#C9D1D4', '#20282D', '#C3463B', '#6C818A', '#F7F7F3'],
    variant: 5,
    motif: 'diamond',
    radius: 2,
    topic: ['slow fashion atelier', '慢时尚工坊', 'atelier de mode durable'],
    region: ['Milan', '米兰', 'Milan'],
    style: ['Italian fashion editorial', '意大利时装编辑风', 'éditorial de mode italien'],
    mood: [
      'cold silver, graphite and signal red',
      '冷银、石墨灰与信号红',
      'argent froid, graphite et rouge signal',
    ],
    composition: [
      'a tailored vertical frame pairing disciplined type with atelier photography',
      '剪裁般的竖向框架把严谨字体与工坊照片并置',
      'un cadre vertical taillé associant typographie disciplinée et photographie d’atelier',
    ],
    tags: ['fashion', 'craft', 'sustainable design', 'atelier'],
  },
  {
    id: 'mobile-video-bristol-dog-agility-quickstart',
    name: 'Bristol Dog Agility Quickstart Reel',
    zhName: '布里斯托犬类敏捷入门竖版视频',
    frName: 'Reel Initiation à l’Agility Canin à Bristol',
    category: 'mobile-video',
    lang: 'en',
    title: 'READY.\nSET. WEAVE.',
    subtitle: 'Three calm cues to help your dog enjoy their first agility lane.',
    kicker: 'BEGINNER AGILITY',
    details: ['WATCH THE SHOULDERS', 'REWARD THE LINE', 'KEEP IT PLAYFUL'],
    fonts: ['Racing Sans One', 'DM Sans'],
    weights: [400, 600],
    palette: ['#B9D9E8', '#18364A', '#E45C3F', '#4F9E70', '#FFF7DE'],
    variant: 2,
    motif: 'arrow-curved',
    radius: 28,
    topic: ['dog agility tutorial', '犬类敏捷教程', 'tutoriel d’agility canin'],
    region: ['Bristol', '布里斯托', 'Bristol'],
    style: ['playful sports utility', '活泼运动实用风', 'graphisme sportif ludique'],
    mood: [
      'sky blue, field green and orange',
      '天蓝、草地绿与橙色',
      'bleu ciel, vert terrain et orange',
    ],
    composition: [
      'fast diagonal lanes sequence two friendly training photographs',
      '快速斜向赛道串联两张友好训练照片',
      'des couloirs diagonaux rapides séquençant deux photographies d’entraînement',
    ],
    tags: ['pets', 'sports', 'tutorial', 'training'],
  },
  {
    id: 'mobile-video-wadi-rum-desert-astronomy',
    name: 'Wadi Rum Desert Astronomy Reel',
    zhName: '瓦迪拉姆沙漠观星竖版视频',
    frName: 'Reel Astronomie dans le Désert du Wadi Rum',
    category: 'mobile-video',
    lang: 'ar',
    title: 'سماء وادي رم\nبعد العتمة',
    subtitle: 'رحلة هادئة بين درب التبانة، صخور الصحراء، وحكايات النجوم.',
    kicker: 'مخيم علم الفلك',
    details: ['ليلة 12 أغسطس', 'مرشدون محليون', 'لا أضواء زائدة'],
    fonts: ['Amiri', 'Cairo'],
    weights: [700, 500],
    palette: ['#18223D', '#0C1326', '#D78B57', '#6F86AA', '#F1EBD9'],
    variant: 4,
    motif: 'star-8',
    radius: 180,
    align: 'right',
    topic: ['desert astronomy camp', '沙漠天文营', 'camp d’astronomie dans le désert'],
    region: ['Wadi Rum', '瓦迪拉姆', 'Wadi Rum'],
    style: ['celestial desert minimalism', '沙漠天体极简风', 'minimalisme céleste du désert'],
    mood: [
      'midnight blue, sandstone and moonlight',
      '午夜蓝、砂岩色与月光白',
      'bleu minuit, grès et clair de lune',
    ],
    composition: [
      'concentric star paths surround a circular desert night photograph',
      '同心星轨环绕圆形沙漠夜景照片',
      'des trajectoires stellaires concentriques entourant une photographie nocturne circulaire',
    ],
    tags: ['science', 'travel', 'astronomy', 'camp'],
  },
  {
    id: 'presentation-paris-circular-economy-investor-deck',
    name: 'Paris Circular Economy Investor Deck',
    zhName: '巴黎循环经济投资演示',
    frName: 'Présentation Investisseur Économie Circulaire Paris',
    category: 'presentation',
    lang: 'fr',
    title: 'LA BOUCLE UTILE',
    subtitle: 'Réparer la valeur, quartier après quartier.',
    kicker: 'ATELIER BOUCLE',
    details: ['COLLECTER', 'RÉPARER', 'REMETTRE EN CIRCULATION'],
    fonts: ['Bricolage Grotesque', 'Instrument Sans'],
    weights: [800, 500],
    palette: ['#DDE9E4', '#173832', '#E25E45', '#6E9D8C', '#F8FAF7'],
    variant: 0,
    motif: 'infinity',
    radius: 30,
    topic: [
      'circular economy investment',
      '循环经济投资',
      'investissement dans l’économie circulaire',
    ],
    region: ['Paris', '巴黎', 'Paris'],
    style: ['Swiss civic strategy', '瑞士网格式市民策略风', 'stratégie civique suisse'],
    mood: ['forest teal and warm coral', '森林青绿与暖珊瑚', 'sarcelle forêt et corail chaud'],
    composition: [
      'asymmetric strategy slides with looping geometry and repair photography',
      '非对称策略页配合循环几何与维修照片',
      'des diapositives stratégiques asymétriques avec géométrie en boucle et photographie de réparation',
    ],
    tags: ['finance', 'sustainability', 'pitch deck', 'circular economy'],
    slides: [
      {
        title: 'LA BOUCLE\nUTILE',
        subtitle:
          'Un réseau local qui prolonge la vie des objets et garde la valeur dans le quartier.',
        points: ['COLLECTER', 'RÉPARER', 'PARTAGER'],
      },
      {
        title: 'LE DÉCHET\nEST UN DÉFAUT DE LIEN',
        subtitle:
          'Les objets, les savoir-faire et les habitants existent déjà. Nous organisons leur rencontre.',
        points: ['POINTS DE COLLECTE', 'ATELIERS PARTENAIRES', 'RETOUR AU QUARTIER'],
      },
      {
        title: 'UNE BOUCLE\nLISIBLE',
        subtitle:
          'Chaque étape reste proche, traçable et simple pour les habitants comme pour les partenaires.',
        points: ['DÉPOSER', 'DIAGNOSTIQUER', 'REMETTRE EN USAGE'],
      },
      {
        title: 'FAISONS DURER\nCE QUI COMPTE',
        subtitle: 'Financer une infrastructure locale, utile et reproductible.',
        points: ['PARIS NORD', 'COOPÉRATION OUVERTE', 'CONTACT@BOUCLE-ATELIER.FR'],
      },
    ],
  },
  {
    id: 'presentation-chengdu-community-clinic-outreach',
    name: 'Chengdu Community Clinic Outreach Deck',
    zhName: '成都社区健康诊所宣传演示',
    frName: 'Présentation de Santé Communautaire à Chengdu',
    category: 'presentation',
    lang: 'zh-CN',
    title: '健康在身边',
    subtitle: '让每一次问诊更近、更清楚、更安心。',
    kicker: '青禾社区诊所',
    details: ['先倾听', '再评估', '持续随访'],
    fonts: ['Noto Sans SC', 'Noto Sans SC'],
    weights: [800, 500],
    palette: ['#DCEBE6', '#1F413B', '#E26B4C', '#74A995', '#F8FBF9'],
    variant: 1,
    motif: 'cross',
    radius: 140,
    topic: ['community health outreach', '社区健康宣传', 'information de santé communautaire'],
    region: ['Chengdu', '成都', 'Chengdu'],
    style: [
      'accessible public-service modernism',
      '无障碍公共服务现代风',
      'modernisme accessible de service public',
    ],
    mood: [
      'calm mint, charcoal and coral',
      '平静薄荷绿、炭灰与珊瑚色',
      'menthe calme, charbon et corail',
    ],
    composition: [
      'clear service slides with generous type, friendly portraits and simple pathways',
      '大字号、友好肖像与简明路径组成清晰服务页',
      'des diapositives de service claires avec grands caractères, portraits accueillants et parcours simples',
    ],
    tags: ['health', 'public service', 'clinic', 'community'],
    slides: [
      {
        title: '健康\n在身边',
        subtitle: '社区门口的全科问诊、慢病管理与家庭健康支持。',
        points: ['离家更近', '说明更清楚', '随访不断线'],
      },
      {
        title: '先听见\n真实需要',
        subtitle: '从家庭作息、用药习惯和照护压力出发，安排合适的支持。',
        points: ['居民访谈', '家庭视角', '无障碍沟通'],
      },
      {
        title: '一条安心的\n就诊路径',
        subtitle: '预约、问诊与随访衔接起来，让每一步都有回应。',
        points: ['预约', '面诊', '随访'],
      },
      {
        title: '把照护带到\n日常生活里',
        subtitle: '与居民、家庭和社区伙伴一起建立长期信任。',
        points: ['周一至周六', '社区转介', '健康咨询'],
      },
    ],
  },
  {
    id: 'presentation-indie-game-moss-meteors-launch',
    name: 'Moss and Meteors Indie Game Launch Deck',
    zhName: '苔藓与流星独立游戏发布演示',
    frName: 'Présentation du Jeu Indépendant Mousse et Météores',
    category: 'presentation',
    lang: 'en',
    title: 'MOSS &\nMETEORS',
    subtitle: 'A tiny world built for curious explorers and generous co-op play.',
    kicker: 'LANTERN PATCH GAMES',
    details: ['EXPLORE', 'BUILD', 'BELONG'],
    fonts: ['Pixelify Sans', 'Geist'],
    weights: [700, 500],
    palette: ['#B8D5C1', '#142A34', '#F1A83B', '#E65A4C', '#F5F2DF'],
    variant: 2,
    motif: 'puzzle',
    radius: 18,
    topic: ['indie game launch', '独立游戏发布', 'lancement de jeu indépendant'],
    region: ['global indie studio', '全球独立游戏工作室', 'studio indépendant international'],
    style: ['pixel neo-brutalism', '像素新粗野主义', 'néo-brutalisme pixel'],
    mood: [
      'moss green, deep navy and meteor orange',
      '苔绿、深海军蓝与流星橙',
      'vert mousse, marine profond et orange météore',
    ],
    composition: [
      'chunky pixel type, irregular maps and tactile game-world frames',
      '粗像素字体、不规则地图与有触感的游戏世界画框',
      'une typographie pixel massive, des cartes irrégulières et des cadres tactiles de monde de jeu',
    ],
    tags: ['gaming', 'launch deck', 'indie game', 'co-op'],
    slides: [
      {
        title: 'MOSS &\nMETEORS',
        subtitle: 'A cooperative garden adventure where every small discovery changes the map.',
        points: ['EXPLORE', 'BUILD', 'BELONG'],
      },
      {
        title: 'A WORLD THAT\nNOTICES YOU',
        subtitle:
          'Paths remember footsteps, villages respond to care, and weather changes how friends travel.',
        points: ['LIVING PATHS', 'KIND CHOICES', 'SHARED DISCOVERY'],
      },
      {
        title: 'PLAY THE WAY\nFRIENDS TALK',
        subtitle: 'Drop in, point things out, build together, and leave a useful surprise behind.',
        points: ['ARRIVE', 'MAKE', 'GIFT'],
      },
      {
        title: 'MEET UNDER\nTHE METEOR SHOWER',
        subtitle: 'A warm launch plan for players, creators and community hosts.',
        points: ['PLAYTEST NIGHTS', 'CREATOR KIT', 'HELLO@LANTERNPATCH.GAMES'],
      },
    ],
  },
  {
    id: 'presentation-patagonia-regenerative-travel-proposal',
    name: 'Patagonia Regenerative Travel Proposal',
    zhName: '巴塔哥尼亚再生旅行提案',
    frName: 'Proposition de Voyage Régénératif en Patagonie',
    category: 'presentation',
    lang: 'es',
    title: 'VIAJAR\nDEJANDO VIDA',
    subtitle: 'Una propuesta de rutas lentas, empleo local y restauración compartida.',
    kicker: 'SENDERO SUR',
    details: ['CAMINAR LIGERO', 'QUEDARSE MÁS', 'DEVOLVER VALOR'],
    fonts: ['Newsreader', 'Source Sans 3'],
    weights: [700, 500],
    palette: ['#C8D7D3', '#203A36', '#D16A43', '#527A75', '#F5F3E9'],
    variant: 3,
    motif: 'leaf',
    radius: 26,
    topic: ['regenerative travel proposal', '再生旅行提案', 'proposition de voyage régénératif'],
    region: ['Patagonia', '巴塔哥尼亚', 'Patagonie'],
    style: ['field-journal editorial', '田野日志编辑风', 'éditorial carnet de terrain'],
    mood: [
      'glacial grey, lenga green and rust',
      '冰川灰、南青冈绿与锈红',
      'gris glaciaire, vert lenga et rouille',
    ],
    composition: [
      'photographic field notes connected by a restrained restoration path',
      '摄影田野笔记由克制的修复路径串联',
      'des notes de terrain photographiques reliées par un parcours de restauration sobre',
    ],
    tags: ['travel', 'ecology', 'tourism proposal', 'Patagonia'],
    slides: [
      {
        title: 'VIAJAR\nDEJANDO VIDA',
        subtitle: 'Rutas pequeñas que cuidan el paisaje y sostienen a quienes viven en él.',
        points: ['PASO LENTO', 'GUÍAS LOCALES', 'RESTAURACIÓN'],
      },
      {
        title: 'EL DESTINO\nNO ES UN FONDO',
        subtitle:
          'El territorio tiene ritmos, límites y comunidades. La experiencia empieza por escucharlos.',
        points: ['TEMPORADAS', 'CAPACIDAD LOCAL', 'CULTURA VIVA'],
      },
      {
        title: 'UNA RUTA QUE\nDEVUELVE',
        subtitle:
          'Cada estancia vincula caminatas, proveedores cercanos y una acción de cuidado concreta.',
        points: ['LLEGAR', 'APRENDER', 'CUIDAR'],
      },
      {
        title: 'MÁS TIEMPO.\nMENOS HUELLA.',
        subtitle: 'Una alianza para viajar mejor y fortalecer el paisaje a largo plazo.',
        points: ['PATAGONIA NORTE', 'RED LOCAL', 'HOLA@SENDEROSUR.TRAVEL'],
      },
    ],
  },
  {
    id: 'presentation-seoul-hanji-wedding-planning',
    name: 'Seoul Hanji Wedding Planning Deck',
    zhName: '首尔韩纸婚礼策划演示',
    frName: 'Présentation Mariage Hanji à Séoul',
    category: 'presentation',
    lang: 'ko',
    title: '우리의 하루\n고요한 빛',
    subtitle: '한지의 결, 낮은 꽃, 따뜻한 저녁으로 완성하는 작은 예식.',
    kicker: '다온 웨딩 스튜디오',
    details: ['한복', '계절의 꽃', '긴 저녁'],
    fonts: ['Gowun Batang', 'Noto Sans KR'],
    weights: [700, 500],
    palette: ['#D8DFDA', '#2D3A36', '#B95E55', '#758F84', '#F7F5EF'],
    variant: 0,
    motif: 'flower-5',
    radius: 150,
    topic: ['intimate wedding planning', '小型婚礼策划', 'organisation de mariage intime'],
    region: ['Seoul', '首尔', 'Séoul'],
    style: ['hanji paper minimalism', '韩纸肌理极简风', 'minimalisme papier hanji'],
    mood: [
      'soft sage, charcoal and persimmon',
      '柔鼠尾草绿、炭灰与柿红',
      'sauge douce, charbon et kaki rouge',
    ],
    composition: [
      'quiet wedding slides using paper-like fields, low florals and oval portraits',
      '纸感色域、低位花材与椭圆肖像构成安静婚礼页',
      'des diapositives calmes avec champs papier, fleurs basses et portraits ovales',
    ],
    tags: ['wedding', 'event planning', 'Korean design', 'intimate ceremony'],
    slides: [
      {
        title: '우리의 하루\n고요한 빛',
        subtitle: '가까운 사람들과 천천히 나누는 서울의 작은 저녁 예식.',
        points: ['한지의 결', '낮은 꽃', '따뜻한 식사'],
      },
      {
        title: '보여주기보다\n머무는 시간',
        subtitle: '사진을 위한 장면보다 서로의 표정과 대화가 오래 남도록 구성합니다.',
        points: ['편안한 동선', '가족의 자리', '자연스러운 기록'],
      },
      {
        title: '하루의 흐름을\n부드럽게 잇기',
        subtitle: '맞이, 서약, 식사가 끊기지 않고 한 호흡으로 이어집니다.',
        points: ['맞이', '서약', '저녁'],
      },
      {
        title: '두 사람다운\n온도를 남기다',
        subtitle: '계절과 공간, 가족의 이야기를 한 장면씩 정성껏 엮습니다.',
        points: ['서울 북촌', '맞춤 상담', 'HELLO@DAON-WEDDING.KR'],
      },
    ],
  },
  {
    id: 'youtube-tokyo-ramen-broth-science',
    name: 'Tokyo Ramen Broth Science',
    zhName: '东京拉面汤底科学',
    frName: 'La Science du Bouillon de Ramen à Tokyo',
    category: 'youtube-thumbnail',
    lang: 'ja',
    title: 'ラーメンの\nスープ科学',
    subtitle: '香り、温度、乳化を一杯の中で読み解く。',
    kicker: 'おいしさの実験室',
    details: ['だしから仕上げまで', '東京麺研究所', '保存版'],
    fonts: ['Dela Gothic One', 'Noto Sans JP'],
    weights: [400, 600],
    palette: ['#E8D9BC', '#17283A', '#D74635', '#F0B23C', '#FFF6E5'],
    variant: 2,
    motif: 'burst-16',
    radius: 120,
    topic: ['ramen broth science', '拉面汤底科学', 'science du bouillon de ramen'],
    region: ['Tokyo', '东京', 'Tokyo'],
    style: ['manga laboratory collage', '漫画实验室拼贴风', 'collage de laboratoire manga'],
    mood: [
      'noodle cream, navy and chili red',
      '面汤米色、海军蓝与辣椒红',
      'crème nouille, marine et rouge piment',
    ],
    composition: [
      'bold diagonal labels drive attention toward a steaming ramen portrait',
      '强烈斜向标签把视线引向热气拉面照片',
      'des étiquettes diagonales fortes guidant le regard vers un ramen fumant',
    ],
    tags: ['food tutorial', 'cooking science', 'ramen', 'education'],
  },
  {
    id: 'youtube-hindi-zero-based-budget-2026',
    name: 'Hindi Zero Based Budget Guide 2026',
    zhName: '2026 印地语零基预算指南',
    frName: 'Guide Hindi du Budget Base Zéro 2026',
    category: 'youtube-thumbnail',
    lang: 'hi',
    title: 'हर रुपया\nकाम पर',
    subtitle: 'कमाई को उद्देश्य दें, खर्च को साफ़ देखें और बचत को पहले रखें।',
    kicker: 'बजट 2026',
    details: ['शुरुआत से पूरा तरीका', 'सरल बजट', 'हिंदी गाइड'],
    fonts: ['Teko', 'Mukta'],
    weights: [700, 600],
    palette: ['#E9DFC4', '#243529', '#D75A3A', '#76926A', '#FFF8E7'],
    variant: 1,
    motif: 'seal',
    radius: 20,
    topic: ['zero based budgeting tutorial', '零基预算教程', 'tutoriel de budget base zéro'],
    region: ['India', '印度', 'Inde'],
    style: ['modern ledger editorial', '现代账簿编辑风', 'éditorial registre moderne'],
    mood: [
      'ledger green, paper and vermilion',
      '账簿绿、纸张色与朱红',
      'vert registre, papier et vermillon',
    ],
    composition: [
      'a ledger-like color rail frames an approachable finance portrait',
      '账簿式色栏框住亲切的财务讲解照片',
      'un rail coloré façon registre encadrant un portrait financier accessible',
    ],
    tags: ['finance', 'budgeting', 'tutorial', 'personal finance'],
  },
  {
    id: 'youtube-greek-cyclades-hiking-guide',
    name: 'Cyclades Hiking Guide',
    zhName: '基克拉泽斯群岛徒步指南',
    frName: 'Guide de Randonnée dans les Cyclades',
    category: 'youtube-thumbnail',
    lang: 'el',
    title: 'ΜΟΝΟΠΑΤΙΑ\nΤΟΥ ΑΙΓΑΙΟΥ',
    subtitle: 'Πέτρινα μονοπάτια, κρυφές παραλίες και διαδρομές για δυνατό άνεμο.',
    kicker: 'ΟΔΗΓΟΣ ΠΕΖΟΠΟΡΙΑΣ',
    details: ['ΝΑΞΟΣ ΚΑΙ ΑΜΟΡΓΟΣ', 'ΧΑΡΤΗΣ ΔΙΑΔΡΟΜΩΝ', 'ΝΕΟ ΒΙΝΤΕΟ'],
    fonts: ['Noto Serif', 'Manrope'],
    weights: [800, 600],
    palette: ['#D7E3DF', '#173B53', '#D66D43', '#5E8D95', '#F8F5E9'],
    variant: 3,
    motif: 'arrow-curved',
    radius: 8,
    topic: ['Cyclades hiking guide', '基克拉泽斯徒步指南', 'guide de randonnée dans les Cyclades'],
    region: ['Aegean Sea', '爱琴海', 'mer Égée'],
    style: ['Aegean cartographic editorial', '爱琴海地图编辑风', 'éditorial cartographique égéen'],
    mood: [
      'sea blue, limestone and rust',
      '海蓝、石灰岩白与锈橙',
      'bleu marin, calcaire et rouille',
    ],
    composition: [
      'a darkened island photograph carries a map-like frame and monumental Greek type',
      '压暗岛屿照片承载地图式框线与纪念碑感希腊字体',
      'une photographie insulaire assombrie portant un cadre cartographique et une typographie grecque monumentale',
    ],
    tags: ['travel', 'hiking', 'outdoors', 'guide'],
  },
  {
    id: 'youtube-portuguese-home-studio-acoustics',
    name: 'Portuguese Home Studio Acoustics',
    zhName: '葡萄牙语家庭录音室声学教程',
    frName: 'Acoustique de Home Studio en Portugais',
    category: 'youtube-thumbnail',
    lang: 'pt',
    title: 'SOM LIMPO\nSEM OBRA',
    subtitle: 'Posição, absorção e pequenos ajustes que deixam a gravação mais clara.',
    kicker: 'ACÚSTICA EM CASA',
    details: ['GUIA PRÁTICO', 'ANTES DE COMPRAR', 'OUÇA A DIFERENÇA'],
    fonts: ['MuseoModerno', 'Archivo'],
    weights: [800, 600],
    palette: ['#BCD4D0', '#152F36', '#F0A33A', '#D85842', '#F7F3E5'],
    variant: 0,
    motif: 'wave',
    radius: 22,
    topic: [
      'home studio acoustics tutorial',
      '家庭录音室声学教程',
      'tutoriel d’acoustique de home studio',
    ],
    region: ['Portugal', '葡萄牙', 'Portugal'],
    style: ['technical music collage', '技术音乐拼贴风', 'collage musical technique'],
    mood: [
      'acoustic teal, amber and charcoal',
      '声学青绿、琥珀与炭灰',
      'sarcelle acoustique, ambre et charbon',
    ],
    composition: [
      'a split technical layout pairs oversized advice with a studio portrait',
      '分栏技术布局把超大建议字与录音室照片并置',
      'une mise en page technique divisée associant conseil géant et portrait de studio',
    ],
    tags: ['music', 'audio', 'tutorial', 'home studio'],
  },
  {
    id: 'flyer-marrakech-independent-book-fair',
    name: 'Marrakech Independent Book Fair',
    zhName: '马拉喀什独立书展传单',
    frName: 'Salon du Livre Indépendant de Marrakech',
    category: 'flyer',
    lang: 'ar',
    title: 'معرض مراكش\nللكتاب المستقل',
    subtitle: 'كتب صغيرة، أصوات جديدة، ولقاءات مفتوحة مع الناشرين والقرّاء.',
    kicker: 'القراءة تجمعنا',
    details: ['24 - 26 أبريل', 'دار الثقافة', 'الدخول مجاني'],
    fonts: ['Amiri', 'Tajawal'],
    weights: [700, 500],
    palette: ['#C8D7D1', '#213A36', '#C8563E', '#2C6E78', '#F7F0DF'],
    variant: 6,
    motif: 'octagon',
    align: 'right',
    topic: ['independent book fair', '独立书展', 'salon du livre indépendant'],
    region: ['Marrakech', '马拉喀什', 'Marrakech'],
    style: ['zellige literary modernism', '泽利吉文学现代风', 'modernisme littéraire zellige'],
    mood: [
      'cedar green, terracotta and paper',
      '雪松绿、陶土红与纸色',
      'vert cèdre, terre cuite et papier',
    ],
    composition: [
      'a central literary notice enclosed by a measured zellige rhythm',
      '中央文学告示被克制的泽利吉节奏围合',
      'un avis littéraire central entouré d’un rythme zellige mesuré',
    ],
    tags: ['books', 'literature', 'culture festival', 'publishing'],
  },
  {
    id: 'flyer-lyon-zero-waste-cooking-workshop',
    name: 'Lyon Zero Waste Cooking Workshop',
    zhName: '里昂零浪费烹饪工坊传单',
    frName: 'Atelier Cuisine Zéro Déchet à Lyon',
    category: 'flyer',
    lang: 'fr',
    title: 'CUISINER\nLES RESTES',
    subtitle: 'Fanes, pain rassis et légumes fatigués deviennent un déjeuner plein de goût.',
    kicker: 'ATELIER ANTI-GASPI',
    details: ['DIM. 17 MAI', 'HALLES DU 7E', '12 PLACES'],
    fonts: ['Bricolage Grotesque', 'Source Sans 3'],
    weights: [800, 500],
    palette: ['#C8D7B8', '#263B2E', '#D96745', '#7E995A', '#FBF6E8'],
    variant: 5,
    motif: 'leaf',
    radius: 4,
    topic: ['zero waste cooking workshop', '零浪费烹饪工坊', 'atelier de cuisine zéro déchet'],
    region: ['Lyon', '里昂', 'Lyon'],
    style: ['vegetable relief print', '蔬菜凸版印刷风', 'gravure végétale en relief'],
    mood: [
      'garden green, citrus clay and paper',
      '菜园绿、柑橘陶红与纸色',
      'vert potager, argile agrume et papier',
    ],
    composition: [
      'an editorial recipe frame balances produce photography with bold workshop type',
      '编辑式食谱框架平衡食材照片与醒目工坊字体',
      'un cadre de recette éditorial équilibrant photographie de produits et typographie forte',
    ],
    tags: ['food', 'sustainability', 'workshop', 'zero waste'],
  },
  {
    id: 'flyer-zanzibar-dhow-race-kanga',
    name: 'Zanzibar Dhow Race Kanga',
    zhName: '桑给巴尔帆船赛传单',
    frName: 'Course de Boutres Kanga à Zanzibar',
    category: 'flyer',
    lang: 'sw',
    title: 'MBIO ZA\nJAHAZI',
    subtitle: 'Bahari, upepo na urithi wa mabaharia wa Zanzibar katika siku moja ya sherehe.',
    kicker: 'SIKU YA BAHARI',
    details: ['JUMAMOSI 8 AGOSTI', 'FORODHANI', 'KARIBU WOTE'],
    fonts: ['Saira', 'Archivo'],
    weights: [800, 500],
    palette: ['#E8D55E', '#163E55', '#D8513A', '#2A8A76', '#FFF6DC'],
    variant: 6,
    motif: 'diamond',
    topic: ['traditional dhow race', '传统独桅帆船赛', 'course traditionnelle de boutres'],
    region: ['Zanzibar', '桑给巴尔', 'Zanzibar'],
    style: ['kanga textile modernism', '康加布现代主义', 'modernisme textile kanga'],
    mood: [
      'ocean blue, turmeric and coral',
      '海洋蓝、姜黄与珊瑚红',
      'bleu océan, curcuma et corail',
    ],
    composition: [
      'a celebratory central panel held by repeating coastal textile motifs',
      '庆典中央面板由重复海岸织物纹样托住',
      'un panneau central festif soutenu par des motifs textiles côtiers répétés',
    ],
    tags: ['sports', 'culture', 'sailing', 'festival'],
  },
  {
    id: 'poster-hamburg-contemporary-dance-festival',
    name: 'Hamburg Contemporary Dance Festival',
    zhName: '汉堡当代舞蹈节海报',
    frName: 'Festival de Danse Contemporaine de Hambourg',
    category: 'poster',
    lang: 'de',
    title: 'KÖRPER\nIM RAUM',
    subtitle: 'Neue Choreografien zwischen Hafenhalle, Bühne und öffentlichem Raum.',
    kicker: 'TANZFEST HAMBURG',
    details: ['3 - 12 JULI', 'KAMPNAGEL', 'TICKETS AB MAI'],
    fonts: ['Barlow Condensed', 'IBM Plex Sans'],
    weights: [800, 500],
    palette: ['#CDD6D4', '#182C34', '#E14F3C', '#2E7090', '#F7F5ED'],
    variant: 2,
    motif: 'semicircle',
    radius: 2,
    topic: ['contemporary dance festival', '当代舞蹈节', 'festival de danse contemporaine'],
    region: ['Hamburg', '汉堡', 'Hambourg'],
    style: ['deconstructed Swiss typography', '解构瑞士字体风', 'typographie suisse déconstruite'],
    mood: [
      'harbor grey, signal red and steel blue',
      '港口灰、信号红与钢蓝',
      'gris portuaire, rouge signal et bleu acier',
    ],
    composition: [
      'slashed planes and staggered performance frames create controlled tension',
      '切割色面与错落演出画框形成受控张力',
      'des plans tranchés et des cadres de scène décalés créant une tension maîtrisée',
    ],
    tags: ['dance', 'arts festival', 'performance', 'culture'],
  },
  {
    id: 'poster-seoul-hangul-type-festival',
    name: 'Seoul Hangul Type Festival',
    zhName: '首尔韩文字体节海报',
    frName: 'Festival Typographique Hangeul de Séoul',
    category: 'poster',
    lang: 'ko',
    title: '한글의\n새로운 결',
    subtitle: '글자의 구조, 화면의 리듬, 오늘의 목소리를 함께 탐구합니다.',
    kicker: '서울 타이포그래피 주간',
    details: ['9월 4 - 13일', '문화비축기지', '전시와 워크숍'],
    fonts: ['Black Han Sans', 'Noto Sans KR'],
    weights: [400, 500],
    palette: ['#D7DED9', '#1D3330', '#D85344', '#356BA4', '#F6F2E6'],
    variant: 3,
    motif: 'rect',
    radius: 0,
    topic: ['Hangul typography festival', '韩文字体节', 'festival de typographie hangeul'],
    region: ['Seoul', '首尔', 'Séoul'],
    style: ['Hangul constructivism', '韩文构成主义', 'constructivisme hangeul'],
    mood: [
      'ink green, cobalt and vermilion',
      '墨绿、钴蓝与朱红',
      'vert encre, cobalt et vermillon',
    ],
    composition: [
      'architectural letter blocks interlock with one sharp editorial portrait',
      '建筑般字块与一张锐利编辑照片互锁',
      'des blocs de lettres architecturaux imbriqués avec un portrait éditorial net',
    ],
    tags: ['typography', 'design festival', 'Hangul', 'exhibition'],
  },
  {
    id: 'poster-oaxaca-alebrije-night-parade',
    name: 'Oaxaca Alebrije Night Parade',
    zhName: '瓦哈卡阿莱布里赫夜巡海报',
    frName: 'Parade Nocturne des Alebrijes à Oaxaca',
    category: 'poster',
    lang: 'es',
    title: 'NOCHE DE\nALEBRIJES',
    subtitle:
      'Criaturas talladas, bandas de viento y color en movimiento por las calles de Oaxaca.',
    kicker: 'DESFILE DE TALLERES',
    details: ['SÁBADO 24 OCT', 'CENTRO HISTÓRICO', 'ACCESO LIBRE'],
    fonts: ['MuseoModerno', 'Archivo'],
    weights: [800, 600],
    palette: ['#F2D34F', '#183C56', '#D94B48', '#2C8B70', '#FFF4E3'],
    variant: 7,
    motif: 'star-8',
    radius: 20,
    topic: ['alebrije night parade', '阿莱布里赫夜巡', 'parade nocturne d’alebrijes'],
    region: ['Oaxaca', '瓦哈卡', 'Oaxaca'],
    style: ['Mexican folk modernism', '墨西哥民艺现代主义', 'modernisme populaire mexicain'],
    mood: [
      'marigold, indigo and cactus green',
      '万寿菊黄、靛蓝与仙人掌绿',
      'souci, indigo et vert cactus',
    ],
    composition: [
      'oversized festive type shares the street with a vivid creature portrait',
      '超大节庆字体与鲜活灵兽照片共处街头',
      'une typographie festive géante partageant la rue avec un portrait de créature vif',
    ],
    tags: ['folk art', 'parade', 'festival', 'Mexican culture'],
  },
  {
    id: 'infographic-chinese-elder-home-fall-prevention',
    name: 'Chinese Home Fall Prevention Guide',
    zhName: '长者居家防跌指南',
    frName: 'Guide Chinois de Prévention des Chutes à Domicile',
    category: 'infographic',
    lang: 'zh-CN',
    title: '居家防跌\n五处先看',
    subtitle: '从光线、地面到常用物品的位置，把每天的行动路线整理得更安心。',
    kicker: '长者居家安全清单',
    details: ['和家人一起逐项查看，每次只改变一处也很好。', '社区健康', '居家安全'],
    fonts: ['Noto Sans SC', 'Noto Sans SC'],
    weights: [800, 500],
    palette: ['#D9E7E2', '#24423C', '#D96B4B', '#7AA99A', '#F8FAF6'],
    variant: 0,
    motif: 'shield',
    topic: ['home fall prevention', '居家防跌', 'prévention des chutes à domicile'],
    region: ['Chinese community health', '华语社区健康', 'santé communautaire chinoise'],
    style: ['calm pictographic guide', '平静图解指南风', 'guide pictographique apaisé'],
    mood: [
      'mint, charcoal and soft coral',
      '薄荷绿、炭灰与柔珊瑚',
      'menthe, charbon et corail doux',
    ],
    composition: [
      'a generous vertical safety path with alternating pictogram nodes',
      '宽松竖向安全路径配合交替图形节点',
      'un parcours vertical généreux avec des nœuds pictographiques alternés',
    ],
    tags: ['health', 'safety', 'elder care', 'how-to'],
    steps: [
      ['先看光线', '玄关、走廊和床边要看得清，夜间路线也应有柔和照明。'],
      ['清出通道', '电线、矮凳和松动地垫离开常走的路线，让转身更从容。'],
      ['稳住地面', '留意湿滑处和高低差，浴室与厨房及时擦干。'],
      ['常用物放近', '常拿的物品放在腰到肩之间，减少踮脚或弯腰寻找。'],
      ['试走一遍', '穿平时的鞋慢慢走一圈，请家人从旁观察需要调整的地方。'],
    ],
  },
  {
    id: 'infographic-community-food-bank-impact-pathway',
    name: 'Community Food Bank Impact Pathway',
    zhName: '社区食物银行影响路径图',
    frName: 'Parcours d’Impact d’une Banque Alimentaire',
    category: 'infographic',
    lang: 'en',
    title: 'FROM SURPLUS\nTO SUPPER',
    subtitle: 'A transparent community pathway for moving good food where neighbors need it.',
    kicker: 'COMMON TABLE FOOD NETWORK',
    details: [
      'A practical impact story designed for real partners, volunteers and neighbors.',
      'community',
      'food access',
    ],
    fonts: ['Bricolage Grotesque', 'Instrument Sans'],
    weights: [800, 500],
    palette: ['#D8E6D8', '#223B31', '#D86746', '#7A9C63', '#FBF7EA'],
    variant: 1,
    motif: 'leaf',
    topic: [
      'food bank impact pathway',
      '食物银行影响路径',
      'parcours d’impact d’une banque alimentaire',
    ],
    region: ['community nonprofit', '社区公益机构', 'association communautaire'],
    style: ['editorial systems map', '编辑式系统地图', 'carte de système éditoriale'],
    mood: [
      'garden green, clay and paper',
      '菜园绿、陶土红与纸色',
      'vert potager, argile et papier',
    ],
    composition: [
      'a readable handoff path connecting food, people and feedback',
      '清晰交接路径连接食物、人和反馈',
      'un parcours de relais lisible reliant nourriture, personnes et retours',
    ],
    tags: ['nonprofit', 'food access', 'impact report', 'community'],
    steps: [
      [
        'LISTEN FIRST',
        'Partner kitchens and neighborhood groups identify what is useful, welcome and timely.',
      ],
      ['SOURCE WELL', 'Farms, shops and kitchens offer suitable surplus before it becomes waste.'],
      ['SORT WITH CARE', 'Volunteers check, label and prepare food for safe, dignified sharing.'],
      ['SHARE NEARBY', 'Local hosts make pickup simple and familiar for every household.'],
      [
        'LEARN TOGETHER',
        'Neighbors and partners shape the next collection through clear feedback.',
      ],
    ],
  },
  {
    id: 'infographic-ramadan-hydration-rhythm',
    name: 'Ramadan Hydration Rhythm',
    zhName: '斋月补水节奏信息图',
    frName: 'Rythme d’Hydratation pendant le Ramadan',
    category: 'infographic',
    lang: 'ar',
    title: 'إيقاع الماء\nفي رمضان',
    subtitle: 'وزّع الشرب بهدوء بين الإفطار والسحور، واستمع إلى احتياجات جسمك.',
    kicker: 'دليل يومي لطيف',
    details: ['إرشادات عامة للعافية. اختر ما يناسبك واستشر مختصًا عند الحاجة.', 'رمضان', 'العافية'],
    fonts: ['Noto Kufi Arabic', 'Cairo'],
    weights: [700, 500],
    palette: ['#D7E5E0', '#173F3B', '#D49A45', '#5D8292', '#F8F4E7'],
    variant: 2,
    motif: 'crescent',
    align: 'right',
    topic: ['Ramadan hydration rhythm', '斋月补水节奏', 'rythme d’hydratation pendant le Ramadan'],
    region: ['Arabic-speaking communities', '阿拉伯语社群', 'communautés arabophones'],
    style: ['lunar wellness timeline', '月相健康时间线', 'chronologie bien-être lunaire'],
    mood: [
      'deep teal, moon gold and mist blue',
      '深青绿、月金与雾蓝',
      'sarcelle profond, or lunaire et bleu brume',
    ],
    composition: [
      'a moonlit vertical rhythm with five calm hydration moments',
      '月光感竖向节奏串联五个平静补水时刻',
      'un rythme vertical au clair de lune reliant cinq moments calmes d’hydratation',
    ],
    tags: ['health', 'Ramadan', 'wellness', 'daily guide'],
    steps: [
      ['عند الإفطار', 'ابدأ بهدوء وخذ وقتك بدل شرب كمية كبيرة دفعة واحدة.'],
      ['بعد الصلاة', 'احتفظ بالماء قريبًا واشرب على فترات قصيرة ومريحة.'],
      ['خلال المساء', 'وازن الماء مع طعام متنوع، وراقب شعورك بالعطش.'],
      ['قبل النوم', 'اشرب باعتدال حتى يبقى نومك مريحًا.'],
      ['وقت السحور', 'اختم بروتين هادئ يناسب يومك واحتياجاتك الشخصية.'],
    ],
  },
  {
    id: 'resume-kyoto-ceramic-artist-wabi-sabi',
    name: 'Kyoto Ceramic Artist Resume',
    zhName: '京都陶艺家简历',
    frName: 'CV d’Artiste Céramiste à Kyoto',
    category: 'resume',
    lang: 'ja',
    title: '宮本 奏',
    subtitle: '陶芸家・素材研究',
    kicker: 'PORTFOLIO 2026',
    details: ['京都', '陶芸', '展覧会'],
    fonts: ['Shippori Mincho', 'Noto Sans JP'],
    weights: [700, 500],
    palette: ['#D9D7CD', '#2F3935', '#A65D47', '#78857D', '#F7F4EC'],
    variant: 0,
    motif: 'circle',
    topic: ['ceramic artist resume', '陶艺家简历', 'CV d’artiste céramiste'],
    region: ['Kyoto', '京都', 'Kyoto'],
    style: ['wabi-sabi editorial', '侘寂编辑风', 'éditorial wabi-sabi'],
    mood: [
      'kiln grey, iron red and rice paper',
      '窑灰、铁红与和纸色',
      'gris four, rouge fer et papier de riz',
    ],
    composition: [
      'a quiet two-column practice record with a circular studio portrait',
      '安静双栏履历配合圆形工作室肖像',
      'un parcours calme en deux colonnes avec portrait d’atelier circulaire',
    ],
    tags: ['creative resume', 'ceramics', 'artist', 'portfolio'],
    resume: {
      name: '宮本 奏',
      role: '陶芸家・素材研究',
      profileLabel: '制作について',
      profile:
        '土の採取から焼成まで地域の素材と向き合い、日々の器と小さな空間作品を制作しています。',
      experienceLabel: '主な活動',
      experience: [
        ['個展「雨の器」', '2025  京都・白川ギャラリー', '灰釉と鉄絵による新作シリーズを発表。'],
        ['共同窯プロジェクト', '2023 - 2025  亀岡', '地域の土と薪を使う共同焼成を企画。'],
        ['工房研修', '2021 - 2023  信楽', '成形、釉薬調合、登り窯の管理を担当。'],
      ],
      contactLabel: '連絡先',
      contact: '京都市左京区\nkana@miyamoto-studio.jp\nmiyamoto-studio.jp',
      skillsLabel: '技法',
      skills: ['ろくろ成形', '灰釉調合', '薪窯焼成', '展示構成'],
    },
  },
  {
    id: 'resume-rio-sports-physiotherapist',
    name: 'Rio Sports Physiotherapist Resume',
    zhName: '里约运动物理治疗师简历',
    frName: 'CV de Kinésithérapeute du Sport à Rio',
    category: 'resume',
    lang: 'pt',
    title: 'LÍVIA MORAES',
    subtitle: 'FISIOTERAPEUTA DO ESPORTE',
    kicker: 'MOVIMENTO COM CONTEXTO',
    details: ['RIO DE JANEIRO', 'REABILITAÇÃO', 'ESPORTE'],
    fonts: ['Saira', 'Archivo'],
    weights: [800, 500],
    palette: ['#C7DEE2', '#173B4A', '#E06442', '#4B927B', '#F8F7EF'],
    variant: 1,
    motif: 'wave',
    topic: [
      'sports physiotherapist resume',
      '运动物理治疗师简历',
      'CV de kinésithérapeute du sport',
    ],
    region: ['Rio de Janeiro', '里约热内卢', 'Rio de Janeiro'],
    style: ['dynamic clinical grid', '动感临床网格', 'grille clinique dynamique'],
    mood: [
      'Atlantic blue, field green and orange',
      '大西洋蓝、运动场绿与橙色',
      'bleu Atlantique, vert terrain et orange',
    ],
    composition: [
      'a confident clinical rail and crisp movement-oriented experience column',
      '自信临床侧栏与清晰运动履历栏',
      'un rail clinique assuré et une colonne d’expérience orientée mouvement',
    ],
    tags: ['professional resume', 'healthcare', 'sports medicine', 'physiotherapy'],
    resume: {
      name: 'LÍVIA MORAES',
      role: 'FISIOTERAPEUTA DO ESPORTE',
      profileLabel: 'PERFIL',
      profile:
        'Reabilitação guiada por escuta, contexto e retorno gradual ao movimento que importa para cada pessoa.',
      experienceLabel: 'EXPERIÊNCIA',
      experience: [
        [
          'Clínica Movimento Sul',
          '2023 - 2026  Rio de Janeiro',
          'Avaliação funcional e planos de retorno ao esporte.',
        ],
        [
          'Projeto Corrida de Bairro',
          '2022 - 2025  Niterói',
          'Educação preventiva e apoio em treinos comunitários.',
        ],
        [
          'Residência em Ortopedia',
          '2020 - 2022  Hospital Escola',
          'Atendimento integrado com equipes médicas e esportivas.',
        ],
      ],
      contactLabel: 'CONTATO',
      contact: 'Rio de Janeiro, RJ\nlivia@movimentosul.com.br\nmovimentosul.com.br',
      skillsLabel: 'ATUAÇÃO',
      skills: ['Reabilitação', 'Corrida', 'Força', 'Educação em dor'],
    },
  },
  {
    id: 'resume-berlin-climate-policy-analyst',
    name: 'Berlin Climate Policy Analyst Resume',
    zhName: '柏林气候政策分析师简历',
    frName: 'CV d’Analyste des Politiques Climatiques à Berlin',
    category: 'resume',
    lang: 'de',
    title: 'MARA VOGEL',
    subtitle: 'ANALYSE FÜR KLIMAPOLITIK',
    kicker: 'POLITIK KLAR MACHEN',
    details: ['BERLIN', 'KLIMA', 'ÖFFENTLICHER SEKTOR'],
    fonts: ['Space Grotesk', 'IBM Plex Sans'],
    weights: [700, 500],
    palette: ['#D7E2DE', '#203936', '#C95A42', '#678E84', '#F7F7F1'],
    variant: 2,
    motif: 'hexagon',
    topic: [
      'climate policy analyst resume',
      '气候政策分析师简历',
      'CV d’analyste des politiques climatiques',
    ],
    region: ['Berlin', '柏林', 'Berlin'],
    style: ['sober policy modernism', '克制政策现代风', 'modernisme sobre de politique publique'],
    mood: [
      'civic green, graphite and rust',
      '市政绿、石墨灰与锈红',
      'vert civique, graphite et rouille',
    ],
    composition: [
      'a disciplined policy rail with concise evidence and project entries',
      '严谨政策侧栏配合简明证据与项目条目',
      'un rail politique discipliné avec preuves et projets concis',
    ],
    tags: ['professional resume', 'sustainability', 'public policy', 'climate'],
    resume: {
      name: 'MARA VOGEL',
      role: 'ANALYSE FÜR KLIMAPOLITIK',
      profileLabel: 'PROFIL',
      profile:
        'Ich übersetze komplexe Klimadaten in belastbare Optionen für Verwaltung, Politik und Zivilgesellschaft.',
      experienceLabel: 'ERFAHRUNG',
      experience: [
        [
          'Referentin für Wärmewende',
          '2023 - 2026  Stadtlabor Berlin',
          'Analysen und Beteiligungsformate für kommunale Wärmeplanung.',
        ],
        [
          'Policy Analyst',
          '2021 - 2023  Forum Zukunft Stadt',
          'Vergleich von Förderinstrumenten und sozialer Wirkung.',
        ],
        [
          'Wissenschaftliche Mitarbeit',
          '2019 - 2021  Institut für Umweltfragen',
          'Datenauswertung und verständliche Kurzberichte.',
        ],
      ],
      contactLabel: 'KONTAKT',
      contact: 'Berlin\nmara@vogel-policy.de\nvogel-policy.de',
      skillsLabel: 'KOMPETENZEN',
      skills: ['Policy Design', 'Datenanalyse', 'Moderation', 'Kurzberichte'],
    },
  },
  {
    id: 'logo-thai-herbal-tea-baan-bai',
    name: 'Baan Bai Thai Herbal Tea Logo',
    zhName: '班拜泰式草本茶标志',
    frName: 'Logo de Tisane Thaï Baan Bai',
    category: 'logo',
    lang: 'th',
    title: 'บ้านใบ',
    subtitle: 'ชาสมุนไพรจากสวนเล็ก',
    kicker: 'HERBAL TEA',
    details: ['สมุนไพรไทย', 'สวนชุมชน', 'ชงอย่างช้า'],
    fonts: ['Pridi', 'Prompt'],
    weights: [700, 500],
    palette: ['#C9D9B8', '#254233', '#D97843', '#769463', '#FAF6E8'],
    variant: 0,
    motif: 'leaf',
    topic: ['Thai herbal tea brand', '泰式草本茶品牌', 'marque de tisane thaïe'],
    region: ['Thailand', '泰国', 'Thaïlande'],
    style: ['botanical seal modernism', '植物印章现代风', 'modernisme de sceau botanique'],
    mood: [
      'leaf green, tangerine and paper',
      '叶绿、橘色与纸色',
      'vert feuille, mandarine et papier',
    ],
    composition: [
      'a nested leaf and droplet mark above a calm Thai wordmark',
      '叶片与水滴嵌套标志置于平静泰文字标上方',
      'un symbole imbriqué de feuille et goutte au-dessus d’un mot-symbole thaï apaisé',
    ],
    tags: ['tea', 'wellness brand', 'botanical', 'identity'],
    logo: { base: 'leaf', cutA: 'droplet', cutB: 'circle', rotation: -12 },
  },
  {
    id: 'logo-greek-sailing-studio-nisi',
    name: 'Nisi Greek Sailing Studio Logo',
    zhName: 'Nisi 希腊航海工作室标志',
    frName: 'Logo du Studio Nautique Grec Nisi',
    category: 'logo',
    lang: 'el',
    title: 'ΝΗΣΙ',
    subtitle: 'ΙΣΤΙΟΠΛΟΪΑ ΚΑΙ ΘΑΛΑΣΣΑ',
    kicker: 'SAILING STUDIO',
    details: ['ΑΙΓΑΙΟ', 'ΙΣΤΙΟΠΛΟΪΑ', 'ΜΑΘΗΜΑΤΑ'],
    fonts: ['Manrope', 'Manrope'],
    weights: [800, 500],
    palette: ['#CFE0DE', '#173C52', '#D56943', '#5D8B92', '#F8F5E9'],
    variant: 1,
    motif: 'wave',
    topic: ['Greek sailing studio', '希腊航海工作室', 'studio nautique grec'],
    region: ['Aegean Sea', '爱琴海', 'mer Égée'],
    style: ['monoline maritime geometry', '单线海洋几何风', 'géométrie maritime monoline'],
    mood: [
      'Aegean blue, limestone and coral',
      '爱琴海蓝、石灰岩白与珊瑚色',
      'bleu Égée, calcaire et corail',
    ],
    composition: [
      'a reduced circle, wave and sail form paired with a geometric Greek wordmark',
      '极简圆、浪与帆形配合几何希腊文字标',
      'une forme réduite de cercle, vague et voile associée à un mot-symbole grec géométrique',
    ],
    tags: ['sailing', 'travel brand', 'maritime', 'identity'],
    logo: { base: 'circle', cutA: 'wave', cutB: 'triangle', rotation: 0 },
  },
  {
    id: 'logo-french-childrens-bookshop-luciole',
    name: 'Luciole Children Bookshop Logo',
    zhName: '萤火虫儿童书店标志',
    frName: 'Logo de la Librairie Jeunesse Luciole',
    category: 'logo',
    lang: 'fr',
    title: 'LUCIOLE',
    subtitle: 'LIBRAIRIE POUR JEUNES CURIEUX',
    kicker: 'BOOKSHOP',
    details: ['ENFANCE', 'LIVRES', 'ATELIERS'],
    fonts: ['Funnel Display', 'Instrument Sans'],
    weights: [800, 600],
    palette: ['#D3E4DD', '#233A35', '#E06A48', '#E4B94A', '#FFF8E9'],
    variant: 2,
    motif: 'sparkle',
    topic: ['children bookshop brand', '儿童书店品牌', 'marque de librairie jeunesse'],
    region: ['France', '法国', 'France'],
    style: ['playful geometric identity', '活泼几何识别风', 'identité géométrique ludique'],
    mood: [
      'mint, tangerine and firefly yellow',
      '薄荷绿、橘色与萤火黄',
      'menthe, mandarine et jaune luciole',
    ],
    composition: [
      'a friendly moon-and-spark character sits above a sturdy rounded wordmark',
      '友好月亮与星光角色置于稳健圆润文字标上方',
      'un personnage lune et étincelle au-dessus d’un mot-symbole rond et solide',
    ],
    tags: ['books', 'children', 'retail brand', 'playful logo'],
    logo: { base: 'rounded-rect', cutA: 'crescent', cutB: 'sparkle', rotation: 8 },
  },
  {
    id: 'business-card-doha-mizan-architecture-studio',
    name: 'Doha Mizan Architecture Studio Card',
    zhName: '多哈米赞建筑工作室名片',
    frName: 'Carte du Studio d’Architecture Mizan à Doha',
    category: 'business-card',
    lang: 'ar',
    title: 'ميزان',
    subtitle: 'عمارة للضوء والظل',
    kicker: 'استوديو عمارة',
    details: ['الدوحة', 'عمارة', 'تصميم داخلي'],
    fonts: ['Noto Kufi Arabic', 'Cairo'],
    weights: [700, 500],
    palette: ['#C9D5D1', '#1E3835', '#C96648', '#668C84', '#F7F5EC'],
    variant: 0,
    motif: 'diamond',
    align: 'right',
    topic: ['architecture studio identity', '建筑工作室识别', 'identité de studio d’architecture'],
    region: ['Doha', '多哈', 'Doha'],
    style: [
      'Gulf architectural modernism',
      '海湾建筑现代主义',
      'modernisme architectural du Golfe',
    ],
    mood: [
      'stone grey, deep green and copper',
      '石灰、深绿与铜色',
      'gris pierre, vert profond et cuivre',
    ],
    composition: [
      'a sharply balanced bilingual card with measured geometric cuts',
      '以克制几何切面构成锐利平衡的双面名片',
      'une carte recto verso nettement équilibrée avec des découpes géométriques mesurées',
    ],
    tags: ['architecture', 'studio', 'professional identity', 'bilingual'],
    card: {
      base: 'hexagon',
      cut: 'diamond',
      studio: 'ميزان',
      tagline: 'عمارة للضوء والظل',
      name: 'ليان الخطيب',
      role: 'مهندسة معمارية ومديرة إبداعية',
      contact: '+974 4400 2186\nlayan@mizan-studio.qa\nمشيرب، الدوحة',
      site: 'mizan-studio.qa',
    },
  },
  {
    id: 'business-card-hoi-an-moc-hoa-florist',
    name: 'Hoi An Mộc Hoa Florist Card',
    zhName: '会安木花花艺名片',
    frName: 'Carte de Fleuriste Mộc Hoa à Hội An',
    category: 'business-card',
    lang: 'vi',
    title: 'MỘC HOA',
    subtitle: 'hoa theo mùa, cắm bằng tay',
    kicker: 'FLORAL STUDIO',
    details: ['HỘI AN', 'HOA CƯỚI', 'THIẾT KẾ MÙA'],
    fonts: ['Be Vietnam Pro', 'Be Vietnam Pro'],
    weights: [800, 500],
    palette: ['#CCD9CE', '#263B33', '#C95045', '#A7834E', '#F8F4E8'],
    variant: 1,
    motif: 'flower-5',
    topic: ['seasonal florist identity', '时令花艺识别', 'identité de fleuriste saisonnier'],
    region: ['Hoi An', '会安', 'Hội An'],
    style: ['Vietnamese lacquer botanical', '越南漆艺植物风', 'botanique laquée vietnamienne'],
    mood: [
      'lacquer red, leaf green and muted bronze',
      '漆红、叶绿与哑铜',
      'rouge laqué, vert feuille et bronze mat',
    ],
    composition: [
      'a compact floral mark and lacquer-like color cut create a memorable two-sided card',
      '紧凑花形标志与漆面色块切割构成易记双面名片',
      'un symbole floral compact et une découpe laquée créant une carte recto verso mémorable',
    ],
    tags: ['florist', 'wedding', 'small business', 'botanical identity'],
    card: {
      base: 'flower-5',
      cut: 'leaf',
      studio: 'MỘC HOA',
      tagline: 'hoa theo mùa\ncắm bằng tay',
      name: 'NGUYỄN AN NHIÊN',
      role: 'NHÀ THIẾT KẾ HOA',
      contact: '+84 235 388 2416\nannhien@mochoa.studio\nHội An, Quảng Nam',
      site: 'mochoa.studio',
    },
  },
  {
    id: 'invitation-kolkata-pohela-boishakh-feast',
    name: 'Kolkata Pohela Boishakh Neighborhood Feast',
    zhName: '加尔各答孟历新年邻里宴邀请函',
    frName: 'Invitation au Banquet de Pohela Boishakh à Calcutta',
    category: 'invitation',
    lang: 'bn',
    title: 'পহেলা বৈশাখের\nপাড়া ভোজ',
    subtitle: 'নতুন বছরের সকালে গান, আলপনা আর সবার সঙ্গে ভাগ করা বাঙালি রান্না।',
    kicker: 'এসো হে বৈশাখ',
    details: ['নববর্ষ', 'পাড়া উৎসব', 'সবার নিমন্ত্রণ'],
    fonts: ['Noto Sans Bengali', 'Noto Sans Bengali'],
    weights: [800, 500],
    palette: ['#E7D9C8', '#4A292B', '#C7473D', '#2B7B70', '#FFF8E9'],
    variant: 0,
    motif: 'flower-8',
    topic: [
      'Pohela Boishakh community feast',
      '孟历新年邻里宴',
      'banquet communautaire de Pohela Boishakh',
    ],
    region: ['Kolkata', '加尔各答', 'Calcutta'],
    style: ['alpana folk geometry', '阿尔帕纳民俗几何风', 'géométrie populaire alpana'],
    mood: [
      'rice white, vermilion and peacock green',
      '米白、朱红与孔雀绿',
      'blanc riz, vermillon et vert paon',
    ],
    composition: [
      'a ceremonial central invitation framed by a measured ring of alpana flowers',
      '仪式感中央邀请由克制的阿尔帕纳花环围合',
      'une invitation cérémonielle centrale encadrée d’un anneau mesuré de fleurs alpana',
    ],
    tags: ['festival', 'community dinner', 'Bengali new year', 'cultural invitation'],
    invitation: {
      date: '১৪ এপ্রিল ২০২৬',
      place: 'বালিগঞ্জ কমিউনিটি উঠান\nসকাল ১০টা থেকে',
      rsvp: 'পরিবারসহ আসুন',
    },
  },
  {
    id: 'invitation-lake-como-modern-botanical-wedding',
    name: 'Lake Como Modern Botanical Wedding',
    zhName: '科莫湖现代植物婚礼邀请函',
    frName: 'Invitation de Mariage Botanique Moderne au Lac de Côme',
    category: 'invitation',
    lang: 'it',
    title: 'ELENA\n& MATTEO',
    subtitle:
      'Con gioia vi invitiamo a una giornata lenta tra il lago, il giardino e una lunga cena.',
    kicker: 'CI SPOSIAMO',
    details: ['LAGO DI COMO', 'GIARDINO', 'CENA'],
    fonts: ['Bodoni Moda', 'Instrument Sans'],
    weights: [700, 500],
    palette: ['#CFD9D7', '#233833', '#C45D51', '#6D8A7D', '#F7F7F2'],
    variant: 1,
    motif: 'leaf',
    topic: ['lakeside wedding invitation', '湖畔婚礼邀请', 'invitation de mariage au bord du lac'],
    region: ['Lake Como', '科莫湖', 'lac de Côme'],
    style: ['cold botanical luxury', '冷调植物奢雅风', 'luxe botanique froid'],
    mood: [
      'silver sage, deep green and coral',
      '银灰鼠尾草、深绿与珊瑚',
      'sauge argentée, vert profond et corail',
    ],
    composition: [
      'precise botanical framing leaves a calm ceremonial center for the couple’s names',
      '精确植物框景为新人姓名留出安静仪式中心',
      'un encadrement botanique précis laissant un centre cérémoniel calme aux prénoms',
    ],
    tags: ['wedding', 'lakeside', 'botanical', 'elegant invitation'],
    invitation: {
      date: '12 SETTEMBRE 2026',
      place: 'VILLA OLIVA, VARENNA\nCERIMONIA ORE 16:30',
      rsvp: 'CONFERMA ENTRO IL 20 GIUGNO',
    },
  },
  {
    id: 'menu-tokyo-showa-kissaten-morning',
    name: 'Tokyo Showa Kissaten Morning Menu',
    zhName: '东京昭和喫茶店晨间菜单',
    frName: 'Menu Matinal de Kissaten Shōwa à Tokyo',
    category: 'menu',
    lang: 'ja',
    title: '喫茶 青葉\n朝の献立',
    subtitle: 'ゆっくり焼くトーストと、深煎り珈琲の朝。',
    kicker: 'MORNING  7:30 - 11:00',
    details: ['表示価格は店内用です。季節の果物は仕入れにより変わります。', '喫茶店', '朝食'],
    fonts: ['Shippori Mincho', 'Noto Sans JP'],
    weights: [700, 500],
    palette: ['#D4D9CE', '#2E3933', '#B95843', '#6E8879', '#F8F1DF'],
    variant: 0,
    motif: 'sun',
    topic: ['kissaten breakfast menu', '喫茶店早餐菜单', 'menu de petit déjeuner kissaten'],
    region: ['Tokyo', '东京', 'Tokyo'],
    style: ['Showa modern editorial', '昭和现代编辑风', 'éditorial moderne Shōwa'],
    mood: [
      'tobacco green, brick and milk glass',
      '烟草绿、砖红与乳白玻璃色',
      'vert tabac, brique et verre laiteux',
    ],
    composition: [
      'a dark masthead leads into a restrained two-column breakfast list',
      '深色刊头引出克制双栏早餐清单',
      'un bandeau sombre ouvrant sur une liste de petit déjeuner sobre en deux colonnes',
    ],
    tags: ['food', 'cafe', 'breakfast', 'Japanese menu'],
    menu: {
      sections: [
        [
          '朝のセット',
          [
            ['厚切りトースト', '発酵バターと季節のジャム', '680'],
            ['たまごサンド', '辛子マヨネーズときゅうり', '760'],
            ['小倉トースト', '粒あんと塩バター', '720'],
            ['果物ヨーグルト', '蜂蜜と香ばしい麦', '620'],
          ],
        ],
        [
          '飲みもの',
          [
            ['深煎り珈琲', 'ネルドリップでゆっくり抽出', '520'],
            ['ミルク珈琲', '温めた牛乳をたっぷり', '580'],
            ['紅茶', 'ポットで二杯分', '560'],
            ['自家製レモン水', 'きび糖とレモンの皮', '500'],
          ],
        ],
      ],
    },
  },
  {
    id: 'menu-lima-mar-adentro-cevicheria',
    name: 'Lima Mar Adentro Cevichería Menu',
    zhName: '利马深入海洋酸橘汁腌鱼菜单',
    frName: 'Menu de la Cevichería Mar Adentro à Lima',
    category: 'menu',
    lang: 'es',
    title: 'MAR ADENTRO',
    subtitle: 'Pesca del día, ajíes peruanos y una cocina que mira al Pacífico.',
    kicker: 'CEVICHERÍA DE BARRIO',
    details: [
      'Pregunta por la pesca del día y avisa al equipo sobre cualquier alergia.',
      'ceviche',
      'Lima',
    ],
    fonts: ['Unna', 'Archivo'],
    weights: [700, 500],
    palette: ['#C9DEE0', '#173D50', '#D95B43', '#6A9C8F', '#FFF7E8'],
    variant: 1,
    motif: 'wave',
    topic: ['Peruvian cevichería menu', '秘鲁酸橘汁腌鱼菜单', 'menu de cevichería péruvienne'],
    region: ['Lima', '利马', 'Lima'],
    style: ['Pacific coastal modernism', '太平洋海岸现代主义', 'modernisme côtier du Pacifique'],
    mood: [
      'Pacific blue, ají red and seafoam',
      '太平洋蓝、辣椒红与海沫绿',
      'bleu Pacifique, rouge ají et écume',
    ],
    composition: [
      'a crisp ocean masthead anchors two airy columns of bright coastal dishes',
      '清爽海洋刊头稳住两栏通透海岸菜品',
      'un bandeau océan net ancrant deux colonnes aérées de plats côtiers',
    ],
    tags: ['food', 'restaurant', 'ceviche', 'Peruvian cuisine'],
    menu: {
      sections: [
        [
          'CEVICHES',
          [
            ['Clásico del día', 'Pescado, leche de tigre, camote y choclo', '48'],
            ['Nikkei', 'Atún, ponzu de ají limo y palta', '56'],
            ['De conchas', 'Conchas, rocoto y maíz crocante', '58'],
            ['Vegetal', 'Hongos, palmito, limón y cancha', '42'],
          ],
        ],
        [
          'PARA COMPARTIR',
          [
            ['Causa marina', 'Papa amarilla, cangrejo y aceituna', '38'],
            ['Tiradito verde', 'Pesca, culantro y ají amarillo', '46'],
            ['Yucas doradas', 'Crema de huacatay y sal de Maras', '24'],
            ['Suspiro de lúcuma', 'Manjar, merengue y cacao', '26'],
          ],
        ],
      ],
    },
  },
  {
    id: 'brochure-wadi-musa-desert-eco-lodge',
    name: 'Wadi Musa Desert Eco Lodge Brochure',
    zhName: '瓦迪穆萨沙漠生态旅舍宣传册',
    frName: 'Brochure d’Écolodge du Désert à Wadi Musa',
    category: 'brochure',
    lang: 'ar',
    title: 'دار الصخر',
    subtitle: 'إقامة هادئة بين الجبل والسماء، بخطوات أخف على المكان.',
    kicker: 'نزل بيئي في وادي موسى',
    details: ['الأردن', 'سياحة هادئة', 'ضيافة محلية'],
    fonts: ['Amiri', 'Cairo'],
    weights: [700, 500],
    palette: ['#CBD9D3', '#203B37', '#C46645', '#728F84', '#F5F0E4'],
    variant: 0,
    motif: 'diamond',
    radius: 20,
    align: 'right',
    topic: ['desert eco lodge', '沙漠生态旅舍', 'écolodge du désert'],
    region: ['Wadi Musa, Jordan', '约旦瓦迪穆萨', 'Wadi Musa en Jordanie'],
    style: ['Nabataean stone modernism', '纳巴泰石刻现代风', 'modernisme de pierre nabatéen'],
    mood: [
      'sage stone, canyon rust and charcoal',
      '鼠尾草石色、峡谷锈红与炭灰',
      'pierre sauge, rouille canyon et charbon',
    ],
    composition: [
      'a disciplined trifold alternates canyon photography with calm Arabic storytelling',
      '严谨三折页交替峡谷照片与平静阿拉伯语叙事',
      'un triptyque discipliné alternant photographie de canyon et récit arabe apaisé',
    ],
    tags: ['travel', 'hospitality', 'eco lodge', 'Jordan'],
    brochure: {
      outside: [
        {
          title: 'وصول هادئ',
          body: 'نرتب انتقالك من وادي موسى ونشاركك ما تحتاجه قبل الوصول.',
          foot: 'الحجز والمعلومات',
          image: false,
        },
        {
          title: 'دار الصخر',
          body: 'بيوت صغيرة من حجر محلي، نوافذ للسماء، وطعام من مطابخ الجوار.',
          foot: 'وادي موسى  الأردن',
          image: true,
        },
        {
          title: 'قريب من المكان',
          body: 'نمشي مع أدلاء محليين ونتبع مسارات تناسب الموسم والطقس.',
          foot: 'daralsakhr.jo',
          image: true,
        },
      ],
      inside: [
        {
          title: 'النوم تحت سماء واسعة',
          body: 'غرف بسيطة ومريحة، تهوية طبيعية، وإضاءة ليلية منخفضة تحترم الصحراء.',
          foot: 'هدوء وراحة',
          image: true,
        },
        {
          title: 'طعام من الوادي',
          body: 'إفطار موسمي وعشاء منزلي بالتعاون مع مزارعين وطهاة من المنطقة.',
          foot: 'مكونات قريبة',
          image: true,
        },
        {
          title: 'اترك أثرًا أخف',
          body: 'أعد تعبئة الماء، احمل ما تجلبه، واختر إقامة أطول بدل التنقل السريع.',
          foot: 'سفر مسؤول',
          image: false,
        },
      ],
    },
  },
  {
    id: 'website-hanoi-an-tam-telehealth-clinic',
    name: 'Hanoi An Tâm Telehealth Clinic Website',
    zhName: '河内安心远程医疗诊所网页',
    frName: 'Site de Téléconsultation An Tâm à Hanoï',
    category: 'website',
    lang: 'vi',
    title: 'Chăm sóc rõ ràng,\nngay tại nhà.',
    subtitle: 'Gặp bác sĩ, chuẩn bị câu hỏi và theo dõi kế hoạch sức khỏe trong một nơi dễ hiểu.',
    kicker: 'PHÒNG KHÁM TRỰC TUYẾN AN TÂM',
    details: ['Tư vấn trực tuyến', 'Theo dõi sau khám', 'Hỗ trợ gia đình'],
    fonts: ['Be Vietnam Pro', 'Be Vietnam Pro'],
    weights: [800, 500],
    palette: ['#DCEBE7', '#1C403A', '#E26A4C', '#76A899', '#F8FBF9'],
    variant: 0,
    motif: 'cross',
    topic: [
      'telehealth clinic website',
      '远程医疗诊所网页',
      'site de clinique en téléconsultation',
    ],
    region: ['Hanoi', '河内', 'Hanoï'],
    style: ['calm healthcare modularity', '平静医疗模块风', 'modularité médicale apaisée'],
    mood: [
      'clean mint, dark teal and coral',
      '洁净薄荷绿、深青绿与珊瑚',
      'menthe nette, sarcelle sombre et corail',
    ],
    composition: [
      'a reassuring split hero followed by three concise care pathways',
      '令人安心的分栏首屏接三条简明照护路径',
      'un hero divisé rassurant suivi de trois parcours de soin concis',
    ],
    tags: ['healthcare', 'telemedicine', 'clinic', 'landing page'],
    website: {
      brand: 'AN TÂM',
      nav: 'Dịch vụ     Bác sĩ     Hướng dẫn     Liên hệ',
      cta: 'Đặt lịch khám',
      sectionTitle: 'Một hành trình chăm sóc liền mạch',
      features: [
        'Chuẩn bị trước buổi khám',
        'Trao đổi rõ ràng với bác sĩ',
        'Nhận nhắc nhở sau khám',
      ],
    },
  },
  {
    id: 'newsletter-berlin-independent-cinema-monthly',
    name: 'Berlin Independent Cinema Monthly',
    zhName: '柏林独立电影月报',
    frName: 'Newsletter Mensuelle du Cinéma Indépendant Berlinois',
    category: 'newsletter',
    lang: 'de',
    title: 'LICHTSPIEL\nBRIEF',
    subtitle: 'Filme, Gespräche und späte Vorstellungen aus Berliner Programmkinos.',
    kicker: 'AUSGABE JUNI 2026',
    details: ['lichtspielbrief.de  Redaktion: post@lichtspielbrief.de', 'Kino', 'Berlin'],
    fonts: ['Barlow Condensed', 'IBM Plex Sans'],
    weights: [800, 500],
    palette: ['#D5DAD6', '#222F32', '#D4513F', '#557E87', '#F7F4EA'],
    variant: 1,
    motif: 'circle',
    topic: ['independent cinema newsletter', '独立电影简报', 'newsletter de cinéma indépendant'],
    region: ['Berlin', '柏林', 'Berlin'],
    style: [
      'European film-journal editorial',
      '欧洲电影刊物编辑风',
      'éditorial de revue cinématographique européenne',
    ],
    mood: [
      'projector grey, red and blue slate',
      '放映机灰、红色与板岩蓝',
      'gris projecteur, rouge et bleu ardoise',
    ],
    composition: [
      'a strong masthead, cinematic lead image and compact program sidebar',
      '强势刊头、电影主图与紧凑节目侧栏',
      'un masthead fort, une image cinéma principale et une barre de programme compacte',
    ],
    tags: ['cinema', 'culture', 'monthly newsletter', 'editorial'],
    newsletter: {
      leadTag: 'FILM DES MONATS',
      leadTitle: 'Eine Stadt hört wieder zu',
      leadBody:
        'Ein leiser Dokumentarfilm begleitet drei Nachbarschaftskinos durch Umbau, Alltag und die erste volle Vorstellung.',
      sideTitle: 'DIESE WOCHE',
      sideBody: 'Kurzfilmabend am Mittwoch\nRegiegespräch am Freitag\nSpätvorstellung am Samstag',
    },
  },
  {
    id: 'announcement-seoul-community-esports-cup',
    name: 'Seoul Community Esports Cup Announcement',
    zhName: '首尔社区电竞杯公告',
    frName: 'Annonce de la Coupe Esport Communautaire de Séoul',
    category: 'announcement',
    lang: 'ko',
    title: '동네 최강\n게임의 밤',
    subtitle: '친구와 팀을 만들고, 실력을 겨루고, 모두가 즐기는 결승전을 함께 보세요.',
    kicker: '서울 커뮤니티 컵',
    details: ['8월 22일', '성수 플레이홀', '아마추어 팀 접수'],
    fonts: ['Black Han Sans', 'Noto Sans KR'],
    weights: [400, 600],
    palette: ['#BFD8D5', '#132D37', '#F2A53D', '#E25548', '#F5F2DE'],
    variant: 7,
    motif: 'lightning',
    radius: 18,
    topic: ['community esports tournament', '社区电竞赛事', 'tournoi esport communautaire'],
    region: ['Seoul', '首尔', 'Séoul'],
    style: ['cyber sports brutalism', '赛博运动粗野主义', 'brutalisme cyber sportif'],
    mood: [
      'deep teal, amber and hot coral',
      '深青绿、琥珀与亮珊瑚',
      'sarcelle profond, ambre et corail vif',
    ],
    composition: [
      'oversized tournament type and sharp energy blocks frame a team portrait',
      '超大赛事字体与锐利能量色块框住战队照片',
      'une typographie de tournoi géante et des blocs d’énergie nets encadrant une équipe',
    ],
    tags: ['gaming', 'esports', 'community event', 'tournament'],
  },
  {
    id: 'photo-collage-azores-whale-conservation-notes',
    name: 'Azores Whale Conservation Field Notes',
    zhName: '亚速尔群岛鲸类保护田野拼贴',
    frName: 'Notes de Terrain sur la Protection des Baleines aux Açores',
    category: 'photo-collage',
    lang: 'pt',
    title: 'BALEIAS\nÀ VISTA',
    subtitle: 'Caderno de campo sobre escuta, distância segura e cuidado com o Atlântico.',
    kicker: 'NOTAS DO ATLÂNTICO',
    details: ['PICO  FAIAL  SÃO JORGE', 'conservação', 'campo'],
    fonts: ['Newsreader', 'Archivo'],
    weights: [700, 500],
    palette: ['#C9DADD', '#173A4A', '#CF6846', '#5B8B84', '#F7F4E9'],
    variant: 0,
    motif: 'wave',
    topic: [
      'whale conservation field notes',
      '鲸类保护田野笔记',
      'notes de terrain sur la protection des baleines',
    ],
    region: ['Azores', '亚速尔群岛', 'Açores'],
    style: ['archival ocean collage', '档案式海洋拼贴', 'collage océanique d’archives'],
    mood: [
      'Atlantic blue, sea glass and rust',
      '大西洋蓝、海玻璃绿与锈橙',
      'bleu Atlantique, verre marin et rouille',
    ],
    composition: [
      'six staggered documentary frames surround a compact field-note title block',
      '六个错落纪实画框环绕紧凑田野标题块',
      'six cadres documentaires décalés entourant un bloc titre compact de terrain',
    ],
    tags: ['conservation', 'ocean', 'wildlife', 'travel photography'],
    collage: {
      captions: ['Escuta passiva ao amanhecer', 'Distância, silêncio e observação'],
    },
  },
  // SPECS_INSERTED_BELOW
]

function makeTemplate(spec) {
  const [width, height] = dimensions[spec.category]
  const category = categoryNames[spec.category]
  const language = languageNames[spec.lang]
  const tags = [
    spec.category,
    spec.topic[0],
    spec.region[0],
    spec.style[0],
    spec.mood[0],
    language[0],
    ...(spec.tags ?? []),
  ]
  const description = `A ${spec.style[0]} ${category[0]} for ${spec.topic[0]}, composed with ${spec.mood[0]} color and ${spec.composition[0]}.`
  return {
    id: spec.id,
    name: spec.name,
    category: spec.category,
    author: AUTHOR,
    tags,
    width,
    height,
    palette: spec.palette,
    description,
    i18n: {
      zh: {
        name: spec.zhName,
        tags: [
          category[1],
          spec.topic[1],
          spec.region[1],
          spec.style[1],
          spec.mood[1],
          language[1],
        ],
        description: `这款${category[1]}以${spec.style[1]}呈现${spec.topic[1]}，用${spec.mood[1]}配色和${spec.composition[1]}建立清晰、精致的视觉层次。`,
      },
      fr: {
        name: spec.frName,
        tags: [
          category[2],
          spec.topic[2],
          spec.region[2],
          spec.style[2],
          spec.mood[2],
          language[2],
        ],
        description: `Ce modèle de ${category[2]} en ${spec.style[2]} met en scène ${spec.topic[2]}, avec une palette ${spec.mood[2]} et ${spec.composition[2]}.`,
      },
    },
    pages: buildPages(spec, width, height),
  }
}

const start = Math.max(0, Number.parseInt(process.argv[2] ?? '0', 10))
const count = Math.max(1, Number.parseInt(process.argv[3] ?? String(specs.length), 10))
const selected = specs.slice(start, start + count)
if (!selected.length) {
  console.error(`No specs selected from ${start} count ${count}; total ${specs.length}`)
  process.exit(1)
}

let patch = '*** Begin Patch\n'
for (const spec of selected) {
  const json = JSON.stringify(makeTemplate(spec), null, 2)
  patch += `*** Add File: packages/templates/templates/${spec.id}.json\n`
  patch += `${json
    .split('\n')
    .map((lineText) => `+${lineText}`)
    .join('\n')}\n`
}
patch += '*** End Patch\n'
process.stdout.write(patch)
