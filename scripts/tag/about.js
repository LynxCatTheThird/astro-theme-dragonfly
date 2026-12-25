// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
/**
 * 模块化 About 页面与 Bento 网格标签外挂。
 * 提供 1 个网格容器（bento，支持 default / minimal / glass / elevated 风格）+ 11 个统一视觉语言的积木标签：
 * bento_card / about_profile / about_banner / about_items / about_projects /
 * about_stats / about_quote / about_media / about_timeline / about_contact / about_gallery
 */

'use strict'

const { url_for: hexoUrlFor, escapeHTML } = require('hexo-util')
const { getPageWordStats, formatWordCount } = require('../common/wordcount')

const KNOWN_OPT_KEYS = new Set([
  'span', 'row', 'tone', 'icon', 'layout', 'updated', 'author', 'style',
  'align', 'cols', 'gap', 'data', 'items', 'since', 'badge', 'role',
  'cover', 'subtitle', 'url', 'cta', 'height', 'ratio'
])

const SPAN_ALIASES = {
  full: 12,
  wide: 8,
  half: 6,
  narrow: 4,
  third: 4,
  quarter: 3
}

const STATS_MARKER_RE = /<!--df-about-stats:([A-Za-z0-9+/=]+)-->/g

const safeText = value => escapeHTML(value == null ? '' : String(value).trim())

const escapeAttr = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

const sanitizeClass = raw => {
  if (!raw) return ''
  return String(raw)
    .trim()
    .split(/\s+/)
    .filter(token => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(token))
    .join(' ')
}

