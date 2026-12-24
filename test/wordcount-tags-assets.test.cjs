// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')

const {
  analyzeHtmlWords,
  getPageWordStats,
  formatWordCount,
  estimateReadingMinutes
} = require('../scripts/common/wordcount')
const {
  resolveActiveBrowserEntries,
  selectBrowserManifestFiles
} = require('../scripts/generators/browser-assets')
const { resolveCoAuthors } = require('../scripts/common/co_authors')
const { resolveDeterministicCover } = require('../scripts/generators/random_cover')
const { compileStyles } = require('../scripts/common/styles')
const pug = require('pug')

function loadHelpers () {
  const helpers = {}
  const file = path.resolve(__dirname, '../scripts/helpers/page.js')
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    hexo: {
      config: { archive_dir: 'archives' },
      theme: { config: {} },
      extend: { helper: { register: (name, fn) => { helpers[name] = fn } } }
    },
    require: createRequire(file)
  })
  return helpers
}

test('analyzeHtmlWords 准确统计中英日韩混排字数、剔除纯标点并跳过非正文噪音', () => {
  // 全角标点不应计为英文单词
  const zhPunct = analyzeHtmlWords('<p>你好，世界！这是一个测试。（包含全角标点、顿号、引号“测试”）</p>')
  assert.deepEqual(zhPunct, { cjk: 22, words: 0, total: 22 })

  // 中英混排保留常见技术词与撇号连词
  const mixed = analyzeHtmlWords('<p>在 <strong>Linux</strong> 下使用 C++20、Node.js 26.15，It&#39;s well-known！</p>')
  assert.equal(mixed.cjk, 4) // 在 下 使 用
  assert.equal(mixed.words, 6) // Linux, C++20, Node.js, 26.15, It's, well-known

  // 跳过代码行号、KaTeX、Mermaid、图表 JSON、嵌套提示块、标题锚点
  const noisy = [
    '<div class="post-notice"><div class="post-notice-head"><span>提示标题</span></div><p>提示正文</p></div>',
    '<h2 id="s1">章节标题<a class="header-anchor" href="#s1">#</a></h2>',
    '<p>正文开始</p><p>Hello world</p>',
    '<figure class="highlight"><table><tr><td class="gutter"><pre><span class="line">1</span><span class="line">2</span></pre></td><td class="code"><pre><span>const a = 1</span></pre></td></tr></table></figure>',
    '<span class="katex"><span class="katex-mathml"><math>frac x y</math></span><span class="katex-html">x/y</span></span>',
    '<div class="mermaid-wrap"><svg><text>NodeA NodeB</text></svg></div>',
    '<textarea class="echarts-data">{"series":[{"name":"noise"}]}</textarea>'
  ].join('')
  const cleaned = analyzeHtmlWords(noisy)
  assert.equal(cleaned.cjk, 8) // 章节标题 + 正文开始
  assert.equal(cleaned.words, 5) // Hello, world, const, a, 1

  // 加密文章优先读取未加密原文，缓存自动感知内容变更
  const page = { encrypt: true, _encrypt_origin: '<p>秘密内容</p>', content: '<div class="df-encrypt-box">locked</div>' }
  const first = getPageWordStats(page)
  assert.equal(first.total, 4)
  assert.equal(getPageWordStats(page), first)
  page._encrypt_origin = '<p>秘密内容更新</p>'
  assert.equal(getPageWordStats(page).total, 6)

  assert.equal(formatWordCount(99999), 99999)
  assert.equal(formatWordCount(105000), '105k')
  assert.equal(estimateReadingMinutes({ cjk: 600, words: 400 }), 4)
  assert.equal(estimateReadingMinutes({ cjk: 10, words: 0 }), 1)
})

