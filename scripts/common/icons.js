// SPDX-License-Identifier: Apache-2.0
// Dragonfly 图标解析引擎：基于 @iconify-json/*（默认 Tabler Icons `tabler:*`，含 outline / filled 与品牌图标），
// 按需输出内联 SVG、CSS Mask 与页内 SVG Sprite，并保留轻量 Font Awesome 历史类名/Unicode 兼容映射。
'use strict'

const fs = require('node:fs')
const path = require('node:path')

const THEME_DIR = path.resolve(__dirname, '../..')

// 修饰类（既支持原生 df-* 也兼容旧版 fa-* 修饰类名）
const MODIFIER_CLASSES = new Set([
  'df-fw', 'df-xs', 'df-sm', 'df-lg', 'df-2x', 'df-3x',
  'df-spin', 'df-pulse', 'df-shake', 'df-beat', 'df-bounce', 'df-fade',
  'df-rotate-90', 'df-rotate-180', 'df-rotate-270', 'df-flip-horizontal', 'df-flip-vertical',
  'fa-fw', 'fa-xs', 'fa-sm', 'fa-lg', 'fa-2x', 'fa-3x',
  'fa-spin', 'fa-pulse', 'fa-shake', 'fa-beat', 'fa-bounce', 'fa-fade',
  'fa-rotate-90', 'fa-rotate-180', 'fa-rotate-270', 'fa-flip-horizontal', 'fa-flip-vertical'
])

// 仅作 Font Awesome 家族前缀的 token，透传 class 时需剥离
const FA_PREFIX_TOKENS = new Set([
  'fa', 'fas', 'far', 'fab', 'fal', 'fat', 'fad', 'fass', 'fasr', 'fasl', 'fast',
  'fa-solid', 'fa-regular', 'fa-brands', 'fa-light', 'fa-thin', 'fa-duotone', 'fa-sharp', 'fa-classic'
])

