// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const yaml = require('js-yaml')
const pug = require('pug')
const { createAboutModule, parseTagArgs, parseSpan, safeUrl } = require('../scripts/tag/about')
const { compileStyles } = require('../scripts/common/styles')

function createMockHexo (overrides = {}) {
  const warnings = []
  const dataStore = overrides.data || {}
  const posts = overrides.posts || [
    { published: true, hidden: false, content: '<p>你好世界 Hello world</p>' },
    { published: true, hidden: true, content: '<p>隐藏文章不应计入</p>' },
    { published: false, hidden: false, content: '<p>草稿不应计入</p>' }
  ]
  const categories = overrides.categories || [{ name: '技术', length: 2 }, { name: '空分类', length: 0 }]
  const tags = overrides.tags || [{ name: 'Hexo', length: 1 }, { name: 'CSS', length: 1 }]

  const ctx = {
    config: {
      url: 'https://example.com',
      root: overrides.root || '/',
      author: 'Lynx',
      description: '默认站点简介',
      language: overrides.language || 'zh-CN'
    },
    theme: {
      config: {
        avatar: { img: '/img/avatar.png' },
        social: {
          'fab fa-github': 'https://github.com/example || GitHub || #24292e',
          'fas fa-rss': '/rss2.xml || RSS'
        },
        aside: { card_webinfo: { runtime_date: '2024-01-01' } }
      }
    },
    locals: {
      get: key => ({ data: dataStore, posts, categories, tags }[key])
    },
    render: {
      renderSync: ({ text, engine }) => {
        if (engine === 'yaml') return yaml.load(text)
        if (engine === 'markdown') return `<p>${text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`
        return text
      }
    },
    log: {
      warn: msg => warnings.push(msg)
    }
  }
  return { ctx, warnings }
}

test('parseTagArgs、parseSpan 与 safeUrl 正确解析参数并拒绝危险协议', () => {
  const opts = parseTagArgs(['关于：个人简介,', 'span:wide,', 'tone:soft,', 'icon:fas fa-user'])
  assert.equal(opts.title, '关于：个人简介')
  assert.equal(opts.span, 'wide')
  assert.equal(opts.tone, 'soft')
  assert.equal(opts.icon, 'fas fa-user')

  assert.equal(parseSpan('full'), 12)
  assert.equal(parseSpan('wide'), 8)
  assert.equal(parseSpan('half'), 6)
  assert.equal(parseSpan('narrow'), 4)
  assert.equal(parseSpan('99'), 12)
  assert.equal(parseSpan('0'), 1)

  assert.equal(safeUrl('https://example.com'), 'https://example.com')
  assert.equal(safeUrl('/about/'), '/about/')
  assert.equal(safeUrl('mailto:a@b.com'), 'mailto:a@b.com')
  assert.equal(safeUrl('javascript:alert(1)'), '')
  assert.equal(safeUrl('data:text/html,<h1>x</h1>'), '')
})

