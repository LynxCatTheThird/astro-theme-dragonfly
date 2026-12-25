// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  parseChineseNumeral,
  parseChapterOrder,
  normalizeContentConfig,
  resolvePostStructure,
  collectBundleAssets,
  rewriteBundleRelativeUrls
} = require('../scripts/common/content')
const { applyContentModes } = require('../scripts/filters/content')
const { resolvePostPagination } = require('../scripts/common/related')
const { normalizeI18nConfig, resolveLocaleTheme } = require('../scripts/common/i18n')
const { generateI18nExtras } = require('../scripts/generators/i18n')
const { processEncryptedPost } = require('../scripts/filters/encrypt')
const { resolveMotionConfig } = require('../scripts/common/motion')

test('resolveMotionConfig 支持 full / reduced / none 预设与单项覆写', () => {
  const full = resolveMotionConfig({})
  assert.deepEqual(full, {
    preset: 'full',
    enter: true,
    page_transition: 'auto',
    theme_transition: 'fade',
    home_parallax: true,
    micro: true
  })

  const reduced = resolveMotionConfig({ appearance: { motion: { preset: 'reduced', theme_transition: 'ripple' } } })
  assert.equal(reduced.enter, false)
  assert.equal(reduced.home_parallax, false)
  assert.equal(reduced.micro, false)
  assert.equal(reduced.page_transition, 'auto')
  assert.equal(reduced.theme_transition, 'ripple')

  const none = resolveMotionConfig({ appearance: { motion: { preset: 'none' } } })
  assert.equal(none.page_transition, 'none')
  assert.equal(none.theme_transition, 'none')
  assert.equal(none.enter, false)
})

test('parseChineseNumeral 与 parseChapterOrder 准确解析中文章节、阿拉伯数字、序章、番外与显式 weight', () => {
  assert.equal(parseChineseNumeral('一'), 1)
  assert.equal(parseChineseNumeral('十'), 10)
  assert.equal(parseChineseNumeral('十二'), 12)
  assert.equal(parseChineseNumeral('二十三'), 23)
  assert.equal(parseChineseNumeral('一百零五'), 105)

  assert.equal(parseChapterOrder('序章.md'), 0)
  assert.equal(parseChapterOrder('第一章.md'), 1)
  assert.equal(parseChapterOrder('第一、二章.md'), 1)
  assert.equal(parseChapterOrder('第六章.md'), 6)
  assert.equal(parseChapterOrder('03-setup.md'), 3)
  assert.equal(parseChapterOrder('chapter-12.md'), 12)
  assert.equal(parseChapterOrder('番外.md'), 99999)
  assert.equal(parseChapterOrder('第六章.md', { weight: 2 }), 2)
})

