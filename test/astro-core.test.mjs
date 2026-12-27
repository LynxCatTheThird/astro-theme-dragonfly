// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro 7 核心模块单元测试套件。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { buildTocHtml } from '../astro/core/toc.mjs'
import { createTypewriter } from '../browser/subtitle.js'

const require = createRequire(import.meta.url)
const { resolveMotionConfig } = require('../scripts/common/motion.js')
const { resolveVisualConfig } = require('../scripts/common/visual.js')
const { resolveAiNotice, buildAigcMeta } = require('../scripts/common/ai_notice.js')
const { resolveCoAuthors } = require('../scripts/common/co_authors.js')
const { analyzeHtmlWords, formatWordCount, estimateReadingMinutes } = require('../scripts/common/wordcount.js')
const { encryptPayload, renderLockBox } = require('../scripts/common/encrypt.js')
const { transformIconsHtml, deduplicateBodyWrapSvgs } = require('../scripts/common/icons.js')
const { normalizeI18nConfig, localeUrl, getLocaleSearchPath } = require('../scripts/common/i18n.js')
const { parseChapterOrder, normalizeContentConfig, resolveSearchText } = require('../scripts/common/content.js')
const { getRelatedPosts } = require('../scripts/common/related.js')
const { compileStyles } = require('../scripts/common/styles.js')

test('motion.js resolves direct options, defaults, and boolean enter fallback cleanly', () => {
  const def = resolveMotionConfig({})
  assert.equal(def.curve, 'smooth')
  assert.equal(def.enter, 'fade-up')
  assert.equal(def.page_transition, 'slide-up')
  assert.equal(def.theme_transition, 'ripple')
  assert.equal(def.home_parallax, true)
  assert.equal(def.micro, true)

  const custom = resolveMotionConfig({
    appearance: { motion: { curve: 'spring', enter: 'stagger-up', page_transition: 'blur-fade', micro: false } }
  })
  assert.equal(custom.curve, 'spring')
  assert.equal(custom.enter, 'stagger-up')
  assert.equal(custom.page_transition, 'blur-fade')
  assert.equal(custom.micro, false)

  const boolEnter = resolveMotionConfig({ appearance: { motion: { enter: false, curve: 'invalid' } } })
  assert.equal(boolEnter.curve, 'smooth')
  assert.equal(boolEnter.enter, 'none')
})

test('visual.js resolves direct material options and safe defaults', () => {
  const def = resolveVisualConfig({})
  assert.deepEqual(def, {
    surface: 'solid',
    nav_glass: 'frosted',
    dialog_glass: 'frosted',
    shadow: 'soft',
    glow: 'none'
  })

  const mixed = resolveVisualConfig({
    appearance: { visual: { surface: 'solid', nav_glass: 'liquid', dialog_glass: 'liquid', shadow: 'elevated', glow: 'subtle' } }
  })
  assert.equal(mixed.surface, 'solid')
  assert.equal(mixed.nav_glass, 'liquid')
  assert.equal(mixed.dialog_glass, 'liquid')
  assert.equal(mixed.shadow, 'elevated')
  assert.equal(mixed.glow, 'subtle')
})

test('ai_notice.js supports both string tags and object tags and builds valid AIGC JSON', () => {
  const fromStrTags = resolveAiNotice({ tags: ['Rust', 'A2', 'A1'] })
  assert.equal(fromStrTags?.level, 'A2')
  assert.equal(fromStrTags?.fromTag, true)

  const fromExplicit = resolveAiNotice({ ai: { level: 'A3', note: 'AI drafted' } })
  assert.equal(fromExplicit?.level, 'A3')
  assert.equal(fromExplicit?.note, 'AI drafted')

  const meta = JSON.parse(buildAigcMeta(
    fromExplicit,
    { abbrlink: 'abc123', path: 'article/abc123/' },
    { meta: { propagator: 'lynx3.me' } },
    { author: 'Lynx', url: 'https://www.lynx3.me' },
    p => `https://www.lynx3.me/${p}`
  ))
  assert.equal(meta.ReservedCode1, 'A3')
  assert.equal(meta.ContentProducer, 'Lynx')
  assert.equal(meta.PropagateID, 'https://www.lynx3.me/article/abc123/')
})

test('co_authors.js normalizes human and AI co-authors with contact links', () => {
  const list = resolveCoAuthors({
    co_authors: [
      'Alice',
      { name: 'Gemini', type: 'ai', url: 'https://gemini.google.com' },
      { name: 'Bob', type: 'human', email: 'bob@example.com' }
    ]
  })
  assert.equal(list.length, 3)
  assert.equal(list[1].type, 'ai')
  assert.equal(list[1].external, true)
  assert.equal(list[2].email, 'bob@example.com')
})

