// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const fs = require('node:fs')
const {
  normalizeContentConfig,
  resolvePostStructure,
  parseChapterOrder,
  collectBundleAssets,
  rewriteBundleRelativeUrls
} = require('../common/content')
const { normalizeI18nConfig, detectDocLocale, resolveLocaleTheme } = require('../common/i18n')

function extractExistingCategories (post) {
  if (!post?.categories) return []
  const arr = typeof post.categories.toArray === 'function'
    ? post.categories.toArray()
    : (Array.isArray(post.categories) ? post.categories : [post.categories])
  return arr
    .map(c => (typeof c === 'string' ? c.trim() : String(c?.name || '').trim()))
    .filter(Boolean)
}

function filterQuery (query, predicate) {
  if (!query) return query
  if (typeof query.filter === 'function') return query.filter(predicate)
  if (Array.isArray(query)) return query.filter(predicate)
  return query
}

function wrapCoreGenerators (hexo) {
  if (!hexo?.extend?.generator || hexo._dragonflyContentGenWrapped) return
  hexo._dragonflyContentGenWrapped = true

  const list = hexo.extend.generator.list()
  const wrapByFlag = (name, flag) => {
    const orig = list[name]
    if (typeof orig !== 'function') return
    hexo.extend.generator.register(name, function (locals) {
      if (!locals?.posts) return orig.call(this, locals)
      const filtered = filterQuery(locals.posts, post => post && post[flag] !== true)
      const scoped = Object.assign(Object.create(locals), { posts: filtered })
      return orig.call(this, scoped)
    })
  }

  wrapByFlag('index', '_exclude_home')
  wrapByFlag('archive', '_exclude_archives')
  wrapByFlag('feed', '_exclude_feed')
  wrapByFlag('atom', '_exclude_feed')
  wrapByFlag('rss2', '_exclude_feed')
}

function snapshotBaseLocals (hexo) {
  if (!hexo?.locals?.getters || hexo._dragonflyBaseLocals) return
  hexo._dragonflyBaseLocals = {
    posts: hexo.locals.getters.posts,
    pages: hexo.locals.getters.pages,
    categories: hexo.locals.getters.categories,
    tags: hexo.locals.getters.tags
  }
}

function resetBaseLocals (hexo) {
  if (!hexo?._dragonflyBaseLocals || !hexo?.locals?.set) return
  const base = hexo._dragonflyBaseLocals
  if (typeof base.posts === 'function') hexo.locals.set('posts', base.posts)
  if (typeof base.pages === 'function') hexo.locals.set('pages', base.pages)
  if (typeof base.categories === 'function') hexo.locals.set('categories', base.categories)
  if (typeof base.tags === 'function') hexo.locals.set('tags', base.tags)
  hexo._dragonflyHiddenActive = false
}

