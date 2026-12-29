// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { pathToFileURL } = require('node:url')

const unescapeHTML = str => String(str)
  .replace(/&quot;/g, '"')
  .replace(/&#0*39;|&#x0*27;/gi, '\'')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&')

const CACHE_SCHEMA_VERSION = 1
const MAX_CACHE_SIZE = 500
const MERMAID_CACHE_FILE = path.join(process.cwd(), '.astro', 'dragonfly-cache', 'mermaid-v1.json')
const renderCache = new Map()
const inFlightRenders = new Map()
let diskCacheLoaded = false
let diskCacheDirty = false
let flushHookBound = false
let flushTimer = null
let mermaidInstancePromise = null

function ensureDiskCacheLoaded () {
  if (diskCacheLoaded) return
  diskCacheLoaded = true
  try {
    if (fs.existsSync(MERMAID_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MERMAID_CACHE_FILE, 'utf8'))
      if (parsed && parsed.v === CACHE_SCHEMA_VERSION && parsed.entries && typeof parsed.entries === 'object') {
        for (const [k, val] of Object.entries(parsed.entries)) {
          if (typeof val === 'string' && renderCache.size < MAX_CACHE_SIZE) {
            renderCache.set(k, val)
          }
        }
      }
    }
  } catch {}
}

function flushMermaidCache () {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (!diskCacheDirty) return
  diskCacheDirty = false
  try {
    fs.mkdirSync(path.dirname(MERMAID_CACHE_FILE), { recursive: true })
    const entries = Object.fromEntries(renderCache.entries())
    const tmpFile = `${MERMAID_CACHE_FILE}.${process.pid}.tmp`
    fs.writeFileSync(tmpFile, JSON.stringify({ v: CACHE_SCHEMA_VERSION, entries }), 'utf8')
    fs.renameSync(tmpFile, MERMAID_CACHE_FILE)
  } catch {}
}

function scheduleMermaidFlush () {
  if (!flushHookBound) {
    flushHookBound = true
    process.once('beforeExit', () => flushMermaidCache())
  }
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = setTimeout(() => {
    flushTimer = null
    flushMermaidCache()
  }, 400)
  flushTimer.unref?.()
}

