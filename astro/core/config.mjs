// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro 配置、语言包与第三方 CDN 资产解析。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import * as yaml from 'js-yaml'
import { buildHeadBootstrapJs } from './head-bootstrap.mjs'

const require = createRequire(import.meta.url)
const ROOT = process.cwd()
const _relativeThemeDir = fileURLToPath(new URL('../..', import.meta.url))
export const THEME_DIR = fs.existsSync(path.join(_relativeThemeDir, 'scripts', 'common', 'default_config.js'))
  ? _relativeThemeDir
  : path.join(ROOT, 'themes', 'dragonfly')

const defaultThemeConfig = require(path.join(THEME_DIR, 'scripts', 'common', 'default_config.js'))
const { resolveMotionConfig } = require(path.join(THEME_DIR, 'scripts', 'common', 'motion.js'))
const {
  normalizeI18nConfig,
  resolveLocaleTheme,
  resolveLocaleConfig,
  localePrefix,
  localeUrl
} = require(path.join(THEME_DIR, 'scripts', 'common', 'i18n.js'))

function getInstalledKatexVersion () {
  try {
    const pkg = require(require.resolve('katex/package.json', { paths: [ROOT, THEME_DIR] }))
    if (pkg?.version) return String(pkg.version).trim()
  } catch {}
  return '0.19.2'
}

// 精简内置第三方浏览器库版本表（按需从 npmmirror / jsdelivr / unpkg / zstatic / custom 加载）
const THIRD_PARTY_LIBS = {
  fontawesome: { name: '@fortawesome/fontawesome-free', version: '7.3.1', file: 'css/all.min.css' },
  katex_css: { name: 'katex', version: getInstalledKatexVersion(), file: 'dist/katex.min.css' },
  artalk_css: { name: 'artalk', version: '2.10.1', file: 'dist/Artalk.css' },
  artalk_js: { name: 'artalk', version: '2.10.1', file: 'dist/Artalk.js' },
  twikoo: { name: 'twikoo', version: '2.0.20', file: 'dist/twikoo.all.min.js' },
  waline_css: { name: '@waline/client', version: '3.17.0', file: 'dist/waline.css' },
  waline_js: { name: '@waline/client', version: '3.17.0', file: 'dist/waline.js' },
  echarts: { name: 'echarts', version: '6.1.0', file: 'dist/echarts.min.js' },
  chartjs: { name: 'chart.js', version: '4.6.3', file: 'dist/chart.umd.min.js' },
  mermaid: { name: 'mermaid', version: '13.0.0', file: 'dist/mermaid.min.js' },
  photoswipe: { name: 'photoswipe', version: '5.4.4', file: 'dist/umd/photoswipe-lightbox.umd.min.js' },
  photoswipe_core: { name: 'photoswipe', version: '5.4.4', file: 'dist/umd/photoswipe.umd.min.js' },
  photoswipe_css: { name: 'photoswipe', version: '5.4.4', file: 'dist/photoswipe.css' },
  egjs_infinitegrid: { name: '@egjs/infinitegrid', version: '4.13.1', file: 'dist/infinitegrid.min.js' }
}

const CDN_TEMPLATES = {
  npmmirror: 'https://registry.npmmirror.com/${name}/${version}/files/${file}',
  zstatic: 'https://s4.zstatic.net/npm/${name}@${version}/${file}',
  jsdelivr: 'https://cdn.jsdelivr.net/npm/${name}@${version}/${file}',
  unpkg: 'https://unpkg.com/${name}@${version}/${file}'
}

export function resolveThirdPartyAssets (cdnCfg = {}) {
  const provider = cdnCfg.third_party_provider || 'npmmirror'
  const template = provider === 'custom' && cdnCfg.custom_format
    ? String(cdnCfg.custom_format)
    : (CDN_TEMPLATES[provider] || CDN_TEMPLATES.npmmirror)
  const overrides = (cdnCfg.option && typeof cdnCfg.option === 'object') ? cdnCfg.option : {}
  const out = {}
  for (const [key, meta] of Object.entries(THIRD_PARTY_LIBS)) {
    const override = overrides[key]
    if (key === 'katex_css' && (override === 'local' || (!override && provider === 'local'))) {
      out[key] = `/vendor/katex/katex.min.css?v=${meta.version}`
    } else if (override) {
      out[key] = String(override)
    } else {
      out[key] = template
        .replaceAll('${name}', meta.name)
        .replaceAll('${version}', meta.version)
        .replaceAll('${file}', meta.file)
    }
  }
  return out
}

