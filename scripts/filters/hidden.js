// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

function isHiddenPost (post, themeConfig) {
  if (!post) return false
  if (post.hidden === true) return true
  if (post.hidden === false) return false
  return Boolean(post.encrypt === true && themeConfig?.encrypt?.unlisted === true)
}

function buildFilteredTaxonomyQuery (origQuery) {
  if (!origQuery || typeof origQuery.toArray !== 'function') return origQuery
  const visibleItems = []
  origQuery.forEach(doc => {
    const visibleCount = doc?.posts ? doc.posts.length : 0
    if (visibleCount > 0) {
      visibleItems.push(Object.create(doc, {
        length: { value: visibleCount, enumerable: true, configurable: true }
      }))
    }
  })
  return new origQuery.constructor(visibleItems)
}

function resetHiddenLocals (hexo) {
  if (!hexo?._dragonflyHiddenActive || !hexo._dragonflyOrigLocals || !hexo?.locals) return
  const orig = hexo._dragonflyOrigLocals
  if (typeof orig.posts === 'function') hexo.locals.set('posts', orig.posts)
  if (typeof orig.categories === 'function') hexo.locals.set('categories', orig.categories)
  if (typeof orig.tags === 'function') hexo.locals.set('tags', orig.tags)
  hexo._dragonflyHiddenActive = false
}

function applyHiddenPosts (hexo) {
  if (!hexo?.locals?.getters) return
  if (!hexo._dragonflyOrigLocals) {
    const base = hexo._dragonflyBaseLocals || hexo.locals.getters
    hexo._dragonflyOrigLocals = {
      posts: base.posts,
      categories: base.categories,
      tags: base.tags
    }
  }

  if (hexo._dragonflyHiddenActive) {
    resetHiddenLocals(hexo)
  }

  const orig = hexo._dragonflyOrigLocals
  const themeConfig = hexo.theme?.config || {}
  const allPosts = typeof hexo.locals.get === 'function'
    ? hexo.locals.get('posts')
    : (typeof orig.posts === 'function' ? orig.posts() : null)
  if (!allPosts || typeof allPosts.forEach !== 'function') return

  const visibleList = []
  const hiddenList = []
  allPosts.forEach(post => {
    if (isHiddenPost(post, themeConfig)) {
      post._hidden = true
      if (post.sitemap === undefined) post.sitemap = false
      hiddenList.push(post)
    } else {
      if (post._hidden) delete post._hidden
      visibleList.push(post)
    }
  })

  if (!hiddenList.length) {
    hexo.locals.set('hidden_posts', () => [])
    return
  }

  const visibleQuery = typeof allPosts.constructor === 'function' && Array.isArray(allPosts.data)
    ? new allPosts.constructor(visibleList)
    : visibleList

  hexo._dragonflyHiddenActive = true
  hexo.locals.set('posts', () => visibleQuery)
  hexo.locals.set('hidden_posts', () => hiddenList)

  if (typeof orig.categories === 'function') {
    hexo.locals.set('categories', () => buildFilteredTaxonomyQuery(orig.categories()))
  }
  if (typeof orig.tags === 'function') {
    hexo.locals.set('tags', () => buildFilteredTaxonomyQuery(orig.tags()))
  }
}

function generateHiddenPosts (locals) {
  const hiddenPosts = locals?.hidden_posts
  if (!hiddenPosts) return []
  const list = typeof hiddenPosts.toArray === 'function' ? hiddenPosts.toArray() : Array.from(hiddenPosts)
  return list.map(post => {
    const { path, layout } = post
    if (!layout || layout === 'false') {
      return { path, data: post.content }
    }
    post.prev = undefined
    post.next = undefined
    const layouts = ['post', 'page', 'index']
    if (layout !== 'post') layouts.unshift(layout)
    post.__post = true
    return {
      path,
      layout: layouts,
      data: post
    }
  })
}

if (typeof hexo !== 'undefined' && hexo?.extend?.filter && hexo?.extend?.generator) {
  hexo.extend.filter.register('before_generate', () => resetHiddenLocals(hexo), 1)
  // priority 15：在 render_post (10)、content (12) 与 i18n (13) 之后执行，确保 encrypt.unlisted 也能在首次清理构建生效。
  hexo.extend.filter.register('before_generate', () => applyHiddenPosts(hexo), 15)
  hexo.extend.generator.register('dragonfly_hidden_posts', generateHiddenPosts)
}

module.exports = {
  applyHiddenPosts,
  buildFilteredTaxonomyQuery,
  generateHiddenPosts,
  isHiddenPost,
  resetHiddenLocals
}
