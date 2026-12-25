// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目修改；来源、原作者署名与第三方许可见 NOTICE。
'use strict'

const { truncateContent, postDesc } = require('../common/postDesc')
const { prettyUrls, escapeHTML } = require('hexo-util')
const { formatDateInTimezone } = require('../common/date')
const { renderInlineSvg, resolveFaIcon, transformIconsHtml } = require('../common/icons')
const { getPageWordStats, formatWordCount, estimateReadingMinutes } = require('../common/wordcount')
const { resolveCoAuthors } = require('../common/co_authors')

const absoluteUrlPattern = /^(?:[a-z][a-z\d+.-]*:)?\/\//i
const relativeUrlPattern = /^(\.\/|\.\.\/|\/|[^/]+\/).*$/
const colorPattern = /^(#|rgb|rgba|hsl|hsla)/i
const cssFunctionPattern = /^[a-z-]+\(/i
const simpleFilePattern = /\.(png|jpg|jpeg|gif|bmp|webp|avif|svg|tiff)$/i
const escapeRegex = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const isBgImageUrl = value => {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed || colorPattern.test(trimmed) || cssFunctionPattern.test(trimmed)) return false
  return absoluteUrlPattern.test(trimmed) || relativeUrlPattern.test(trimmed) || simpleFilePattern.test(trimmed)
}

const resolveTopImg = (page, globalPageType, theme) => {
  const banner = theme?.banner || {}
  if (!banner.enable || page?.top_img === false) return false
  const returnTopImg = img => (img !== false ? img || banner.default : false)
  switch (globalPageType) {
    case 'post':
      return page.top_img || page.cover || banner.default
    case 'page':
      return page.top_img || banner.default
    case 'tag':
      return (banner.tag_per && banner.tag_per[page.tag]) || returnTopImg(banner.tag)
    case 'category':
      return (banner.category_per && banner.category_per[page.category]) || returnTopImg(banner.category)
    case 'home':
      return returnTopImg(banner.index)
    case 'archive':
      return returnTopImg(banner.archive)
    default:
      return page?.top_img || banner.default
  }
}

const { version: themeVersion } = require('../../package.json')

hexo.extend.helper.register('truncate', truncateContent)

hexo.extend.helper.register('postDesc', data => {
  return postDesc(data, hexo)
})

const hashString = value => {
  const str = String(value ?? '')
  let hash = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

// 经典色块模式下的确定性协调色板（高可读度，无每次构建随机漂移）。
const CURATED_TAG_COLORS = [
  '#4a89dc', '#3b9c9c', '#5b8c5a', '#7c69ef', '#d97757',
  '#3e7cb1', '#c96480', '#4f9d69', '#8c6bb1', '#b87d3b',
  '#2f8f9d', '#6b7fd7', '#b56576', '#5a8f7b', '#8d6e63'
]

hexo.extend.helper.register('cloudTags', function (options = {}) {
  const env = this
  let {
    source,
    minfontsize = 1.05,
    maxfontsize = 1.55,
    limit,
    unit = 'px',
    order_by,
    orderby,
    order = 1,
    page = 'tags',
    style,
    show_count: showCount,
    custom_colors
  } = options
  orderby = order_by || orderby

  const list = typeof source?.toArray === 'function' ? source.toArray() : Array.from(source || [])
  if (!list.length) return ''

  const colors = typeof custom_colors === 'string' ? [custom_colors] : Array.isArray(custom_colors) ? custom_colors : []
  const userColors = colors.filter(color => color != null).map(color => String(color).trim()).filter(Boolean)

  const isDesc = order === -1 || order === '-1' || (typeof order === 'string' && order.trim().toLowerCase() === 'desc')
  const dir = isDesc ? -1 : 1
  let sortedSource = orderby === 'random'
    ? list.slice().sort((a, b) => {
      const ha = hashString(a?.name)
      const hb = hashString(b?.name)
      return ha !== hb ? ha - hb : String(a?.name ?? '').localeCompare(String(b?.name ?? ''))
    })
    : list.slice().sort((a, b) => {
      const valA = orderby === 'length' ? a.length : String(a[orderby || 'name'] ?? '')
      const valB = orderby === 'length' ? b.length : String(b[orderby || 'name'] ?? '')
      if (valA < valB) return -dir
      if (valA > valB) return dir
      return String(a?.name ?? '').localeCompare(String(b?.name ?? ''))
    })

  if (limit > 0) {
    sortedSource = sortedSource.slice(0, limit)
  }

  const resolvedStyle = style === 'pill' || style === 'cloud' || style === 'classic'
    ? style
    : 'classic'

  const sizes = [...new Set(sortedSource.map(tag => tag.length).sort((a, b) => a - b))]
  const sizeMap = new Map(sizes.map((size, index) => [size, index]))
  const length = sizes.length - 1

  if (resolvedStyle === 'pill') {
    const withCount = showCount !== false
    return sortedSource.map(tag => {
      const countHtml = withCount ? `<span class="tag-pill-count">${tag.length}</span>` : ''
      return `<a class="tag-pill" href="${env.url_for(tag.path)}"><span class="tag-pill-hash" aria-hidden="true">#</span><span class="tag-pill-name">${escapeHTML(tag.name)}</span>${countHtml}</a>`
    }).join('')
  }

  if (resolvedStyle === 'cloud') {
    const withCount = showCount !== false
    return sortedSource.map(tag => {
      const ratio = length ? sizeMap.get(tag.length) / length : 0.5
      const size = minfontsize + ((maxfontsize - minfontsize) * ratio)
      const weight = Number((0.68 + ratio * 0.32).toFixed(2))
      const countHtml = withCount ? `<sup class="tag-word-count">${tag.length}</sup>` : ''
      return `<a class="tag-word" href="${env.url_for(tag.path)}" style="font-size: ${parseFloat(size.toFixed(2))}${unit}; --tag-weight: ${weight}">${escapeHTML(tag.name)}${countHtml}</a>`
    }).join('')
  }

  const generateStyle = (size, unitVal, pageVal, color) => {
    const colorStyle = pageVal === 'tags' ? `background-color: ${color};` : `color: ${color};`
    return `font-size: ${parseFloat(size.toFixed(2))}${unitVal}; ${colorStyle}`
  }

  return sortedSource.map((tag, idx) => {
    const ratio = length ? sizeMap.get(tag.length) / length : 0
    const size = minfontsize + ((maxfontsize - minfontsize) * ratio)
    const palette = userColors.length ? userColors : CURATED_TAG_COLORS
    const color = userColors.length
      ? palette[idx % palette.length]
      : palette[hashString(tag.name) % palette.length]
    const itemStyle = generateStyle(size, unit, page, color)
    const className = userColors.length ? ' class="tag-cloud-item"' : ''
    const countHtml = page === 'tags' && showCount === true ? `<span class="tag-classic-count">${tag.length}</span>` : ''
    return `<a href="${env.url_for(tag.path)}"${className} style="${itemStyle}">${escapeHTML(tag.name)}${countHtml}</a>`
  }).join('')
})

hexo.extend.helper.register('renderCategories', function (categories, options = {}) {
  if (!categories || (!Array.isArray(categories) && typeof categories.toArray !== 'function')) {
    options = categories || {}
    categories = this.site?.categories
  }

  const list = typeof categories?.toArray === 'function' ? categories.toArray() : Array.from(categories || [])
  if (!list.length) return ''

  const env = this
  const style = ['card', 'tree', 'classic'].includes(options.style) ? options.style : 'card'
  const orderby = options.order_by || options.orderby || 'name'
  const rawOrder = options.order
  const order = (rawOrder === -1 || rawOrder === '-1' || (typeof rawOrder === 'string' && rawOrder.trim().toLowerCase() === 'desc')) ? -1 : 1
  const showCount = options.show_count !== false
  const rawDepth = options.depth
  const maxDepth = (rawDepth !== undefined && rawDepth !== null && rawDepth !== '' && Number.isFinite(Number(rawDepth)))
    ? Math.max(0, Math.floor(Number(rawDepth)))
    : 0
  const cardOpts = options.card && typeof options.card === 'object' ? options.card : {}
  const treeOpts = options.tree && typeof options.tree === 'object' ? options.tree : {}
  const rawCardPosts = cardOpts.show_posts !== undefined ? cardOpts.show_posts : options.show_posts
  const cardShowPosts = Number.isFinite(Number(rawCardPosts)) ? Math.max(0, Math.floor(Number(rawCardPosts))) : 3
  const treeShowPosts = Boolean(treeOpts.show_posts !== undefined ? treeOpts.show_posts : (style === 'tree' && options.show_posts === true))
  const rawExpandDepth = treeOpts.expand_depth !== undefined ? treeOpts.expand_depth : options.expand_depth
  const parseExpandDepth = val => {
    if (val === undefined || val === null || val === '' || val === true) return 'all'
    if (val === false) return 0
    if (typeof val === 'string') {
      const normalized = val.trim().toLowerCase()
      if (!normalized || normalized === 'all' || normalized === 'true') return 'all'
      if (normalized === 'none' || normalized === 'false') return 0
    }
    const num = Number(val)
    return Number.isFinite(num) ? Math.trunc(num) : 'all'
  }
  const expandDepth = parseExpandDepth(rawExpandDepth)
  const shouldOpenTreeNode = (level, collapsibleHeight) => {
    if (expandDepth === 'all') return true
    if (expandDepth === 0) return false
    if (expandDepth > 0) return level <= expandDepth
    return collapsibleHeight > -expandDepth
  }

  if (style === 'classic' && typeof env.list_categories === 'function') {
    const classicOpts = { orderby, order, show_count: showCount }
    if (maxDepth > 0) classicOpts.depth = maxDepth
    return env.list_categories(classicOpts)
  }

  const byParent = new Map()
  for (const cat of list) {
    if (!cat || !cat.length) continue
    const pid = cat.parent || 'root'
    if (!byParent.has(pid)) byParent.set(pid, [])
    byParent.get(pid).push(cat)
  }

  const sortCats = (a, b) => {
    const valA = orderby === 'length' ? (a.length || 0) : String(a[orderby] ?? '')
    const valB = orderby === 'length' ? (b.length || 0) : String(b[orderby] ?? '')
    if (valA < valB) return -order
    if (valA > valB) return order
    return String(a?.name ?? '').localeCompare(String(b?.name ?? ''))
  }
  for (const arr of byParent.values()) arr.sort(sortCats)

  const roots = byParent.get('root') || []
  if (!roots.length) return ''

  const countBadge = len => showCount ? `<span class="cat-count-badge">${len}</span>` : ''
  const toTimestamp = d => {
    if (!d) return 0
    if (typeof d.valueOf === 'function') return Number(d.valueOf()) || 0
    return Date.parse(d) || 0
  }
  const formatPostDate = d => {
    if (!d) return ''
    if (typeof env.date === 'function') return escapeHTML(env.date(d, 'YYYY-MM-DD'))
    const ts = toTimestamp(d)
    return ts ? new Date(ts).toISOString().slice(0, 10) : ''
  }
  const orderByPath = new Map()
  const sitePosts = env?.site?.posts
  if (sitePosts && typeof sitePosts.forEach === 'function') {
    sitePosts.forEach(p => {
      if (p && p.path && typeof p._content_order === 'number') {
        orderByPath.set(p.path, p._content_order)
      }
    })
  }
  const getPostOrder = p => {
    if (typeof p?._content_order === 'number') return p._content_order
    if (p?.path && orderByPath.has(p.path)) return orderByPath.get(p.path)
    return null
  }
  const getVisiblePosts = cat => {
    const rawPosts = typeof cat?.posts?.toArray === 'function' ? cat.posts.toArray() : Array.from(cat?.posts || [])
    return rawPosts
      .filter(p => p && p.published !== false && p.hidden !== true)
      .sort((a, b) => {
        const ordA = getPostOrder(a)
        const ordB = getPostOrder(b)
        const hasOrdA = ordA !== null
        const hasOrdB = ordB !== null
        if (hasOrdA && hasOrdB && ordA !== ordB) return ordA - ordB
        if (hasOrdA !== hasOrdB) return hasOrdA ? -1 : 1
        const diff = toTimestamp(b.date) - toTimestamp(a.date)
        return diff !== 0 ? diff : String(a.title || '').localeCompare(String(b.title || ''))
      })
  }
  const postKey = post => String(post?._id || post?.path || post?.source || post?.title || '')

  if (style === 'tree') {
    const renderTreeBranch = (parentId, level = 1) => {
      const items = byParent.get(parentId) || []
      if (!items.length) return { html: '', maxCollapsibleHeight: 0 }
      let maxCollapsibleHeight = 0
      const html = items.map(cat => {
        const canDescend = maxDepth === 0 || level < maxDepth
        const visibleChildren = canDescend ? (byParent.get(cat._id) || []) : []
        const subResult = visibleChildren.length ? renderTreeBranch(cat._id, level + 1) : { html: '', maxCollapsibleHeight: 0 }
        let postsHtml = ''
        if (treeShowPosts) {
          // 仅排除已在当前可见子分类下出现的文章，既避免重复，也支持 depth 截断时归并到当前最深层。
          const childPostKeys = new Set()
          for (const child of visibleChildren) {
            for (const p of getVisiblePosts(child)) childPostKeys.add(postKey(p))
          }
          const directPosts = getVisiblePosts(cat).filter(p => !childPostKeys.has(postKey(p)))
          if (directPosts.length) {
            postsHtml = directPosts.map(post => {
              const dateStr = formatPostDate(post.date)
              const dateHtml = dateStr ? `<time class="cat-tree-post-date">${dateStr}</time>` : ''
              return `<li class="cat-tree-item is-post"><a class="cat-tree-post-link" href="${env.url_for(post.path)}" title="${escapeHTML(post.title || '')}"><i class="far fa-file-lines cat-tree-post-icon" aria-hidden="true"></i><span class="cat-tree-post-title">${escapeHTML(post.title || '')}</span>${dateHtml}</a></li>`
            }).join('')
          }
        }
        const childrenHtml = subResult.html + postsHtml
        const linkHtml = `<a class="cat-tree-link" href="${env.url_for(cat.path)}"><span class="cat-tree-name">${escapeHTML(cat.name)}</span>${countBadge(cat.length)}</a>`
        if (childrenHtml) {
          const collapsibleHeight = subResult.maxCollapsibleHeight + 1
          if (collapsibleHeight > maxCollapsibleHeight) maxCollapsibleHeight = collapsibleHeight
          const openAttr = shouldOpenTreeNode(level, collapsibleHeight) ? ' open' : ''
          return `<li class="cat-tree-item is-branch"><details class="cat-tree-node"${openAttr}><summary class="cat-tree-summary"><i class="fas fa-chevron-right cat-tree-caret" aria-hidden="true"></i>${linkHtml}</summary><ul class="cat-tree-branch">${childrenHtml}</ul></details></li>`
        }
        return `<li class="cat-tree-item is-leaf"><span class="cat-tree-dot" aria-hidden="true"></span>${linkHtml}</li>`
      }).join('')
      return { html, maxCollapsibleHeight }
    }
    return `<ul class="cat-tree-root">${renderTreeBranch('root', 1).html}</ul>`
  }

  // 默认 card 样式：一级分类卡片网格 + 树形子分类 + 可选最新文章预览。
  const renderCardSubtree = (parentId, level = 2) => {
    if (maxDepth > 0 && level > maxDepth) return ''
    const items = byParent.get(parentId) || []
    if (!items.length) return ''
    return `<ul class="cat-card-sublist">${items.map(sub => {
      const nested = renderCardSubtree(sub._id, level + 1)
      return `<li class="cat-card-subitem"><a class="cat-card-sublink" href="${env.url_for(sub.path)}"><span class="cat-card-subname">${escapeHTML(sub.name)}</span>${countBadge(sub.length)}</a>${nested}</li>`
    }).join('')}</ul>`
  }

  const renderRecentPosts = cat => {
    if (cardShowPosts <= 0) return ''
    const visiblePosts = getVisiblePosts(cat).slice(0, cardShowPosts)
    if (!visiblePosts.length) return ''
    return `<ul class="cat-card-posts">${visiblePosts.map(post => {
      const dateStr = formatPostDate(post.date)
      const dateHtml = dateStr ? `<time class="cat-card-post-date">${dateStr}</time>` : ''
      return `<li class="cat-card-post-item"><a class="cat-card-post-link" href="${env.url_for(post.path)}" title="${escapeHTML(post.title || '')}"><span class="cat-card-post-title">${escapeHTML(post.title || '')}</span>${dateHtml}</a></li>`
    }).join('')}</ul>`
  }

  const cardsHtml = roots.map(cat => {
    const subHtml = renderCardSubtree(cat._id, 2)
    const postsHtml = renderRecentPosts(cat)
    return `<section class="cat-card"><div class="cat-card-header"><a class="cat-card-title-link" href="${env.url_for(cat.path)}"><span class="cat-card-icon" aria-hidden="true"><i class="fas fa-folder-open"></i></span><h2 class="cat-card-title">${escapeHTML(cat.name)}</h2></a>${countBadge(cat.length)}</div>${subHtml}${postsHtml}</section>`
  }).join('')

  return `<div class="cat-card-grid">${cardsHtml}</div>`
})

hexo.extend.helper.register('urlNoIndex', function (url = null, trailingIndex = false, trailingHtml = false) {
  return prettyUrls(url || this.url, { trailing_index: trailingIndex, trailing_html: trailingHtml })
})

hexo.extend.helper.register('injectHtml', data => {
  return data ? data.join('') : ''
})

hexo.extend.helper.register('findArchivesTitle', function (page, menu, date) {
  if (page.year) {
    const dateStr = page.month ? `${page.year}-${page.month}` : `${page.year}`
    const dateFormat = page.month ? hexo.theme.config.aside.card_archives.format : 'YYYY'
    return date(dateStr, dateFormat)
  }

  const defaultTitle = this._p('page.archives')
  if (!menu) return defaultTitle
  const archiveDir = String(hexo.config.archive_dir || 'archives').replace(/^\/+|\/+$/g, '')
  const archivePath = this.url_for(archiveDir)
  const normalizedArchivePath = archivePath.endsWith('/') ? archivePath : `${archivePath}/`
  const archivePathRegex = new RegExp(`${escapeRegex(normalizedArchivePath)}(?:$|[?#])`)
  const archiveDirRegex = new RegExp(`/${escapeRegex(archiveDir)}/(?:$|[?#])`)

  const loop = m => {
    for (const [key, value] of Object.entries(m)) {
      if (value && typeof value === 'object') {
        const result = loop(value)
        if (result) return result
      }

      if (typeof value === 'string') {
        const linkPath = value.split('||')[0].trim()
        if (archivePathRegex.test(linkPath) || archiveDirRegex.test(linkPath)) {
          return key
        }
      }
    }
  }

  return loop(menu) || defaultTitle
})

hexo.extend.helper.register('isBgImageUrl', isBgImageUrl)

hexo.extend.helper.register('resolveTopImg', resolveTopImg)

hexo.extend.helper.register('renderFaIcon', className => {
  const cls = String(className || '').trim()
  if (!cls) return ''
  if (hexo.theme?.config?.icons?.mode === 'font') return `<i class="${escapeHTML(cls)}"></i>`
  const icon = resolveFaIcon(cls)
  if (!icon) return `<i class="${escapeHTML(cls)}"></i>`
  return `<i class="${escapeHTML(cls)} df-svg-icon">${renderInlineSvg(icon)}</i>`
})

hexo.extend.helper.register('getBgPath', function (path) {
  if (!path) return ''

  if (colorPattern.test(path)) {
    return `background-color: ${path};`
  } else if (isBgImageUrl(path)) {
    return `background-image: url(${this.url_for(path)});`
  } else {
    return `background: ${path};`
  }
})

hexo.extend.helper.register('shuoshuoFN', (data, page) => {
  const { limit } = page

  // 复制列表，保留原始数据顺序。
  let processedData = data.map(item => ({ ...item }))

  // 检查时间范围的起始日期。
  const isValidDate = date => !isNaN(Date.parse(date))

  // 按日期排序。
  processedData.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))

  // 按配置应用数量或时间范围限制。
  if (limit && limit.type === 'num' && limit.value > 0) {
    processedData = processedData.slice(0, limit.value)
  } else if (limit && limit.type === 'date' && isValidDate(limit.value)) {
    const limitDate = Date.parse(limit.value)
    processedData = processedData.filter(item => Date.parse(item.date) >= limitDate)
  }

  // Hexo 已将时间解析为 UTC，按站点时区还原并保留偏移，避免前端重复转换。
  const timezone = hexo.config.timezone
  const mathConfig = hexo.theme?.config?.math
  const mathPlaceholderPattern = /<span class="math-source" data-display="([01])" data-tex="([^"]*)">[\s\S]*?<\/span>/g
  processedData.forEach(item => {
    const formatted = formatDateInTimezone(item.date, timezone)
    if (formatted) item.date = formatted

    // 交由 Hexo 渲染标签插件和 Markdown。
    const mockPost = {
      content: item.content,
      source: item.source || page.source || '',
      full_source: page.full_source || '',
      path: page.path || '',
      layout: item.layout || page.layout || 'post',
      raw: item.raw || item.content,
      draft: false,
      published: true
    }
    try {
      hexo.execFilterSync('before_post_render', mockPost, { context: hexo })
    } catch (e) {
      // 插件渲染失败时回退到 Markdown。
    }
    item.content = mockPost.content

    const codeBlocks = []
    item.content = item.content.replace(/<hexoPostRenderCodeBlock>([\s\S]*?)<\/hexoPostRenderCodeBlock>/g, (_, c) => {
      codeBlocks.push(c)
      return `<!--CODEBLOCK_${codeBlocks.length - 1}-->`
    })

    try {
      item.content = hexo.extend.tag.env.renderString(item.content, {})
    } catch (e) {
      // 标签渲染失败时回退到 Markdown。
    }

    item.content = hexo.render.renderSync({ text: item.content, engine: 'markdown' })

    if (item.content.includes('class="math-source"')) {
      const useKatex = mathConfig?.per_page && mathConfig?.use === 'katex' && page.math !== false && page.katex !== false
      let katex = null
      if (useKatex) {
        try {
          katex = require('katex')
          if (mathConfig.katex?.mhchem) require('katex/contrib/mhchem')
        } catch {}
      }
      item.content = item.content.replace(mathPlaceholderPattern, (_, displayFlag, encoded) => {
        let source = ''
        try { source = decodeURIComponent(encoded) } catch { source = encoded }
        const displayMode = displayFlag === '1'
        if (katex) {
          return katex.renderToString(source, { throwOnError: false, ...(mathConfig.katex?.options || {}), displayMode })
        }
        return escapeHTML((displayMode ? '$$' : '$') + source + (displayMode ? '$$' : '$'))
      })
    }

    item.content = item.content.replace(/<!--CODEBLOCK_(\d+)-->/g, (_, i) => codeBlocks[+i])
    if (hexo.theme?.config?.icons?.mode !== 'font') {
      item.content = transformIconsHtml(item.content)
    }
  })

  return processedData
})

hexo.extend.helper.register('getPageType', (page, isHome) => {
  const { layout, tag, category, type, archive } = page
  if (layout) return layout
  if (tag) return 'tag'
  if (category) return 'category'
  if (archive) return 'archive'
  if (type) {
    if (type === 'tags' || type === 'categories' || type === '404') return type
    else return 'page'
  }
  if (isHome) return 'home'
  return 'post'
})

hexo.extend.helper.register('getVersion', () => {
  return { hexo: hexo.version, theme: themeVersion }
})

hexo.extend.helper.register('safeJSON', data => {
  if (data === undefined) return 'undefined'
  // 转义脚本结束标签，安全嵌入 JSON。
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
})

hexo.extend.helper.register('resolve_co_authors', page => {
  return resolveCoAuthors(page)
})

hexo.extend.helper.register('wordcount', page => {
  return formatWordCount(getPageWordStats(page).total)
})

hexo.extend.helper.register('min2read', (page, options = {}) => {
  return estimateReadingMinutes(getPageWordStats(page), options)
})

hexo.extend.helper.register('totalcount', site => {
  if (!site || !site.posts) return 0
  let total = 0
  site.posts.forEach(post => {
    total += getPageWordStats(post).total
  })
  return formatWordCount(total)
})
