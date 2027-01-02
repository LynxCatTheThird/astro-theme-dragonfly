// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro 7 核心模块单元测试套件。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { buildTocHtml } from '../astro/core/toc.mjs'
import { resolveThirdPartyAssets, isLocalKatexEnabled } from '../astro/core/config.mjs'
import { crc32Hex, insertAbbrlinkFrontMatter, syncAbbrlinks } from '../scripts/abbrlink.mjs'
import { createTypewriter } from '../browser/subtitle.js'

const require = createRequire(import.meta.url)
const { resolveMotionConfig } = require('../scripts/common/motion.js')
const { resolveAiNotice, buildAigcMeta } = require('../scripts/common/ai_notice.js')
const {
  normalizeRatingLevel,
  resolveRating,
  isRatingTag,
  shouldShowRatingBadge,
  shouldShowRatingBanner,
  shouldShowRatingGate,
  resolveAdultMetaContent
} = require('../scripts/common/rating.js')
const { resolveCoAuthors } = require('../scripts/common/co_authors.js')
const { analyzeHtmlWords, formatWordCount, estimateReadingMinutes } = require('../scripts/common/wordcount.js')
const { encryptPayload, encryptPayloadAsync, decryptPayloadNode, flushEncryptCache, renderLockBox } = require('../scripts/common/encrypt.js')
const { resolveIcon, renderIconHtml, toMaskDataUri, transformIconsHtml, deduplicateBodyWrapSvgs } = require('../scripts/common/icons.js')
const { normalizeI18nConfig, localeUrl, getLocaleSearchPath } = require('../scripts/common/i18n.js')
const { parseChapterOrder, normalizeContentConfig, resolveSearchText } = require('../scripts/common/content.js')
const { getRelatedPosts } = require('../scripts/common/related.js')
const { compileStyles, compileStyleChunk } = require('../scripts/common/styles.js')

