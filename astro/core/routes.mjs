// SPDX-License-Identifier: Apache-2.0
// 共享静态路由分页与端点构建辅助（分类/标签/归档/搜索/RSS/Atom）。
import { getBaseConfig, getLocaleBundle, getTranslator, fullUrlFor } from './config.mjs'
import { getLocaleData } from './content.mjs'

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

export async function buildSearchJsonResponse (lang) {
  const localeData = await getLocaleData(lang)
  const records = localeData.docs
    .filter(d => d.showInSearch && !d.encrypted)
    .map(doc => {
      const raw = String(doc.rawBody || '')
      const headings = []
      const sections = []
      const lines = raw.split(/\r?\n/)
      let currentTitle = ''
      let currentBuf = []
      let inFence = false

      const flushSection = () => {
        if (!currentTitle) return
        const text = currentBuf.join(' ').replace(/\s+/g, ' ').trim().slice(0, 400)
        sections.push({ id: currentTitle.toLowerCase().replace(/\s+/g, '-'), title: currentTitle, content: text })
      }

      for (const line of lines) {
        if (/^(`{3,}|~{3,})/.test(line.trim())) { inFence = !inFence; continue }
        if (inFence) continue
        const hm = line.match(/^#{1,6}\s+(.+)$/)
        if (hm) {
          flushSection()
          currentTitle = hm[1].trim()
          headings.push(currentTitle)
          currentBuf = []
        } else {
          currentBuf.push(line)
        }
      }
      flushSection()

      const cleanContent = raw
        .replace(/^import\s+[\s\S]*?;?\s*$/gm, '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/:::[^\r\n]*/g, ' ')
        .replace(/[*_`~>#|\[\]()]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()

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

function escapeXml (str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export async function buildAtomResponse (lang) {
  const { site } = getLocaleBundle(lang)
  const localeData = await getLocaleData(lang)
  const items = localeData.docs.filter(d => d.showInFeed && !d.encrypted).slice(0, 20)
  const pref = localeData.prefix
  const feedUrl = fullUrlFor(`/${pref}atom.xml`)
  const homeUrl = fullUrlFor(`/${pref}`)
  const updated = (items[0]?.updated || new Date()).toISOString()

  const entries = items.map(post => {
    const link = fullUrlFor(post.url)
    return `  <entry>
    <title>${escapeXml(post.title)}</title>
    <link href="${escapeXml(link)}"/>
    <id>${escapeXml(link)}</id>
    <published>${post.date.toISOString()}</published>
    <updated>${post.updated.toISOString()}</updated>
    <summary type="text">${escapeXml(post.description || post.excerpt)}</summary>
  </entry>`
  }).join('\n')

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXml(lang)}">
  <title>${escapeXml(site.title)}</title>
  <subtitle>${escapeXml(site.description)}</subtitle>
  <link href="${escapeXml(feedUrl)}" rel="self"/>
  <link href="${escapeXml(homeUrl)}"/>
  <updated>${updated}</updated>
  <id>${escapeXml(homeUrl)}</id>
  <author><name>${escapeXml(site.author)}</name></author>
${entries}
</feed>`

  return new Response(xml, { headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } })
}
