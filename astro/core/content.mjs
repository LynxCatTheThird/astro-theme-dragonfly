// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro 纯内存内容图谱与多语言/多模式索引（零 Warehouse，零全局状态污染）。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { getCollection } from 'astro:content'
import * as yaml from 'js-yaml'
import { getBaseConfig, getLocaleBundle, getTranslator, THEME_DIR, urlFor, fullUrlFor } from './config.mjs'

const require = createRequire(import.meta.url)
const { parseChapterOrder, normalizeContentConfig, resolveSearchText } = require(path.join(THEME_DIR, 'scripts', 'common', 'content.js'))
const { resolveAiNotice } = require(path.join(THEME_DIR, 'scripts', 'common', 'ai_notice.js'))
const { resolveRating, isRatingTag } = require(path.join(THEME_DIR, 'scripts', 'common', 'rating.js'))
const { resolveCoAuthors } = require(path.join(THEME_DIR, 'scripts', 'common', 'co_authors.js'))
const { isAiLevelTag, shouldHideAiTags } = require(path.join(THEME_DIR, 'scripts', 'common', 'tags.js'))
const { getRelatedPosts, resolvePostPagination } = require(path.join(THEME_DIR, 'scripts', 'common', 'related.js'))
const { analyzeHtmlWords, formatWordCount, estimateReadingMinutes } = require(path.join(THEME_DIR, 'scripts', 'common', 'wordcount.js'))
const { encryptPayloadAsync, renderLockBox, normalizeCacheTtl, normalizeIterations } = require(path.join(THEME_DIR, 'scripts', 'common', 'encrypt.js'))
const { localePrefix } = require(path.join(THEME_DIR, 'scripts', 'common', 'i18n.js'))

const ROOT = process.cwd()
const CONTENT_DIR = path.join(ROOT, 'src', 'content')
const PRIVATE_CONTENT_DIR = path.join(ROOT, 'private', 'content')

function toArray (v) {
  if (!v) return []
  return Array.isArray(v) ? v.map(String).filter(Boolean) : [String(v)]
}

function readDirMeta (absDir, cache) {
  if (cache.has(absDir)) return cache.get(absDir)
  let meta = null
  for (const name of ['_meta.yml', '_meta.yaml', '_index.md']) {
    const full = path.join(absDir, name)
    if (!fs.existsSync(full)) continue
    try {
      const raw = fs.readFileSync(full, 'utf8')
      if (name.endsWith('.md')) {
        const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
        if (m && m[1].trim()) meta = yaml.load(m[1]) || null
      } else if (raw.trim()) {
        meta = yaml.load(raw) || null
      }
      if (meta) break
    } catch {}
  }
  cache.set(absDir, meta)
  return meta
}