export function isLocalKatexEnabled (theme) {
  if (!theme || theme.math?.use !== 'katex') return false
  const provider = theme.cdn?.third_party_provider
  const override = theme.cdn?.option?.katex_css
  if (override === 'local' || (!override && provider === 'local')) return true
  const resolved = String(theme.asset?.katex_css || '')
  return resolved.startsWith('/vendor/katex/') || resolved.startsWith('vendor/katex/')
}

const isPlainObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

function deepMerge (base, over) {
  if (!isPlainObject(base) || !isPlainObject(over)) {
    return over === undefined ? base : over
  }
  const out = { ...base }
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) continue
    if (k === 'menu' || k === 'social') {
      out[k] = isPlainObject(v) ? structuredClone(v) : v
    } else if (isPlainObject(v) && isPlainObject(base[k])) {
      out[k] = deepMerge(base[k], v)
    } else if (Array.isArray(v) || isPlainObject(v)) {
      out[k] = structuredClone(v)
    } else {
      out[k] = v
    }
  }
  return out
}

let cachedBundle = null
const langDictCache = new Map()

function loadLangDict (lang) {
  const key = String(lang || 'zh-CN')
  if (langDictCache.has(key)) return langDictCache.get(key)
  const langDir = path.join(THEME_DIR, 'languages')
  const candidates = [
    `${key}.yml`,
    `${key.toLowerCase()}.yml`,
    `${key.split('-')[0]}.yml`,
    'default.yml'
  ]
  let dict = {}
  for (const file of candidates) {
    const full = path.join(langDir, file)
    if (fs.existsSync(full)) {
      const text = fs.readFileSync(full, 'utf8')
      dict = (text.trim() ? yaml.load(text) : null) || {}
      break
    }
  }
  langDictCache.set(key, dict)
  return dict
}

function loadBundle () {
  if (cachedBundle) return cachedBundle
  const configText = fs.readFileSync(path.join(ROOT, 'dragonfly.config.yml'), 'utf8')
  const raw = (configText.trim() ? yaml.load(configText) : null) || {}
  const site = {
    title: 'Dragonfly',
    subtitle: '',
    description: '',
    author: 'Author',
    language: 'zh-CN',
    timezone: 'Asia/Shanghai',
    url: 'https://example.com',
    root: '/',
    per_page: 10,
    date_format: 'YYYY-MM-DD',
    time_format: 'HH:mm:ss',
    ...(raw.site || {})
  }

  const theme = deepMerge(structuredClone(defaultThemeConfig), raw.theme || {})
  theme._motion = resolveMotionConfig(theme)
  theme.asset = resolveThirdPartyAssets(theme.cdn || {})

  const i18n = normalizeI18nConfig(theme, site)
  cachedBundle = { site, theme, i18n }
  return cachedBundle
}

export function clearConfigCache () {
  cachedBundle = null
  langDictCache.clear()
  headBootstrapCache.clear()
}

export function getBaseConfig () {
  return loadBundle()
}

let cachedVersions = null
export function getFrameworkVersions () {
  if (cachedVersions) return cachedVersions
  let astro = ''
  let theme = ''
  try {
    const astroPkg = require(require.resolve('astro/package.json', { paths: [ROOT, THEME_DIR] }))
    astro = String(astroPkg?.version || '').trim()
  } catch {}
  try {
    const themePkg = JSON.parse(fs.readFileSync(path.join(THEME_DIR, 'package.json'), 'utf8'))
    theme = String(themePkg?.version || '').trim()
  } catch {}
  cachedVersions = { astro, theme }
  return cachedVersions
}

export function getI18nConfig () {
  return loadBundle().i18n
}