// 轻量 Font Awesome -> Tabler (`tabler:*`) 向后兼容映射表
const LEGACY_FA_MAP = {
  // 导航与站点
  home: 'tabler:home',
  house: 'tabler:home',
  archive: 'tabler:archive',
  'box-archive': 'tabler:archive',
  tags: 'tabler:tag',
  tag: 'tabler:tag',
  'folder-open': 'tabler:folder-open',
  folder: 'tabler:folder',
  music: 'tabler:music',
  video: 'tabler:movie',
  film: 'tabler:movie',
  link: 'tabler:link',
  heart: 'tabler:heart',
  book: 'tabler:book-2',
  'book-open': 'tabler:book',
  search: 'tabler:search',
  'magnifying-glass': 'tabler:search',
  bars: 'tabler:menu-2',
  globe: 'tabler:world',
  language: 'tabler:world',
  compass: 'tabler:compass',
  thumbtack: 'tabler:pin-filled',
  pin: 'tabler:pin-filled',

  // 箭头与方向
  'chevron-down': 'tabler:chevron-down',
  'chevron-right': 'tabler:chevron-right',
  'chevron-left': 'tabler:chevron-left',
  'chevron-up': 'tabler:chevron-up',
  'angle-down': 'tabler:chevron-down',
  'angle-right': 'tabler:chevron-right',
  'angle-left': 'tabler:chevron-left',
  'angle-up': 'tabler:chevron-up',
  'angle-double-down': 'tabler:chevrons-down',
  'angles-down': 'tabler:chevrons-down',
  'caret-left': 'tabler:chevron-left',
  'caret-right': 'tabler:chevron-right',
  'caret-down': 'tabler:chevron-down',
  'arrow-up': 'tabler:arrow-up',
  'arrow-down': 'tabler:arrow-down',
  'arrow-left': 'tabler:arrow-left',
  'arrow-right': 'tabler:arrow-right',
  'arrows-alt-h': 'tabler:arrows-horizontal',
  'arrows-left-right': 'tabler:arrows-horizontal',
  'hand-point-right': 'tabler:arrow-right',
  'external-link-alt': 'tabler:external-link',
  'up-right-from-square': 'tabler:external-link',
  'square-arrow-up-right': 'tabler:external-link',
  'up-right-and-down-left-from-center': 'tabler:arrows-maximize',
  'down-left-and-up-right-to-center': 'tabler:arrows-minimize',
  'sign-out-alt': 'tabler:logout',
  'right-from-bracket': 'tabler:logout',

  // 操作与状态
  times: 'tabler:x',
  xmark: 'tabler:x',
  'times-circle': 'tabler:circle-x',
  'circle-xmark': 'tabler:circle-x',
  check: 'tabler:check',
  'check-circle': 'tabler:circle-check',
  'circle-check': 'tabler:circle-check',
  'exclamation-circle': 'tabler:alert-circle',
  'circle-exclamation': 'tabler:alert-circle',
  'exclamation-triangle': 'tabler:alert-triangle',
  'triangle-exclamation': 'tabler:alert-triangle',
  'info-circle': 'tabler:info-circle',
  'circle-info': 'tabler:info-circle',
  'plus-circle': 'tabler:circle-plus',
  'circle-plus': 'tabler:circle-plus',
  'minus-circle': 'tabler:circle-minus',
  'circle-minus': 'tabler:circle-minus',
  'arrow-circle-right': 'tabler:circle-arrow-right',
  'circle-arrow-right': 'tabler:circle-arrow-right',
  'arrow-circle-left': 'tabler:circle-arrow-left',
  'circle-arrow-left': 'tabler:circle-arrow-left',
  ban: 'tabler:ban',
  adjust: 'tabler:contrast',
  'circle-half-stroke': 'tabler:contrast',
  cog: 'tabler:settings',
  gear: 'tabler:settings',
  list: 'tabler:menu-2',
  'list-ul': 'tabler:list',
  stream: 'tabler:list',
  'bars-staggered': 'tabler:list',
  'layer-group': 'tabler:stack-2',
  history: 'tabler:history',
  'clock-rotate-left': 'tabler:history',
  clock: 'tabler:clock',
  'calendar-alt': 'tabler:calendar',
  'calendar-days': 'tabler:calendar',
  calendar: 'tabler:calendar',
  comments: 'tabler:messages',
  'comment-dots': 'tabler:message-dots',
  comment: 'tabler:message-dots',
  bullhorn: 'tabler:speakerphone',
  'chart-line': 'tabler:chart-line',
  'chart-bar': 'tabler:chart-bar',
  'chart-simple': 'tabler:chart-bar',
  qrcode: 'tabler:qrcode',
  'pencil-alt': 'tabler:pencil',
  pencil: 'tabler:pencil',
  'pen-nib': 'tabler:ballpen',
  inbox: 'tabler:folder',
  'file-word': 'tabler:file-text',
  'file-lines': 'tabler:file-text',
  'file-alt': 'tabler:file-text',
  'envelope-open-text': 'tabler:scale',
  eye: 'tabler:eye',
  'eye-slash': 'tabler:eye-off',
  paste: 'tabler:copy',
  copy: 'tabler:copy',
  lock: 'tabler:lock',
  unlock: 'tabler:lock-open',
  'lock-open': 'tabler:lock-open',
  'thumbs-up': 'tabler:thumb-up',
  'thumbs-down': 'tabler:thumb-down',
  scissors: 'tabler:scissors',
  cut: 'tabler:scissors',
  copyright: 'tabler:copyright',
  copyleft: 'tabler:copyleft',
  envelope: 'tabler:mail',
  rss: 'tabler:rss',
  user: 'tabler:user',
  'circle-user': 'tabler:user-circle',
  users: 'tabler:users',
  'quote-left': 'tabler:quote',
  star: 'tabler:star',
  fire: 'tabler:flame',
  sparkles: 'tabler:sparkles',
  carrot: 'tabler:sparkles',
  bolt: 'tabler:bolt',
  lightbulb: 'tabler:bulb',
  bell: 'tabler:bell',
  bookmark: 'tabler:bookmark',
  images: 'tabler:photo',
  image: 'tabler:photo',
  camera: 'tabler:camera',
  'map-marker-alt': 'tabler:map-pin',
  'location-dot': 'tabler:map-pin',
  'paper-plane': 'tabler:send',
  share: 'tabler:share',
  'share-alt': 'tabler:share',
  code: 'tabler:code',
  'code-branch': 'tabler:git-branch',
  terminal: 'tabler:terminal',
  palette: 'tabler:palette',
  flask: 'tabler:flask',
  wrench: 'tabler:tool',
  landmark: 'tabler:building-bank',
  cat: 'tabler:cat',
  cube: 'tabler:box',
  rocket: 'tabler:rocket',
  shield: 'tabler:shield-check',
  'shield-halved': 'tabler:shield-check',
  coffee: 'tabler:coffee',
  mug: 'tabler:coffee',
  'mug-hot': 'tabler:coffee',
  gamepad: 'tabler:device-gamepad-2',
  headphones: 'tabler:headphones',
  'graduation-cap': 'tabler:school',
  briefcase: 'tabler:briefcase',
  play: 'tabler:player-play',
  sync: 'tabler:refresh',
  rotate: 'tabler:refresh',

  // 品牌图标 -> Tabler 内置品牌图标（风格完全统一）
  github: 'tabler:brand-github',
  telegram: 'tabler:brand-telegram',
  'telegram-plane': 'tabler:brand-telegram',
  twitter: 'tabler:brand-x',
  'x-twitter': 'tabler:brand-x',
  mastodon: 'tabler:brand-mastodon',
  weixin: 'tabler:brand-wechat',
  wechat: 'tabler:brand-wechat',
  discord: 'tabler:brand-discord',
  youtube: 'tabler:brand-youtube',
  instagram: 'tabler:brand-instagram',
  linkedin: 'tabler:brand-linkedin',
  steam: 'tabler:brand-steam',
  spotify: 'tabler:brand-spotify',
  gitlab: 'tabler:brand-gitlab',
  codepen: 'tabler:brand-codepen'
}