const MERMAID_WRAP_RE = /<div class="mermaid-wrap">\s*<pre\b([^>]*)>([\s\S]*?)<\/pre>\s*<\/div>/g
const MERMAID_CODE_RE = /<pre><code class="(?:language-)?mermaid">([\s\S]*?)<\/code><\/pre>/g
const MERMAID_CLASS_RE = /\bclass="[^"]*\bmermaid-src\b[^"]*"/
const DATA_CONFIG_RE = /\bdata-config="([^"]*)"/
const INIT_THEME_RE = /%%\{\s*init\s*:[\s\S]*?["']theme["']\s*:/

const getMermaidInstance = async () => {
  if (!mermaidInstancePromise) {
    mermaidInstancePromise = (async () => {
      const entryUrl = pathToFileURL(require.resolve('mermaid')).href
      const mod = await import(entryUrl)
      const createMermaid = mod.createMermaid || mod.default?.createMermaid
      if (typeof createMermaid === 'function') {
        const instance = createMermaid()
        instance.initialize({ startOnLoad: false })
        return instance
      }
      const mermaid = mod.default || mod
      mermaid.initialize({ startOnLoad: false })
      return mermaid
    })().catch(err => {
      mermaidInstancePromise = null
      throw err
    })
  }
  return mermaidInstancePromise
}

const parseBlockConfig = (rawConfig, log, sourceLabel) => {
  if (!rawConfig) return {}
  try {
    const parsed = JSON.parse(unescapeHTML(rawConfig))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
  } catch (err) {
    log?.warn?.(`[mermaid] failed to parse block config${sourceLabel ? ` in ${sourceLabel}` : ''}: ${err.message}`)
  }
  return {}
}

const setCache = (key, value) => {
  if (renderCache.size >= MAX_CACHE_SIZE) {
    renderCache.delete(renderCache.keys().next().value)
  }
  renderCache.set(key, value)
  diskCacheDirty = true
  scheduleMermaidFlush()
}

const renderMermaidBlock = async ({ source, blockConfig = {}, mermaidConfig = {}, darkmodeEnabled = true, occurrence = 0 }) => {
  const trimmed = source.trim()
  if (!trimmed) return null

  ensureDiskCacheLoaded()

  const baseOptions = (mermaidConfig.options && typeof mermaidConfig.options === 'object' && !Array.isArray(mermaidConfig.options))
    ? mermaidConfig.options
    : {}
  const lightTheme = mermaidConfig.theme?.light || 'default'
  const darkTheme = mermaidConfig.theme?.dark || 'dark'
  const hasExplicitTheme = Boolean(blockConfig.theme) || INIT_THEME_RE.test(trimmed)
  const dualTheme = Boolean(darkmodeEnabled) && !hasExplicitTheme && lightTheme !== darkTheme

  const cachePayload = JSON.stringify({
    source: trimmed,
    blockConfig,
    baseOptions,
    lightTheme,
    darkTheme,
    dualTheme
  })
  const hash = createHash('sha256').update(cachePayload).digest('hex').slice(0, 12)
  const baseId = `df-mmd-${hash}`

  // 优先命中内存 / .astro 磁盘缓存（热构建下甚至无需 import 庞大的 mermaid 13 ESM 依赖图）；并发同图共享同一个 Promise 防止重复渲染。
  let html = renderCache.get(hash)
  if (!html) {
    let pending = inFlightRenders.get(hash)
    if (!pending) {
      pending = (async () => {
        const ensureSvgLabel = svg => {
          if (typeof svg !== 'string') return ''
          return svg.replace(/<svg\b([^>]*)>/, (tag, attrs) => {
            if (/\baria-label(?:ledby)?=/i.test(attrs)) return tag
            const desc = attrs.match(/\baria-roledescription="([^"]+)"/i)?.[1]
            const label = desc ? `Mermaid ${desc} diagram` : 'Mermaid diagram'
            return `<svg${attrs} aria-label="${label}">`
          })
        }
        const mermaid = await getMermaidInstance()
        let renderedHtml
        if (dualTheme) {
          const lightConfig = { ...baseOptions, ...blockConfig, theme: lightTheme }
          const darkConfig = { ...baseOptions, ...blockConfig, theme: darkTheme }
          const [lightResult, darkResult] = await Promise.all([
            mermaid.render(`${baseId}-l`, trimmed, { config: lightConfig }),
            mermaid.render(`${baseId}-d`, trimmed, { config: darkConfig })
          ])
          renderedHtml = `<div class="mermaid-wrap mermaid-ssr" data-mermaid-ssr="1"><div class="mermaid-svg mermaid-svg-light">${ensureSvgLabel(lightResult.svg)}</div><div class="mermaid-svg mermaid-svg-dark">${ensureSvgLabel(darkResult.svg)}</div></div>`
        } else {
          const singleConfig = {
            ...baseOptions,
            ...blockConfig,
            ...(blockConfig.theme ? {} : { theme: lightTheme })
          }
          const result = await mermaid.render(baseId, trimmed, { config: singleConfig })
          renderedHtml = `<div class="mermaid-wrap mermaid-ssr" data-mermaid-ssr="1"><div class="mermaid-svg">${ensureSvgLabel(result.svg)}</div></div>`
        }
        setCache(hash, renderedHtml)
        return renderedHtml
      })()
      inFlightRenders.set(hash, pending)
    }
    try {
      html = await pending
    } finally {
      inFlightRenders.delete(hash)
    }
  }

  if (occurrence > 0) {
    return html
      .replace(`id="${baseId}-l"`, `id="${baseId}-${occurrence}-l"`)
      .replace(`id="${baseId}-d"`, `id="${baseId}-${occurrence}-d"`)
      .replace(`id="${baseId}"`, `id="${baseId}-${occurrence}"`)
  }
  return html
}

const replaceAsync = async (str, regex, replacer) => {
  const matches = [...str.matchAll(regex)]
  if (!matches.length) return str
  const parts = []
  let offset = 0
  for (const match of matches) {
    parts.push(str.slice(offset, match.index))
    parts.push(await replacer(match))
    offset = match.index + match[0].length
  }
  parts.push(str.slice(offset))
  return parts.join('')
}

const renderMermaidHtml = async (html, { mermaidConfig = {}, darkmodeEnabled = true, log = null, sourceLabel = '' } = {}) => {
  if (typeof html !== 'string' || !html) return html
  const codeWrite = Boolean(mermaidConfig.code_write)
  const hasTag = html.includes('mermaid-src')
  const hasCode = codeWrite && html.includes('mermaid')
  if (!hasTag && !hasCode) return html

  const occurrences = new Map()
  const nextOccurrence = key => {
    const count = occurrences.get(key) || 0
    occurrences.set(key, count + 1)
    return count
  }

  let out = html
  if (hasTag) {
    out = await replaceAsync(out, MERMAID_WRAP_RE, async match => {
      const [full, attrs, inner] = match
      if (!MERMAID_CLASS_RE.test(attrs)) return full
      const rawConfig = attrs.match(DATA_CONFIG_RE)?.[1] || ''
      const blockConfig = parseBlockConfig(rawConfig, log, sourceLabel)
      const source = unescapeHTML(inner)
      try {
        const rendered = await renderMermaidBlock({
          source,
          blockConfig,
          mermaidConfig,
          darkmodeEnabled,
          occurrence: nextOccurrence(source.trim() + '|' + rawConfig)
        })
        return rendered || full
      } catch (err) {
        log?.warn?.(`[mermaid] SSR render failed${sourceLabel ? ` in ${sourceLabel}` : ''}: ${err.message || err}`)
        return full
      }
    })
  }

  if (codeWrite && out.includes('mermaid')) {
    out = await replaceAsync(out, MERMAID_CODE_RE, async match => {
      const [full, inner] = match
      const source = unescapeHTML(inner)
      try {
        const rendered = await renderMermaidBlock({
          source,
          blockConfig: {},
          mermaidConfig,
          darkmodeEnabled,
          occurrence: nextOccurrence(source.trim())
        })
        return rendered || full
      } catch (err) {
        log?.warn?.(`[mermaid] SSR render failed${sourceLabel ? ` in ${sourceLabel}` : ''}: ${err.message || err}`)
        return full
      }
    })
  }

  return out
}

const clearMermaidCache = () => {
  renderCache.clear()
  inFlightRenders.clear()
}

module.exports = {
  renderMermaidBlock,
  renderMermaidHtml,
  clearMermaidCache,
  flushMermaidCache
}