test('resolvePostStructure 支持 novel/docs 分路径、Hugo _index.md/_meta.yml、i18n 前缀剥离与 Leaf Bundle', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'df-content-'))
  try {
    const bookDir = path.join(tmp, 'novels', '长篇', 'star-sea')
    const bundleDir = path.join(tmp, 'posts-bundle', 'my-article')
    fs.mkdirSync(bookDir, { recursive: true })
    fs.mkdirSync(bundleDir, { recursive: true })
    fs.writeFileSync(path.join(tmp, 'novels', '长篇', '_index.md'), '---\ntitle: 长篇连载\nslug: long\n---\n')
    fs.writeFileSync(path.join(bookDir, '_meta.yml'), 'title: 星海纪元\nslug: star-sea\norder: 1\n')
    const chapFile = path.join(bookDir, '第三章.md')
    fs.writeFileSync(chapFile, '---\ntitle: 第三章\n---\n')
    const bundleMd = path.join(bundleDir, 'index.md')
    fs.writeFileSync(bundleMd, '---\ntitle: Bundle\n---\n![a](./cover.png)\n')
    fs.writeFileSync(path.join(bundleDir, 'cover.png'), 'PNG')

    const cfg = normalizeContentConfig({
      content: {
        default_mode: 'post',
        leaf_bundle: true,
        root_category: '博文',
        rules: [
          { path: 'novels', mode: 'novel', url_prefix: 'novels', root_category: '小说' },
          { path: 'wiki', mode: 'docs', url_prefix: 'wiki', root_category: '文档' }
        ]
      }
    })

    // 1. novel 模式自动剥离 i18n 前缀并读取 _index.md + _meta.yml
    const novelInfo = resolvePostStructure({
      sourcePath: '_posts/en/novels/长篇/star-sea/第三章.md',
      fullSource: chapFile,
      contentConfig: cfg,
      localeCodes: ['zh-CN', 'en']
    })
    assert.equal(novelInfo.rule.mode, 'novel')
    assert.equal(novelInfo.localePrefix, 'en')
    assert.deepEqual(novelInfo.folderCategories, ['小说', '长篇连载', '星海纪元'])
    assert.equal(novelInfo.folderPermalink, 'novels/long/star-sea/第三章/')

    // 2. Leaf Bundle 识别与同级资源重写
    const bundleInfo = resolvePostStructure({
      sourcePath: '_posts/posts-bundle/my-article/index.md',
      fullSource: bundleMd,
      contentConfig: cfg
    })
    assert.equal(bundleInfo.isLeafBundle, true)
    assert.equal(bundleInfo.slug, 'my-article')
    const assets = collectBundleAssets(bundleInfo.bundleDir)
    assert.equal(assets.length, 1)
    assert.equal(assets[0].rel, 'cover.png')
    const rewritten = rewriteBundleRelativeUrls('<img src="./cover.png"><img src="https://x.test/a.png">', 'article/abc/', new Set(['cover.png']))
    assert.ok(rewritten.includes('src="/article/abc/cover.png"'))
    assert.ok(rewritten.includes('src="https://x.test/a.png"'))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('applyContentModes 正确应用分类、可见性通道过滤与章节序上下篇串联', async () => {
  const posts = [
    {
      source: '_posts/hello.md',
      path: 'article/hello/',
      title: '博文一',
      date: new Date('2026-01-01'),
      categories: ['技术'],
      async setCategories (next) { this.categories = next }
    },
    {
      source: '_posts/novels/长篇/作品A/第二章.md',
      path: 'novels/长篇/作品A/第二章/',
      title: '第二章',
      date: new Date('2025-12-01'),
      encrypt: true,
      categories: ['旧分类'],
      async setCategories (next) { this.categories = next }
    },
    {
      source: '_posts/novels/长篇/作品A/第一章.md',
      path: 'novels/长篇/作品A/第一章/',
      title: '第一章',
      date: new Date('2026-06-01'),
      encrypt: true,
      categories: ['旧分类'],
      async setCategories (next) { this.categories = next }
    },
    {
      source: '_posts/wiki/guide/install.md',
      path: 'wiki/guide/install/',
      title: '安装指南',
      date: new Date('2026-02-01'),
      categories: [],
      async setCategories (next) { this.categories = next }
    }
  ]

  const registeredGenerators = {
    index: locals => locals.posts.map(p => p.title),
    archive: locals => locals.posts.map(p => p.title),
    feed: locals => locals.posts.map(p => p.title)
  }

  const mockHexo = {
    config: { language: 'zh-CN' },
    theme: {
      config: {
        content: {
          default_mode: 'post',
          root_category: '博文',
          rules: [
            { path: 'novels', mode: 'novel', url_prefix: 'novels', root_category: '小说' },
            { path: 'wiki', mode: 'docs', url_prefix: 'wiki', root_category: '文档' }
          ]
        }
      }
    },
    model: name => (name === 'Post' ? posts : null),
    extend: {
      generator: {
        list: () => registeredGenerators,
        register: (name, fn) => { registeredGenerators[name] = fn }
      }
    }
  }

  await applyContentModes(mockHexo)

  // 1. 分类层级自动推导与包装
  assert.deepEqual(posts[0].categories, ['博文', '技术'])
  assert.deepEqual(posts[1].categories, ['小说', '长篇', '作品A'])
  assert.deepEqual(posts[2].categories, ['小说', '长篇', '作品A'])
  assert.deepEqual(posts[3].categories, ['文档', 'guide'])

  // 2. 分发通道过滤（index / archive / feed）
  assert.deepEqual(registeredGenerators.index({ posts }), ['博文一'])
  assert.deepEqual(registeredGenerators.archive({ posts }), ['博文一', '第二章', '第一章'])
  assert.deepEqual(registeredGenerators.feed({ posts }), ['博文一', '第二章', '第一章'])

  // 3. 加密小说同卷按中文章节序串联上下章（即便第一章日期更晚，依然排在第二章之前）
  const ch1Nav = resolvePostPagination(posts[2], posts, { post: { pagination: 1 }, encrypt: { noindex: true } })
  assert.equal(ch1Nav.prev, null)
  assert.equal(ch1Nav.next?.title, '第二章')

  const ch2Nav = resolvePostPagination(posts[1], posts, { post: { pagination: 1 }, encrypt: { noindex: true } })
  assert.equal(ch2Nav.prev?.title, '第一章')
  assert.equal(ch2Nav.next, null)
})

test('i18n 与 content / encrypt / Hexo 8 浅拷贝兼容回归', () => {
  const themeConfig = {
    content: { root_category: '博文' },
    encrypt: { enable: true, abstract: '中文加密摘要', message: '请输入中文密码' },
    i18n: {
      enable: true,
      default_lang: 'zh-CN',
      locales: {
        'zh-CN': { label: '简体中文' },
        en: {
          label: 'English',
          prefix: 'en',
          content: { root_category: 'Blog' },
          encrypt: { abstract: 'English encrypted abstract', message: 'Enter English password' }
        }
      }
    }
  }
  const i18nCfg = normalizeI18nConfig(themeConfig, { language: 'zh-CN' })

  // 1. 分语言 theme 覆写保留 content.root_category
  const enTheme = resolveLocaleTheme(themeConfig, 'en', i18nCfg)
  assert.equal(enTheme.content.root_category, 'Blog')

  // 2. 自动克隆的英文分类总览页在 Hexo 8 `{ ...locals }` 浅拷贝后仍保留 page.type
  const zhCatPage = { path: 'categories/index.html', lang: 'zh-CN', type: 'categories', title: '分类' }
  const extras = generateI18nExtras.call(
    { config: { root: '/', category_dir: 'categories', tag_dir: 'tags' }, theme: { i18n: { _p: () => () => 'Categories' } } },
    { dragonfly_i18n: { config: i18nCfg, localeData: new Map(), translationsByKey: new Map(), fallbackPostPaths: new Map() }, pages: [zhCatPage] }
  )
  const enCatRoute = extras.find(r => r.path === 'en/categories/index.html')
  assert.ok(enCatRoute, '应自动生成 en/categories/index.html')
  const spreadCopy = { ...enCatRoute.data }
  assert.equal(spreadCopy.type, 'categories')
  assert.equal(spreadCopy.lang, 'en')

  // 3. 英文加密文章使用英文覆写锁盒文案，不泄漏中文默认提示
  const enPost = {
    source: '_posts/en/secret.md',
    path: 'en/article/secret/',
    lang: 'en',
    password: 'StrongPassword#2026!',
    content: '<p>Secret body</p>'
  }
  processEncryptedPost(enPost, { config: { language: 'zh-CN' }, theme: { config: themeConfig } })
  assert.ok(enPost.content.includes('English encrypted abstract'))
  assert.ok(enPost.content.includes('Enter English password'))
  assert.ok(!enPost.content.includes('中文加密摘要'))
})
