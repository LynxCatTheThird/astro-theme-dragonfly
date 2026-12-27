// SPDX-License-Identifier: Apache-2.0
// 共享静态路由分页与端点构建辅助（分类/标签/归档/搜索/RSS/Atom）。
import path from 'node:path'
import { createRequire } from 'node:module'
import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import { getLocaleBundle, getTranslator, THEME_DIR, fullUrlFor } from './config.mjs'
import { getLocaleData } from './content.mjs'

const require = createRequire(import.meta.url)
const { resolveSearchText } = require(path.join(THEME_DIR, 'scripts', 'common', 'content.js'))

export function buildCategoryPaths (localeData, perPage = 10) {
  const paths = []
  for (const cat of localeData.categories) {
    const totalPages = Math.max(1, Math.ceil(cat.posts.length / perPage))
    for (let page = 1; page <= totalPages; page++) {
      const slug = page === 1 ? cat.slugPath : `${cat.slugPath}/page/${page}`
      const slice = cat.posts.slice((page - 1) * perPage, page * perPage)
      paths.push({
        params: { slug },
        props: {
          cat,
          docs: slice,
          currentPage: page,
          totalPages,
          totalCount: cat.posts.length,
          basePath: cat.url,
          currentPath: page === 1 ? cat.url : `${cat.url}page/${page}/`
        }
      })
    }
  }
  return paths
}

export function buildTagPaths (localeData, perPage = 10) {
  const paths = []
  for (const tag of localeData.tags) {
    const totalPages = Math.max(1, Math.ceil(tag.posts.length / perPage))
    for (let page = 1; page <= totalPages; page++) {
      const slug = page === 1 ? tag.name : `${tag.name}/page/${page}`
      const slice = tag.posts.slice((page - 1) * perPage, page * perPage)
      paths.push({
        params: { slug },
        props: {
          tag,
          docs: slice,
          currentPage: page,
          totalPages,
          totalCount: tag.posts.length,
          basePath: tag.url,
          currentPath: page === 1 ? tag.url : `${tag.url}page/${page}/`
        }
      })
    }
  }
  return paths
}

export function buildArchivePaths (localeData, lang, perPage = 10) {
  const t = getTranslator(lang)
  const pref = localeData.prefix
  const paths = []

  const addBucket = (slugBase, title, heading, list) => {
    const totalPages = Math.max(1, Math.ceil(list.length / perPage))
    const baseUrl = `/${pref}archives/${slugBase ? slugBase + '/' : ''}`
    for (let page = 1; page <= totalPages; page++) {
      const slug = page === 1 ? (slugBase || undefined) : `${slugBase ? slugBase + '/' : ''}page/${page}`
      const slice = list.slice((page - 1) * perPage, page * perPage)
      paths.push({
        params: { slug },
        props: {
          title,
          heading,
          docs: slice,
          currentPage: page,
          totalPages,
          totalCount: list.length,
          basePath: baseUrl,
          currentPath: page === 1 ? baseUrl : `${baseUrl}page/${page}/`
        }
      })
    }
  }

  addBucket('', t('page.archives'), t('page.articles'), localeData.archiveDocs)

  for (const [year, posts] of localeData.archiveByYear.entries()) {
    addBucket(String(year), `${t('page.archives')}: ${year}`, String(year), posts)
  }

  for (const m of localeData.archiveMonths) {
    addBucket(m.key, `${t('page.archives')}: ${m.label}`, m.label, m.posts)
  }

  return paths
}

function createGithubSlugger () {
  const seen = new Map()
  return raw => {
    const base = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s+/g, '-')
    const count = seen.get(base) || 0
    seen.set(base, count + 1)
    return count === 0 ? base : `${base}-${count}`
  }
}

