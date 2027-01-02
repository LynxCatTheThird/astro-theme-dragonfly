// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const { Parser } = require('htmlparser2')

const SKIP_TAGS = new Set([
  'script',
  'style',
  'textarea',
  'noscript',
  'template',
  'svg',
  'math'
])

const SKIP_CLASSES = new Set([
  'gutter',
  'line-numbers-rows',
  'katex',
  'katex-html',
  'katex-mathml',
  'mermaid',
  'language-mermaid',
  'mermaid-wrap',
  'mermaid-src',
  'copy-button',
  'code-expand-btn',
  'echarts-container',
  'chartjs-container',
  'chartjs-src',
  'gallery-items',
  'header-anchor',
  'headerlink',
  'hide-button',
  'post-notice',
  'df-encrypt-box'
])

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'li',
  'tr',
  'td',
  'th',
  'blockquote',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'br',
  'hr',
  'dt',
  'dd',
  'section',
  'article',
  'button',
  'figcaption',
  'summary',
  'caption'
])

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
])

const isEncryptedPost = post => Boolean(
  post?.encrypt || /\bdata-encrypt-scope=["']post["']/.test(post?.content || '')
)

const resolvePrimaryLanguage = (lang, fallback = 'en') => {
  const raw = Array.isArray(lang) ? lang.find(item => item != null && String(item).trim()) : lang
  const trimmed = String(raw || '').trim()
  return trimmed || fallback
}

const shouldSkipElement = (tag, attrs) => {
  if (SKIP_TAGS.has(tag)) return true
  if (attrs['aria-hidden'] === 'true') return true
  if (Object.prototype.hasOwnProperty.call(attrs, 'data-pagefind-ignore')) return true
  const classes = attrs.class ? String(attrs.class).split(/\s+/).filter(Boolean) : []
  if (Object.prototype.hasOwnProperty.call(attrs, 'hidden') && !classes.includes('tab-item-content')) return true
  for (const cls of classes) {
    if (SKIP_CLASSES.has(cls)) return true
  }
  return false
}

const normalizeWhitespace = text => text
  .replace(/[\u200B-\u200D\uFEFF]/g, '')
  .replace(/\s+/g, ' ')
  .trim()

const extractCleanText = html => {
  if (!html) return { content: '', headings: '', sections: [] }
  const contentParts = []
  const headingParts = []
  const sections = []
  const seenSectionIds = new Set()
  const tagStack = []
  let skipDepth = 0
  let headingDepth = 0
  let activeSection = null

  const parser = new Parser({
    onopentag (name, attrs) {
      const tag = name.toLowerCase()
      const skipped = skipDepth > 0 || shouldSkipElement(tag, attrs)
      const isHeading = !skipped && HEADING_TAGS.has(tag)
      const sectionId = isHeading && attrs.id ? String(attrs.id).trim() : ''
      const startedSection = isHeading && headingDepth === 0 && sectionId && !seenSectionIds.has(sectionId)
      if (!VOID_TAGS.has(tag)) {
        tagStack.push({ tag, inSkip: skipped, isHeading, startedSection })
        if (skipped) skipDepth++
        if (isHeading) headingDepth++
        if (startedSection) activeSection = { id: sectionId, parts: [] }
      }
      if (skipDepth === 0 && BLOCK_TAGS.has(tag)) {
        contentParts.push(' ')
        if (headingDepth > 0) headingParts.push(' ')
      }
    },
    ontext (text) {
      if (skipDepth > 0) return
      contentParts.push(text)
      if (headingDepth > 0) {
        headingParts.push(text)
        if (activeSection) activeSection.parts.push(text)
      }
    },
    onclosetag (name) {
      const tag = name.toLowerCase()
      if (VOID_TAGS.has(tag)) return
      const frame = tagStack.pop()
      if (!frame) return
      if (skipDepth === 0 && BLOCK_TAGS.has(tag)) {
        contentParts.push(' ')
        if (headingDepth > 0) headingParts.push(' ')
      }
      if (frame.startedSection && activeSection) {
        const title = normalizeWhitespace(activeSection.parts.join(''))
        if (title) {
          seenSectionIds.add(activeSection.id)
          sections.push({ id: activeSection.id, title })
        }
        activeSection = null
      }
      if (frame.inSkip && skipDepth > 0) skipDepth--
      if (frame.isHeading && headingDepth > 0) headingDepth--
    }
  }, { decodeEntities: true })

  parser.end(String(html))

  return {
    content: normalizeWhitespace(contentParts.join('')),
    headings: normalizeWhitespace(headingParts.join('')),
    sections
  }
}

module.exports = {
  isEncryptedPost,
  resolvePrimaryLanguage,
  extractCleanText
}
