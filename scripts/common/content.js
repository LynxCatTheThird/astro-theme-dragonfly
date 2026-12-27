// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const yaml = require('js-yaml')

const ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg', '.ico',
  '.bmp', '.mp4', '.webm', '.mp3', '.ogg', '.wav', '.pdf'
])

const MODE_DEFAULTS = {
  post: {
    category_strategy: 'fallback',
    order_by: 'date',
    auto_series: false,
    show_in_home: true,
    show_in_archives: true,
    show_in_feed: true,
    show_in_sitemap: true,
    show_in_search: true,
    search_excerpt_length: 0
  },
  novel: {
    category_strategy: 'replace',
    order_by: 'filename',
    auto_series: true,
    show_in_home: false,
    show_in_archives: true,
    show_in_feed: true,
    show_in_sitemap: true,
    show_in_search: true,
    search_excerpt_length: 300
  },
  docs: {
    category_strategy: 'replace',
    order_by: 'filename',
    auto_series: true,
    show_in_home: false,
    show_in_archives: false,
    show_in_feed: false,
    show_in_sitemap: true,
    show_in_search: true,
    search_excerpt_length: 0
  }
}

const ZH_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
const ZH_UNITS = { 十: 10, 百: 100, 千: 1000 }

function parseChineseNumeral (raw) {
  if (!raw) return null
  const str = String(raw).trim()
  if (!str) return null
  if (/^\d+$/.test(str)) return Number(str)
  let total = 0
  let current = 0
  let matched = false
  for (const ch of str) {
    if (Object.prototype.hasOwnProperty.call(ZH_DIGITS, ch)) {
      current = ZH_DIGITS[ch]
      matched = true
    } else if (Object.prototype.hasOwnProperty.call(ZH_UNITS, ch)) {
      const unit = ZH_UNITS[ch]
      total += (current === 0 && unit === 10 && total === 0 ? 1 : current) * unit
      current = 0
      matched = true
    } else {
      break
    }
  }
  if (!matched) return null
  return total + current
}

/**
 * 解析章节/文档排序序号：支持显式 weight/order、阿拉伯数字前缀、中文章节序（第一章..第一百零五章）、序章/番外。
 */
function parseChapterOrder (filename, frontMatter = {}) {
  for (const key of ['order', 'weight']) {
    const val = frontMatter?.[key]
    if (val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val))) {
      return Number(val)
    }
  }
  const base = path.basename(String(filename || ''), path.extname(String(filename || ''))).trim()
  if (!base) return null
  if (/^(?:序|序章|楔子|引子|前言|导言|prologue|preface|intro)/i.test(base)) return 0
  if (/^(?:番外|后记|尾声|终章|附录|epilogue|appendix)/i.test(base)) return 99999

  const leadingNum = base.match(/^(\d+)(?:[\s._-]|$)/)
  if (leadingNum) return Number(leadingNum[1])

  const zhChap = base.match(/第([零〇一二两三四五六七八九十百千\d]+)[、,，与和]?[零〇一二两三四五六七八九十百千\d]*[章回节卷部篇话幕集]/)
  if (zhChap) {
    const parsed = parseChineseNumeral(zhChap[1])
    if (parsed !== null) return parsed
  }

  const enChap = base.match(/(?:ch|chapter|part|vol|episode|ep)[.\s_-]*(\d+)/i)
  if (enChap) return Number(enChap[1])

  return null
}

