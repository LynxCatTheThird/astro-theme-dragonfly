// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const { resolvePrimaryLanguage } = require('./search-content')

const EXTERNAL_URL_RE = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i
const SITE_OVERRIDE_KEYS = ['title', 'subtitle', 'description', 'author']
const THEME_OVERRIDE_KEYS = [
  'menu',
  'social',
  'nav',
  'banner',
  'home',
  'aside',
  'footer',
  'post',
  'notice',
  'encrypt',
  'search',
  'content',
  'error_404'
]
const REPLACE_WHOLE_KEYS = new Set(['menu', 'social'])

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const normalizeRoot = (root = '/') => {
  const value = String(root || '/').trim()
  if (!value || value === '/') return '/'
  return '/' + value.replace(/^\/+|\/+$/g, '') + '/'
}

const trimSlashes = value => String(value || '').trim().replace(/^\/+|\/+$/g, '')

const normalizeSlashes = value => String(value || '').replace(/\\/g, '/')

const deepMergeClone = (base, override) => {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return Array.isArray(override) ? override.slice() : override
  }
  const out = { ...base }
  for (const [key, val] of Object.entries(override)) {
    if (val === undefined) continue
    if (REPLACE_WHOLE_KEYS.has(key)) {
      out[key] = isPlainObject(val) ? structuredClone(val) : val
    } else if (isPlainObject(val) && isPlainObject(base[key])) {
      out[key] = deepMergeClone(base[key], val)
    } else if (Array.isArray(val) || isPlainObject(val)) {
      out[key] = structuredClone(val)
    } else {
      out[key] = val
    }
  }
  return out
}

const isI18nEnabled = themeConfig => Boolean(themeConfig?.i18n?.enable)

const normalizeI18nConfig = (themeConfig = {}, siteConfig = {}) => {
  const raw = isPlainObject(themeConfig?.i18n) ? themeConfig.i18n : {}
  const enable = Boolean(raw.enable)
  const rawLocales = isPlainObject(raw.locales) ? raw.locales : {}
  const configuredCodes = Object.keys(rawLocales).map(k => String(k).trim()).filter(Boolean)

  let defaultLang = raw.default_lang != null && String(raw.default_lang).trim()
    ? String(raw.default_lang).trim()
    : resolvePrimaryLanguage(siteConfig?.language, configuredCodes[0] || 'zh-CN')

  if (configuredCodes.length) {
    const exactOrCase = configuredCodes.find(c => c.toLowerCase() === defaultLang.toLowerCase())
    if (exactOrCase) defaultLang = exactOrCase
  }

  const prefixDefault = Boolean(raw.prefix_default_locale)
  const rawMissing = String(raw.missing_translation || 'home').trim().toLowerCase()
  const missingTranslation = ['hide', 'home', 'fallback_notice'].includes(rawMissing) ? rawMissing : 'home'
  const switcher = raw.switcher !== false

  const orderedCodes = configuredCodes.includes(defaultLang)
    ? configuredCodes.slice()
    : [defaultLang, ...configuredCodes]

  const locales = []
  const localeMap = new Map()
  const codeLookup = new Map()
  const prefixLookup = new Map()

  for (const code of orderedCodes) {
    const entry = isPlainObject(rawLocales[code]) ? rawLocales[code] : {}
    const isDefault = code === defaultLang
    const explicitPrefix = entry.prefix != null ? trimSlashes(entry.prefix) : null
    const slugSegment = explicitPrefix || code.toLowerCase()
    const prefix = isDefault && !prefixDefault ? '' : slugSegment
    const label = entry.label != null && String(entry.label).trim() ? String(entry.label).trim() : code
    const hreflang = entry.hreflang != null && String(entry.hreflang).trim() ? String(entry.hreflang).trim() : code
    const fallbackPosts = Boolean(entry.fallback_posts)
    const ui = isPlainObject(entry.ui) ? entry.ui : null

    const siteOverrides = {}
    for (const key of SITE_OVERRIDE_KEYS) {
      if (entry[key] !== undefined && entry[key] !== null) {
        siteOverrides[key] = entry[key]
      }
    }

    const themeOverrides = {}
    for (const key of THEME_OVERRIDE_KEYS) {
      if (entry[key] !== undefined) {
        themeOverrides[key] = entry[key]
      }
    }

    const locale = {
      code,
      label,
      prefix,
      slugSegment,
      hreflang,
      isDefault,
      fallbackPosts,
      ui,
      siteOverrides,
      themeOverrides
    }

    locales.push(locale)
    localeMap.set(code, locale)
    codeLookup.set(code.toLowerCase(), code)
    if (slugSegment) {
      const segKey = slugSegment.toLowerCase()
      if (!prefixLookup.has(segKey)) prefixLookup.set(segKey, code)
    }
    if (prefix) {
      const prefKey = prefix.toLowerCase()
      if (!prefixLookup.has(prefKey)) prefixLookup.set(prefKey, code)
    }
  }

  return {
    enable,
    defaultLang,
    prefixDefault,
    missingTranslation,
    switcher,
    locales,
    localeMap,
    codeLookup,
    prefixLookup
  }
}

