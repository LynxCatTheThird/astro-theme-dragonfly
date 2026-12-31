// SPDX-License-Identifier: Apache-2.0
// Dragonfly 内容年龄分级与内容预警引擎：
// 内部统一为 5 档规范值（all / teen / mature / adult / extreme），宽容接受 R 系、AO3、年龄数字与各地区习惯输入，
// 并按页面语言由构建期语言包输出当地合规且无歧义的标识文案。
'use strict'

const RATING_ORDER = ['all', 'teen', 'mature', 'adult', 'extreme']
const RATING_RANK = Object.fromEntries(RATING_ORDER.map((k, i) => [k, i]))

// 显式 front matter `rating` 字段宽容映射表（归一化小写并去空白/连字符后匹配）
const EXPLICIT_RATING_MAP = {
  // all（全年龄）
  all: 'all',
  allages: 'all',
  general: 'all',
  generalaudiences: 'all',
  g: 'all',
  r0: 'all',
  '0+': 'all',
  safe: 'all',
  全年龄: 'all',
  全年齡: 'all',
  全年齢: 'all',
  全龄: 'all',
  全齡: 'all',
  普遍级: 'all',
  普遍級: 'all',
  普: 'all',
  전체: 'all',
  전체이용가: 'all',

  // teen（青少年 12+~15+）
  teen: 'teen',
  teenandup: 'teen',
  t: 'teen',
  pg: 'teen',
  pg12: 'teen',
  pg13: 'teen',
  r12: 'teen',
  r13: 'teen',
  r15: 'teen',
  '12+': 'teen',
  '13+': 'teen',
  '15+': 'teen',
  保护级: 'teen',
  保護級: 'teen',
  辅12: 'teen',
  輔12: 'teen',
  辅导十二岁级: 'teen',
  輔導十二歲級: 'teen',
  '12세': 'teen',
  '12세이용가': 'teen',
  '15세': 'teen',
  '15세이용가': 'teen',

  // mature（成熟 16+）
  mature: 'mature',
  m: 'mature',
  r15plus: 'mature',
  'r15+': 'mature',
  r16: 'mature',
  r17: 'mature',
  '16+': 'mature',
  '17+': 'mature',
  辅15: 'mature',
  輔15: 'mature',
  辅导十五岁级: 'mature',
  輔導十五歲級: 'mature',
  '15세+': 'mature',

  // adult（18+ 成人向）
  adult: 'adult',
  explicit: 'adult',
  e: 'adult',
  r18: 'adult',
  nc17: 'adult',
  '18+': 'adult',
  '19+': 'adult',
  nsfw: 'adult',
  限制级: 'adult',
  限制級: 'adult',
  成人向: 'adult',
  '19세': 'adult',
  '19세이용가': 'adult',
  성인: 'adult',
  성인용: 'adult',

  // extreme（18+ 重度血腥/猎奇）
  extreme: 'extreme',
  r18g: 'extreme',
  '18g': 'extreme',
  '18+g': 'extreme',
  '18+graphic': 'extreme',
  '18+gore': 'extreme',
  gore: 'extreme',
  graphic: 'extreme',
  '19세고어': 'extreme',
  '19세·고어': 'extreme'
}

// 从普通文章 tags 兼容提取时，仅匹配无歧义的分级标签，避免误伤常规标签（如单字母 G / T / M / E）
const TAG_RATING_PATTERNS = [
  [/^r-?18-?g$/i, 'extreme'],
  [/^18\+?g$/i, 'extreme'],
  [/^r-?18$/i, 'adult'],
  [/^18\+$/i, 'adult'],
  [/^nc-?17$/i, 'adult'],
  [/^(?:限制级|限制級|19세\s*이용가)$/, 'adult'],
  [/^r-?16$/i, 'mature'],
  [/^r-?15\+$/i, 'mature'],
  [/^16\+$/i, 'mature'],
  [/^(?:辅15|輔15)$/, 'mature'],
  [/^r-?1[235]$/i, 'teen'],
  [/^pg-?13$/i, 'teen'],
  [/^(?:12|13|15)\+$/i, 'teen'],
  [/^(?:辅12|輔12|12세\s*이용가|15세\s*이용가)$/, 'teen'],
  [/^r-?0$/i, 'all'],
  [/^0\+$/i, 'all'],
  [/^(?:全年龄|全年齡|全年齢|普遍级|普遍級|전체이용가)$/, 'all']
]

const normalizeKey = raw => String(raw || '')
  .trim()
  .toLowerCase()
  .replace(/[\s_-]+/g, '')

const normalizeRatingLevel = value => {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const key = normalizeKey(value)
  if (!key) return null
  return EXPLICIT_RATING_MAP[key] || null
}

const matchRatingTag = tag => {
  if (typeof tag !== 'string') return null
  const trimmed = tag.trim()
  if (!trimmed) return null
  for (const [re, canonical] of TAG_RATING_PATTERNS) {
    if (re.test(trimmed)) return canonical
  }
  return null
}

const isRatingTag = tag => matchRatingTag(tag) !== null

const extractTagList = tags => {
  if (!tags) return []
  if (Array.isArray(tags)) return tags
  if (Array.isArray(tags.data)) return tags.data
  if (typeof tags.toArray === 'function') return tags.toArray()
  return Array.from(tags)
}