test('toc.mjs builds nested .toc-child hierarchy and respects listNumber', () => {
  const html = buildTocHtml([
    { depth: 2, slug: 's1', text: 'Intro' },
    { depth: 3, slug: 's1-1', text: 'Detail' },
    { depth: 4, slug: 's1-1-1', text: 'Deep' },
    { depth: 2, slug: 's2', text: 'End' }
  ], { listNumber: true })
  assert.ok(html.includes('<ol class="toc">'))
  assert.ok(html.includes('<ol class="toc-child">'))
  assert.ok(html.includes('<span class="toc-number">1.1.1. </span>'))
  assert.ok(html.includes('href="#s2"'))

  const noNum = buildTocHtml([{ depth: 2, slug: 'a', text: 'Only' }], { listNumber: false })
  assert.equal(noNum.includes('toc-number'), false)
})

test('wordcount.js accurately counts mixed CJK and English words and ignores code gutter', () => {
  const stats = analyzeHtmlWords('<p>Hello world 你好世界</p><td class="gutter"><pre>1\n2</pre></td>')
  assert.equal(stats.cjk, 4)
  assert.equal(stats.words, 2)
  assert.equal(stats.total, 6)
  assert.equal(formatWordCount(12500), 12500)
  assert.equal(formatWordCount(125000), '125k')
  assert.ok(estimateReadingMinutes(stats) >= 1)
})

test('encrypt.js produces AES-256-GCM envelope without leaking plaintext', () => {
  const envelope = encryptPayload(
    { v: 1, html: '<p>Top Secret Dragonfly Payload</p>', toc: '' },
    { password: 'strong-passphrase-123', scope: 'post', canonicalId: 'article/secret/' }
  )
  const box = renderLockBox({
    envelope,
    scope: 'post',
    blockId: 'post',
    cacheTtl: 0,
    lockButton: true,
    labels: { submit: 'Unlock' }
  })
  assert.ok(box.includes('df-encrypt-box'))
  assert.equal(box.includes('Top Secret Dragonfly Payload'), false)
})

test('icons.js converts Font Awesome tags to inline SVG and deduplicates symbols inside #body-wrap', () => {
  const html = '<div id="body-wrap"><i class="fas fa-home"></i><i class="fas fa-home"></i></div>'
  const svgHtml = transformIconsHtml(html, { icons: { mode: 'svg' } })
  assert.ok(svgHtml.includes('df-svg-icon'))
  const deduped = deduplicateBodyWrapSvgs(svgHtml)
  assert.ok(deduped.includes('<symbol id='))
  assert.ok(deduped.includes('<use href="#'))
})

test('i18n.js and content.js handle multi-locale prefixes and chapter ordering', () => {
  const i18n = normalizeI18nConfig({
    i18n: {
      enable: true,
      locales: {
        'zh-CN': { label: '简体中文', prefix: '' },
        en: { label: 'English', prefix: 'en' }
      }
    }
  }, { language: 'zh-CN' })
  assert.equal(localeUrl('/about/', 'zh-CN', i18n, '/'), '/about/')
  assert.equal(localeUrl('/about/', 'en', i18n, '/'), '/en/about/')
  assert.equal(getLocaleSearchPath('search.json', 'en', i18n), 'search.en.json')

  assert.equal(parseChapterOrder('第一章', {}), 1)
  assert.equal(parseChapterOrder('第十二章', {}), 12)
  assert.equal(parseChapterOrder('03-intro', {}), 3)
  const contentCfg = normalizeContentConfig({ content: { rules: [{ path: 'novels', mode: 'novel', search_excerpt_length: 120 }] } })
  assert.equal(contentCfg.rules[0].mode, 'novel')
  assert.equal(contentCfg.rules[0].search_excerpt_length, 120)

  const defaultNovelCfg = normalizeContentConfig({ content: { rules: [{ path: 'novels', mode: 'novel' }] } })
  assert.equal(defaultNovelCfg.rules[0].search_excerpt_length, 300)

  // 小说搜索摘要：配置 description 时优先替代前 N 字，否则截取前 N 字，0 为全文
  assert.equal(
    resolveSearchText('很长的小说正文内容……'.repeat(50), '作者自定义简介<br>无剧透', 20),
    '作者自定义简介 无剧透'
  )
  const truncated = resolveSearchText('一二三四五六七八九十甲乙丙丁戊己庚辛壬癸', '', 10)
  assert.equal(truncated.length, 10)
  const full = resolveSearchText('一二三四五六七八九十甲乙丙丁戊己庚辛壬癸', '忽略简介', 0)
  assert.equal(full.length, 20)
})