test('cloudTags 支持 pill / cloud / classic 三种样式且 random 与配色完全确定无伪变更', () => {
  const helpers = loadHelpers()
  const tags = [
    { name: 'Linux', path: 'tags/Linux/', length: 10 },
    { name: 'Rust', path: 'tags/Rust/', length: 4 },
    { name: '随感', path: 'tags/随感/', length: 1 },
    { name: 'Hexo', path: 'tags/Hexo/', length: 7 }
  ]
  const ctx = { url_for: v => '/' + v }

  // pill 样式：胶囊徽章 + 计数角标，无随机颜色
  const pillHtml = helpers.cloudTags.call(ctx, { source: tags, style: 'pill', order_by: 'length', order: -1, show_count: true })
  assert.ok(pillHtml.includes('class="tag-pill"'))
  assert.ok(pillHtml.includes('class="tag-pill-count">10<'))
  assert.ok(pillHtml.indexOf('Linux') < pillHtml.indexOf('Hexo'))
  const pillNoCount = helpers.cloudTags.call(ctx, { source: tags, style: 'pill', show_count: false })
  assert.ok(!pillNoCount.includes('tag-pill-count'))

  // cloud 样式：排版文字云 + 字号与权重变量
  const cloudHtml = helpers.cloudTags.call(ctx, { source: tags, style: 'cloud', order_by: 'length', order: -1, minfontsize: 1.05, maxfontsize: 1.65, unit: 'em' })
  assert.ok(cloudHtml.includes('class="tag-word"'))
  assert.ok(cloudHtml.includes('--tag-weight:'))
  assert.ok(cloudHtml.includes('class="tag-word-count"'))

  // classic + random 连续调用多次输出逐字节完全一致（零伪变更）
  const run1 = helpers.cloudTags.call(ctx, { source: tags, style: 'classic', order_by: 'random', minfontsize: 1.15, maxfontsize: 1.45, unit: 'em' })
  const run2 = helpers.cloudTags.call(ctx, { source: tags, style: 'classic', order_by: 'random', minfontsize: 1.15, maxfontsize: 1.45, unit: 'em' })
  assert.equal(run1, run2)
  assert.ok(!run1.includes('rgb('))
})