async function applyContentModes (hexo) {
  snapshotBaseLocals(hexo)
  // render_post (priority 10) 刚写完渲染后的 content 与 encrypt 字段，先刷新 locals 缓存再读取。
  if (typeof hexo.locals?.invalidate === 'function') hexo.locals.invalidate()
  const themeConfig = hexo.theme?.config || {}
  const defaultContentConfig = normalizeContentConfig(themeConfig)
  const i18nCfg = normalizeI18nConfig(themeConfig, hexo.config)
  const localeCodes = i18nCfg.enable ? i18nCfg.locales.map(l => l.code) : []
  const localeContentCache = new Map()
  const getContentConfigForPost = post => {
    if (!i18nCfg.enable) return defaultContentConfig
    const lang = detectDocLocale(post, i18nCfg).lang
    if (!localeContentCache.has(lang)) {
      localeContentCache.set(lang, normalizeContentConfig(resolveLocaleTheme(themeConfig, lang, i18nCfg)))
    }
    return localeContentCache.get(lang)
  }

  const postsCollection = hexo.locals?.get ? hexo.locals.get('posts') : null
  const Post = hexo.model?.('Post')
  if (!postsCollection && !Post) return

  const metaCache = new Map()
  const bundleAssets = []
  let categoriesChanged = false

  const rawSource = postsCollection || Post
  const posts = typeof rawSource.toArray === 'function' ? rawSource.toArray() : Array.from(rawSource)
  for (const post of posts) {
    if (!post || !post.source) continue
    const contentConfig = getContentConfigForPost(post)
    const info = resolvePostStructure({
      sourcePath: post.source,
      fullSource: post.full_source,
      contentConfig,
      localeCodes,
      metaCache
    })
    if (!info) continue

    const { rule, folderCategories, folderPermalink, fileBase, isLeafBundle, bundleDir, dirInfos } = info
    post._content_mode = rule.mode
    post._content_rule = rule
    if (folderPermalink) post._content_permalink = folderPermalink

    // 兼容 Hugo frontmatter 的 lastmod 字段
    if (post.lastmod && (!post.updated || String(post.updated) === String(post.date))) {
      const parsedMod = new Date(post.lastmod)
      if (Number.isFinite(parsedMod.getTime())) post.updated = post.lastmod
    }

    // 分类推导：replace / append / fallback（且若配置了 root_category，post 模式下也自动包入顶层分类）
    if (folderCategories.length > 0 && typeof post.setCategories === 'function') {
      const existing = extractExistingCategories(post)
      let nextCats = null
      if (rule.category_strategy === 'replace') {
        nextCats = folderCategories
      } else if (rule.category_strategy === 'append') {
        const merged = [...folderCategories]
        for (const c of existing) {
          if (!merged.includes(c)) merged.push(c)
        }
        nextCats = merged
      } else if (rule.category_strategy === 'fallback') {
        if (existing.length === 0) {
          nextCats = folderCategories
        } else if (rule.root_category && existing[0] !== rule.root_category) {
          nextCats = [rule.root_category, ...existing]
        }
      }
      if (nextCats && nextCats.join('\0') !== existing.join('\0')) {
        await post.setCategories(nextCats)
        categoriesChanged = true
      }
    }

    // 章节/文档排序与自动系列串联
    if (rule.order_by === 'filename' || rule.order_by === 'order') {
      const parsedOrder = parseChapterOrder(fileBase, post)
      if (parsedOrder !== null) post._content_order = parsedOrder
    }
    if (rule.auto_series && !post.series && dirInfos.length > 0) {
      post.series = dirInfos[dirInfos.length - 1].title
    }

    // 分发通道可见性控制：首页流、归档、RSS/Atom、Sitemap、搜索
    if (rule.show_in_home === false) post._exclude_home = true
    else delete post._exclude_home

    if (rule.show_in_archives === false) post._exclude_archives = true
    else delete post._exclude_archives

    if (rule.show_in_feed === false) post._exclude_feed = true
    else delete post._exclude_feed

    if (rule.show_in_sitemap === false && post.sitemap === undefined) {
      post.sitemap = false
    }
    if (rule.show_in_search === false && post.indexing === undefined) {
      post.indexing = false
    }

    // Hugo Leaf Bundle 同级静态资源收集与相对路径重写
    if (isLeafBundle && bundleDir) {
      const assets = collectBundleAssets(bundleDir)
      if (assets.length) {
        const relSet = new Set(assets.map(a => a.rel))
        const postOutPath = post.path || folderPermalink || ''
        if (postOutPath) {
          if (typeof post.content === 'string') {
            post.content = rewriteBundleRelativeUrls(post.content, postOutPath, relSet)
          }
          if (typeof post.excerpt === 'string') {
            post.excerpt = rewriteBundleRelativeUrls(post.excerpt, postOutPath, relSet)
          }
          const cleanOut = String(postOutPath).replace(/^\/+|\/+$/g, '')
          for (const asset of assets) {
            bundleAssets.push({
              path: `${cleanOut}/${asset.rel}`,
              full: asset.full
            })
          }
        }
      }
    }
  }

  if (categoriesChanged && typeof hexo.locals?.cache?.del === 'function') {
    hexo.locals.cache.del('categories')
  }
  if (postsCollection && typeof hexo.locals?.set === 'function') {
    hexo.locals.set('posts', () => postsCollection)
  }

  hexo._dragonflyBundleAssets = bundleAssets
  wrapCoreGenerators(hexo)
}

if (typeof hexo !== 'undefined' && hexo?.extend?.filter && hexo?.extend?.generator) {
  // priority 1：每轮构建开始前还原基础 locals getter，避免 hexo server 热重载残留旧闭包。
  hexo.extend.filter.register('before_generate', () => resetBaseLocals(hexo), 1)
  // priority 12：在 Hexo 内置 render_post (10) 渲染完成后，执行目录排布、分类推导与同级资源路径重写。
  hexo.extend.filter.register('before_generate', () => applyContentModes(hexo), 12)

  // priority 5 / 15：在 Hexo 默认 post_permalink (10) 之后、i18n post_permalink (20) 之前覆写 novel/docs URL。
  let activeContentPost = null
  hexo.extend.filter.register('post_permalink', function (data) {
    if (data && typeof data === 'object') {
      activeContentPost = data
      const themeConfig = this.theme?.config || {}
      const i18nCfg = normalizeI18nConfig(themeConfig, this.config)
      const localeCodes = i18nCfg.enable ? i18nCfg.locales.map(l => l.code) : []
      const effectiveTheme = i18nCfg.enable
        ? resolveLocaleTheme(themeConfig, detectDocLocale(data, i18nCfg).lang, i18nCfg)
        : themeConfig
      const contentConfig = normalizeContentConfig(effectiveTheme)
      if (data.source) {
        const info = resolvePostStructure({
          sourcePath: data.source,
          fullSource: data.full_source,
          contentConfig,
          localeCodes
        })
        if (info?.folderPermalink) data._content_permalink = info.folderPermalink
      }
    }
    return data
  }, 5)

  hexo.extend.filter.register('post_permalink', function (permalink) {
    const post = activeContentPost
    activeContentPost = null
    if (typeof permalink !== 'string' || !post) return permalink
    if (post._content_permalink) return post._content_permalink
    return permalink
  }, 15)

  // 输出 Hugo Leaf Bundle 同级静态资源。
  hexo.extend.generator.register('dragonfly_bundle_assets', function () {
    const list = hexo._dragonflyBundleAssets || []
    return list.map(item => ({
      path: item.path,
      data: () => fs.createReadStream(item.full)
    }))
  })
}

module.exports = {
  applyContentModes,
  wrapCoreGenerators
}