// 兼容旧配置中的 CSS Unicode 转义（如 \f0c4 -> tabler:scissors）
const LEGACY_UNICODE_MAP = {
  f0c4: 'tabler:scissors',
  f0c1: 'tabler:link',
  f1f9: 'tabler:copyleft',
  f0d7: 'tabler:chevron-down',
  f0a9: 'tabler:circle-arrow-right',
  f055: 'tabler:circle-plus',
  f05a: 'tabler:info-circle',
  f058: 'tabler:circle-check',
  f06a: 'tabler:alert-triangle',
  f056: 'tabler:ban',
  f101: 'tabler:chevrons-right',
  f103: 'tabler:chevrons-down'
}

const iconSetCache = new Map()
const resolvedCache = new Map()

function loadIconSet (prefix) {
  const safePrefix = String(prefix || '').trim().toLowerCase()
  if (!safePrefix || !/^[a-z0-9-]+$/.test(safePrefix)) return null
  if (iconSetCache.has(safePrefix)) return iconSetCache.get(safePrefix)
  let data = null
  try {
    const jsonPath = require.resolve(`@iconify-json/${safePrefix}/icons.json`, {
      paths: [process.cwd(), THEME_DIR]
    })
    data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
  } catch {
    data = null
  }
  iconSetCache.set(safePrefix, data)
  return data
}