const normalizeWarnings = raw => {
  if (!raw) return []
  const list = Array.isArray(raw) ? raw : String(raw).split(/[,，、;；]/)
  const out = []
  for (const item of list) {
    const s = String(item || '').trim()
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}

/**
 * 从文章 front matter（rating / warnings / content_warnings）或旧 tags 解析统一分级对象。
 */
const resolveRating = page => {
  if (!page || page.rating === false) return null

  const extraWarnings = [
    ...normalizeWarnings(page.warnings),
    ...normalizeWarnings(page.content_warnings)
  ]

  if (typeof page.rating === 'string' || typeof page.rating === 'number') {
    const level = normalizeRatingLevel(page.rating)
    if (!level) return null
    return {
      level,
      raw: String(page.rating).trim(),
      warnings: extraWarnings,
      note: null,
      gate: null,
      fromTag: false
    }
  }

  if (page.rating && typeof page.rating === 'object') {
    const level = normalizeRatingLevel(page.rating.level ?? page.rating.value ?? '')
    if (!level) return null
    const mergedWarnings = [...new Set([
      ...normalizeWarnings(page.rating.warnings || page.rating.cw),
      ...extraWarnings
    ])]
    return {
      level,
      raw: String(page.rating.level ?? page.rating.value ?? '').trim(),
      warnings: mergedWarnings,
      note: page.rating.note ? String(page.rating.note).trim() : null,
      gate: typeof page.rating.gate === 'boolean' ? page.rating.gate : null,
      meta: page.rating.meta !== undefined ? page.rating.meta : null,
      fromTag: false
    }
  }

  // 未显式声明 rating 时，从旧 tags（如 R0 / R15 / R18 / R18G）按最高分级提取
  let picked = null
  let pickedRaw = ''
  for (const tag of extractTagList(page.tags)) {
    const name = typeof tag === 'string' ? tag : tag?.name
    const matched = matchRatingTag(name)
    if (matched && (!picked || RATING_RANK[matched] > RATING_RANK[picked])) {
      picked = matched
      pickedRaw = String(name).trim()
    }
  }
  if (picked) {
    return {
      level: picked,
      raw: pickedRaw,
      warnings: extraWarnings,
      note: null,
      gate: null,
      fromTag: true
    }
  }

  return null
}

const normalizeLevelList = (raw, fallback) => {
  if (!Array.isArray(raw)) return fallback
  const out = []
  for (const item of raw) {
    const level = normalizeRatingLevel(item)
    if (level && !out.includes(level)) out.push(level)
  }
  return out
}

const isRatingScopeMatched = (doc, ratingCfg = {}) => {
  if (!doc?.rating || ratingCfg.enable === false) return false
  // 显式写了 front matter `rating` 的单篇文章始终生效；未显式写（仅从 tags 推导）则受 scope 约束
  if (!doc.rating.fromTag) return true
  const scope = ratingCfg.scope
  if (!Array.isArray(scope) || scope.length === 0) return true
  const mode = String(doc.mode || doc._content_mode || 'post').toLowerCase()
  return scope.map(s => String(s).trim().toLowerCase()).includes(mode)
}

const shouldShowRatingBadge = (doc, ratingCfg = {}) => {
  if (!isRatingScopeMatched(doc, ratingCfg)) return false
  const allowed = normalizeLevelList(ratingCfg.badge_levels, RATING_ORDER)
  return allowed.includes(doc.rating.level)
}

const shouldShowRatingBanner = (doc, ratingCfg = {}) => {
  if (!isRatingScopeMatched(doc, ratingCfg)) return false
  const allowed = normalizeLevelList(ratingCfg.banner_levels, ['teen', 'mature', 'adult', 'extreme'])
  return allowed.includes(doc.rating.level)
}

const shouldShowRatingGate = (doc, ratingCfg = {}) => {
  if (!isRatingScopeMatched(doc, ratingCfg)) return false
  if (doc.encrypted) return false
  if (doc.rating.gate === false) return false
  if (ratingCfg.gate === false) return false
  if (doc.rating.gate === true) return true
  const allowed = normalizeLevelList(ratingCfg.gate_levels, ['adult', 'extreme'])
  return allowed.includes(doc.rating.level)
}

const resolveAdultMetaContent = (doc, ratingCfg = {}) => {
  if (!isRatingScopeMatched(doc, ratingCfg)) return null
  if (doc.encrypted || doc.rating.meta === false || ratingCfg.meta === false) return null
  const adultLevels = normalizeLevelList(ratingCfg.adult_meta_levels, ['adult', 'extreme'])
  if (!adultLevels.includes(doc.rating.level)) return null
  const mode = doc.rating.meta || ratingCfg.meta || 'adult'
  return String(mode).toLowerCase() === 'rta'
    ? 'RTA-5042-1996-1400-1577-RTA'
    : 'adult'
}

module.exports = {
  RATING_ORDER,
  RATING_RANK,
  isRatingScopeMatched,
  isRatingTag,
  matchRatingTag,
  normalizeRatingLevel,
  normalizeWarnings,
  resolveAdultMetaContent,
  resolveRating,
  shouldShowRatingBadge,
  shouldShowRatingBanner,
  shouldShowRatingGate
}