test('selectBrowserManifestFiles 按站点配置与页面内容仅输出可达运行时与依赖 chunk', () => {
  const manifest = {
    entries: {
      main: 'js/build/production/main-AAA.js',
      utils: 'js/build/production/utils-AAA.js',
      navigation: 'js/build/production/navigation-AAA.js',
      minisearch: 'js/build/production/minisearch-AAA.js',
      fuse: 'js/build/production/fuse-AAA.js',
      pagefind: 'js/build/production/pagefind-AAA.js',
      echarts_runtime: 'js/build/production/echarts_runtime-AAA.js',
      chartjs_runtime: 'js/build/production/chartjs_runtime-AAA.js',
      encrypt_runtime: 'js/build/production/encrypt_runtime-AAA.js',
      shuoshuo_runtime: 'js/build/production/shuoshuo_runtime-AAA.js'
    },
    imports: {
      'js/build/production/main-AAA.js': [{ path: 'js/build/production/chunks/article-AAA.js', kind: 'dynamic-import' }],
      'js/build/production/chunks/article-AAA.js': [{ path: 'js/build/production/chunks/shared-AAA.js', kind: 'import-statement' }],
      'js/build/production/minisearch-AAA.js': [{ path: 'js/build/production/chunks/search-common-AAA.js', kind: 'import-statement' }],
      'js/build/production/fuse-AAA.js': [{ path: 'js/build/production/chunks/fuse-only-AAA.js', kind: 'import-statement' }],
      'js/build/production/utils-AAA.js': []
    },
    files: [
      { path: 'js/build/production/main-AAA.js' },
      { path: 'js/build/production/main-AAA.js.map' },
      { path: 'js/build/production/utils-AAA.js' },
      { path: 'js/build/production/utils-AAA.js.map' },
      { path: 'js/build/production/navigation-AAA.js' },
      { path: 'js/build/production/navigation-AAA.js.map' },
      { path: 'js/build/production/minisearch-AAA.js' },
      { path: 'js/build/production/minisearch-AAA.js.map' },
      { path: 'js/build/production/fuse-AAA.js' },
      { path: 'js/build/production/fuse-AAA.js.map' },
      { path: 'js/build/production/pagefind-AAA.js' },
      { path: 'js/build/production/echarts_runtime-AAA.js' },
      { path: 'js/build/production/chartjs_runtime-AAA.js' },
      { path: 'js/build/production/encrypt_runtime-AAA.js' },
      { path: 'js/build/production/shuoshuo_runtime-AAA.js' },
      { path: 'js/build/production/chunks/article-AAA.js' },
      { path: 'js/build/production/chunks/article-AAA.js.map' },
      { path: 'js/build/production/chunks/shared-AAA.js' },
      { path: 'js/build/production/chunks/fuse-only-AAA.js' },
      { path: 'js/build/production/chunks/search-common-AAA.js' },
      { path: 'licenses/dragonfly/NOTICE' }
    ]
  }

  const themeCfg = {
    navigation: { enable: true },
    search: { use: 'minisearch' },
    charts: { echarts: { enable: false }, mermaid: { enable: false }, chartjs: { enable: false } },
    home: { subtitle: { enable: false } },
    aside: { card_newest_comments: { enable: false } },
    encrypt: { enable: true }
  }
  const localsNoEncryptNoShuoshuo = {
    posts: [{ content: '<p>plain</p>' }],
    pages: [{ type: 'tags' }],
    hidden_posts: []
  }

  const active = resolveActiveBrowserEntries(themeCfg, localsNoEncryptNoShuoshuo)
  assert.deepEqual([...active].sort(), ['main', 'minisearch', 'navigation', 'utils'])

  const emitted = new Set(selectBrowserManifestFiles(manifest, themeCfg, localsNoEncryptNoShuoshuo).map(f => f.path))
  assert.ok(emitted.has('js/build/production/main-AAA.js'))
  assert.ok(emitted.has('js/build/production/chunks/article-AAA.js'))
  assert.ok(emitted.has('js/build/production/chunks/shared-AAA.js'))
  assert.ok(emitted.has('js/build/production/minisearch-AAA.js'))
  assert.ok(emitted.has('js/build/production/chunks/search-common-AAA.js'))
  assert.ok(emitted.has('licenses/dragonfly/NOTICE'))
  // 未启用的搜索与组件及其专属 chunk 全部剔除
  assert.ok(!emitted.has('js/build/production/fuse-AAA.js'))
  assert.ok(!emitted.has('js/build/production/chunks/fuse-only-AAA.js'))
  assert.ok(!emitted.has('js/build/production/pagefind-AAA.js'))
  assert.ok(!emitted.has('js/build/production/echarts_runtime-AAA.js'))
  assert.ok(!emitted.has('js/build/production/encrypt_runtime-AAA.js'))
  assert.ok(!emitted.has('js/build/production/shuoshuo_runtime-AAA.js'))

  // 站点含加密文章与说说页时自动包含对应运行时
  const localsWithBoth = {
    posts: [{ encrypt: true }],
    pages: [{ type: 'shuoshuo' }],
    hidden_posts: []
  }
  const activeBoth = resolveActiveBrowserEntries(themeCfg, localsWithBoth)
  assert.ok(activeBoth.has('encrypt_runtime'))
  assert.ok(activeBoth.has('shuoshuo_runtime'))
})