export async function buildSearchJsonResponse (lang) {
  const localeData = await getLocaleData(lang)
  const { theme } = getLocaleBundle(lang)
  const provider = theme.search?.use
  const field = (provider === 'fuse' ? theme.search?.fuse?.field : theme.search?.minisearch?.field) || 'post'
  const sources = []
  if (field === 'post' || field === 'all') {
    sources.push(...localeData.docs.filter(d => d.showInSearch && !d.encrypted))
  }
  if (field === 'page' || field === 'all') {
    sources.push(...localeData.pages.filter(p => !p.hidden && !p.encrypted).map(p => ({
      title: p.title,
      url: p.url,
      rawBody: p.entry?.body || '',
      tags: [],
      categories: []
    })))
  }

  const records = sources.map(doc => {
    const excerptLimit = Math.max(0, Number(doc.searchExcerptLength) || 0)
    const raw = String(doc.rawBody || '')

    if (excerptLimit > 0) {
      const summaryContent = resolveSearchText(doc.entry?.body || raw, doc.description || '', excerptLimit)
      return {
        title: doc.title,
        url: doc.url,
        headings: '',
        content: summaryContent,
        tags: doc.tags,
        categories: doc.categories
      }
    }

    const slugify = createGithubSlugger()
    const headings = []
    const sections = []
    const lines = raw.split(/\r?\n/)
    let currentTitle = ''
    let currentId = ''
    let currentBuf = []
    let inFence = false

    const flushSection = () => {
      if (!currentTitle) return
      const text = currentBuf.join(' ').replace(/\s+/g, ' ').trim().slice(0, 400)
      sections.push({ id: currentId, title: currentTitle, content: text })
    }

    for (const line of lines) {
      if (/^(`{3,}|~{3,})/.test(line.trim())) { inFence = !inFence; continue }
      if (inFence) continue
      const hm = line.match(/^#{1,6}\s+(.+)$/)
      if (hm) {
        flushSection()
        currentTitle = hm[1].trim()
        currentId = slugify(currentTitle)
        headings.push(currentTitle)
        currentBuf = []
      } else {
        currentBuf.push(line)
      }
    }
    flushSection()

    const cleanContent = resolveSearchText(raw, '', 0)

    return {
      title: doc.title,
      url: doc.url,
      headings: headings.join(' '),
      content: cleanContent,
      tags: doc.tags,
      categories: doc.categories,
      ...(sections.length ? { sections } : {})
    }
  })

  return new Response(JSON.stringify(records), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  })
}

let feedMdProcessorPromise = null
function getFeedMarkdownProcessor () {
  if (!feedMdProcessorPromise) {
    feedMdProcessorPromise = createMarkdownProcessor({ syntaxHighlight: false, gfm: true })
  }
  return feedMdProcessorPromise
}

function stripMdxForFeed (raw) {
  return String(raw || '')
    .replace(/^import\s+[\s\S]*?;?\s*$/gm, '')
    .replace(/^export\s+[\s\S]*?;?\s*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<HideInline\b[^>]*\bcontent="([^"]*)"[^>]*\/>/g, '$1')
    .replace(/<[A-Z][A-Za-z0-9]*\b[^>]*\/>/g, '')
    .replace(/<\/?[A-Z][A-Za-z0-9]*\b[^>]*>/g, '')
    .replace(/^:::\s*\w*[^\r\n]*$/gm, '')
    .trim()
}

export async function renderFeedHtml (rawBody) {
  const cleaned = stripMdxForFeed(rawBody)
  if (!cleaned) return ''
  const processor = await getFeedMarkdownProcessor()
  const { code } = await processor.render(cleaned)
  return String(code || '').trim()
}

function selectFeedDocs (localeData, theme) {
  const limitRaw = theme?.feed?.limit
  const limit = limitRaw === 0 ? 0 : Math.max(1, Number(limitRaw) || 20)
  const eligible = localeData.docs.filter(d => d.showInFeed && !d.encrypted)
  return limit > 0 ? eligible.slice(0, limit) : eligible
}

export async function buildRssItems (lang) {
  const { theme } = getLocaleBundle(lang)
  const localeData = await getLocaleData(lang)
  const includeContent = theme?.feed?.content !== false
  const docs = selectFeedDocs(localeData, theme)

  const items = []
  for (const post of docs) {
    const item = {
      title: post.title,
      pubDate: post.date,
      description: post.description || post.excerpt,
      link: post.url,
      categories: post.tags
    }
    if (includeContent && !post.encrypted) {
      const html = await renderFeedHtml(post.entry?.body || post.rawBody || '')
      if (html) item.content = html
    }
    items.push(item)
  }
  return items
}

function escapeXml (str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export async function buildAtomResponse (lang) {
  const { site, theme } = getLocaleBundle(lang)
  const localeData = await getLocaleData(lang)
  const includeContent = theme?.feed?.content !== false
  const items = selectFeedDocs(localeData, theme)
  const pref = localeData.prefix
  const feedUrl = fullUrlFor(`/${pref}atom.xml`)
  const homeUrl = fullUrlFor(`/${pref}`)
  const updated = (items[0]?.updated || new Date()).toISOString()

  const entries = []
  for (const post of items) {
    const link = fullUrlFor(post.url)
    const contentHtml = includeContent && !post.encrypted
      ? await renderFeedHtml(post.entry?.body || post.rawBody || '')
      : ''
    const contentTag = contentHtml ? `\n    <content type="html">${escapeXml(contentHtml)}</content>` : ''
    entries.push(`  <entry>
    <title>${escapeXml(post.title)}</title>
    <link href="${escapeXml(link)}"/>
    <id>${escapeXml(link)}</id>
    <published>${post.date.toISOString()}</published>
    <updated>${post.updated.toISOString()}</updated>
    <summary type="text">${escapeXml(post.description || post.excerpt)}</summary>${contentTag}
  </entry>`)
  }

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXml(lang)}">
  <title>${escapeXml(site.title)}</title>
  <subtitle>${escapeXml(site.description)}</subtitle>
  <link href="${escapeXml(feedUrl)}" rel="self"/>
  <link href="${escapeXml(homeUrl)}"/>
  <updated>${updated}</updated>
  <id>${escapeXml(homeUrl)}</id>
  <author><name>${escapeXml(site.author)}</name></author>
${entries.join('\n')}
</feed>`

  return new Response(xml, { headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } })
}