function normalizeSlashPath (raw) {
  return String(raw || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

function normalizeRule (rawRule = {}) {
  const mode = ['post', 'novel', 'docs'].includes(rawRule.mode) ? rawRule.mode : 'post'
  const defaults = MODE_DEFAULTS[mode]
  const rulePath = normalizeSlashPath(rawRule.path)
  const pickBool = (val, fb) => (val === undefined || val === null ? fb : Boolean(val))
  const catStrategy = ['replace', 'append', 'fallback'].includes(rawRule.category_strategy)
    ? rawRule.category_strategy
    : defaults.category_strategy
  const orderBy = ['filename', 'order', 'date'].includes(rawRule.order_by)
    ? rawRule.order_by
    : defaults.order_by

  return {
    path: rulePath,
    mode,
    url_prefix: rawRule.url_prefix !== undefined && rawRule.url_prefix !== null
      ? normalizeSlashPath(rawRule.url_prefix)
      : (mode === 'post' ? null : rulePath),
    root_category: rawRule.root_category ? String(rawRule.root_category).trim() : '',
    category_strategy: catStrategy,
    order_by: orderBy,
    auto_series: pickBool(rawRule.auto_series, defaults.auto_series),
    show_in_home: pickBool(rawRule.show_in_home, defaults.show_in_home),
    show_in_archives: pickBool(rawRule.show_in_archives, defaults.show_in_archives),
    show_in_feed: pickBool(rawRule.show_in_feed, defaults.show_in_feed),
    show_in_sitemap: pickBool(rawRule.show_in_sitemap, defaults.show_in_sitemap),
    show_in_search: pickBool(rawRule.show_in_search, defaults.show_in_search),
    search_excerpt_length: (rawRule.search_excerpt_length === undefined || rawRule.search_excerpt_length === null)
      ? defaults.search_excerpt_length
      : Math.max(0, Math.floor(Number(rawRule.search_excerpt_length) || 0))
  }
}

function normalizeContentConfig (themeConfig = {}) {
  const raw = themeConfig?.content || {}
  const defaultMode = ['post', 'novel', 'docs'].includes(raw.default_mode) ? raw.default_mode : 'post'
  const rules = Array.isArray(raw.rules)
    ? raw.rules
      .filter(r => r && typeof r === 'object')
      .map(normalizeRule)
      .sort((a, b) => b.path.length - a.path.length)
    : []
  const defaultRule = normalizeRule({
    path: '',
    mode: defaultMode,
    root_category: raw.root_category || '',
    category_strategy: raw.category_strategy,
    order_by: raw.order_by,
    auto_series: raw.auto_series,
    show_in_home: raw.show_in_home,
    show_in_archives: raw.show_in_archives,
    show_in_feed: raw.show_in_feed,
    show_in_sitemap: raw.show_in_sitemap,
    show_in_search: raw.show_in_search,
    search_excerpt_length: raw.search_excerpt_length
  })

  return {
    default_mode: defaultMode,
    leaf_bundle: raw.leaf_bundle !== false,
    strip_date_prefix: Boolean(raw.strip_date_prefix),
    defaultRule,
    rules
  }
}

function stripPostsAndLocalePrefix (sourcePath, localeCodes = []) {
  let rel = normalizeSlashPath(sourcePath)
  if (rel.startsWith('_posts/')) rel = rel.slice('_posts/'.length)
  else if (rel.startsWith('_drafts/')) rel = rel.slice('_drafts/'.length)

  let localePrefix = ''
  if (localeCodes.length) {
    const firstSeg = rel.split('/')[0]
    const matched = localeCodes.find(code => code.toLowerCase() === firstSeg.toLowerCase())
    if (matched && rel.includes('/')) {
      localePrefix = firstSeg
      rel = rel.slice(firstSeg.length + 1)
    }
  }
  return { rel, localePrefix }
}

function matchContentRule (relPath, contentConfig) {
  const clean = normalizeSlashPath(relPath)
  for (const rule of contentConfig.rules) {
    if (!rule.path) continue
    if (clean === rule.path || clean.startsWith(`${rule.path}/`)) {
      const subRel = clean === rule.path ? '' : clean.slice(rule.path.length + 1)
      return { rule, subRel }
    }
  }
  return { rule: contentConfig.defaultRule, subRel: clean }
}

function readDirectoryMeta (absDir, cache) {
  if (cache.has(absDir)) return cache.get(absDir)
  let meta = {}
  const metaYml = path.join(absDir, '_meta.yml')
  const indexMd = path.join(absDir, '_index.md')

  try {
    if (fs.existsSync(metaYml)) {
      const raw = fs.readFileSync(metaYml, 'utf8')
      const parsed = raw.trim() ? yaml.load(raw) : null
      if (parsed && typeof parsed === 'object') meta = parsed
    } else if (fs.existsSync(indexMd)) {
      const raw = fs.readFileSync(indexMd, 'utf8')
      const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
      if (fmMatch && fmMatch[1].trim()) {
        const parsed = yaml.load(fmMatch[1])
        if (parsed && typeof parsed === 'object') meta = parsed
      }
    }
  } catch {
    meta = {}
  }
  cache.set(absDir, meta)
  return meta
}

function resolvePostStructure ({ sourcePath, fullSource, contentConfig, localeCodes = [], metaCache = new Map() }) {
  const { rel, localePrefix } = stripPostsAndLocalePrefix(sourcePath, localeCodes)
  const { rule, subRel } = matchContentRule(rel, contentConfig)
  const segments = subRel.split('/').filter(Boolean)
  if (!segments.length) return null

  const rawFile = segments[segments.length - 1]
  const ext = path.extname(rawFile)
  let fileBase = rawFile.slice(0, ext ? -ext.length : rawFile.length)
  let dirSegments = segments.slice(0, -1)
  let isLeafBundle = false

  if (contentConfig.leaf_bundle && fileBase.toLowerCase() === 'index' && dirSegments.length > 0) {
    isLeafBundle = true
    fileBase = dirSegments[dirSegments.length - 1]
    dirSegments = dirSegments.slice(0, -1)
  }

  let slug = fileBase
  if (contentConfig.strip_date_prefix) {
    const stripped = slug.replace(/^\d{4}-\d{2}-\d{2}-/, '')
    if (stripped) slug = stripped
  }

  // 解析每层目录的 _meta.yml 或 Hugo _index.md 元信息。
  const dirInfos = []
  const sourceBaseDir = fullSource
    ? path.dirname(isLeafBundle ? path.dirname(fullSource) : fullSource)
    : ''
  const totalDirs = dirSegments.length
  for (let i = 0; i < totalDirs; i++) {
    const segName = dirSegments[i]
    let meta = {}
    if (sourceBaseDir) {
      const upCount = totalDirs - 1 - i
      const absDir = upCount > 0 ? path.resolve(sourceBaseDir, '../'.repeat(upCount)) : sourceBaseDir
      meta = readDirectoryMeta(absDir, metaCache)
    }
    dirInfos.push({
      raw: segName,
      title: meta.title ? String(meta.title).trim() : segName,
      slug: meta.slug ? normalizeSlashPath(meta.slug) : segName,
      order: meta.order ?? meta.weight ?? null
    })
  }

  const folderCategories = [
    ...(rule.root_category ? [rule.root_category] : []),
    ...dirInfos.map(d => d.title)
  ]

  let folderPermalink = null
  if (rule.mode === 'novel' || rule.mode === 'docs' || (rule.url_prefix && rule.path)) {
    const urlParts = [
      ...(rule.url_prefix ? [rule.url_prefix] : []),
      ...dirInfos.map(d => d.slug),
      slug
    ].filter(Boolean)
    if (urlParts.length) folderPermalink = `${urlParts.join('/')}/`
  }

  return {
    rule,
    localePrefix,
    rel,
    subRel,
    dirInfos,
    folderCategories,
    folderPermalink,
    fileBase,
    slug,
    isLeafBundle,
    bundleDir: isLeafBundle && fullSource ? path.dirname(fullSource) : ''
  }
}

function collectBundleAssets (bundleDir) {
  if (!bundleDir || !fs.existsSync(bundleDir)) return []
  const results = []
  const walk = (dir, relBase = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue
      const full = path.join(dir, entry.name)
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        walk(full, rel)
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase()
        if (ASSET_EXTENSIONS.has(ext)) {
          results.push({ full, rel })
        }
      }
    }
  }
  walk(bundleDir)
  return results
}