const safeUrl = raw => {
  if (raw == null) return ''
  const str = String(raw).trim()
  if (!str) return ''
  if (/^(?:https?:\/\/|mailto:|\/(?!\/)|\.\/|\.\.\/|#)/i.test(str)) return str
  return ''
}

const clampInt = (raw, min, max, fallback) => {
  if (raw === undefined || raw === null || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

const parseSpan = (raw, fallback = 6) => {
  if (raw === undefined || raw === null || raw === '') return fallback
  const lower = String(raw).trim().toLowerCase()
  if (Object.prototype.hasOwnProperty.call(SPAN_ALIASES, lower)) return SPAN_ALIASES[lower]
  return clampInt(lower, 1, 12, fallback)
}

const parseTone = raw => {
  const lower = String(raw || '').trim().toLowerCase()
  return ['soft', 'accent', 'outline', 'mesh'].includes(lower) ? ` tone-${lower}` : ''
}

const parseBentoStyle = raw => {
  const lower = String(raw || '').trim().toLowerCase()
  return ['minimal', 'glass', 'elevated'].includes(lower) ? ` style-${lower}` : ''
}

const parseTagArgs = args => {
  const joined = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim()
  const opts = { title: '' }
  if (!joined) return opts
  const segments = joined.split(/[,，]/).map(s => s.trim()).filter(Boolean)
  for (const seg of segments) {
    const match = seg.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*([\s\S]*)$/)
    if (match && KNOWN_OPT_KEYS.has(match[1].toLowerCase())) {
      opts[match[1].toLowerCase()] = match[2].trim()
    } else if (!opts.title) {
      opts.title = seg
    }
  }
  return opts
}

const renderIcon = (iconClass, extraClass = '') => {
  const cls = sanitizeClass([iconClass, extraClass].filter(Boolean).join(' '))
  if (!cls) return ''
  return `<i class="${cls}" aria-hidden="true"></i>`
}

const renderCard = ({ extraClass = '', title = '', icon = '', badge = '', span = 6, row = 1, tone = '', body = '' }) => {
  const safeSpan = parseSpan(span, 6)
  const safeRow = clampInt(row, 1, 4, 1)
  const toneCls = parseTone(tone)
  const narrowAttr = safeSpan <= 6 ? ' data-span-narrow' : ''
  const styleParts = [`--df-span:${safeSpan}`]
  if (safeRow > 1) styleParts.push(`--df-row:${safeRow}`)

  let headerHtml = ''
  if (title || badge) {
    const iconHtml = icon ? `<span class="df-bento-icon" aria-hidden="true">${renderIcon(icon)}</span>` : ''
    const titleHtml = title ? `<h2 class="df-bento-title">${safeText(title)}</h2>` : ''
    const badgeHtml = badge ? `<span class="df-bento-badge">${safeText(badge)}</span>` : ''
    headerHtml = `<header class="df-bento-head"><div class="df-bento-title-wrap">${iconHtml}${titleHtml}</div>${badgeHtml}</header>`
  }

  const classes = ['df-bento-card', extraClass, toneCls.trim()].filter(Boolean).join(' ')
  return `<section class="${classes}" style="${styleParts.join(';')}"${narrowAttr}>${headerHtml}<div class="df-bento-body">${body}</div></section>`
}

function createAboutModule (ctx) {
  const urlFor = raw => {
    const cleaned = safeUrl(raw)
    if (!cleaned) return ''
    if (/^(?:https?:\/\/|mailto:|#)/i.test(cleaned)) return cleaned
    return typeof ctx.url_for === 'function' ? ctx.url_for(cleaned) : hexoUrlFor.call(ctx, cleaned)
  }

  const extAttrs = url => (/^https?:\/\//i.test(url) ? ' target="_blank" rel="noopener noreferrer"' : '')

  const renderMarkdown = text => {
    const raw = String(text || '').trim()
    if (!raw) return ''
    return ctx.render.renderSync({ text: raw, engine: 'markdown' }).trim()
  }

  const parseYamlBlock = (content, tagName) => {
    const raw = String(content || '').trim()
    if (!raw) return null
    try {
      return ctx.render.renderSync({ text: raw, engine: 'yaml' })
    } catch (error) {
      ctx.log?.warn?.(`[dragonfly][${tagName}] YAML 解析失败：${error.message}`)
      return null
    }
  }

  const resolveData = (opts, content, tagName) => {
    if (opts.data) {
      const siteData = typeof ctx.locals?.get === 'function' ? ctx.locals.get('data') : ctx.site?.data
      if (siteData && Object.prototype.hasOwnProperty.call(siteData, opts.data)) {
        return siteData[opts.data]
      }
      ctx.log?.warn?.(`[dragonfly][${tagName}] 未找到数据文件 source/_data/${opts.data}.yml`)
      return null
    }
    return parseYamlBlock(content, tagName)
  }

  const getThemeSocialLinks = () => {
    const social = ctx.theme?.config?.social
    if (!social || typeof social !== 'object') return []
    const links = []
    for (const [iconKey, rawValue] of Object.entries(social)) {
      if (!rawValue) continue
      const parts = String(rawValue).split('||').map(s => s.trim())
      const url = urlFor(parts[0])
      if (!url) continue
      links.push({
        icon: iconKey.trim(),
        url,
        name: parts[1] || iconKey.trim()
      })
    }
    return links
  }

  // 1. {% bento [cols:12], [gap:16], [style:default|minimal|glass|elevated] %} ... {% endbento %}
  const bentoTag = (args, content) => {
    const opts = parseTagArgs(args)
    const styleParts = []
    if (opts.cols) styleParts.push(`--df-bento-cols:${clampInt(opts.cols, 1, 12, 12)}`)
    if (opts.gap) styleParts.push(`--df-bento-gap:${clampInt(opts.gap, 4, 48, 16)}px`)
    const styleAttr = styleParts.length ? ` style="${styleParts.join(';')}"` : ''
    const styleCls = parseBentoStyle(opts.style)
    const inner = String(content || '').trim()
    return `<div class="df-bento${styleCls}"${styleAttr}>${inner}</div>`
  }

  // 2. {% bento_card [标题], [icon:...], [span:half], [row:1], [tone:...], [badge:...] %} Markdown {% endbento_card %}
  const bentoCardTag = (args, content) => {
    const opts = parseTagArgs(args)
    return renderCard({
      extraClass: 'df-about-prose',
      title: opts.title,
      icon: opts.icon,
      badge: opts.badge,
      span: parseSpan(opts.span, 6),
      row: opts.row,
      tone: opts.tone,
      body: renderMarkdown(content)
    })
  }

  // 3. {% about_profile [span:full], [align:left|center], [tone:...] %} [YAML] {% endabout_profile %}
  const aboutProfileTag = (args, content) => {
    const opts = parseTagArgs(args)
    const data = parseYamlBlock(content, 'about_profile') || {}
    const cfg = ctx.config || {}
    const themeCfg = ctx.theme?.config || {}

    const name = data.name != null ? String(data.name).trim() : (cfg.author || '')
    const avatarRaw = data.avatar !== false ? (data.avatar || themeCfg.avatar?.img || '') : ''
    const avatarUrl = avatarRaw ? urlFor(avatarRaw) : ''
    const coverUrl = data.cover ? urlFor(data.cover) : ''
    const role = data.role || data.subtitle || opts.role || ''
    const bio = data.tagline || data.bio || data.desc || (data.tagline === false ? '' : (cfg.description || ''))
    const status = data.status || ''
    const location = data.location || ''
    const timezone = data.timezone || ''
    const tags = Array.isArray(data.tags) ? data.tags.map(t => String(t).trim()).filter(Boolean) : []
    const align = String(data.align || opts.align || 'left').trim().toLowerCase() === 'center' ? 'align-center' : ''

    let links = []
    if (Array.isArray(data.links) || Array.isArray(data.socials)) {
      const rawLinks = Array.isArray(data.links) ? data.links : data.socials
      links = rawLinks
        .filter(item => item && typeof item === 'object')
        .map(item => ({
          name: item.name || item.label || '',
          url: urlFor(item.url || item.link),
          icon: item.icon || ''
        }))
        .filter(item => item.url && (item.name || item.icon))
    } else if (data.socials !== false && data.links !== false) {
      links = getThemeSocialLinks()
    }

    const avatarHtml = avatarUrl
      ? `<div class="df-profile-avatar-wrap"><img class="df-profile-avatar no-lightbox" src="${escapeAttr(avatarUrl)}" alt="${safeText(name || 'avatar')}" width="96" height="96" decoding="async"></div>`
      : ''
    const statusHtml = status
      ? `<span class="df-profile-status"><span class="df-status-dot" aria-hidden="true"></span>${safeText(status)}</span>`
      : ''
    const topHtml = (name || statusHtml)
      ? `<div class="df-profile-top">${name ? `<h2 class="df-profile-name">${safeText(name)}</h2>` : ''}${statusHtml}</div>`
      : ''
    const roleHtml = role ? `<p class="df-profile-role">${safeText(role)}</p>` : ''
    const bioHtml = bio ? `<p class="df-profile-bio">${safeText(bio)}</p>` : ''

    const metaParts = []
    if (location) metaParts.push(`<span>${renderIcon('fas fa-location-dot')}${safeText(location)}</span>`)
    if (timezone) metaParts.push(`<span>${renderIcon('far fa-clock')}${safeText(timezone)}</span>`)
    const metaHtml = metaParts.length ? `<div class="df-profile-meta">${metaParts.join('')}</div>` : ''

    const tagsHtml = tags.length
      ? `<div class="df-profile-tags">${tags.map(t => `<span class="df-about-pill">${safeText(t)}</span>`).join('')}</div>`
      : ''

    const linksHtml = links.length
      ? `<div class="df-profile-links">${links.map(l => `<a class="df-profile-link df-bento-link" href="${escapeAttr(l.url)}"${extAttrs(l.url)}>${renderIcon(l.icon)}${l.name ? `<span>${safeText(l.name)}</span>` : ''}</a>`).join('')}</div>`
      : ''

    const coverHtml = coverUrl
      ? `<div class="df-profile-cover" style="background-image:url('${escapeAttr(coverUrl)}')" aria-hidden="true"></div>`
      : ''
    const body = `${coverHtml}<div class="df-profile-inner">${avatarHtml}<div class="df-profile-main">${topHtml}${roleHtml}${bioHtml}${metaHtml}${tagsHtml}${linksHtml}</div></div>`
    return renderCard({
      extraClass: ['df-about-profile', align, coverUrl ? 'has-cover' : ''].filter(Boolean).join(' '),
      span: parseSpan(opts.span, 12),
      row: opts.row,
      tone: opts.tone,
      body
    })
  }

  // 4. {% about_items [标题], [layout:pills|facts|now|meters], [icon:...], [span:half], [updated:...], [data:...] %}
  const aboutItemsTag = (args, content) => {
    const opts = parseTagArgs(args)
    const rawLayout = String(opts.layout || 'pills').trim().toLowerCase()
    const layout = ['pills', 'facts', 'now', 'meters'].includes(rawLayout) ? rawLayout : 'pills'
    const data = resolveData(opts, content, 'about_items')
    const list = Array.isArray(data) ? data : []

    let body = ''
    if (layout === 'pills') {
      const renderPill = item => {
        if (typeof item === 'string' || typeof item === 'number') {
          return `<span class="df-about-pill">${safeText(item)}</span>`
        }
        if (!item || typeof item !== 'object') return ''
        const label = safeText(item.name || item.label || item.text || '')
        if (!label) return ''
        const note = item.note ? `<span class="df-pill-note">· ${safeText(item.note)}</span>` : ''
        const iconHtml = renderIcon(item.icon)
        const href = urlFor(item.url || item.link)
        if (href) {
          return `<a class="df-about-pill df-bento-link" href="${escapeAttr(href)}"${extAttrs(href)}>${iconHtml}<span>${label}</span>${note}</a>`
        }
        return `<span class="df-about-pill">${iconHtml}<span>${label}</span>${note}</span>`
      }

      const hasGroups = list.some(item => item && typeof item === 'object' && Array.isArray(item.items))
      if (hasGroups) {
        body = list.map(grp => {
          if (!grp || typeof grp !== 'object') return ''
          const gLabel = grp.group || grp.title || grp.name || ''
          const gItems = Array.isArray(grp.items) ? grp.items.map(renderPill).filter(Boolean).join('') : ''
          if (!gItems) return ''
          return `<div class="df-about-pills-group">${gLabel ? `<div class="df-about-group-label">${safeText(gLabel)}</div>` : ''}<div class="df-about-pills">${gItems}</div></div>`
        }).filter(Boolean).join('')
      } else {
        body = `<div class="df-about-pills">${list.map(renderPill).filter(Boolean).join('')}</div>`
      }
    } else if (layout === 'facts') {
      const rows = list.map(item => {
        if (!item || typeof item !== 'object') return ''
        const label = safeText(item.label || item.name || item.key || '')
        const val = safeText(item.value ?? item.text ?? '')
        if (!label && !val) return ''
        const href = urlFor(item.url || item.link)
        const valHtml = href ? `<a href="${escapeAttr(href)}"${extAttrs(href)}>${val || escapeAttr(href)}</a>` : val
        return `<li class="df-fact-row"><span class="df-fact-label">${renderIcon(item.icon)}${label}</span><span class="df-fact-value">${valHtml}</span></li>`
      }).filter(Boolean).join('')
      body = `<ul class="df-about-facts">${rows}</ul>`
    } else if (layout === 'now') {
      const rows = list.map(item => {
        if (typeof item === 'string' || typeof item === 'number') {
          return `<li class="df-now-item"><span class="df-now-text">${safeText(item)}</span></li>`
        }
        if (!item || typeof item !== 'object') return ''
        const label = item.label || item.tag || ''
        const text = safeText(item.text || item.value || item.name || '')
        if (!text && !label) return ''
        const href = urlFor(item.url || item.link)
        const textHtml = href ? `<a href="${escapeAttr(href)}"${extAttrs(href)}>${text}</a>` : text
        return `<li class="df-now-item">${label ? `<span class="df-now-label">${safeText(label)}</span>` : ''}<span class="df-now-text">${textHtml}</span></li>`
      }).filter(Boolean).join('')
      body = `<ul class="df-about-now">${rows}</ul>`
    } else if (layout === 'meters') {
      const rows = list.map(item => {
        if (!item || typeof item !== 'object') return ''
        const name = safeText(item.name || item.label || '')
        if (!name) return ''
        const rawLevel = Number(item.level ?? item.value ?? 0)
        const pct = Number.isFinite(rawLevel)
          ? (rawLevel > 0 && rawLevel <= 5 ? Math.round(rawLevel * 20) : Math.min(100, Math.max(0, Math.round(rawLevel))))
          : 0
        const meta = item.note ? safeText(item.note) : `${pct}%`
        return `<li class="df-meter-item"><div class="df-meter-head"><span class="df-meter-name">${renderIcon(item.icon)}${name}</span><span class="df-meter-meta">${meta}</span></div><div class="df-meter-track" role="progressbar" aria-label="${name}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="df-meter-fill" style="width:${pct}%"></div></div></li>`
      }).filter(Boolean).join('')
      body = `<ul class="df-about-meters">${rows}</ul>`
    }

    const badge = opts.badge || (opts.updated ? `${opts.updated}` : '')
    return renderCard({
      extraClass: `df-about-items layout-${layout}`,
      title: opts.title,
      icon: opts.icon,
      badge,
      span: parseSpan(opts.span, 6),
      row: opts.row,
      tone: opts.tone,
      body
    })
  }

  // 5. {% about_projects [标题], [cols:2], [icon:...], [span:full], [data:...] %}
  const aboutProjectsTag = (args, content) => {
    const opts = parseTagArgs(args)
    const data = resolveData(opts, content, 'about_projects')
    const list = Array.isArray(data) ? data : []
    const cols = clampInt(opts.cols, 1, 3, 2)

    const cards = list.map(item => {
      if (!item || typeof item !== 'object') return ''
      const name = safeText(item.name || item.title || '')
      if (!name) return ''
      const desc = item.desc || item.description || ''
      const url = urlFor(item.url || item.repo || item.link)
      const demo = urlFor(item.demo || item.preview)
      const cover = urlFor(item.cover || item.image)
      const status = item.status || ''
      const tags = Array.isArray(item.tags) ? item.tags.map(t => String(t).trim()).filter(Boolean) : []

      const thumbHtml = cover
        ? `<img class="df-project-thumb no-lightbox" src="${escapeAttr(cover)}" alt="" width="24" height="24" loading="lazy" decoding="async">`
        : renderIcon(item.icon || 'fas fa-cube')
      const nameHtml = url
        ? `<a class="df-project-name df-bento-link" href="${escapeAttr(url)}"${extAttrs(url)}>${thumbHtml}<span>${name}</span></a>`
        : `<span class="df-project-name">${thumbHtml}<span>${name}</span></span>`
      const statusHtml = status ? `<span class="df-project-status">${safeText(status)}</span>` : ''
      const descHtml = desc ? `<p class="df-project-desc">${safeText(desc)}</p>` : ''
      const tagsHtml = tags.length
        ? `<div class="df-project-tags">${tags.map(t => `<span class="df-project-tag">${safeText(t)}</span>`).join('')}</div>`
        : ''
      const demoHtml = demo
        ? `<a class="df-project-demo df-bento-link" href="${escapeAttr(demo)}"${extAttrs(demo)}>Demo</a>`
        : ''
      const footHtml = (tagsHtml || demoHtml) ? `<div class="df-project-foot">${tagsHtml}${demoHtml}</div>` : ''

      return `<article class="df-project-item"><div class="df-project-head">${nameHtml}${statusHtml}</div>${descHtml}${footHtml}</article>`
    }).filter(Boolean).join('')

    return renderCard({
      extraClass: 'df-about-projects',
      title: opts.title,
      icon: opts.icon || (opts.title ? 'fas fa-code-branch' : ''),
      badge: opts.badge,
      span: parseSpan(opts.span, 12),
      row: opts.row,
      tone: opts.tone,
      body: `<div class="df-about-projects-grid" style="--df-subcols:${cols}">${cards}</div>`
    })
  }

  // 6. {% about_stats [标题], [items:posts,words,categories,tags,runtime], [since:YYYY-MM-DD], [span:half] %}
  const aboutStatsTag = (args, content) => {
    const opts = parseTagArgs(args)
    const rawItems = opts.items
      ? opts.items.split(/[|/\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
      : ['posts', 'words', 'categories', 'tags', 'runtime']
    const customData = parseYamlBlock(content, 'about_stats')
    const custom = Array.isArray(customData)
      ? customData
        .filter(item => item && typeof item === 'object' && item.label != null && item.value != null)
        .map(item => ({ label: String(item.label).trim(), value: String(item.value).trim() }))
      : []
    const payload = Buffer.from(JSON.stringify({
      items: rawItems,
      since: opts.since || '',
      custom
    }), 'utf8').toString('base64')

    return renderCard({
      extraClass: 'df-about-stats',
      title: opts.title,
      icon: opts.icon || (opts.title ? 'fas fa-chart-simple' : ''),
      badge: opts.badge,
      span: parseSpan(opts.span, 6),
      row: opts.row,
      tone: opts.tone,
      body: `<div class="df-about-stats-grid"><!--df-about-stats:${payload}--></div>`
    })
  }

  // 构建期确定性解析 about_stats 占位符（所有文章、分类、标签与字数均已就绪后执行，零并发竞态、零客户端 JS）。
  const resolveAboutStatsHtml = html => {
    if (!html || !html.includes('<!--df-about-stats:')) return html

    const getLocals = key => (typeof ctx.locals?.get === 'function' ? ctx.locals.get(key) : ctx.site?.[key])
    const toArray = col => {
      if (!col) return []
      if (Array.isArray(col)) return col
      if (typeof col.toArray === 'function') return col.toArray()
      return Array.from(col)
    }

    const htmlLangMatch = html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i)
    const fallbackLang = Array.isArray(ctx.config?.language) ? ctx.config.language[0] : (ctx.config?.language || 'en')
    const pageLang = (htmlLangMatch?.[1] || fallbackLang || 'en').trim()
    const i18nIndex = getLocals('dragonfly_i18n')
    let localeBucket = null
    if (i18nIndex?.config?.enable && i18nIndex.localeData) {
      localeBucket = i18nIndex.localeData.get(pageLang) ||
        Array.from(i18nIndex.localeData.entries()).find(([k]) => k.toLowerCase() === pageLang.toLowerCase())?.[1] ||
        null
    }

    const posts = toArray(localeBucket ? localeBucket.posts : getLocals('posts')).filter(p => p && p.published !== false && p.hidden !== true)
    const categories = toArray(localeBucket ? localeBucket.categories : getLocals('categories')).filter(c => c && c.length > 0)
    const tags = toArray(localeBucket ? localeBucket.tags : getLocals('tags')).filter(t => t && t.length > 0)

    const isZh = /^zh/i.test(String(pageLang))
    const labels = isZh
      ? { posts: '文章', words: '总字数', categories: '分类', tags: '标签', runtime: '已运行', dayUnit: ' 天' }
      : { posts: 'Posts', words: 'Words', categories: 'Categories', tags: 'Tags', runtime: 'Online', dayUnit: ' d' }

    let totalWordsCache = null
    const getTotalWords = () => {
      if (totalWordsCache === null) {
        let sum = 0
        for (const p of posts) sum += getPageWordStats(p).total
        totalWordsCache = formatWordCount(sum)
      }
      return totalWordsCache
    }

    const computeRuntimeDays = sinceOverride => {
      const themeCfg = ctx.theme?.config || {}
      const rawSince = sinceOverride || themeCfg.aside?.card_webinfo?.runtime_date || themeCfg.footer?.owner?.since || ''
      if (!rawSince) return null
      const normalized = /^\d{4}$/.test(String(rawSince).trim()) ? `${String(rawSince).trim()}-01-01` : String(rawSince).trim()
      const startMs = Date.parse(normalized)
      if (!Number.isFinite(startMs)) return null
      const days = Math.max(0, Math.floor((Date.now() - startMs) / 86400000))
      return `${days}${labels.dayUnit}`
    }

    return html.replace(STATS_MARKER_RE, (_, encoded) => {
      let spec
      try {
        spec = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))
      } catch {
        return ''
      }
      const cells = []
      for (const key of (Array.isArray(spec.items) ? spec.items : [])) {
        if (key === 'posts') cells.push({ label: labels.posts, value: String(posts.length) })
        else if (key === 'words') cells.push({ label: labels.words, value: String(getTotalWords()) })
        else if (key === 'categories') cells.push({ label: labels.categories, value: String(categories.length) })
        else if (key === 'tags') cells.push({ label: labels.tags, value: String(tags.length) })
        else if (key === 'runtime') {
          const val = computeRuntimeDays(spec.since)
          if (val !== null) cells.push({ label: labels.runtime, value: val })
        }
      }
      if (Array.isArray(spec.custom)) {
        for (const item of spec.custom) {
          if (item?.label && item?.value != null) cells.push({ label: item.label, value: item.value })
        }
      }
      return cells.map(c => `<div class="df-stat-cell"><span class="df-stat-value">${safeText(c.value)}</span><span class="df-stat-label">${safeText(c.label)}</span></div>`).join('')
    })
  }

  // 7. {% about_quote [标题], [author:...], [icon:...], [span:half], [tone:soft] %} 引文 {% endabout_quote %}
  const aboutQuoteTag = (args, content) => {
    const opts = parseTagArgs(args)
    const quoteHtml = renderMarkdown(content)
    const authorHtml = opts.author ? `<figcaption class="df-quote-author">— ${safeText(opts.author)}</figcaption>` : ''
    const body = `<figure class="df-quote-figure"><blockquote class="df-quote-text">${quoteHtml}</blockquote>${authorHtml}</figure>`
    return renderCard({
      extraClass: 'df-about-quote',
      title: opts.title,
      icon: opts.icon || (opts.title ? 'fas fa-quote-left' : ''),
      badge: opts.badge,
      span: parseSpan(opts.span, 6),
      row: opts.row,
      tone: opts.tone || 'soft',
      body
    })
  }

  // 8. {% about_media [标题], [layout:grid|list], [cols:2], [icon:...], [span:full], [data:...] %}
  const aboutMediaTag = (args, content) => {
    const opts = parseTagArgs(args)
    const data = resolveData(opts, content, 'about_media')
    const list = Array.isArray(data) ? data : []
    const isList = String(opts.layout || 'grid').trim().toLowerCase() === 'list'
    const cols = clampInt(opts.cols, 1, 3, 2)

    const items = list.map(item => {
      if (!item || typeof item !== 'object') return ''
      const title = safeText(item.title || item.name || '')
      if (!title) return ''
      const subtitle = item.subtitle || item.author || item.creator || ''
      const category = item.category || item.type || ''
      const note = item.note || item.desc || item.comment || ''
      const cover = urlFor(item.cover || item.image)
      const url = urlFor(item.url || item.link)

      const visualHtml = cover
        ? `<img class="df-media-cover no-lightbox" src="${escapeAttr(cover)}" alt="${title}" width="52" height="69" loading="lazy" decoding="async">`
        : `<span class="df-media-icon" aria-hidden="true">${renderIcon(item.icon || 'fas fa-bookmark')}</span>`
      const titleHtml = url
        ? `<a class="df-media-title df-bento-link" href="${escapeAttr(url)}"${extAttrs(url)}>${title}</a>`
        : `<span class="df-media-title">${title}</span>`
      const catHtml = category ? `<span class="df-media-cat">${safeText(category)}</span>` : ''
      const subHtml = subtitle ? `<p class="df-media-sub">${safeText(subtitle)}</p>` : ''
      const noteHtml = note ? `<p class="df-media-note">${safeText(note)}</p>` : ''

      return `<article class="df-media-item">${visualHtml}<div class="df-media-body"><div class="df-media-head">${titleHtml}${catHtml}</div>${subHtml}${noteHtml}</div></article>`
    }).filter(Boolean).join('')

    return renderCard({
      extraClass: 'df-about-media',
      title: opts.title,
      icon: opts.icon || (opts.title ? 'fas fa-book-open' : ''),
      badge: opts.badge,
      span: parseSpan(opts.span, 12),
      row: opts.row,
      tone: opts.tone,
      body: `<div class="df-about-media-grid${isList ? ' is-list' : ''}" style="--df-subcols:${cols}">${items}</div>`
    })
  }

  // 9. {% about_banner [标题], [subtitle:...], [badge:...], [cover:...], [url:...], [cta:...], [height:220], [span:full] %}
  const aboutBannerTag = (args, content) => {
    const opts = parseTagArgs(args)
    const rawBody = String(content || '').trim()
    const coverUrl = urlFor(opts.cover)
    const actionUrl = urlFor(opts.url)
    const minH = clampInt(opts.height, 140, 480, 210)
    const bgStyle = coverUrl
      ? `background-image:url('${escapeAttr(coverUrl)}');min-height:${minH}px`
      : `min-height:${minH}px`

    const badgeHtml = opts.badge ? `<span class="df-banner-badge">${safeText(opts.badge)}</span>` : ''
    const titleHtml = opts.title ? `<h2 class="df-banner-title">${safeText(opts.title)}</h2>` : ''
    const subtitleHtml = opts.subtitle ? `<p class="df-banner-sub">${safeText(opts.subtitle)}</p>` : ''
    const extraHtml = rawBody ? `<div class="df-banner-extra">${renderMarkdown(rawBody)}</div>` : ''
    const ctaHtml = actionUrl
      ? `<a class="df-banner-cta df-bento-link" href="${escapeAttr(actionUrl)}"${extAttrs(actionUrl)}><span>${safeText(opts.cta || '了解更多')}</span>${renderIcon('fas fa-arrow-right')}</a>`
      : ''

    const body = `<div class="df-banner-stage${coverUrl ? ' has-cover' : ''}" style="${bgStyle}"><div class="df-banner-content">${badgeHtml}${titleHtml}${subtitleHtml}${extraHtml}${ctaHtml}</div></div>`
    return renderCard({
      extraClass: 'df-about-banner',
      span: parseSpan(opts.span, 12),
      row: opts.row,
      tone: opts.tone || (coverUrl ? '' : 'mesh'),
      body
    })
  }

  // 10. {% about_timeline [标题], [icon:...], [span:half], [data:...] %} YAML {% endabout_timeline %}
  const aboutTimelineTag = (args, content) => {
    const opts = parseTagArgs(args)
    const data = resolveData(opts, content, 'about_timeline')
    const list = Array.isArray(data) ? data : []

    const items = list.map(item => {
      if (!item || typeof item !== 'object') return ''
      const title = safeText(item.title || item.name || '')
      if (!title) return ''
      const time = item.time || item.date || item.period || ''
      const org = item.org || item.place || item.subtitle || ''
      const desc = item.desc || item.note || ''
      const url = urlFor(item.url || item.link)
      const curCls = item.current ? ' is-current' : ''

      const timeHtml = time ? `<span class="df-tl-time">${safeText(time)}</span>` : ''
      const titleHtml = url
        ? `<a class="df-tl-title df-bento-link" href="${escapeAttr(url)}"${extAttrs(url)}>${title}</a>`
        : `<span class="df-tl-title">${title}</span>`
      const orgHtml = org ? `<span class="df-tl-org">${safeText(org)}</span>` : ''
      const descHtml = desc ? `<p class="df-tl-desc">${safeText(desc)}</p>` : ''

      return `<li class="df-tl-item${curCls}"><span class="df-tl-dot" aria-hidden="true"></span><div class="df-tl-content"><div class="df-tl-head">${titleHtml}${timeHtml}</div>${orgHtml}${descHtml}</div></li>`
    }).filter(Boolean).join('')

    return renderCard({
      extraClass: 'df-about-timeline',
      title: opts.title,
      icon: opts.icon || (opts.title ? 'fas fa-clock-rotate-left' : ''),
      badge: opts.badge,
      span: parseSpan(opts.span, 6),
      row: opts.row,
      tone: opts.tone,
      body: `<ol class="df-about-tl-list">${items}</ol>`
    })
  }

  // 11. {% about_contact [标题], [cols:2], [icon:...], [span:half], [data:...] %} YAML {% endabout_contact %}
  const aboutContactTag = (args, content) => {
    const opts = parseTagArgs(args)
    const data = resolveData(opts, content, 'about_contact')
    const list = Array.isArray(data) ? data : []
    const cols = clampInt(opts.cols, 1, 3, 2)

    const items = list.map(item => {
      if (!item || typeof item !== 'object') return ''
      const name = safeText(item.name || item.label || '')
      const value = safeText(item.value || item.handle || item.text || '')
      if (!name && !value) return ''
      const url = urlFor(item.url || item.link)
      const note = item.note ? `<span class="df-contact-note">${safeText(item.note)}</span>` : ''
      const iconHtml = `<span class="df-contact-icon" aria-hidden="true">${renderIcon(item.icon || 'fas fa-link')}</span>`
      const textHtml = `<span class="df-contact-body"><span class="df-contact-name">${name || value}</span>${value && name ? `<span class="df-contact-val">${value}</span>` : ''}${note}</span>`
      if (url) {
        return `<a class="df-contact-tile df-bento-link" href="${escapeAttr(url)}"${extAttrs(url)}>${iconHtml}${textHtml}</a>`
      }
      return `<div class="df-contact-tile">${iconHtml}${textHtml}</div>`
    }).filter(Boolean).join('')

    return renderCard({
      extraClass: 'df-about-contact',
      title: opts.title,
      icon: opts.icon || (opts.title ? 'fas fa-paper-plane' : ''),
      badge: opts.badge,
      span: parseSpan(opts.span, 6),
      row: opts.row,
      tone: opts.tone,
      body: `<div class="df-about-contact-grid" style="--df-subcols:${cols}">${items}</div>`
    })
  }

  // 12. {% about_gallery [标题], [cols:3], [ratio:4/3|1/1|16/9], [icon:...], [span:half], [data:...] %} YAML {% endabout_gallery %}
  const aboutGalleryTag = (args, content) => {
    const opts = parseTagArgs(args)
    const data = resolveData(opts, content, 'about_gallery')
    const list = Array.isArray(data) ? data : []
    const cols = clampInt(opts.cols, 1, 4, 3)
    const ratioRaw = String(opts.ratio || '4/3').trim()
    const ratio = /^\d+\s*\/\s*\d+$/.test(ratioRaw) ? ratioRaw.replace(/\s+/g, '') : '4/3'

    const items = list.map(item => {
      const obj = typeof item === 'string' ? { src: item } : item
      if (!obj || typeof obj !== 'object') return ''
      const src = urlFor(obj.src || obj.url || obj.image)
      if (!src) return ''
      const alt = safeText(obj.alt || obj.caption || obj.title || '')
      const caption = obj.caption || obj.title || ''
      const link = urlFor(obj.link)
      const imgHtml = `<img class="df-gallery-img" src="${escapeAttr(src)}" alt="${alt}" loading="lazy" decoding="async">`
      const capHtml = caption ? `<figcaption class="df-gallery-cap">${safeText(caption)}</figcaption>` : ''
      const figure = `<figure class="df-gallery-tile" style="--df-ratio:${ratio}">${imgHtml}${capHtml}</figure>`
      if (link) {
        return `<a class="df-gallery-link df-bento-link" href="${escapeAttr(link)}"${extAttrs(link)}>${figure}</a>`
      }
      return figure
    }).filter(Boolean).join('')

    return renderCard({
      extraClass: 'df-about-gallery',
      title: opts.title,
      icon: opts.icon || (opts.title ? 'fas fa-images' : ''),
      badge: opts.badge,
      span: parseSpan(opts.span, 6),
      row: opts.row,
      tone: opts.tone,
      body: `<div class="df-about-gallery-grid" style="--df-subcols:${cols}">${items}</div>`
    })
  }

  return {
    bentoTag,
    bentoCardTag,
    aboutProfileTag,
    aboutItemsTag,
    aboutProjectsTag,
    aboutStatsTag,
    aboutQuoteTag,
    aboutMediaTag,
    aboutBannerTag,
    aboutTimelineTag,
    aboutContactTag,
    aboutGalleryTag,
    resolveAboutStatsHtml
  }
}

if (typeof hexo !== 'undefined' && hexo?.extend?.tag) {
  const api = createAboutModule(hexo)
  hexo.extend.tag.register('bento', api.bentoTag, { ends: true })
  hexo.extend.tag.register('bento_card', api.bentoCardTag, { ends: true })
  hexo.extend.tag.register('about_profile', api.aboutProfileTag, { ends: true })
  hexo.extend.tag.register('about_items', api.aboutItemsTag, { ends: true })
  hexo.extend.tag.register('about_projects', api.aboutProjectsTag, { ends: true })
  hexo.extend.tag.register('about_stats', api.aboutStatsTag, { ends: true })
  hexo.extend.tag.register('about_quote', api.aboutQuoteTag, { ends: true })
  hexo.extend.tag.register('about_media', api.aboutMediaTag, { ends: true })
  hexo.extend.tag.register('about_banner', api.aboutBannerTag, { ends: true })
  hexo.extend.tag.register('about_timeline', api.aboutTimelineTag, { ends: true })
  hexo.extend.tag.register('about_contact', api.aboutContactTag, { ends: true })
  hexo.extend.tag.register('about_gallery', api.aboutGalleryTag, { ends: true })
  hexo.extend.filter.register('after_render:html', api.resolveAboutStatsHtml, 5)
}

module.exports = {
  createAboutModule,
  parseTagArgs,
  parseSpan,
  safeUrl
}