const matchLocaleCode = (token, i18nCfg) => {
  if (!token || !i18nCfg) return null
  const key = String(token).trim().toLowerCase()
  if (!key) return null
  return i18nCfg.codeLookup.get(key) || i18nCfg.prefixLookup.get(key) || null
}

const getLocaleEntry = (lang, i18nCfg) => {
  if (!i18nCfg) return null
  if (lang && i18nCfg.localeMap.has(lang)) return i18nCfg.localeMap.get(lang)
  const matched = matchLocaleCode(lang, i18nCfg)
  if (matched) return i18nCfg.localeMap.get(matched) || null
  return i18nCfg.localeMap.get(i18nCfg.defaultLang) || i18nCfg.locales[0] || null
}

const localePrefix = (lang, i18nCfg) => {
  if (!i18nCfg?.enable) return ''
  const entry = getLocaleEntry(lang, i18nCfg)
  return entry && entry.prefix ? `${entry.prefix}/` : ''
}

const hasAnyLocalePrefix = (relPath, i18nCfg) => {
  const lower = relPath.toLowerCase()
  for (const locale of i18nCfg.locales) {
    if (!locale.prefix) continue
    const pref = `${locale.prefix.toLowerCase()}/`
    if (lower === locale.prefix.toLowerCase() || lower.startsWith(pref)) {
      return true
    }
  }
  return false
}

const localeUrl = (rawPath, lang, i18nCfg, root = '/') => {
  const input = rawPath == null ? '' : String(rawPath).trim()
  if (!input || EXTERNAL_URL_RE.test(input)) return input

  const baseRoot = normalizeRoot(root)
  const suffixMatch = input.match(/^([^?#]*)([?#].*)?$/)
  const pathPart = suffixMatch ? suffixMatch[1] : input
  const tail = suffixMatch && suffixMatch[2] ? suffixMatch[2] : ''

  let rel = normalizeSlashes(pathPart)
  if (baseRoot !== '/' && rel.startsWith(baseRoot)) {
    rel = rel.slice(baseRoot.length)
  } else {
    rel = rel.replace(/^\/+/, '')
  }

  if (!i18nCfg?.enable) {
    return `${baseRoot}${rel}${tail}`.replace(/\/{2,}/g, '/')
  }

  const prefix = localePrefix(lang, i18nCfg)
  if (!prefix) {
    return `${baseRoot}${rel}${tail}`.replace(/\/{2,}/g, '/')
  }

  if (hasAnyLocalePrefix(rel, i18nCfg)) {
    return `${baseRoot}${rel}${tail}`.replace(/\/{2,}/g, '/')
  }

  return `${baseRoot}${prefix}${rel}${tail}`.replace(/\/{2,}/g, '/')
}

const resolveLocaleTheme = (baseTheme, lang, i18nCfg) => {
  if (!i18nCfg?.enable || !baseTheme) return baseTheme
  const entry = getLocaleEntry(lang, i18nCfg)
  if (!entry || !Object.keys(entry.themeOverrides).length) return baseTheme
  return deepMergeClone(baseTheme, entry.themeOverrides)
}

const resolveLocaleConfig = (baseConfig, lang, i18nCfg) => {
  if (!i18nCfg?.enable || !baseConfig) return baseConfig
  const entry = getLocaleEntry(lang, i18nCfg)
  if (!entry) return baseConfig
  const overrides = { ...entry.siteOverrides, language: entry.code }
  return Object.assign(Object.create(baseConfig), overrides)
}

const getLocaleSearchPath = (basePath, lang, i18nCfg) => {
  const clean = String(basePath || 'search.json').replace(/^\/+/, '') || 'search.json'
  if (!i18nCfg?.enable) return clean
  const entry = getLocaleEntry(lang, i18nCfg)
  if (!entry || !entry.prefix) return clean
  const safePrefix = entry.prefix.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase()
  if (/\.json$/i.test(clean)) {
    return clean.replace(/\.json$/i, `.${safePrefix}.json`)
  }
  return `${clean}.${safePrefix}`
}

module.exports = {
  isI18nEnabled,
  normalizeI18nConfig,
  matchLocaleCode,
  getLocaleEntry,
  localePrefix,
  localeUrl,
  resolveLocaleTheme,
  resolveLocaleConfig,
  getLocaleSearchPath
}