test('resolveCoAuthors 与版权/结构化数据模板支持人类与 AI 标识、邮箱与链接并拒绝危险协议', () => {
  const parsed = resolveCoAuthors({
    co_authors: [
      'Alice',
      { name: 'Bob', type: 'human', email: 'mailto:bob@example.test', url: 'https://bob.example.test' },
      { name: 'Gemini', type: 'AI', url: 'https://deepmind.google/models/model-cards/gemini-4-neon/' },
      { name: 'Eve', url: 'javascript:alert(1)', email: 'invalid-email' },
      { name: '   ' }
    ]
  })
  assert.equal(parsed.length, 4)
  assert.deepEqual(parsed[0], { name: 'Alice', type: 'human', email: null, url: null, external: false })
  assert.deepEqual(parsed[1], { name: 'Bob', type: 'human', email: 'bob@example.test', url: 'https://bob.example.test', external: true })
  assert.deepEqual(parsed[2], { name: 'Gemini', type: 'ai', email: null, url: 'https://deepmind.google/models/model-cards/gemini-4-neon/', external: true })
  assert.deepEqual(parsed[3], { name: 'Eve', type: 'human', email: null, url: null, external: false })

  // 兼容 coauthors 别名
  assert.equal(resolveCoAuthors({ coauthors: { name: 'GPT', ai: true } })[0].type, 'ai')

  // 版权区模板渲染共同作者、人类/AI 徽标与邮箱图标
  const defaults = require('../scripts/common/default_config')
  const theme = structuredClone(defaults)
  const labels = {
    'post.copyright.author': '文章作者',
    'post.copyright.co_authors': '共同作者',
    'post.copyright.author_type.human': '人类',
    'post.copyright.author_type.ai': 'AI',
    'post.copyright.link': '文章链接',
    'post.copyright.copyright_notice': '版权声明'
  }
  const copyrightHtml = pug.renderFile(path.resolve(__dirname, '../layout/includes/post/post-copyright.pug'), {
    theme,
    config: { author: 'Lynx', url: 'https://example.test', title: 'Blog' },
    page: {
      permalink: 'https://example.test/post/',
      co_authors: [
        { name: 'Bob', type: 'human', email: 'bob@example.test', url: 'https://bob.example.test' },
        { name: 'Carol', type: 'human', email: 'carol@example.test' },
        { name: 'Gemini', type: 'ai', url: 'https://deepmind.google/models/model-cards/gemini-4-neon/' }
      ]
    },
    resolve_co_authors: resolveCoAuthors,
    url_for: v => v,
    _p: k => labels[k] || k
  })
  assert.ok(copyrightHtml.includes('class="post-copyright__coauthors"'))
  assert.ok(copyrightHtml.includes('href="https://bob.example.test"'))
  assert.ok(copyrightHtml.includes('href="mailto:bob@example.test"'))
  assert.ok(copyrightHtml.includes('href="mailto:carol@example.test"'))
  assert.ok(copyrightHtml.includes('class="co-author-badge is-human">人类<'))
  assert.ok(copyrightHtml.includes('class="co-author-badge is-ai">AI<'))

  // 结构化数据输出共同作者
  theme.seo.structured_data.enable = true
  const ldHtml = pug.renderFile(path.resolve(__dirname, '../layout/includes/head/structured_data.pug'), {
    theme,
    config: { author: 'Lynx', url: 'https://example.test', title: 'Blog' },
    page: {
      layout: 'post',
      title: 'Demo',
      permalink: 'https://example.test/post/',
      date: new Date('2026-12-22T00:00:00Z'),
      co_authors: [
        { name: 'Bob', type: 'human', email: 'bob@example.test', url: 'https://bob.example.test' },
        { name: 'Gemini', type: 'ai', url: 'https://deepmind.google/models/model-cards/gemini-4-neon/' }
      ]
    },
    resolve_co_authors: resolveCoAuthors,
    full_url_for: v => v,
    url_for: v => v,
    is_home: () => false
  })
  const ld = JSON.parse(ldHtml.match(/<script[^>]*>([\s\S]*)<\/script>/)[1])
  assert.equal(ld.author.length, 3)
  assert.equal(ld.author[1]['@type'], 'Person')
  assert.equal(ld.author[1].email, 'mailto:bob@example.test')
  assert.equal(ld.author[2]['@type'], 'SoftwareApplication')
  assert.equal(ld.author[2].name, 'Gemini')
})