function lookupIconify (prefix, rawName) {
  const cacheKey = `${prefix}:${rawName}`
  if (resolvedCache.has(cacheKey)) return resolvedCache.get(cacheKey)
  const set = loadIconSet(prefix)
  if (!set || !set.icons) {
    resolvedCache.set(cacheKey, null)
    return null
  }

  let name = rawName
  let entry = set.icons[name]
  let visited = 0
  while (!entry && set.aliases && set.aliases[name] && visited < 5) {
    name = set.aliases[name].parent
    entry = set.icons[name]
    visited++
  }

  if (!entry || !entry.body) {
    resolvedCache.set(cacheKey, null)
    return null
  }

  const left = entry.left ?? set.left ?? 0
  const top = entry.top ?? set.top ?? 0
  const width = entry.width ?? set.width ?? 24
  const height = entry.height ?? set.height ?? 24
  const result = {
    key: `${prefix}:${name}`,
    prefix,
    name,
    viewBox: `${left} ${top} ${width} ${height}`,
    body: entry.body
  }
  resolvedCache.set(cacheKey, result)
  return result
}

/**
 * 解析图标标识符，支持：
 * 1. Iconify 标准名（如 `tabler:home`、`tabler:palette-filled`、`tabler:brand-github`，可附带额外类名如 `tabler:settings df-spin`）
 * 2. 旧版 Font Awesome 类名（如 `fas fa-home fa-fw`、`fab fa-github`）
 * 3. 旧版 CSS Unicode（如 `\f0c4`、`0xf101`）
 */
