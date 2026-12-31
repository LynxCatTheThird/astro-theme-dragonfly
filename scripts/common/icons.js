// SPDX-License-Identifier: Apache-2.0
// Dragonfly 图标解析引擎：基于 @iconify-json/*（默认 Phosphor Icons `ph:*`，含 regular / duotone / bold / fill 与品牌图标），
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

// 轻量 Font Awesome -> Phosphor (`ph:*`) 向后兼容映射表
const LEGACY_FA_MAP = {
  // 导航与站点
  home: 'ph:house',
  house: 'ph:house',
  archive: 'ph:archive',
  'box-archive': 'ph:archive',
  tags: 'ph:tag',
  tag: 'ph:tag',
  'folder-open': 'ph:folder-open',
  folder: 'ph:folder-simple',
  music: 'ph:music-notes',
  video: 'ph:film-strip',
  film: 'ph:film-strip',
  link: 'ph:link',
  heart: 'ph:heart',
  book: 'ph:book-bookmark',
  'book-open': 'ph:book-open',
  search: 'ph:magnifying-glass',
  'magnifying-glass': 'ph:magnifying-glass',
  bars: 'ph:list',
  globe: 'ph:globe',
  language: 'ph:globe',
  compass: 'ph:compass',
  thumbtack: 'ph:push-pin-fill',
  pin: 'ph:push-pin-fill',

  // 箭头与方向
  'chevron-down': 'ph:caret-down',
  'chevron-right': 'ph:caret-right',
  'chevron-left': 'ph:caret-left',
  'chevron-up': 'ph:caret-up',
  'angle-down': 'ph:caret-down',
  'angle-right': 'ph:caret-right',
  'angle-left': 'ph:caret-left',
  'angle-up': 'ph:caret-up',
  'angle-double-down': 'ph:caret-double-down',
  'angles-down': 'ph:caret-double-down',
  'caret-left': 'ph:caret-left',
  'caret-right': 'ph:caret-right',
  'caret-down': 'ph:caret-down',
  'arrow-up': 'ph:arrow-up',
  'arrow-down': 'ph:arrow-down',
  'arrow-left': 'ph:arrow-left',
  'arrow-right': 'ph:arrow-right',
  'arrows-alt-h': 'ph:arrows-left-right',
  'arrows-left-right': 'ph:arrows-left-right',
  'hand-point-right': 'ph:arrow-right',
  'external-link-alt': 'ph:arrow-square-out',
  'up-right-from-square': 'ph:arrow-square-out',
  'square-arrow-up-right': 'ph:arrow-square-out',
  'up-right-and-down-left-from-center': 'ph:arrows-out-simple',
  'down-left-and-up-right-to-center': 'ph:arrows-in-simple',
  'sign-out-alt': 'ph:sign-out',
  'right-from-bracket': 'ph:sign-out',

  // 操作与状态
  times: 'ph:x',
  xmark: 'ph:x',
  'times-circle': 'ph:x-circle',
  'circle-xmark': 'ph:x-circle',
  check: 'ph:check',
  'check-circle': 'ph:check-circle',
  'circle-check': 'ph:check-circle',
  'exclamation-circle': 'ph:warning-circle',
  'circle-exclamation': 'ph:warning-circle',
  'exclamation-triangle': 'ph:warning',
  'triangle-exclamation': 'ph:warning',
  'info-circle': 'ph:info',
  'circle-info': 'ph:info',
  'plus-circle': 'ph:plus-circle',
  'circle-plus': 'ph:plus-circle',
  'minus-circle': 'ph:minus-circle',
  'circle-minus': 'ph:minus-circle',
  'arrow-circle-right': 'ph:arrow-circle-right',
  'circle-arrow-right': 'ph:arrow-circle-right',
  'arrow-circle-left': 'ph:arrow-circle-left',
  'circle-arrow-left': 'ph:arrow-circle-left',
  ban: 'ph:prohibit',
  adjust: 'ph:circle-half',
  'circle-half-stroke': 'ph:circle-half',
  cog: 'ph:gear-six',
  gear: 'ph:gear-six',
  list: 'ph:list',
  'list-ul': 'ph:list-bullets',
  stream: 'ph:list-dashes',
  'bars-staggered': 'ph:list-dashes',
  'layer-group': 'ph:stack',
  history: 'ph:clock-counter-clockwise',
  'clock-rotate-left': 'ph:clock-counter-clockwise',
  clock: 'ph:clock',
  'calendar-alt': 'ph:calendar-blank',
  'calendar-days': 'ph:calendar-blank',
  calendar: 'ph:calendar-blank',
  comments: 'ph:chats-circle',
  'comment-dots': 'ph:chat-circle-dots',
  comment: 'ph:chat-circle-dots',
  bullhorn: 'ph:megaphone',
  'chart-line': 'ph:chart-line',
  'chart-bar': 'ph:chart-bar',
  'chart-simple': 'ph:chart-bar',
  qrcode: 'ph:qr-code',
  'pencil-alt': 'ph:pencil-simple',
  pencil: 'ph:pencil-simple',
  'pen-nib': 'ph:pen-nib',
  inbox: 'ph:folder-simple',
  'file-word': 'ph:article',
  'file-lines': 'ph:file-text',
  'file-alt': 'ph:file-text',
  'envelope-open-text': 'ph:scales',
  eye: 'ph:eye',
  'eye-slash': 'ph:eye-slash',
  paste: 'ph:copy',
  copy: 'ph:copy',
  lock: 'ph:lock-key',
  unlock: 'ph:lock-key-open',
  'lock-open': 'ph:lock-key-open',
  'thumbs-up': 'ph:thumbs-up',
  'thumbs-down': 'ph:thumbs-down',
  scissors: 'ph:scissors',
  cut: 'ph:scissors',
  copyright: 'ph:copyright',
  copyleft: 'ph:copyleft',
  envelope: 'ph:envelope-simple',
  rss: 'ph:rss',
  user: 'ph:user',
  'circle-user': 'ph:user-circle',
  users: 'ph:users',
  'quote-left': 'ph:quotes',
  star: 'ph:star',
  fire: 'ph:fire',
  sparkles: 'ph:sparkle',
  carrot: 'ph:sparkle',
  bolt: 'ph:lightning',
  lightbulb: 'ph:lightbulb',
  bell: 'ph:bell',
  bookmark: 'ph:bookmark-simple',
  images: 'ph:images',
  image: 'ph:image',
  camera: 'ph:camera',
  'map-marker-alt': 'ph:map-pin',
  'location-dot': 'ph:map-pin',
  'paper-plane': 'ph:paper-plane-tilt',
  share: 'ph:share-network',
  'share-alt': 'ph:share-network',
  code: 'ph:code',
  'code-branch': 'ph:git-branch',
  terminal: 'ph:terminal',
  palette: 'ph:palette',
  flask: 'ph:flask',
  wrench: 'ph:wrench',
  landmark: 'ph:bank',
  cat: 'ph:cat',
  cube: 'ph:cube',
  rocket: 'ph:rocket',
  shield: 'ph:shield-check',
  'shield-halved': 'ph:shield-check',
  coffee: 'ph:coffee',
  mug: 'ph:coffee',
  'mug-hot': 'ph:coffee',
  gamepad: 'ph:game-controller',
  headphones: 'ph:headphones',
  'graduation-cap': 'ph:graduation-cap',
  briefcase: 'ph:briefcase',
  play: 'ph:play',
  sync: 'ph:arrows-clockwise',
  rotate: 'ph:arrows-clockwise',

  // 品牌图标 -> Phosphor 内置品牌图标（风格完全统一）
  github: 'ph:github-logo',
  telegram: 'ph:telegram-logo',
  'telegram-plane': 'ph:telegram-logo',
  twitter: 'ph:x-logo',
  'x-twitter': 'ph:x-logo',
  mastodon: 'ph:mastodon-logo',
  weixin: 'ph:wechat-logo',
  wechat: 'ph:wechat-logo',
  discord: 'ph:discord-logo',
  youtube: 'ph:youtube-logo',
  instagram: 'ph:instagram-logo',
  linkedin: 'ph:linkedin-logo',
  steam: 'ph:steam-logo',
  spotify: 'ph:spotify-logo',
  gitlab: 'ph:gitlab-logo',
  codepen: 'ph:codepen-logo'
}

// 兼容旧配置中的 CSS Unicode 转义（如 \f0c4 -> ph:scissors）
const LEGACY_UNICODE_MAP = {
  f0c4: 'ph:scissors',
  f0c1: 'ph:link-simple',
  f1f9: 'ph:copyleft',
  f0d7: 'ph:caret-down',
  f0a9: 'ph:arrow-circle-right',
  f055: 'ph:plus-circle',
  f05a: 'ph:info',
  f058: 'ph:check-circle',
  f06a: 'ph:warning',
  f056: 'ph:prohibit',
  f101: 'ph:caret-double-right',
  f103: 'ph:caret-double-down'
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
 * 1. Iconify 标准名（如 `ph:house`、`ph:palette-duotone`、`ph:github-logo`，可附带额外类名如 `ph:gear-six df-spin`）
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
    const fallback = lookupIconify('ph', legacyFaName) || lookupIconify('ph', `${legacyFaName}-logo`)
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