test('默认封面确定性分配、404 操作引导、Popover 打赏弹窗与阅读模式 Shiki 兼容', () => {
  const covers = ['/img/c1.webp', '/img/c2.webp', '/img/c3.webp']
  // 同一路径多次调用结果完全一致（无随机伪变更）
  const a1 = resolveDeterministicCover(covers, 'article/demo/')
  const a2 = resolveDeterministicCover(covers, 'article/demo/')
  assert.deepEqual(a1, a2)
  // 相邻文章传入 prevIndex 时避免连续重复
  const next = resolveDeterministicCover(covers, 'article/demo/', a1.index)
  assert.notEqual(next.index, a1.index)
  assert.equal(resolveDeterministicCover([], 'article/demo/').cover, false)
  assert.equal(resolveDeterministicCover('/img/only.webp', 'article/demo/').cover, '/img/only.webp')

  // 404 页面带返回首页与归档引导链接
  const html404 = pug.renderFile(path.resolve(__dirname, '../layout/includes/page/404.pug'), {
    theme: { error_404: { background: null, subtitle: 'Not Found' }, banner: { default: null } },
    config: { archive_dir: 'archives' },
    url_for: v => v,
    _p: k => k
  })
  assert.ok(html404.includes('class="error-actions"'))
  assert.ok(html404.includes('href="/"'))
  assert.ok(html404.includes('href="/archives/"'))
  assert.ok(!html404.includes('/null'))

  // 打赏组件采用原生 Popover 弹窗与可访问按钮
  const rewardHtml = pug.renderFile(path.resolve(__dirname, '../layout/includes/post/reward.pug'), {
    theme: {
      post: {
        reward: {
          text: '请喝咖啡',
          qr_code: [
            { img: '/img/wechat.png', text: '微信' },
            { img: '/img/alipay.png', link: 'https://example.test/pay', text: '支付宝' }
          ]
        }
      }
    },
    url_for: v => v,
    _p: k => k
  })
  assert.ok(rewardHtml.includes('<button class="reward-button" type="button" popovertarget="reward-popover"'))
  assert.ok(rewardHtml.includes('id="reward-popover" popover="auto" role="dialog"'))
  assert.ok(rewardHtml.includes('popovertargetaction="hide"'))
  assert.ok(rewardHtml.includes('loading="lazy"'))
  assert.ok(rewardHtml.includes('rel="noopener noreferrer"'))

  // 样式编译：阅读模式保留 Shiki 高亮着色且打赏弹窗样式按需编译无告警
  const compiled = compileStyles({
    hexoConfig: { syntax_highlighter: 'shiki', language: ['zh-CN'] },
    themeConfig: { post: { reward: { enable: true } } }
  })
  assert.equal(compiled.warnings.length, 0)
  assert.ok(compiled.css.includes('figure.highlight:not(.shiki)'))
  assert.ok(compiled.css.includes('.reward-main::backdrop'))
  // 按钮动效公共规则必须使用 :where(...) 零优先级，避免覆盖 .read-mode .exit-readmode 的 position:fixed
  assert.ok(compiled.css.includes(':where(.container .btn-beautify,'))
  assert.ok(!compiled.css.includes(':is(.container .btn-beautify,'))
  // 阅读模式保留右下角 #rightside 交互（仅隐藏不适用的侧栏/目录/评论跳转按钮）
  assert.ok(!compiled.css.includes('.read-mode #rightside{display:none'))
  assert.ok(compiled.css.includes('.read-mode #rightside #hide-aside-btn'))
  // 布局切换（阅读模式/隐藏侧栏）采用 View Transitions GPU 过渡样式
  assert.ok(compiled.css.includes("html[data-vt-mode=layout]::view-transition-new(root)") || compiled.css.includes("html[data-vt-mode='layout']::view-transition-new(root)"))
  // 顶栏仅在可见漂浮态与无头图页启用毛玻璃模糊，且不带 1px 描边
  assert.ok(compiled.css.includes('backdrop-filter:saturate(180%) blur(12px)'))
  assert.ok(!compiled.css.includes('0 1px 0 rgba(255,255,255,.08)'))
  assert.ok(!compiled.css.includes('0 1px 0 rgba(0,0,0,.06)'))
  // 首页全屏头图视差采用纯 GPU 滚动驱动动画（不回归 background-attachment:fixed，且使用 overflow:clip 不拦截滚动时间线）
  assert.ok(compiled.css.includes('df-header-parallax'))
  assert.ok(compiled.css.includes('--df-header-view'))
  assert.ok(compiled.css.includes('overflow:clip'))
  assert.ok(!compiled.css.includes('background-attachment:fixed'))

  // 所有顶层 Pug 布局均应能干净编译（防止 include 之间发生变量重声明）
  for (const tpl of ['index.pug', 'post.pug', 'page.pug', 'archive.pug', 'category.pug', 'tag.pug']) {
    assert.equal(typeof pug.compileFile(path.resolve(__dirname, '../layout', tpl)), 'function', `${tpl} compile`)
  }
})