function makeExcerpt (rawBody, maxLen = 220) {
  if (!rawBody) return ''
  const clean = String(rawBody)
    .replace(/^import\s+[\s\S]*?;?\s*$/gm, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/:::[^\r\n]*/g, '')
    .replace(/[*_`~>#|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (clean.length <= maxLen) return clean
  return clean.slice(0, maxLen).trimEnd() + '…'
}

function estimateMarkdownWords (rawBody) {
  if (!rawBody) return { cjk: 0, words: 0, total: 0 }
  const cleaned = String(rawBody)
    .replace(/^import\s+[\s\S]*?;?\s*$/gm, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
  return analyzeHtmlWords(cleaned)
}

function resolveAbbrlink (entry) {
  if (entry.data.abbrlink) return String(entry.data.abbrlink).trim()
  return crypto.createHash('sha1').update(entry.id).digest('hex').slice(0, 8)
}

const dateFormatterCache = new Map()
function getDateFormatter (tz) {
  let fmt = dateFormatterCache.get(tz)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    })
    dateFormatterCache.set(tz, fmt)
  }
  return fmt
}

function formatDate (d, format = 'YYYY-MM-DD', timezone) {
  if (!d) return ''
  const date = d instanceof Date ? d : new Date(d)
  if (!Number.isFinite(date.getTime())) return ''
  const tz = timezone || getBaseConfig().site?.timezone || 'Asia/Shanghai'
  try {
    const parts = getDateFormatter(tz).formatToParts(date)
    let y = '', m = '', day = '', hh = '', mm = '', ss = ''
    for (const p of parts) {
      if (p.type === 'year') y = p.value
      else if (p.type === 'month') m = p.value
      else if (p.type === 'day') day = p.value
      else if (p.type === 'hour') hh = p.value === '24' ? '00' : p.value
      else if (p.type === 'minute') mm = p.value
      else if (p.type === 'second') ss = p.value
    }
    if (format === 'YYYY-MM-DD') return `${y}-${m}-${day}`
    return String(format || 'YYYY-MM-DD')
      .replace('YYYY', y)
      .replace('MM', m)
      .replace('DD', day)
      .replace('HH', hh)
      .replace('mm', mm)
      .replace('ss', ss)
  } catch {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }
}

function formatMonthLabel (year, month, lang) {
  const m2 = String(month).padStart(2, '0')
  if (String(lang).toLowerCase().startsWith('zh')) return `${year} 年 ${m2} 月`
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  return `${names[month - 1] || m2} ${year}`
}

let cachedGraph = null
let cachedGraphPromise = null

export async function getContentGraph () {
  if (!import.meta.env?.DEV) {
    if (cachedGraph) return cachedGraph
    if (cachedGraphPromise) return cachedGraphPromise
  }

  const buildPromise = (async () => {
  const { site, theme, i18n } = getBaseConfig()
  const rawPosts = await getCollection('posts')
  let rawNovels = []
  try { rawNovels = await getCollection('novels') } catch {}
  let rawDocs = []
  try { rawDocs = await getCollection('docs') } catch {}
  const rawPages = await getCollection('pages')
  const dirMetaCache = new Map()
  const hideAi = shouldHideAiTags(theme)
  const hideRatingTags = theme.notice?.rating?.enable !== false && theme.notice?.rating?.hide_tags !== false

  const allDocs = []
  const allPages = []
  const translationsByKey = new Map()

  const registerTranslation = (key, lang, doc) => {
    if (!key) return
    if (!translationsByKey.has(key)) translationsByKey.set(key, new Map())
    translationsByKey.get(key).set(lang, doc)
  }

  const localeCodeByDir = new Map()
  for (const loc of i18n.locales) {
    localeCodeByDir.set(loc.code.toLowerCase(), loc.code)
    if (loc.prefix) localeCodeByDir.set(loc.prefix.replace(/\/+$/, '').toLowerCase(), loc.code)
  }
  const localeDirPattern = new RegExp(`^(?:${[...localeCodeByDir.keys()].map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})/`, 'i')
  const excerptMethod = theme.home?.excerpt?.method
  const excerptMaxLen = Math.max(80, Number(theme.home?.excerpt?.length) || 220)
  const resolveDocExcerpt = (description, body, encrypted) => {
    if (encrypted || excerptMethod === false) return ''
    const desc = description || ''
    if (excerptMethod === 1) return desc
    if (excerptMethod === 3) return makeExcerpt(body, excerptMaxLen)
    return desc || makeExcerpt(body, excerptMaxLen)
  }
  const defaultCoverCfg = theme.cover?.default_cover
  const resolveDocCover = (rawCover, seedId) => {
    if (rawCover === false) return null
    if (typeof rawCover === 'string' && rawCover.trim()) return rawCover.trim()
    if (Array.isArray(defaultCoverCfg) && defaultCoverCfg.length > 0) {
      let h = 0
      const str = String(seedId || '')
      for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0
      const picked = defaultCoverCfg[Math.abs(h) % defaultCoverCfg.length]
      return typeof picked === 'string' && picked.trim() ? picked.trim() : null
    }
    if (typeof defaultCoverCfg === 'string' && defaultCoverCfg.trim()) return defaultCoverCfg.trim()
    return null
  }
  const localeConfigCache = new Map()
  const getCachedLocaleContentCfg = lang => {
    let cfg = localeConfigCache.get(lang)
    if (!cfg) {
      const bundle = getLocaleBundle(lang)
      cfg = normalizeContentConfig(bundle.theme)
      localeConfigCache.set(lang, cfg)
    }
    return cfg
  }

  // 1. 博文集合（posts）
  for (const entry of rawPosts) {
    if (entry.data.published === false) continue
    const idNorm = entry.id.replace(/\\/g, '/')
    const firstSeg = idNorm.split('/')[0].toLowerCase()
    const lang = entry.data.lang || localeCodeByDir.get(firstSeg) || i18n.defaultLang
    const contentCfg = getCachedLocaleContentCfg(lang)
    const abbrlink = resolveAbbrlink(entry)
    const pref = localePrefix(lang, i18n)
    const url = `/${pref}article/${abbrlink}/`

    const rawCats = toArray(entry.data.categories)
    const rootCat = contentCfg.defaultRule?.root_category || ''
    const categories = rootCat && rawCats[0] !== rootCat
      ? [rootCat, ...rawCats]
      : (rawCats.length ? rawCats : (rootCat ? [rootCat] : []))

    const rawTags = toArray(entry.data.tags)
    const visibleTags = rawTags.filter(t => (!hideAi || !isAiLevelTag(t)) && (!hideRatingTags || !isRatingTag(t)))
    const aiNotice = resolveAiNotice({ ai: entry.data.ai, tags: rawTags })
    const rating = resolveRating({
      rating: entry.data.rating,
      warnings: entry.data.warnings,
      content_warnings: entry.data.content_warnings,
      tags: rawTags
    })
    const coAuthors = resolveCoAuthors({ co_authors: entry.data.co_authors })
    const encrypted = Boolean(entry.data.password && String(entry.data.password).trim())
    const wordStats = estimateMarkdownWords(entry.body)
    const date = entry.data.date || new Date(0)
    const updated = entry.data.updated || entry.data.lastmod || date
    const translationKey = entry.data.translation_key || `post:${idNorm.replace(localeDirPattern, '')}`

    const doc = {
      kind: 'post',
      mode: 'post',
      _content_mode: 'post',
      id: entry.id,
      entry,
      lang,
      abbrlink,
      path: url.replace(/^\/+/, ''),
      url,
      title: entry.data.title || 'Untitled',
      date,
      updated,
      description: encrypted ? '' : (entry.data.description || ''),
      excerpt: resolveDocExcerpt(entry.data.description, entry.body, encrypted),
      cover: resolveDocCover(entry.data.cover, entry.id),
      top_img: entry.data.top_img,
      categories,
      tags: visibleTags,
      rawTags,
      series: entry.data.series ? String(entry.data.series).trim() : '',
      _content_order: typeof entry.data.order === 'number' ? entry.data.order : (typeof entry.data.weight === 'number' ? entry.data.weight : null),
      aiNotice,
      rating,
      coAuthors,
      encrypted,
      encrypt: encrypted,
      password: entry.data.password ? String(entry.data.password) : null,
      hidden: Boolean(entry.data.hidden),
      unlisted: Boolean(encrypted && theme.encrypt?.unlisted),
      sticky: Number(entry.data.sticky || entry.data.top || 0),
      showInHome: true,
      showInArchives: true,
      showInFeed: !encrypted,
      showInSearch: !encrypted,
      showInSitemap: !encrypted,
      searchExcerptLength: contentCfg.defaultRule?.search_excerpt_length || 0,
      wordCount: wordStats.total,
      wordCountText: formatWordCount(wordStats.total),
      readingMinutes: estimateReadingMinutes(wordStats),
      translationKey,
      rawBody: encrypted ? '' : (entry.body || '')
    }

    allDocs.push(doc)
    registerTranslation(translationKey, lang, doc)
  }

  // 2. 目录树驱动集合（novels / docs：自动推导分类、URL、排序序号与侧栏系列）
  const themeContentCfg = normalizeContentConfig(theme)
  const indexDirectoryCollection = (entries, { kind, mode, rule, diskBase }) => {
    const diskBases = (Array.isArray(diskBase) ? diskBase : [diskBase]).map(b => path.resolve(b))
    for (const entry of entries) {
      if (entry.data.published === false) continue
      // entry.filePath 保留原始大小写与扩展名，用于准确还原中文目录与文件名（同时支持 src/content 与 private/content）
      const resolvedFile = entry.filePath ? path.resolve(ROOT, entry.filePath) : ''
      const activeBase = resolvedFile
        ? (diskBases.find(b => resolvedFile.startsWith(b + path.sep) || resolvedFile === b) || diskBases[0])
        : diskBases[0]
      const relFromBase = resolvedFile
        ? path.relative(activeBase, resolvedFile).replace(/\\/g, '/')
        : entry.id.replace(/\\/g, '/')
      const segs = relFromBase.split('/').filter(Boolean)
      const fileName = segs.pop() || ''
      const fileBase = fileName.replace(/\.(md|mdx)$/i, '')

      const lang = entry.data.lang || i18n.defaultLang
      const dirInfos = []
      let curDir = activeBase
      for (const seg of segs) {
        curDir = path.join(curDir, seg)
        const meta = readDirMeta(curDir, dirMetaCache)
        dirInfos.push({
          raw: seg,
          title: (meta?.title && String(meta.title).trim()) || seg,
          slug: (meta?.slug && String(meta.slug).trim()) || seg
        })
      }

      const urlPrefix = String(rule.url_prefix || kind).replace(/^\/+|\/+$/g, '')
      const slugParts = [urlPrefix, ...dirInfos.map(d => d.slug), fileBase]
      const relSlug = [...dirInfos.map(d => d.slug), fileBase].join('/')
      const url = `/${slugParts.join('/')}/`

      const categories = []
      if (rule.root_category) categories.push(rule.root_category)
      for (const d of dirInfos) categories.push(d.title)

      const rawTags = toArray(entry.data.tags)
      const visibleTags = rawTags.filter(t => (!hideAi || !isAiLevelTag(t)) && (!hideRatingTags || !isRatingTag(t)))
      const rating = resolveRating({
        rating: entry.data.rating,
        warnings: entry.data.warnings,
        content_warnings: entry.data.content_warnings,
        tags: rawTags
      })
      const order = parseChapterOrder(fileBase, entry.data)
      const series = entry.data.series
        ? String(entry.data.series).trim()
        : (rule.auto_series !== false && dirInfos.length ? dirInfos[dirInfos.length - 1].title : '')
      const encrypted = Boolean(entry.data.password && String(entry.data.password).trim())
      const wordStats = estimateMarkdownWords(entry.body)
      const date = entry.data.date || new Date(0)
      const updated = entry.data.updated || entry.data.lastmod || date
      const translationKey = entry.data.translation_key || `${mode}:${relSlug}`
      const searchExcerptLen = Number(rule.search_excerpt_length) || 0

      const doc = {
        kind,
        mode,
        _content_mode: mode,
        id: entry.id,
        entry,
        lang,
        ...(kind === 'novel' ? { novelSlug: relSlug } : { docSlug: relSlug }),
        path: url.replace(/^\/+/, ''),
        url,
        title: entry.data.title || fileBase,
        date,
        updated,
        description: encrypted ? '' : (entry.data.description || ''),
        excerpt: resolveDocExcerpt(entry.data.description, entry.body, encrypted),
        cover: resolveDocCover(entry.data.cover, entry.id),
        top_img: entry.data.top_img,
        categories,
        tags: visibleTags,
        rawTags,
        series,
        _content_order: order,
        aiNotice: resolveAiNotice({ ai: entry.data.ai, tags: rawTags }),
        rating,
        coAuthors: resolveCoAuthors({ co_authors: entry.data.co_authors }),
        encrypted,
        encrypt: encrypted,
        password: entry.data.password ? String(entry.data.password) : null,
        hidden: Boolean(entry.data.hidden),
        unlisted: Boolean(encrypted && theme.encrypt?.unlisted),
        sticky: 0,
        showInHome: rule.show_in_home === true,
        showInArchives: rule.show_in_archives !== false,
        showInFeed: !encrypted && rule.show_in_feed !== false,
        showInSearch: !encrypted && rule.show_in_search !== false,
        showInSitemap: !encrypted && rule.show_in_sitemap !== false,
        searchExcerptLength: searchExcerptLen,
        wordCount: wordStats.total,
        wordCountText: formatWordCount(wordStats.total),
        readingMinutes: estimateReadingMinutes(wordStats),
        translationKey,
        rawBody: encrypted
          ? ''
          : (searchExcerptLen > 0 ? resolveSearchText(entry.body, entry.data.description, searchExcerptLen) : (entry.body || ''))
      }

      allDocs.push(doc)
      registerTranslation(translationKey, lang, doc)
    }
  }

  const novelsRule = (themeContentCfg.rules || []).find(r => r.mode === 'novel') || {
    url_prefix: 'novels',
    root_category: '小说',
    show_in_home: false,
    show_in_archives: true,
    show_in_feed: true,
    show_in_search: true,
    search_excerpt_length: 300,
    auto_series: true
  }
  indexDirectoryCollection(rawNovels, {
    kind: 'novel',
    mode: 'novel',
    rule: novelsRule,
    diskBase: [path.join(PRIVATE_CONTENT_DIR, 'novels'), path.join(CONTENT_DIR, 'novels')]
  })

  const docsRule = (themeContentCfg.rules || []).find(r => r.mode === 'docs') || {
    url_prefix: 'docs',
    root_category: '文档',
    show_in_home: false,
    show_in_archives: false,
    show_in_feed: false,
    show_in_sitemap: true,
    show_in_search: true,
    search_excerpt_length: 0,
    auto_series: true
  }
  indexDirectoryCollection(rawDocs, {
    kind: 'docs',
    mode: 'docs',
    rule: docsRule,
    diskBase: [path.join(PRIVATE_CONTENT_DIR, 'docs'), path.join(CONTENT_DIR, 'docs')]
  })

  // 3. 独立页面（about / link / policy / policy/ai）
  for (const entry of rawPages) {
    const idNorm = entry.id.replace(/\\/g, '/')
    const firstSeg = idNorm.split('/')[0].toLowerCase()
    const lang = entry.data.lang || localeCodeByDir.get(firstSeg) || i18n.defaultLang
    const routeSlug = (entry.data.route_slug || idNorm.replace(localeDirPattern, '')).replace(/^\/+|\/+$/g, '')
    const pref = localePrefix(lang, i18n)
    const url = `/${pref}${routeSlug}/`
    const translationKey = entry.data.translation_key || `page:${routeSlug}`

    const pageDoc = {
      kind: 'page',
      id: entry.id,
      entry,
      lang,
      routeSlug,
      path: url.replace(/^\/+/, ''),
      url,
      title: entry.data.title || routeSlug,
      type: entry.data.type || '',
      card: entry.data.card,
      aside: entry.data.aside,
      hidden: Boolean(entry.data.hidden),
      encrypted: Boolean(entry.data.password && String(entry.data.password).trim()),
      date: entry.data.date || new Date(0),
      updated: entry.data.updated || entry.data.date || new Date(0),
      description: entry.data.description || '',
      top_img: entry.data.top_img,
      comments: entry.data.comments,
      translationKey
    }

    allPages.push(pageDoc)
    registerTranslation(translationKey, lang, pageDoc)
  }

  // 4. 按语言构建独立索引（首页流、归档、分类树、标签表、系列表、统计）
  const byLocale = new Map()
  for (const loc of i18n.locales) {
    const lang = loc.code
    const pref = localePrefix(lang, i18n)
    const allLocaleDocs = allDocs
      .filter(d => d.lang === lang)
      .sort((a, b) => (b.sticky - a.sticky) || (b.date.valueOf() - a.date.valueOf()) || a.url.localeCompare(b.url))
    const docs = allLocaleDocs.filter(d => !d.hidden && !d.unlisted)

    const homeDocs = docs.filter(d => d.showInHome)
    const archiveDocs = docs
      .filter(d => d.showInArchives)
      .sort((a, b) => b.date.valueOf() - a.date.valueOf() || a.url.localeCompare(b.url))

    // 按语言隔离构建层级分类树
    const catByPathKey = new Map()
    const catPostSets = new Map()
    const catDirectSets = new Map()
    const catRoots = []
    for (const doc of docs) {
      let parentNode = null
      const acc = []
      for (const name of doc.categories) {
        acc.push(name)
        const key = acc.join('/')
        let node = catByPathKey.get(key)
        if (!node) {
          node = {
            name,
            slugPath: key,
            url: `/${pref}categories/${key}/`,
            parent: parentNode ? parentNode.slugPath : null,
            children: [],
            posts: [],
            directPosts: []
          }
          catByPathKey.set(key, node)
          catPostSets.set(node, new Set())
          catDirectSets.set(node, new Set())
          if (parentNode) parentNode.children.push(node)
          else catRoots.push(node)
        }
        const postSet = catPostSets.get(node)
        if (!postSet.has(doc)) {
          postSet.add(doc)
          node.posts.push(doc)
        }
        parentNode = node
      }
      if (parentNode) {
        const directSet = catDirectSets.get(parentNode)
        if (!directSet.has(doc)) {
          directSet.add(doc)
          parentNode.directPosts.push(doc)
        }
      }
    }

    const sortPostsInCat = arr => arr.sort((a, b) => {
      const ha = typeof a._content_order === 'number'
      const hb = typeof b._content_order === 'number'
      if (ha && hb && a._content_order !== b._content_order) return a._content_order - b._content_order
      if (ha !== hb) return ha ? -1 : 1
      return b.date.valueOf() - a.date.valueOf() || a.title.localeCompare(b.title)
    })
    const sortCatNodes = nodes => {
      nodes.sort((a, b) => a.name.localeCompare(b.name))
      for (const n of nodes) {
        sortPostsInCat(n.posts)
        sortPostsInCat(n.directPosts)
        sortCatNodes(n.children)
      }
    }
    sortCatNodes(catRoots)

    // 标签集合
    const tagMap = new Map()
    for (const doc of docs) {
      for (const tag of doc.tags) {
        let entry = tagMap.get(tag)
        if (!entry) {
          entry = { name: tag, url: `/${pref}tags/${tag}/`, posts: [] }
          tagMap.set(tag, entry)
        }
        entry.posts.push(doc)
      }
    }
    const tags = [...tagMap.values()].sort((a, b) => b.posts.length - a.posts.length || a.name.localeCompare(b.name))

    // 归档按年/月分桶
    const archiveByYear = new Map()
    const archiveMonths = []
    const monthBucket = new Map()
    for (const doc of archiveDocs) {
      const y = doc.date.getFullYear()
      const m = doc.date.getMonth() + 1
      if (!archiveByYear.has(y)) archiveByYear.set(y, [])
      archiveByYear.get(y).push(doc)
      const mk = `${y}/${String(m).padStart(2, '0')}`
      if (!monthBucket.has(mk)) {
        monthBucket.set(mk, {
          key: mk,
          year: y,
          month: m,
          label: formatMonthLabel(y, m, lang),
          url: `/${pref}archives/${mk}/`,
          posts: []
        })
      }
      monthBucket.get(mk).posts.push(doc)
    }
    for (const item of monthBucket.values()) archiveMonths.push(item)
    archiveMonths.sort((a, b) => b.year - a.year || b.month - a.month)

    // 系列分组（按 _content_order 升序优先）
    const seriesMap = new Map()
    for (const doc of docs) {
      if (!doc.series) continue
      if (!seriesMap.has(doc.series)) seriesMap.set(doc.series, [])
      seriesMap.get(doc.series).push(doc)
    }
    for (const arr of seriesMap.values()) sortPostsInCat(arr)

    const totalWords = docs.reduce((s, d) => s + (d.wordCount || 0), 0)

    byLocale.set(lang, {
      lang,
      prefix: pref,
      allLocaleDocs,
      docs,
      homeDocs,
      archiveDocs,
      archiveByYear,
      archiveMonths,
      catRoots,
      catByPathKey,
      categories: [...catByPathKey.values()],
      tags,
      tagMap,
      seriesMap,
      totalWords,
      totalWordsText: formatWordCount(totalWords),
      pages: allPages.filter(p => p.lang === lang)
    })
  }

  // 加载数据文件（优先读取私有仓库 private/content/data/，缺省回退至 src/content/data/）
  const readDataYaml = (fileName, fallback) => {
    const candidates = [
      path.join(PRIVATE_CONTENT_DIR, 'data', fileName),
      path.join(CONTENT_DIR, 'data', fileName)
    ]
    const fullPath = candidates.find(p => fs.existsSync(p))
    if (!fullPath) return fallback
    try {
      const text = fs.readFileSync(fullPath, 'utf8')
      const parsed = text.trim() ? yaml.load(text) : null
      return parsed ?? fallback
    } catch {
      return fallback
    }
  }
  const rawLink = readDataYaml('link.yml', [])
  const flinkData = Array.isArray(rawLink) ? rawLink : []
  const rawWidget = readDataYaml('widget.yml', null)
  const widgetData = rawWidget && typeof rawWidget === 'object' ? rawWidget : { top: [], bottom: [] }
  const rawShuoshuo = readDataYaml('shuoshuo.yml', [])
  const shuoshuoData = Array.isArray(rawShuoshuo) ? rawShuoshuo : []

  const graph = {
    site,
    theme,
    i18n,
    allDocs,
    allPages,
    byLocale,
    translationsByKey,
    flinkData,
    widgetData,
    shuoshuoData
  }
  if (!import.meta.env?.DEV) cachedGraph = graph
  return graph
  })()

  if (!import.meta.env?.DEV) {
    cachedGraphPromise = buildPromise.catch(err => {
      cachedGraphPromise = null
      throw err
    })
  }
  return buildPromise
}

export async function getLocaleData (lang) {
  const graph = await getContentGraph()
  return graph.byLocale.get(lang) || graph.byLocale.get(graph.i18n.defaultLang)
}

export async function getSwitcherLocales ({ currentLang, currentPath = '/', translationKey = null }) {
  const graph = await getContentGraph()
  const { i18n } = graph
  if (!i18n.enable) return []

  // 标准系统路由（首页、分类总览、标签总览、归档总览）直接按语言前缀互跳
  const curPref = localePrefix(currentLang, i18n)
  const stripped = String(currentPath || '/').replace(/^\/+/, '')
  const cleanRel = curPref && stripped.startsWith(curPref) ? stripped.slice(curPref.length) : stripped
  const isSystemOverview = cleanRel === '' || cleanRel === 'categories/' || cleanRel === 'tags/' || cleanRel === 'archives/'

  const mapped = i18n.locales.map(loc => {
    const isCurrent = loc.code === currentLang
    const pref = localePrefix(loc.code, i18n)
    let href = `/${pref}`
    let translated = true

    if (isCurrent) {
      href = currentPath
    } else if (translationKey && graph.translationsByKey.has(translationKey)) {
      const hit = graph.translationsByKey.get(translationKey).get(loc.code)
      if (hit) {
        href = hit.url
      } else {
        translated = false
        href = `/${pref}`
      }
    } else if (isSystemOverview) {
      href = `/${pref}${cleanRel}`
    } else {
      translated = false
      href = `/${pref}`
    }

    return {
      code: loc.code,
      label: loc.label,
      hreflang: loc.hreflang,
      href,
      isCurrent,
      translated
    }
  })

  if (i18n.missingTranslation === 'hide') {
    return mapped.filter(item => item.isCurrent || item.translated)
  }
  return mapped
}

export async function getHreflangLinks ({ currentLang, currentPath = '/', translationKey = null }) {
  const items = await getSwitcherLocales({ currentLang, currentPath, translationKey })
  const valid = items.filter(i => i.translated || i.isCurrent)
  if (valid.length < 2) return []
  const { i18n } = getBaseConfig()
  const out = valid.map(i => ({ hreflang: i.hreflang, href: fullUrlFor(i.href) }))
  const def = valid.find(i => i.code === i18n.defaultLang) || valid[0]
  if (def) out.push({ hreflang: 'x-default', href: fullUrlFor(def.href) })
  return out
}

export async function getPostPagination (doc, lang) {
  const localeData = await getLocaleData(lang)
  const { theme } = getLocaleBundle(lang)
  return resolvePostPagination(doc, localeData.docs, theme)
}

export async function getRelatedForPost (doc, lang) {
  const localeData = await getLocaleData(lang)
  const { theme } = getLocaleBundle(lang)
  if (doc.encrypted && theme.encrypt?.noindex !== false) return []
  return getRelatedPosts(doc, localeData.docs, theme)
}

export async function encryptRenderedPost (doc, rawHtml, tocHtml, lang) {
  const { theme } = getLocaleBundle(lang)
  const cfg = theme.encrypt || {}
  const t = getTranslator(lang)
  const postKey = doc.path || doc.url

  const envelope = await encryptPayloadAsync(
    { v: 1, html: rawHtml, toc: tocHtml || '' },
    {
      password: doc.password,
      scope: 'post',
      canonicalId: postKey,
      stableSalt: Boolean(cfg.stable_salt),
      iterations: normalizeIterations(cfg.kdf_iterations)
    }
  )

  const labels = {
    abstract: doc.entry?.data?.abstract || cfg.abstract || t('encrypt.abstract'),
    message: doc.entry?.data?.message || cfg.message || t('encrypt.message'),
    wrong_pass_message: doc.entry?.data?.wrong_pass_message || cfg.wrong_pass_message || t('encrypt.wrong_pass_message'),
    submit: t('encrypt.submit'),
    unlocking: t('encrypt.unlocking'),
    lock: t('encrypt.lock'),
    locked_notice: t('encrypt.locked_notice'),
    show_password: t('encrypt.show_password'),
    hide_password: t('encrypt.hide_password'),
    no_crypto: t('encrypt.no_crypto'),
    empty_password: t('encrypt.empty_password')
  }

  return renderLockBox({
    envelope,
    scope: 'post',
    blockId: 'post',
    cacheTtl: normalizeCacheTtl(cfg.cache_ttl),
    lockButton: cfg.lock_button !== false,
    labels
  })
}

export { formatDate, urlFor, fullUrlFor }