function resolveIcon (spec) {
  if (!spec) return null
  if (typeof spec === 'object' && spec.viewBox && spec.body) {
    return { extraClasses: [], ...spec }
  }

  const raw = String(spec).trim()
  if (!raw) return null

  // 检查旧版 CSS Unicode（如 \f0c4 / 0xf0c4）
  const unquoted = raw.replace(/^['"]|['"]$/g, '')
  const uniMatch = unquoted.match(/^(?:\\|0x|\\u)?([0-9a-f]{4})$/i)
  if (uniMatch) {
    const mapped = LEGACY_UNICODE_MAP[uniMatch[1].toLowerCase()]
    if (mapped) {
      const [prefix, name] = mapped.split(':')
      const icon = lookupIconify(prefix, name)
      return icon ? { ...icon, extraClasses: [] } : null
    }
    return null
  }

  const tokens = raw.split(/\s+/).filter(Boolean)
  let iconifyToken = null
  let legacyFaName = null
  let hasFaPrefix = false
  const extraClasses = []

  for (const token of tokens) {
    if (!iconifyToken && /^[a-z0-9-]+:[a-z0-9-]+$/i.test(token)) {
      iconifyToken = token.toLowerCase()
      continue
    }
    if (FA_PREFIX_TOKENS.has(token)) {
      hasFaPrefix = true
      continue
    }
    if (MODIFIER_CLASSES.has(token)) {
      extraClasses.push(token)
      continue
    }
    if (token.startsWith('fa-')) {
      const candidate = token.slice(3).toLowerCase()
      if (!legacyFaName && candidate) {
        legacyFaName = candidate
        continue
      }
    }
    extraClasses.push(token)
  }

  if (iconifyToken) {
    const [prefix, name] = iconifyToken.split(':')
    const icon = lookupIconify(prefix, name)
    return icon ? { ...icon, extraClasses } : null
  }

  if (legacyFaName && (hasFaPrefix || LEGACY_FA_MAP[legacyFaName])) {
    const mapped = LEGACY_FA_MAP[legacyFaName]
    if (mapped) {
      const [prefix, name] = mapped.split(':')
      const icon = lookupIconify(prefix, name)
      return icon ? { ...icon, extraClasses } : null
    }
    const fallback = lookupIconify('tabler', legacyFaName) || lookupIconify('tabler', `brand-${legacyFaName}`)
    if (fallback) return { ...fallback, extraClasses }
  }

  return null
}

function escapeAttr (value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function renderInlineSvg (icon) {
  if (!icon) return ''
  return `<svg class="df-ic" data-ic="${icon.key}" aria-hidden="true" viewBox="${icon.viewBox}">${icon.body}</svg>`
}

/**
 * 渲染完整的图标 HTML：<i class="df-svg-icon ..."><svg ...>...</svg></i>
 * 保留 <i> 容器以确保与全部现有 CSS 选择器与事件委托目标无缝对齐。
 */
function renderIconHtml (spec, options = {}) {
  const icon = resolveIcon(spec)
  if (!icon) return ''
  const classes = ['df-svg-icon']
  for (const c of icon.extraClasses || []) {
    if (c && !classes.includes(c)) classes.push(c)
  }
  if (options.className) {
    for (const c of String(options.className).trim().split(/\s+/)) {
      if (c && !classes.includes(c)) classes.push(c)
    }
  }
  let attrStr = ` class="${escapeAttr(classes.join(' '))}"`
  if (options.style) attrStr += ` style="${escapeAttr(options.style)}"`
  if (options.ariaHidden !== false && !options.role && !options.ariaLabel) {
    attrStr += ' aria-hidden="true"'
  }
  if (options.role) attrStr += ` role="${escapeAttr(options.role)}"`
  if (options.tabIndex !== undefined && options.tabIndex !== null) attrStr += ` tabindex="${escapeAttr(options.tabIndex)}"`
  if (options.ariaLabel) attrStr += ` aria-label="${escapeAttr(options.ariaLabel)}"`
  if (options.ariaExpanded !== undefined) attrStr += ` aria-expanded="${escapeAttr(options.ariaExpanded)}"`
  if (options.ariaPressed !== undefined) attrStr += ` aria-pressed="${escapeAttr(options.ariaPressed)}"`
  if (options.attrs) attrStr += ` ${options.attrs}`
  return `<i${attrStr}>${renderInlineSvg(icon)}</i>`
}

/**
 * 将图标转为 CSS mask-image 可用的 data:image/svg+xml URI。
 */
function toMaskDataUri (spec) {
  const icon = resolveIcon(spec)
  if (!icon) return null
  const maskBody = icon.body.replaceAll('currentColor', '#000')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.viewBox}">${maskBody}</svg>`
  const encoded = svg
    .replace(/%/g, '%25')
    .replace(/#/g, '%23')
    .replace(/"/g, "'")
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
  return `url("data:image/svg+xml,${encoded}")`
}

// 轻量兼容：仅当 HTML 中仍残留用户手写的空 <i class="fas fa-..."></i> 时做快速正则替换，无 htmlparser2 全页解析开销。
const LEGACY_EMPTY_ICON_TAG_RE = /<(i|span)\b([^>]*\bclass=(?:"[^"]*\bfa-[^"]*"|'[^']*\bfa-[^']*')[^>]*)><\/\1>/gi

function transformIconsHtml (html) {
  if (typeof html !== 'string' || !html) return html
  if (!html.includes('fa-')) return html
  return html.replace(LEGACY_EMPTY_ICON_TAG_RE, (full, tag, rawAttrs) => {
    const classMatch = rawAttrs.match(/\bclass=(?:"([^"]*)"|'([^']*)')/i)
    if (!classMatch) return full
    const classVal = classMatch[1] !== undefined ? classMatch[1] : classMatch[2]
    if (classVal.includes('df-svg-icon')) return full
    const icon = resolveIcon(classVal)
    if (!icon) return full
    const nextClasses = ['df-svg-icon', ...(icon.extraClasses || [])].join(' ')
    const updatedAttrs = rawAttrs.replace(/\bclass=(?:"[^"]*"|'[^']*')/i, `class="${escapeAttr(nextClasses)}"`)
    return `<${tag}${updatedAttrs}>${renderInlineSvg(icon)}</${tag}>`
  })
}

const INLINE_ICON_SVG_RE = /<svg\b([^>]*\bclass="[^"]*\bdf-ic\b[^"]*"[^>]*)>([\s\S]*?)<\/svg>/g
const DATA_IC_ATTR_RE = /\bdata-ic="([^"]+)"/
const VIEWBOX_ATTR_RE = /\bviewBox="([^"]+)"/
const BODY_OPEN_RE = /<body\b[^>]*>/i
const BODY_CLOSE_RE = /<\/body>/i
const BODY_WRAP_OPEN_RE = /<div\b[^>]*\bid=["']body-wrap["'][^>]*>/i

/**
 * 将出现次数 >= 2 的内联图标 SVG 折叠为页内 <symbol>/<use> 精灵图。
 * 覆盖整个 <body>（含侧边栏抽屉、主内容、右下角按钮与搜索弹窗），局部片段平滑回退至 #body-wrap，且保持幂等。
 */
function deduplicateBodyWrapSvgs (html) {
  if (typeof html !== 'string' || !html) return html
  if (html.includes('class="df-icon-sprite"')) return html
  if (!html.includes('data-ic="')) return html

  let contentStart = -1
  let contentEnd = -1

  const bodyOpen = BODY_OPEN_RE.exec(html)
  if (bodyOpen) {
    const startIdx = bodyOpen.index + bodyOpen[0].length
    const tail = html.slice(startIdx)
    const bodyClose = BODY_CLOSE_RE.exec(tail)
    if (bodyClose) {
      contentStart = startIdx
      contentEnd = startIdx + bodyClose.index
    }
  }

  if (contentStart === -1) {
    if (!html.includes('id="body-wrap"') && !html.includes("id='body-wrap'")) return html
    const openMatch = BODY_WRAP_OPEN_RE.exec(html)
    if (!openMatch) return html
    contentStart = openMatch.index + openMatch[0].length

    const divTokenRe = /<(\/)?div\b[^>]*>/gi
    divTokenRe.lastIndex = contentStart
    let depth = 1
    let tok
    while ((tok = divTokenRe.exec(html)) !== null) {
      if (tok[1]) {
        depth--
        if (depth === 0) {
          contentEnd = tok.index
          break
        }
      } else if (!tok[0].endsWith('/>')) {
        depth++
      }
    }
  }

  if (contentStart === -1 || contentEnd === -1) return html

  const inner = html.slice(contentStart, contentEnd)
  const counts = new Map()
  const metaByKey = new Map()
  let m
  INLINE_ICON_SVG_RE.lastIndex = 0
  while ((m = INLINE_ICON_SVG_RE.exec(inner)) !== null) {
    const attrs = m[1]
    const body = m[2]
    if (!attrs.includes('data-ic=') || body.includes('<use')) continue
    const keyM = DATA_IC_ATTR_RE.exec(attrs)
    const vbM = VIEWBOX_ATTR_RE.exec(attrs)
    if (!keyM || !vbM) continue
    const key = keyM[1]
    counts.set(key, (counts.get(key) || 0) + 1)
    if (!metaByKey.has(key)) metaByKey.set(key, { viewBox: vbM[1], body })
  }

  const symbolIds = new Map()
  const symbols = []
  let seq = 0
  for (const [key, count] of counts.entries()) {
    if (count < 2) continue
    const { viewBox, body } = metaByKey.get(key)
    const id = `df-is-${seq++}`
    symbolIds.set(key, id)
    symbols.push(`<symbol id="${id}" viewBox="${viewBox}">${body}</symbol>`)
  }
  if (!symbols.length) return html

  const dedupedInner = inner.replace(INLINE_ICON_SVG_RE, (full, attrs, body) => {
    if (!attrs.includes('data-ic=') || body.includes('<use')) return full
    const keyM = DATA_IC_ATTR_RE.exec(attrs)
    const vbM = VIEWBOX_ATTR_RE.exec(attrs)
    if (!keyM || !vbM) return full
    const id = symbolIds.get(keyM[1])
    return id ? `<svg class="df-ic" aria-hidden="true" viewBox="${vbM[1]}"><use href="#${id}"/></svg>` : full
  })
  const sprite = `<svg class="df-icon-sprite" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden">${symbols.join('')}</svg>`
  return html.slice(0, contentStart) + sprite + dedupedInner + html.slice(contentEnd)
}

module.exports = {
  deduplicateBodyWrapSvgs,
  renderIconHtml,
  renderInlineSvg,
  resolveIcon,
  toMaskDataUri,
  transformIconsHtml
}