function rewriteBundleRelativeUrls (html, postPath, assetRelSet) {
  if (!html || !assetRelSet || assetRelSet.size === 0) return html
  const basePath = `/${normalizeSlashPath(postPath)}/`
  return html.replace(/(\b(?:src|href|poster)\s*=\s*["'])(?:\.\/)?([^"':?#]+)(["'])/gi, (full, prefix, target, suffix) => {
    const clean = normalizeSlashPath(target)
    if (assetRelSet.has(clean)) {
      return `${prefix}${basePath}${clean}${suffix}`
    }
    return full
  })
}

function cleanMarkdownForSearch (raw) {
  return String(raw || '')
    .replace(/^import\s+[\s\S]*?;?\s*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/:::[^\r\n]*/g, ' ')
    .replace(/[*_`~>#|\[\]()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 解析搜索索引正文：
 * - maxLen === 0：输出清洗后的完整正文；
 * - maxLen > 0：若作者在 Front Matter 配置了 description，优先使用清洗后的 description；否则截取清洗后正文前 maxLen 字。
 */
function resolveSearchText (rawBody, description = '', maxLen = 0) {
  const limit = Math.max(0, Math.floor(Number(maxLen) || 0))
  if (limit > 0) {
    const descClean = cleanMarkdownForSearch(description)
    if (descClean) return descClean
    const bodyClean = cleanMarkdownForSearch(rawBody)
    return bodyClean.length <= limit ? bodyClean : bodyClean.slice(0, limit).trimEnd()
  }
  return cleanMarkdownForSearch(rawBody)
}

module.exports = {
  MODE_DEFAULTS,
  parseChineseNumeral,
  parseChapterOrder,
  normalizeContentConfig,
  matchContentRule,
  resolvePostStructure,
  collectBundleAssets,
  rewriteBundleRelativeUrls,
  cleanMarkdownForSearch,
  resolveSearchText
}