test('about 全部 8 个标签渲染、回退、数据源、静态统计与 XSS 防护', () => {
  const { ctx, warnings } = createMockHexo({
    root: '/blog/',
    data: {
      my_projects: [
        { name: 'Dragonfly', desc: 'Hexo 主题', status: 'Active', tags: ['Hexo', 'ESM'], url: 'https://github.com/example/df', demo: 'https://example.com' }
      ]
    }
  })
  const api = createAboutModule(ctx)

  // 1. about_profile：缺省自动回退作者、头像、简介与 theme.social，支持 align:center
  const profileHtml = api.aboutProfileTag(['span:wide,', 'align:center'], 'status: 在线\nlocation: 上海\ntags: [生物, Linux]')
  assert.ok(profileHtml.includes('df-about-profile align-center'))
  assert.ok(profileHtml.includes('--df-span:8'))
  assert.ok(profileHtml.includes('Lynx'))
  assert.ok(profileHtml.includes('/blog/img/avatar.png'))
  assert.ok(profileHtml.includes('在线'))
  assert.ok(profileHtml.includes('https://github.com/example'))
  assert.ok(profileHtml.includes('/blog/rss2.xml'))

  // 2. bento_card + bento 容器
  const cardHtml = api.bentoCardTag(['随笔,', 'span:half,', 'icon:fas fa-pen'], '喜欢 **折腾**。')
  assert.ok(cardHtml.includes('df-about-prose'))
  assert.ok(cardHtml.includes('<strong>折腾</strong>'))
  const gridHtml = api.bentoTag(['cols:12,', 'gap:20'], `${profileHtml}\n${cardHtml}`)
  assert.ok(gridHtml.includes('class="df-bento"'))
  assert.ok(gridHtml.includes('--df-bento-gap:20px'))

  // 3. about_items 四种形态：pills（含分组）、facts、now、meters
  const pillsHtml = api.aboutItemsTag(['爱好,', 'layout:pills,', 'span:half'], '- group: 理科\n  items:\n    - 生物化学\n    - name: 化学\n      note: 自学中')
  assert.ok(pillsHtml.includes('df-about-group-label'))
  assert.ok(pillsHtml.includes('生物化学'))
  assert.ok(pillsHtml.includes('自学中'))

  const factsHtml = api.aboutItemsTag(['装备,', 'layout:facts'], '- label: 系统\n  value: Arch Linux\n- label: 危险链接\n  value: 点我\n  url: javascript:alert(1)')
  assert.ok(factsHtml.includes('Arch Linux'))
  assert.ok(!factsHtml.includes('javascript:'))

  const nowHtml = api.aboutItemsTag(['近况,', 'layout:now,', 'updated:2026-12'], '- label: 在学\n  text: 生物化学')
  assert.ok(nowHtml.includes('2026-12'))
  assert.ok(nowHtml.includes('df-now-label'))

  const metersHtml = api.aboutItemsTag(['技能,', 'layout:meters'], '- name: JavaScript\n  level: 4\n- name: CSS\n  level: 85\n  note: 熟练')
  assert.ok(metersHtml.includes('aria-valuenow="80"'))
  assert.ok(metersHtml.includes('aria-valuenow="85"'))
  assert.ok(metersHtml.includes('熟练'))

  // 4. about_projects 读取 source/_data/<name>.yml
  const projectsHtml = api.aboutProjectsTag(['项目,', 'data:my_projects,', 'cols:2'], '')
  assert.ok(projectsHtml.includes('Dragonfly'))
  assert.ok(projectsHtml.includes('Active'))
  assert.ok(projectsHtml.includes('Demo'))

  // 5. about_stats 构建期静态统计（跳过 hidden 与 draft，并支持自定义项）
  const statsPlaceholder = api.aboutStatsTag(['统计,', 'items:posts|words|categories|tags|runtime'], '- label: 开源\n  value: 3')
  assert.ok(statsPlaceholder.includes('<!--df-about-stats:'))
  const statsResolved = api.resolveAboutStatsHtml(statsPlaceholder)
  assert.ok(!statsResolved.includes('<!--df-about-stats:'))
  assert.ok(statsResolved.includes('<span class="df-stat-value">1</span><span class="df-stat-label">文章</span>'))
  assert.ok(statsResolved.includes('<span class="df-stat-value">6</span><span class="df-stat-label">总字数</span>'))
  assert.ok(statsResolved.includes('<span class="df-stat-value">1</span><span class="df-stat-label">分类</span>'))
  assert.ok(statsResolved.includes('<span class="df-stat-value">2</span><span class="df-stat-label">标签</span>'))
  assert.ok(statsResolved.includes('天</span><span class="df-stat-label">已运行</span>'))
  assert.ok(statsResolved.includes('<span class="df-stat-value">3</span><span class="df-stat-label">开源</span>'))

  // 6. about_quote & about_media + XSS 转义
  const quoteHtml = api.aboutQuoteTag(['座右铭,', 'author:<script>x</script>'], '保持清醒。')
  assert.ok(quoteHtml.includes('tone-soft'))
  assert.ok(!quoteHtml.includes('<script>'))
  assert.ok(quoteHtml.includes('&lt;script&gt;x&lt;'))

  const mediaHtml = api.aboutMediaTag(['书影音,', 'layout:grid'], '- title: 模拟恐怖\n  category: 影像\n  note: 又菜又爱玩\n  icon: fas fa-film')
  assert.ok(mediaHtml.includes('模拟恐怖'))
  assert.ok(mediaHtml.includes('df-media-cat'))

  // 7. 新增 4 类拓展卡片与 Bento 风格/tone 预设
  const styledGrid = api.bentoTag(['style:minimal,', 'gap:14'], '')
  assert.ok(styledGrid.includes('class="df-bento style-minimal"'))
  const profileCover = api.aboutProfileTag(['tone:mesh'], 'cover: /img/banner.jpg\nname: Test')
  assert.ok(profileCover.includes('has-cover') && profileCover.includes('tone-mesh') && profileCover.includes('/blog/img/banner.jpg'))

  const bannerHtml = api.aboutBannerTag(['致来访者,', 'subtitle:保持好奇,', 'badge:ABOUT,', 'cover:/img/bg.jpg,', 'url:https://example.com,', 'cta:去看看'], '')
  assert.ok(bannerHtml.includes('df-about-banner') && bannerHtml.includes('has-cover') && bannerHtml.includes('去看看'))

  const timelineHtml = api.aboutTimelineTag(['经历,', 'tone:outline'], '- time: 2026\n  title: 维护 Dragonfly\n  org: GitHub\n  current: true')
  assert.ok(timelineHtml.includes('df-about-timeline') && timelineHtml.includes('tone-outline') && timelineHtml.includes('is-current'))

  const contactHtml = api.aboutContactTag(['联系我,', 'cols:2'], '- name: Email\n  value: hi@example.com\n  url: mailto:hi@example.com\n  icon: fas fa-envelope')
  assert.ok(contactHtml.includes('df-contact-tile') && contactHtml.includes('mailto:hi@example.com'))

  const galleryHtml = api.aboutGalleryTag(['照片墙,', 'cols:3,', 'ratio:16/9'], '- src: /img/a.jpg\n  caption: 桌搭')
  assert.ok(galleryHtml.includes('df-about-gallery') && galleryHtml.includes('--df-ratio:16/9') && galleryHtml.includes('/blog/img/a.jpg'))

  // 8. 损坏 YAML 优雅降级并告警，不中断构建
  const badHtml = api.aboutProjectsTag(['坏数据'], ': [invalid yaml')
  assert.ok(badHtml.includes('df-about-projects'))
  assert.equal(warnings.length, 1)
})

test('about.pug 与 page.pug 正常编译且样式包包含 page/about.css', () => {
  assert.equal(typeof pug.compileFile(path.resolve(__dirname, '../layout/includes/page/about.pug')), 'function')
  assert.equal(typeof pug.compileFile(path.resolve(__dirname, '../layout/page.pug')), 'function')
  const { css, imports } = compileStyles()
  assert.ok(imports.includes('page/about.css'))
  assert.ok(css.includes('.df-bento-card'))
  assert.ok(css.includes('.df-about-stats-grid'))
})