export function resolveLangFromPathname (pathname = '/') {
  const { i18n } = loadBundle()
  if (!i18n.enable) return i18n.defaultLang
  const clean = String(pathname || '/').replace(/^\/+/, '')
  const seg = clean.split('/')[0]
  if (seg) {
    const byPrefix = i18n.locales.find(l => l.prefix && l.prefix.toLowerCase() === seg.toLowerCase())
    if (byPrefix) return byPrefix.code
  }
  const searchMatch = clean.match(/\.([a-zA-Z0-9-]+)\.json$/i)
  if (searchMatch) {
    const token = searchMatch[1].toLowerCase()
    const bySearch = i18n.locales.find(l =>
      (l.prefix && l.prefix.toLowerCase() === token) ||
      l.code.toLowerCase() === token
    )
    if (bySearch) return bySearch.code
  }
  return i18n.defaultLang
}

export function getLocaleBundle (lang) {
  const { site, theme, i18n } = loadBundle()
  const effectiveLang = lang || i18n.defaultLang
  const resolved = i18n.enable ? resolveLocaleTheme(theme, effectiveLang, i18n) : theme
  const scopedTheme = resolved === theme ? { ...theme } : resolved
  scopedTheme._motion = resolveMotionConfig(scopedTheme)
  scopedTheme.asset = theme.asset
  const scopedSite = i18n.enable ? resolveLocaleConfig(site, effectiveLang, i18n) : site
  return {
    lang: effectiveLang,
    site: scopedSite,
    theme: scopedTheme,
    i18n,
    prefix: localePrefix(effectiveLang, i18n)
  }
}

export function getTranslator (lang) {
  const { i18n } = loadBundle()
  const dict = loadLangDict(lang)
  const fallback = loadLangDict('en')
  const localeEntry = i18n.enable
    ? i18n.locales.find(l => l.code.toLowerCase() === String(lang || '').toLowerCase())
    : null
  const uiOverrides = isPlainObject(localeEntry?.ui) ? localeEntry.ui : null
  const lookup = (obj, pathStr) => {
    let cur = obj
    for (const part of pathStr.split('.')) {
      if (!cur || typeof cur !== 'object') return undefined
      cur = cur[part]
    }
    return cur
  }
  return (key, vars = {}) => {
    let val = uiOverrides ? lookup(uiOverrides, key) : undefined
    if (val === undefined) val = lookup(dict, key)
    if (val === undefined) val = lookup(fallback, key)
    if (val === undefined) return key
    let str = String(val)
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`\${${k}}`, String(v))
    }
    return str
  }
}

export function urlFor (rawPath, lang = null) {
  const { site, i18n } = loadBundle()
  const root = site.root || '/'
  if (!rawPath) return root
  const str = String(rawPath).trim()
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(str)) return str
  if (lang && i18n.enable) {
    return localeUrl(str, lang, i18n, root)
  }
  const cleanRoot = root.endsWith('/') ? root : `${root}/`
  return cleanRoot + str.replace(/^\/+/, '')
}

export function fullUrlFor (rawPath, lang = null) {
  const { site } = loadBundle()
  const rel = urlFor(rawPath, lang)
  if (/^https?:\/\//i.test(rel)) return rel
  const base = String(site.url || '').replace(/\/+$/, '')
  return base + (rel.startsWith('/') ? rel : `/${rel}`)
}

const headBootstrapCache = new Map()
let esbuild = null
try { esbuild = require('esbuild') } catch {
  try { esbuild = require(path.join(THEME_DIR, 'node_modules', 'esbuild')) } catch {}
}

export function getHeadBootstrapJs (theme) {
  const key = JSON.stringify([
    theme?.darkmode,
    theme?.aside?.enable,
    theme?.aside?.button,
    theme?.navigation?.enable,
    theme?.theme_color,
    theme?._motion?.theme_transition,
    theme?._motion?.preset
  ])
  if (headBootstrapCache.has(key)) return headBootstrapCache.get(key)
  const raw = buildHeadBootstrapJs(theme)
  let out = raw
  if (esbuild) {
    try {
      out = esbuild.transformSync(raw, { loader: 'js', minify: true, target: 'es2022', legalComments: 'none' }).code.trim()
    } catch {}
  }
  headBootstrapCache.set(key, out)
  return out
}