test('related.js isolates recommendations by content mode (post vs novel)', () => {
  const pool = [
    { path: 'article/p1/', title: 'Astro 性能优化', tags: ['Astro', '前端'], categories: ['博文'], _content_mode: 'post', rawBody: 'Astro 前端静态构建性能优化与渲染细节' },
    { path: 'article/p2/', title: 'Astro 路由架构', tags: ['Astro', '前端'], categories: ['博文'], _content_mode: 'post', rawBody: 'Astro 前端静态构建路由与过渡动画' },
    { path: 'novels/book/ch1/', title: '第一章 Astro 星舰', tags: ['Astro', '前端'], categories: ['小说', '星舰'], series: '星舰', _content_mode: 'novel', rawBody: 'Astro 星舰在太空航行的第一章故事' },
    { path: 'novels/book/ch2/', title: '第二章 Astro 星舰', tags: ['Astro'], categories: ['小说', '星舰'], series: '星舰', _content_mode: 'novel', rawBody: 'Astro 星舰在太空航行的第二章故事' }
  ]
  const postRecs = getRelatedPosts(pool[0], pool, { post: { related: { algorithm: 'hybrid', limit: 6 } } })
  assert.equal(postRecs.length, 1)
  assert.equal(postRecs[0].path, 'article/p2/')

  const novelRecs = getRelatedPosts(pool[2], pool, { post: { related: { algorithm: 'hybrid', limit: 6 } } })
  assert.equal(novelRecs.length, 1)
  assert.equal(novelRecs[0].path, 'novels/book/ch2/')
})

test('styles.js compiles Astro CSS cleanly with visual & motion tokens and no missing files', () => {
  const out = compileStyles({
    hexoConfig: { language: 'zh-CN' },
    themeConfig: {
      appearance: {
        preloader: true,
        motion: { curve: 'spring', enter: 'stagger-up' },
        visual: { surface: 'solid', nav_glass: 'liquid', dialog_glass: 'liquid' }
      },
      search: { use: 'fuse' },
      series: { enable: true },
      post: { reward: { enable: true } },
      comments: { use: ['Artalk'], artalk: { vote: true } }
    }
  })
  assert.ok(out.css.length > 50000)
  assert.ok(out.css.includes('--df-ease-spring:'))
  assert.ok(out.css.includes('backdrop-filter'))
  assert.ok(!out.css.includes('df-liquid-glass'), 'Must not emit SVG displacement filter on navbar')
  assert.ok(!out.css.includes('inset 0 1px'), 'Must not emit 1px top hairline stroke')
  assert.ok(!out.css.includes('inset 0 -1px'), 'Must not emit 1px bottom hairline stroke')
  assert.ok(out.css.includes('#dragonfly-progress'), 'Preloader CSS must be compiled when enabled')
  assert.ok(out.imports.includes('search/client-search.css'), 'Fuse engine must include client-search.css')
  assert.ok(out.imports.includes('tags/series.css'), 'Series tag CSS must be included when enabled')
  assert.ok(out.css.includes('.post-reward'))
  assert.ok(out.css.includes('#post-comment'))

  const minimal = compileStyles({
    hexoConfig: { language: 'zh-CN' },
    themeConfig: {
      appearance: { preloader: false },
      search: { use: null },
      series: { enable: false },
      post: { reward: { enable: false }, readmode: false, related: { enable: false } },
      comments: { use: null },
      charts: { echarts: { enable: false }, mermaid: { enable: false }, chartjs: { enable: false } },
      encrypt: { enable: false },
      error_404: { enable: false }
    }
  })
  assert.ok(!minimal.css.includes('#post-comment'), 'Disabled comments CSS must not leak into bundle')
  assert.ok(!minimal.css.includes('#waline-wrap'), 'Disabled Waline CSS must not leak into bundle')
  assert.ok(!minimal.css.includes('.artalk'), 'Disabled Artalk CSS must not leak into bundle')
  assert.ok(!minimal.css.includes('.post-reward'), 'Disabled reward CSS must not leak into bundle')
  assert.ok(!minimal.css.includes('#dragonfly-progress'), 'Disabled preloader CSS must not leak into bundle')
  assert.ok(!minimal.imports.includes('tags/series.css'), 'Disabled series CSS must not leak into bundle')
  assert.ok(!minimal.imports.includes('search/index.css'), 'Disabled search CSS must not leak into bundle')
})

test('subtitle.js typewriter degrades gracefully under prefers-reduced-motion', () => {
  const target = { textContent: '' }
  const tw = createTypewriter(target, { strings: ['Hello Dragonfly', 'Second'] }, {
    win: { matchMedia: () => ({ matches: true }) },
    doc: {}
  })
  assert.equal(target.textContent, 'Hello Dragonfly')
  tw.destroy()
})