test('renderCategories 支持 card / tree / classic 三种样式、排序与文章预览，并覆盖无障碍回归', () => {
  const helpers = loadHelpers()
  const sharedFePost = { _id: 'p-fe', title: '前端文章', path: 'article/fe/', date: new Date('2026-06-01T00:00:00Z') }
  const directTechPost = { _id: 'p-tech', title: '通用技术文', path: 'article/tech/', date: new Date('2025-01-01T00:00:00Z') }
  const hiddenPost = { _id: 'p-hid', title: '隐藏文章', path: 'article/hidden/', date: new Date('2026-09-01T00:00:00Z'), hidden: true }
  const notePost = { _id: 'p-note', title: '一篇随感', path: 'article/note/', date: new Date('2026-03-01T00:00:00Z') }
  const cats = [
    {
      _id: 'c1',
      name: '技术',
      path: 'categories/tech/',
      length: 5,
      posts: [directTechPost, sharedFePost, hiddenPost]
    },
    { _id: 'c1a', parent: 'c1', name: '前端', path: 'categories/tech/fe/', length: 3, posts: [sharedFePost] },
    { _id: 'c2', name: '随感', path: 'categories/notes/', length: 2, posts: [notePost] }
  ]
  const ctx = {
    site: { categories: cats },
    url_for: p => `/${p}`,
    date: d => new Date(d).toISOString().slice(0, 10),
    list_categories: opts => `<ul class="category-list" data-orderby="${opts.orderby}" data-order="${opts.order}" data-depth="${opts.depth ?? 0}"></ul>`
  }

  // card 样式：卡片网格 + 子分类树 + 最新文章预览（跳过 hidden）
  const cardHtml = helpers.renderCategories.call(ctx, cats, { style: 'card', order_by: 'length', order: -1, card: { show_posts: 2 } })
  assert.ok(cardHtml.includes('class="cat-card-grid"'))
  assert.ok(cardHtml.includes('class="cat-card-sublist"'))
  assert.ok(cardHtml.includes('前端文章'))
  assert.ok(!cardHtml.includes('隐藏文章'))
  assert.ok(cardHtml.indexOf('技术') < cardHtml.indexOf('随感'))
  assert.ok(cardHtml.indexOf('前端文章') < cardHtml.indexOf('通用技术文'))

  // card 样式支持 depth: 1 仅展示一级分类
  const shallowCardHtml = helpers.renderCategories.call(ctx, cats, { style: 'card', depth: 1 })
  assert.ok(!shallowCardHtml.includes('class="cat-card-sublist"'))

  // card.show_posts: 0 时隐藏文章预览
  const noPostsHtml = helpers.renderCategories.call(ctx, cats, { style: 'card', card: { show_posts: 0 } })
  assert.ok(!noPostsHtml.includes('cat-card-posts'))

  // tree 样式：原生 <details> 折叠树
  const treeHtml = helpers.renderCategories.call(ctx, cats, { style: 'tree' })
  assert.ok(treeHtml.includes('<details class="cat-tree-node" open>'))
  assert.ok(treeHtml.includes('class="cat-tree-branch"'))
  assert.ok(treeHtml.includes('class="cat-tree-item is-leaf"'))
  assert.ok(!treeHtml.includes('class="cat-tree-item is-post"'))

  // tree 样式支持 depth: 1 限制分类展示层级
  const treeDepth1 = helpers.renderCategories.call(ctx, cats, { style: 'tree', depth: 1 })
  assert.ok(!treeDepth1.includes('前端'))
  assert.ok(!treeDepth1.includes('<details'))

  // tree 样式支持 tree.show_posts: true 精确到文章节点（不重复出现在祖先分类，跳过 hidden）与 tree.expand_depth 控制默认展开层级
  const treePostHtml = helpers.renderCategories.call(ctx, cats, { style: 'tree', tree: { show_posts: true, expand_depth: 1 } })
  assert.ok(treePostHtml.includes('class="cat-tree-item is-post"'))
  assert.ok(treePostHtml.includes('前端文章'))
  assert.ok(treePostHtml.includes('通用技术文'))
  assert.ok(treePostHtml.includes('一篇随感'))
  assert.ok(!treePostHtml.includes('隐藏文章'))
  assert.equal(treePostHtml.split('前端文章').length - 1, 2, 'title 属性 + 正文仅出现于最深子分类一次')
  assert.ok(treePostHtml.includes('<details class="cat-tree-node" open>'), '第 1 级分类默认展开')
  assert.ok(treePostHtml.includes('<details class="cat-tree-node">'), '第 2 级分类默认折叠')

  // tree 样式支持 depth: 1 + tree.show_posts: true 组合（截断子分类时文章归并到当前最深层）
  const treeDepth1Posts = helpers.renderCategories.call(ctx, cats, { style: 'tree', depth: 1, tree: { show_posts: true } })
  assert.ok(!treeDepth1Posts.includes('>前端<'))
  assert.ok(treeDepth1Posts.includes('前端文章'))
  assert.ok(treeDepth1Posts.includes('通用技术文'))

  // tree 样式支持 tree.expand_depth: 0 / false 全部默认折叠，all / true 全部展开
  const treeCollapsed = helpers.renderCategories.call(ctx, cats, { style: 'tree', tree: { show_posts: true, expand_depth: 0 } })
  assert.ok(!treeCollapsed.includes('<details class="cat-tree-node" open>'))
  const treeCollapsedBool = helpers.renderCategories.call(ctx, cats, { style: 'tree', tree: { show_posts: true, expand_depth: false } })
  assert.ok(!treeCollapsedBool.includes('<details class="cat-tree-node" open>'))
  const treeAllOpen = helpers.renderCategories.call(ctx, cats, { style: 'tree', tree: { show_posts: true, expand_depth: 'all' } })
  assert.ok(!treeAllOpen.includes('<details class="cat-tree-node">'))

  // tree 样式支持负整数 expand_depth 按各分支高度折叠最末 N 级（不对称树：技术->前端->文章 vs 随感->文章）
  const treeFoldLast1 = helpers.renderCategories.call(ctx, cats, { style: 'tree', tree: { show_posts: true, expand_depth: -1 } })
  assert.match(treeFoldLast1, /<details class="cat-tree-node" open><summary[^>]*>.*?技术/, '技术高度为 2，折叠最末 1 级时保持展开')
  assert.match(treeFoldLast1, /<details class="cat-tree-node"><summary[^>]*>.*?前端/, '前端高度为 1，折叠最末 1 级时收起文章')
  assert.match(treeFoldLast1, /<details class="cat-tree-node"><summary[^>]*>.*?随感/, '随感高度为 1，折叠最末 1 级时同样收起文章')

  const treeFoldLast2 = helpers.renderCategories.call(ctx, cats, { style: 'tree', tree: { show_posts: true, expand_depth: -2 } })
  assert.ok(!treeFoldLast2.includes('<details class="cat-tree-node" open>'), '最大高度为 2，折叠最末 2 级时全部折叠')

  // 超出树深的极端正负 N：安全退化为全展开或全折叠，根分类均正常保留
  const treeOverflowNeg = helpers.renderCategories.call(ctx, cats, { style: 'tree', tree: { show_posts: true, expand_depth: -99 } })
  assert.ok(!treeOverflowNeg.includes('<details class="cat-tree-node" open>'))
  assert.ok(treeOverflowNeg.includes('随感') && treeOverflowNeg.includes('技术'))
  const treeOverflowPos = helpers.renderCategories.call(ctx, cats, { style: 'tree', tree: { show_posts: true, expand_depth: 99 } })
  assert.ok(!treeOverflowPos.includes('<details class="cat-tree-node">'))

  // classic 样式：回退到 Hexo list_categories 并透传 depth
  const classicHtml = helpers.renderCategories.call(ctx, cats, { style: 'classic', order_by: 'name', order: 1, depth: 2 })
  assert.ok(classicHtml.includes('class="category-list"'))
  assert.ok(classicHtml.includes('data-orderby="name"'))
  assert.ok(classicHtml.includes('data-depth="2"'))

  // 无障碍回归：侧栏初始 inert 阻止离屏聚焦；分页箭头含 sr-only 可访问文案
  const sidebarSrc = fs.readFileSync(path.resolve(__dirname, '../layout/includes/sidebar.pug'), 'utf8')
  assert.ok(sidebarSrc.includes('aria-hidden="true" inert'))
  const paginationSrc = fs.readFileSync(path.resolve(__dirname, '../layout/includes/pagination.pug'), 'utf8')
  assert.ok(paginationSrc.includes('class="sr-only"'))
})