test('motion.js resolves direct options, defaults, and boolean enter fallback cleanly', () => {
  const def = resolveMotionConfig({})
  assert.equal(def.curve, 'smooth')
  assert.equal(def.enter, 'fade-up')
  assert.equal(def.page_transition, 'slide-up')
  assert.equal(def.theme_transition, 'ripple')
  assert.equal(def.home_parallax, true)
  assert.equal('micro' in def, false)

  const custom = resolveMotionConfig({
    appearance: { motion: { curve: 'spring', enter: 'stagger-up', page_transition: 'blur-fade', home_parallax: false } }
  })
  assert.equal(custom.curve, 'spring')
  assert.equal(custom.enter, 'stagger-up')
  assert.equal(custom.page_transition, 'blur-fade')
  assert.equal(custom.home_parallax, false)

  const boolEnter = resolveMotionConfig({ appearance: { motion: { enter: false, curve: 'invalid' } } })
  assert.equal(boolEnter.curve, 'smooth')
  assert.equal(boolEnter.enter, 'none')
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

test('rating.js normalizes R-style, AO3, age-number, and locale inputs, handles tag fallback, soft gate, and adult meta', () => {
  assert.equal(normalizeRatingLevel('R0'), 'all')
  assert.equal(normalizeRatingLevel('G'), 'all')
  assert.equal(normalizeRatingLevel('普遍級'), 'all')
  assert.equal(normalizeRatingLevel('전체이용가'), 'all')
  assert.equal(normalizeRatingLevel('R-15'), 'teen')
  assert.equal(normalizeRatingLevel('PG-13'), 'teen')
  assert.equal(normalizeRatingLevel('輔12'), 'teen')
  assert.equal(normalizeRatingLevel('M'), 'mature')
  assert.equal(normalizeRatingLevel('16+'), 'mature')
  assert.equal(normalizeRatingLevel('R18'), 'adult')
  assert.equal(normalizeRatingLevel('Explicit'), 'adult')
  assert.equal(normalizeRatingLevel('19세 이용가'), 'adult')
  assert.equal(normalizeRatingLevel('R-18G'), 'extreme')
  assert.equal(normalizeRatingLevel('18+ Graphic'), 'extreme')

  // Unambiguous tag extraction without false-triggering single-letter tags
  assert.equal(isRatingTag('R0'), true)
  assert.equal(isRatingTag('R18G'), true)
  assert.equal(isRatingTag('G'), false)
  assert.equal(isRatingTag('Rust'), false)

  const fromTag = resolveRating({ tags: ['病娇', 'R18G'], warnings: ['血腥描写'] })
  assert.equal(fromTag?.level, 'extreme')
  assert.equal(fromTag?.fromTag, true)
  assert.deepEqual(fromTag?.warnings, ['血腥描写'])

  const docExtreme = { mode: 'novel', encrypted: false, rating: fromTag }
  const defaultCfg = { enable: true, gate: true }
  assert.equal(shouldShowRatingBadge(docExtreme, defaultCfg), true)
  assert.equal(shouldShowRatingBanner(docExtreme, defaultCfg), true)
  assert.equal(shouldShowRatingGate(docExtreme, defaultCfg), true)
  assert.equal(shouldShowRatingGate(docExtreme, { enable: true, gate: false }), false)
  assert.equal(resolveAdultMetaContent(docExtreme, defaultCfg), 'adult')
  assert.equal(resolveAdultMetaContent(docExtreme, { enable: true, meta: 'rta' }), 'RTA-5042-1996-1400-1577-RTA')

  // Per-article meta: false suppresses adult meta; encrypted posts skip soft gate to avoid double-gating
  const docDemo = { mode: 'post', encrypted: false, rating: resolveRating({ rating: { level: 'R18', meta: false } }) }
  assert.equal(shouldShowRatingGate(docDemo, defaultCfg), true)
  assert.equal(resolveAdultMetaContent(docDemo, defaultCfg), null)
  assert.equal(shouldShowRatingGate({ mode: 'novel', encrypted: true, rating: fromTag }, defaultCfg), false)

  // R0 shows badge in lists, no banner/gate/adult-meta by default
  const docAll = { mode: 'novel', encrypted: false, rating: resolveRating({ rating: 'R0' }) }
  assert.equal(shouldShowRatingBadge(docAll, defaultCfg), true)
  assert.equal(shouldShowRatingBanner(docAll, defaultCfg), false)
  assert.equal(shouldShowRatingGate(docAll, defaultCfg), false)
  assert.equal(resolveAdultMetaContent(docAll, defaultCfg), null)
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

test('icons.js resolves Tabler outline & filled icons, legacy FA fallback, CSS masks, and SVG sprite dedup', () => {
  const house = resolveIcon('tabler:home')
  assert.equal(house?.key, 'tabler:home')
  assert.equal(house?.viewBox, '0 0 24 24')
  assert.ok(house?.body.includes('stroke="currentColor"'))

  const filled = resolveIcon('tabler:palette-filled')
  assert.equal(filled?.key, 'tabler:palette-filled')
  assert.ok(filled?.body.includes('fill="currentColor"'))

  const gh = resolveIcon('tabler:brand-github')
  assert.equal(gh?.key, 'tabler:brand-github')

  // Legacy FA compatibility
  const legacyHome = resolveIcon('fas fa-home fa-fw')
  assert.equal(legacyHome?.key, 'tabler:home')
  assert.deepEqual(legacyHome?.extraClasses, ['fa-fw'])
  assert.equal(resolveIcon('fab fa-github')?.key, 'tabler:brand-github')

  // CSS mask data URI (native Iconify + legacy FA Unicode)
  const maskNative = toMaskDataUri('tabler:scissors')
  const maskLegacy = toMaskDataUri('\\f0c4')
  assert.ok(maskNative && maskNative.startsWith('url("data:image/svg+xml,') && maskNative.includes('%23000'))
  assert.equal(maskLegacy, maskNative)

  // Sprite deduplication across #body-wrap and full <body>
  const ic = renderIconHtml('tabler:home', { className: 'df-fw' })
  const wrapHtml = `<div id="body-wrap">${ic}${ic}</div>`
  const deduped = deduplicateBodyWrapSvgs(wrapHtml)
  assert.ok(deduped.includes('<symbol id="df-is-0"'))
  assert.equal((deduped.match(/<use href="#df-is-0"\/>/g) || []).length, 2)

  const legacyBody = '<body><div id="sidebar"><i class="fas fa-home"></i></div><div id="body-wrap"><i class="fas fa-home"></i></div></body>'
  const fullDeduped = deduplicateBodyWrapSvgs(transformIconsHtml(legacyBody))
  assert.equal((fullDeduped.match(/<use href="#/g) || []).length, 2, 'Should deduplicate icons across #sidebar and #body-wrap')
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

test('styles.js compiles Astro CSS cleanly aligned with Hexo palette & materials and no missing files', () => {
  const out = compileStyles({
    siteConfig: { language: 'zh-CN' },
    themeConfig: {
      appearance: {
        preloader: true,
        motion: { curve: 'spring', enter: 'stagger-up' }
      },
      search: { use: 'fuse' },
      series: { enable: true },
      post: { reward: { enable: true } },
      comments: { use: ['Artalk'], artalk: { vote: true } }
    }
  })
  assert.ok(out.css.length > 50000)
  assert.ok(out.css.includes('--df-ease-spring:'))
  assert.match(out.css, /--global-bg:\s*#fff(?:fff)?\b/i, 'Light global-bg must match Hexo #ffffff')
  assert.match(out.css, /--global-bg:\s*#0d0d0d\b/i, 'Dark global-bg must match Hexo #0d0d0d')
  assert.ok(out.css.includes('backdrop-filter'))
  assert.ok(!out.css.includes('df-liquid-refract'), 'Must not include liquid glass refraction CSS')
  assert.ok(!out.css.includes('df-btn-sheen'), 'Must not include button sheen animation')
  assert.ok(out.css.includes('#dragonfly-progress'), 'Preloader CSS must be compiled when enabled')
  assert.ok(out.imports.includes('search/client-search.css'), 'Fuse engine must include client-search.css')
  assert.ok(out.imports.includes('tags/series.css'), 'Series tag CSS must be included when enabled')
  assert.ok(out.css.includes('.post-reward'))
  assert.ok(out.css.includes('#post-comment'))

  const customColor = compileStyles({
    siteConfig: { language: 'zh-CN' },
    themeConfig: {
      theme_color: {
        enable: true,
        main: '#10b981',
        button_hover: '#f97316',
        paginator: '#8b5cf6'
      }
    }
  })
  assert.match(customColor.css, /--theme-color:\s*#10b981\b/i)
  assert.match(customColor.css, /--btn-hover-color:\s*#f97316\b/i)
  assert.match(customColor.css, /--theme-paginator-color:\s*#8b5cf6\b/i)

  const minimal = compileStyles({
    siteConfig: { language: 'zh-CN' },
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

  // 验证 SVG mask data URI 零重复（通过 --df-mask / --df-note-mask 复用）且拆包后文章专属动态规则不驻留首屏 BaseLayout.css
  const splitExcluded = ['layout/post.css', 'tags/hide.css', 'tags/note.css', 'highlight/base.css', 'layout/comments.css', 'features/mermaid.css']
  const baseSplit = compileStyles({
    siteConfig: { language: 'zh-CN' },
    themeConfig: { code_blocks: { mac_style: true }, charts: { mermaid: { enable: true, zoom_pan: true } } },
    excludeFiles: splitExcluded
  })
  assert.equal(baseSplit.css.includes('#post .post-copyright:before'), false, 'Post-only copyright mask must not stay in split BaseLayout.css')
  assert.equal(baseSplit.css.includes('--df-note-mask'), false, 'Post-only note masks must not stay in split BaseLayout.css')
  assert.equal(baseSplit.css.includes('.mac-close'), false, 'Post-only code toolbar rules must not stay in split BaseLayout.css')

  const postChunkCss = compileStyleChunk(['layout/post.css', 'tags/hide.css', 'tags/note.css', 'highlight/base.css'], {
    siteConfig: { language: 'zh-CN' },
    themeConfig: { code_blocks: { mac_style: true } }
  })
  assert.ok(postChunkCss.includes('#post .post-copyright:before'), 'Post chunk must receive copyright mask dynamic rule')
  assert.ok(postChunkCss.includes('--df-note-mask'), 'Post chunk must receive deduplicated --df-note-mask rules')
  assert.ok(postChunkCss.includes('.mac-close'), 'Post chunk must receive mac-style toolbar dynamic rule')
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

test('encryptPayloadAsync supports multi-core derivation, safe disk cache reuse, and invalidation on change', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'df-enc-test-'))
  try {
    const payloadA = { v: 1, html: '<p>Confidential Alpha</p>', toc: '' }
    const env1 = await encryptPayloadAsync(payloadA, {
      password: 'correct-horse-battery-staple',
      scope: 'post',
      canonicalId: 'article/alpha/',
      iterations: 20000,
      cacheDir: tmpDir
    })
    const dec1 = decryptPayloadNode(env1, 'correct-horse-battery-staple')
    assert.deepEqual(dec1, payloadA)

    // 未变明文与密码命中缓存，且落盘文件中不含任何明文或密码
    const env2 = await encryptPayloadAsync(payloadA, {
      password: 'correct-horse-battery-staple',
      scope: 'post',
      canonicalId: 'article/alpha/',
      iterations: 20000,
      cacheDir: tmpDir
    })
    assert.equal(env2.ct, env1.ct)
    assert.equal(env2.salt, env1.salt)
    flushEncryptCache()

    const cacheRaw = fs.readFileSync(path.join(tmpDir, 'encrypt-v1.json'), 'utf8')
    assert.equal(cacheRaw.includes('Confidential Alpha'), false)
    assert.equal(cacheRaw.includes('correct-horse-battery-staple'), false)

    // 明文变动 1 个字符必须立即失效并派生全新的盐值与 IV（杜绝 AES-GCM 异文 Nonce 复用）
    const payloadB = { v: 1, html: '<p>Confidential Beta</p>', toc: '' }
    const env3 = await encryptPayloadAsync(payloadB, {
      password: 'correct-horse-battery-staple',
      scope: 'post',
      canonicalId: 'article/alpha/',
      iterations: 20000,
      cacheDir: tmpDir
    })
    assert.notEqual(env3.iv, env1.iv)
    assert.notEqual(env3.salt, env1.salt)
    assert.deepEqual(decryptPayloadNode(env3, 'correct-horse-battery-staple'), payloadB)
    flushEncryptCache()
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('config.mjs resolves katex_css via npmmirror by default and supports local self-hosting mode', () => {
  const defaultAssets = resolveThirdPartyAssets({ third_party_provider: 'npmmirror' })
  assert.match(defaultAssets.katex_css, /^https:\/\/registry\.npmmirror\.com\/katex\/\d+\.\d+\.\d+\/files\/dist\/katex\.min\.css$/)
  assert.match(defaultAssets.medium_zoom, /^https:\/\/registry\.npmmirror\.com\/medium-zoom\/1\.1\.2\/files\/dist\/medium-zoom\.min\.js$/)
  assert.equal(isLocalKatexEnabled({ math: { use: 'katex' }, cdn: { third_party_provider: 'npmmirror' }, asset: defaultAssets }), false)

  const localOverrideAssets = resolveThirdPartyAssets({ third_party_provider: 'npmmirror', option: { katex_css: 'local' } })
  assert.match(localOverrideAssets.katex_css, /^\/vendor\/katex\/katex\.min\.css\?v=\d+\.\d+\.\d+$/)
  assert.equal(isLocalKatexEnabled({ math: { use: 'katex' }, cdn: { third_party_provider: 'npmmirror', option: { katex_css: 'local' } }, asset: localOverrideAssets }), true)

  const jsdelivrAssets = resolveThirdPartyAssets({ third_party_provider: 'jsdelivr' })
  assert.match(jsdelivrAssets.katex_css, /^https:\/\/cdn\.jsdelivr\.net\/npm\/katex@\d+\.\d+\.\d+\/dist\/katex\.min\.css$/)
  assert.equal(jsdelivrAssets.medium_zoom, 'https://cdn.jsdelivr.net/npm/medium-zoom@1.1.2/dist/medium-zoom.min.js')

  const styled = compileStyles({ siteConfig: { language: 'zh-CN' }, themeConfig: {} })
  assert.ok(styled.css.includes('.medium-zoom-overlay'), 'Compiled styles must include medium-zoom overlay z-index rules')
  assert.ok(styled.css.includes('.medium-zoom-image--opened'), 'Compiled styles must include medium-zoom opened image rules')
})

test('abbrlink.mjs generates collision-free CRC32 hex codes and pairs bilingual posts', () => {
  assert.match(crc32Hex('Dragonfly Astro 7'), /^[0-9a-f]{1,8}$/)
  const inserted = insertAbbrlinkFrontMatter('---\ntitle: Hello\ndate: 2026-01-01\n---\nBody\n', '53963325')
  assert.ok(inserted.includes("abbrlink: '53963325'"), 'All-digit abbrlink should be quoted in YAML')

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'df-abbr-test-'))
  try {
    fs.mkdirSync(path.join(tmpRoot, 'src/content/posts/zh-CN'), { recursive: true })
    fs.mkdirSync(path.join(tmpRoot, 'src/content/posts/en'), { recursive: true })
    fs.writeFileSync(path.join(tmpRoot, 'src/content/posts/zh-CN/hello.md'), '---\ntitle: 你好\ndate: 2026-05-01\n---\n正文\n')
    fs.writeFileSync(path.join(tmpRoot, 'src/content/posts/en/hello.md'), '---\ntitle: Hello\ndate: 2026-05-01\n---\nBody\n')
    fs.writeFileSync(path.join(tmpRoot, 'src/content/posts/zh-CN/kept.md'), '---\ntitle: 已存在\nabbrlink: a36a68fc\n---\n保留\n')

    const first = syncAbbrlinks({ rootDir: tmpRoot })
    assert.equal(first.scanned, 3)
    assert.equal(first.updated.length, 2)
    assert.equal(first.updated[0].abbrlink, first.updated[1].abbrlink, 'ZH and EN twins must share the same abbrlink')

    const second = syncAbbrlinks({ rootDir: tmpRoot })
    assert.equal(second.updated.length, 0, 'Second run must be idempotent')
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})
