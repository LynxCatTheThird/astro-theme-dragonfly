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
const { parseChapterOrder, normalizeContentConfig } = require(path.join(THEME_DIR, 'scripts', 'common', 'content.js'))
const { resolveAiNotice } = require(path.join(THEME_DIR, 'scripts', 'common', 'ai_notice.js'))
const { resolveCoAuthors } = require(path.join(THEME_DIR, 'scripts', 'common', 'co_authors.js'))
const { isAiLevelTag, shouldHideAiTags } = require(path.join(THEME_DIR, 'scripts', 'common', 'tags.js'))
const { getRelatedPosts, resolvePostPagination } = require(path.join(THEME_DIR, 'scripts', 'common', 'related.js'))
const { analyzeHtmlWords, formatWordCount, estimateReadingMinutes } = require(path.join(THEME_DIR, 'scripts', 'common', 'wordcount.js'))
const { encryptPayload, renderLockBox, normalizeCacheTtl, normalizeIterations } = require(path.join(THEME_DIR, 'scripts', 'common', 'encrypt.js'))
const { localePrefix } = require(path.join(THEME_DIR, 'scripts', 'common', 'i18n.js'))

const ROOT = process.cwd()
const CONTENT_DIR = path.join(ROOT, 'src', 'content')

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
        if (m) meta = yaml.load(m[1]) || null
      } else {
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

function formatDate (d, format = 'YYYY-MM-DD') {
  if (!d) return ''
  const date = d instanceof Date ? d : new Date(d)
  if (!Number.isFinite(date.getTime())) return ''
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  if (format === 'YYYY-MM-DD') return `${y}-${m}-${day}`
  return `${y}-${m}-${day}`
}

function formatMonthLabel (year, month, lang) {
  const m2 = String(month).padStart(2, '0')
  if (String(lang).toLowerCase().startsWith('zh')) return `${year} 年 ${m2} 月`
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  return `${names[month - 1] || m2} ${year}`
}

let cachedGraph = null

export async function getContentGraph () {
  if (cachedGraph) return cachedGraph

  const { site, theme, i18n } = getBaseConfig()
  const rawPosts = await getCollection('posts')
  const rawNovels = await getCollection('novels')
  const rawPages = await getCollection('pages')
  const dirMetaCache = new Map()
  const hideAi = shouldHideAiTags(theme)

  const allDocs = []
  const allPages = []
  const translationsByKey = new Map()

  const registerTranslation = (key, lang, doc) => {
    if (!key) return
    if (!translationsByKey.has(key)) translationsByKey.set(key, new Map())
    translationsByKey.get(key).set(lang, doc)
  }

  // 1. 博文集合（posts）
  for (const entry of rawPosts) {
    if (entry.data.published === false) continue
    const idNorm = entry.id.replace(/\\/g, '/')
    const firstSeg = idNorm.split('/')[0]
    const lang = entry.data.lang || (firstSeg === 'en' ? 'en' : i18n.defaultLang)
    const bundle = getLocaleBundle(lang)
    const contentCfg = normalizeContentConfig(bundle.theme)
    const abbrlink = resolveAbbrlink(entry)
    const pref = localePrefix(lang, i18n)
    const url = `/${pref}article/${abbrlink}/`

    const rawCats = toArray(entry.data.categories)
    const rootCat = contentCfg.defaultRule?.root_category || ''
    const categories = rootCat && rawCats[0] !== rootCat
      ? [rootCat, ...rawCats]
      : (rawCats.length ? rawCats : (rootCat ? [rootCat] : []))

    const rawTags = toArray(entry.data.tags)
    const visibleTags = hideAi ? rawTags.filter(t => !isAiLevelTag(t)) : rawTags
    const aiNotice = resolveAiNotice({ ai: entry.data.ai, tags: rawTags }, bundle.theme)
    const coAuthors = resolveCoAuthors({ co_authors: entry.data.co_authors })
    const encrypted = Boolean(entry.data.password && String(entry.data.password).trim())
    const wordStats = estimateMarkdownWords(entry.body)
    const date = entry.data.date || new Date(0)
    const updated = entry.data.updated || entry.data.lastmod || date
    const translationKey = entry.data.translation_key || `post:${idNorm.replace(/^(zh-CN|en)\//, '')}`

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
      excerpt: encrypted ? '' : (entry.data.description || makeExcerpt(entry.body, 220)),
      cover: entry.data.cover || null,
      top_img: entry.data.top_img,
      categories,
      tags: visibleTags,
      rawTags,
      series: entry.data.series ? String(entry.data.series).trim() : '',
      _content_order: typeof entry.data.order === 'number' ? entry.data.order : (typeof entry.data.weight === 'number' ? entry.data.weight : null),
      aiNotice,
      coAuthors,
      encrypted,
      encrypt: encrypted,
      password: entry.data.password ? String(entry.data.password) : null,
      hidden: Boolean(entry.data.hidden),
      sticky: Number(entry.data.sticky || entry.data.top || 0),
      showInHome: true,
      showInArchives: true,
      showInFeed: !encrypted,
      showInSearch: !encrypted,
      showInSitemap: !encrypted,
      wordCount: wordStats.total,
      wordCountText: formatWordCount(wordStats.total),
      readingMinutes: estimateReadingMinutes(wordStats),
      translationKey,
      rawBody: encrypted ? '' : (entry.body || '')
    }

    allDocs.push(doc)
    registerTranslation(translationKey, lang, doc)
  }

  // 2. 小说集合（novels：目录结构自动推导分类、URL、章节序与系列）
  const novelsRule = (normalizeContentConfig(theme).rules || []).find(r => r.mode === 'novel') || {
    url_prefix: 'novels',
    root_category: '小说',
    show_in_home: false,
    show_in_archives: true,
    show_in_feed: true,
    auto_series: true
  }
  const novelsDiskBase = path.join(CONTENT_DIR, 'novels')

  for (const entry of rawNovels) {
    if (entry.data.published === false) continue
    // entry.filePath 保留原始大小写与扩展名，用于准确还原中文目录与章节文件名
    const relFromNovels = entry.filePath
      ? path.relative(novelsDiskBase, path.resolve(ROOT, entry.filePath)).replace(/\\/g, '/')
      : entry.id.replace(/\\/g, '/')
    const segs = relFromNovels.split('/').filter(Boolean)
    const fileName = segs.pop() || ''
    const fileBase = fileName.replace(/\.(md|mdx)$/i, '')

    const lang = entry.data.lang || i18n.defaultLang
    const dirInfos = []
    let curDir = novelsDiskBase
    for (const seg of segs) {
      curDir = path.join(curDir, seg)
      const meta = readDirMeta(curDir, dirMetaCache)
      dirInfos.push({
        raw: seg,
        title: (meta?.title && String(meta.title).trim()) || seg,
        slug: (meta?.slug && String(meta.slug).trim()) || seg
      })
    }

    const urlPrefix = String(novelsRule.url_prefix || 'novels').replace(/^\/+|\/+$/g, '')
    const slugParts = [urlPrefix, ...dirInfos.map(d => d.slug), fileBase]
    const relSlug = [...dirInfos.map(d => d.slug), fileBase].join('/')
    const url = `/${slugParts.join('/')}/`

    const categories = []
    if (novelsRule.root_category) categories.push(novelsRule.root_category)
    for (const d of dirInfos) categories.push(d.title)

    const rawTags = toArray(entry.data.tags)
    const visibleTags = hideAi ? rawTags.filter(t => !isAiLevelTag(t)) : rawTags
    const order = parseChapterOrder(fileBase, entry.data)
    const series = entry.data.series
      ? String(entry.data.series).trim()
      : (novelsRule.auto_series !== false && dirInfos.length ? dirInfos[dirInfos.length - 1].title : '')
    const encrypted = Boolean(entry.data.password && String(entry.data.password).trim())
    const wordStats = estimateMarkdownWords(entry.body)
    const date = entry.data.date || new Date(0)
    const updated = entry.data.updated || entry.data.lastmod || date
    const translationKey = `novel:${relSlug}`

    const doc = {
      kind: 'novel',
      mode: 'novel',
      _content_mode: 'novel',
      id: entry.id,
      entry,
      lang,
      novelSlug: relSlug,
      path: url.replace(/^\/+/, ''),
      url,
      title: entry.data.title || fileBase,
      date,
      updated,
      description: encrypted ? '' : (entry.data.description || ''),
      excerpt: encrypted ? '' : (entry.data.description || makeExcerpt(entry.body, 220)),
      cover: entry.data.cover || null,
      top_img: entry.data.top_img,
      categories,
      tags: visibleTags,
      rawTags,
      series,
      _content_order: order,
      aiNotice: resolveAiNotice({ ai: entry.data.ai, tags: rawTags }, theme),
      coAuthors: resolveCoAuthors({ co_authors: entry.data.co_authors }),
      encrypted,
      encrypt: encrypted,
      password: entry.data.password ? String(entry.data.password) : null,
      hidden: Boolean(entry.data.hidden),
      sticky: 0,
      showInHome: novelsRule.show_in_home === true,
      showInArchives: novelsRule.show_in_archives !== false,
      showInFeed: !encrypted && novelsRule.show_in_feed !== false,
      showInSearch: !encrypted && novelsRule.show_in_search !== false,
      showInSitemap: !encrypted && novelsRule.show_in_sitemap !== false,
      wordCount: wordStats.total,
      wordCountText: formatWordCount(wordStats.total),
      readingMinutes: estimateReadingMinutes(wordStats),
      translationKey,
      rawBody: ''
    }

    allDocs.push(doc)
    registerTranslation(translationKey, lang, doc)
  }

  // 3. 独立页面（about / link / policy / policy/ai）
  for (const entry of rawPages) {
    const idNorm = entry.id.replace(/\\/g, '/')
    const firstSeg = idNorm.split('/')[0]
    const lang = entry.data.lang || (firstSeg === 'en' ? 'en' : i18n.defaultLang)
    const routeSlug = (entry.data.route_slug || idNorm.replace(/^(zh-CN|en)\//, '')).replace(/^\/+|\/+$/g, '')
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
    const docs = allDocs
      .filter(d => d.lang === lang && !d.hidden)
      .sort((a, b) => (b.sticky - a.sticky) || (b.date.valueOf() - a.date.valueOf()) || a.url.localeCompare(b.url))

    const homeDocs = docs.filter(d => d.showInHome)
    const archiveDocs = docs
      .filter(d => d.showInArchives)
      .sort((a, b) => b.date.valueOf() - a.date.valueOf() || a.url.localeCompare(b.url))

    // 构建层级分类树（零冲突，按语言彻底隔离）
    const catByPathKey = new Map()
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
          if (parentNode) parentNode.children.push(node)
          else catRoots.push(node)
        }
        if (!node.posts.includes(doc)) node.posts.push(doc)
        parentNode = node
      }
      if (parentNode && !parentNode.directPosts.includes(doc)) {
        parentNode.directPosts.push(doc)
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

  // 加载友链数据（src/content/data/link.yml）
  let flinkData = []
  const linkYml = path.join(CONTENT_DIR, 'data', 'link.yml')
  if (fs.existsSync(linkYml)) {
    try {
      const parsed = yaml.load(fs.readFileSync(linkYml, 'utf8'))
      if (Array.isArray(parsed)) flinkData = parsed
    } catch {}
  }

  cachedGraph = {
    site,
    theme,
    i18n,
    allDocs,
    allPages,
    byLocale,
    translationsByKey,
    flinkData
  }
  return cachedGraph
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
  const cleanRel = String(currentPath || '/').replace(/^\/+/, '').replace(/^en\//, '')
  const isSystemOverview = cleanRel === '' || cleanRel === 'categories/' || cleanRel === 'tags/' || cleanRel === 'archives/'

  return i18n.locales.map(loc => {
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

export function encryptRenderedPost (doc, rawHtml, tocHtml, lang) {
  const { theme } = getLocaleBundle(lang)
  const cfg = theme.encrypt || {}
  const t = getTranslator(lang)
  const postKey = doc.path || doc.url

  const envelope = encryptPayload(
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
