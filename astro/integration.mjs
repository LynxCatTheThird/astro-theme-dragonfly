// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro 集成：统一注册虚拟 CSS 模块、Markdown/Shiki/KaTeX 管线、路径别名、SVG 中间件与 KaTeX 静态资源同步。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { unified } from '@astrojs/markdown-remark'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkDirective from 'remark-directive'
import rehypeKatex from 'rehype-katex'
import { clearConfigCache, getBaseConfig, isLocalKatexEnabled, THEME_DIR, urlFor } from './core/config.mjs'
import { remarkDragonfly, rehypeDragonfly, createDragonflyShikiTransformer } from './core/markdown.mjs'

const require = createRequire(import.meta.url)
const { compileStyles, compileStyleChunk } = require(path.join(THEME_DIR, 'scripts', 'common', 'styles.js'))
const { getLocaleSearchPath } = require(path.join(THEME_DIR, 'scripts', 'common', 'i18n.js'))
const { flushEncryptCache } = require(path.join(THEME_DIR, 'scripts', 'common', 'encrypt.js'))
const { flushMermaidCache } = require(path.join(THEME_DIR, 'scripts', 'common', 'mermaid.js'))

const VIRTUAL_CSS_ID = 'virtual:dragonfly.css'
const RESOLVED_VIRTUAL_CSS_ID = '\0virtual:dragonfly.css'
const VIRTUAL_LOADERS_ID = 'virtual:dragonfly-loaders.js'
const RESOLVED_VIRTUAL_LOADERS_ID = '\0virtual:dragonfly-loaders.js'
const VIRTUAL_CHUNK_PREFIX = 'virtual:dragonfly-chunk/'
const RESOLVED_CHUNK_PREFIX = '\0virtual:dragonfly-chunk/'

// 自包含页面/特性样式按路由拆分，未访问路由与未启用功能绝不进入静态 CSS 文件
const ROUTE_CSS_CHUNKS = {
  'homepage.css': ['page/homepage.css'],
  'archives.css': ['page/archives.css'],
  'about.css': ['page/about.css'],
  'categories.css': ['page/categories.css'],
  'tags.css': ['page/tags.css'],
  'flink.css': ['page/flink.css'],
  'shuoshuo.css': ['page/shuoshuo.css'],
  '404.css': ['page/404.css'],
  'search.css': ['search/index.css', 'search/client-search.css'],
  'post-core.css': [
    'layout/post.css',
    'layout/relatedposts.css',
    'features/article-link.css',
    'features/article-link-external.css',
    'highlight/base.css',
    'highlight/height-limit.css',
    'highlight/fullpage.css',
    'highlight/shiki.css',
    'tags/button.css',
    'tags/gallery.css',
    'tags/hide.css',
    'tags/inline-img.css',
    'tags/label.css',
    'tags/note.css',
    'tags/series.css',
    'tags/tabs.css',
    'tags/timeline.css'
  ],
  'post-extras.css': [
    'mode/readmode.css',
    'features/encrypt.css',
    'layout/reward.css',
    'layout/comments.css',
    'features/artalk-vote.css',
    'layout/echarts.css',
    'features/chartjs.css',
    'features/mermaid.css',
    'features/mermaid-open-btn.css'
  ]
}
const SPLIT_EXCLUDED_FILES = Object.values(ROUTE_CSS_CHUNKS).flat()

function copyIfChanged (src, dest) {
  if (!fs.existsSync(src)) return
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const sStat = fs.statSync(src)
  if (fs.existsSync(dest)) {
    const dStat = fs.statSync(dest)
    if (dStat.size === sStat.size && dStat.mtimeMs >= sStat.mtimeMs) return
  }
  fs.copyFileSync(src, dest)
}

function syncTree (srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name)
    const d = path.join(destDir, entry.name)
    if (entry.isDirectory()) syncTree(s, d)
    else if (entry.isFile()) copyIfChanged(s, d)
  }
}

function syncStaticAssets (rootDir, theme) {
  const publicDir = path.join(rootDir, 'public')
  fs.mkdirSync(publicDir, { recursive: true })

  // 1. 同步主题默认图片与许可证（不覆盖站点 public/ 已有自定义文件）
  syncTree(path.join(THEME_DIR, 'source', 'img'), path.join(publicDir, 'img'))
  for (const lf of ['LICENSE', 'NOTICE']) {
    copyIfChanged(path.join(THEME_DIR, lf), path.join(publicDir, 'licenses', 'dragonfly', lf))
  }
  // 1.5 若存在私有内容仓的静态目录（private/public/），同步至 public/
  const privatePublicDir = path.join(rootDir, 'private', 'public')
  if (fs.existsSync(privatePublicDir)) {
    syncTree(privatePublicDir, publicDir)
  }

  // 2. 仅在显式配置本地 KaTeX（cdn.option.katex_css: local 或 third_party_provider: local）时同步静态字体与样式，
  //    默认走 cdn.third_party_provider（如 npmmirror，版本号自动锁死本地 katex），避免白白拷贝 1.1MB 静态文件。
  const katexDest = path.join(publicDir, 'vendor', 'katex')
  if (isLocalKatexEnabled(theme)) {
    try {
      const katexRoot = path.dirname(require.resolve('katex/package.json', { paths: [rootDir] }))
      copyIfChanged(path.join(katexRoot, 'dist', 'katex.min.css'), path.join(katexDest, 'katex.min.css'))
      syncTree(path.join(katexRoot, 'dist', 'fonts'), path.join(katexDest, 'fonts'))
    } catch {}
  } else if (fs.existsSync(katexDest)) {
    fs.rmSync(katexDest, { recursive: true, force: true })
    const vendorDir = path.join(publicDir, 'vendor')
    try {
      if (fs.existsSync(vendorDir) && fs.readdirSync(vendorDir).length === 0) {
        fs.rmdirSync(vendorDir)
      }
    } catch {}
  }
}

/**
 * 仅读取 src/content/ 文件的 Front-matter 头部（不读取小说正文），返回加密或隐藏文档的 URL 集合供 Sitemap 过滤。
 */
export function collectNoindexPaths (rootDir = process.cwd()) {
  const contentRoots = [
    path.join(rootDir, 'src', 'content'),
    path.join(rootDir, 'private', 'content')
  ].filter(d => fs.existsSync(d))
  const blocked = new Set()
  const { i18n } = getBaseConfig()
  const localePrefixes = i18n.enable
    ? i18n.locales.map(l => (l.prefix ? `/${l.prefix}` : ''))
    : ['']

  const readFrontMatter = file => {
    const fd = fs.openSync(file, 'r')
    try {
      const chunk = Buffer.alloc(4096)
      let acc = ''
      let pos = 0
      while (pos < 32768) {
        const bytes = fs.readSync(fd, chunk, 0, chunk.length, pos)
        if (!bytes) break
        acc += chunk.subarray(0, bytes).toString('utf8')
        pos += bytes
        if (pos === bytes && !/^---\r?\n/.test(acc)) return null
        const m = acc.match(/^---\r?\n([\s\S]*?)\r?\n---/)
        if (m) return m[1]
      }
      return null
    } finally {
      fs.closeSync(fd)
    }
  }

  const scan = (contentDir, dir, kind) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        scan(contentDir, full, kind)
      } else if (/\.(md|mdx)$/i.test(entry.name) && !entry.name.startsWith('_')) {
        const fm = readFrontMatter(full)
        if (!fm) continue
        const hasPassword = /^\s*password\s*:\s*(?!null\b|['"]\s*['"])\S+/m.test(fm)
        const isHidden = /^\s*hidden\s*:\s*true\b/m.test(fm)
        if (!hasPassword && !isHidden) continue
        if (kind === 'post') {
          const ab = fm.match(/^\s*abbrlink\s*:\s*['"]?([^\s'"]+)/m)
          if (ab) {
            for (const pref of localePrefixes) blocked.add(`${pref}/article/${ab[1]}/`)
          }
        } else if (kind === 'novel' || kind === 'docs') {
          const baseDir = kind === 'novel' ? 'novels' : 'docs'
          const rel = path.relative(path.join(contentDir, baseDir), full).replace(/\\/g, '/').replace(/\.(md|mdx)$/i, '')
          blocked.add(`/${baseDir}/${rel}/`)
          blocked.add(encodeURI(`/${baseDir}/${rel}/`))
        } else if (kind === 'page') {
          const slugMatch = fm.match(/^\s*route_slug\s*:\s*['"]?([^\s'"]+)/m)
          if (slugMatch) {
            const slug = slugMatch[1].replace(/^\/+|\/+$/g, '')
            for (const pref of localePrefixes) blocked.add(`${pref}/${slug}/`)
          }
        }
      }
    }
  }

  for (const contentDir of contentRoots) {
    scan(contentDir, path.join(contentDir, 'posts'), 'post')
    scan(contentDir, path.join(contentDir, 'novels'), 'novel')
    scan(contentDir, path.join(contentDir, 'docs'), 'docs')
    scan(contentDir, path.join(contentDir, 'pages'), 'page')
  }
  return blocked
}

function hasContentPageType (rootDir, targetType) {
  const dirs = [
    path.join(rootDir, 'src', 'content', 'pages'),
    path.join(rootDir, 'private', 'content', 'pages')
  ].filter(d => fs.existsSync(d))
  if (!dirs.length) return false
  const re = new RegExp(`^\\s*type\\s*:\\s*['"]?${targetType}['"]?\\s*$`, 'm')
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (walk(full)) return true
      } else if (/\.(md|mdx)$/i.test(entry.name)) {
        const head = fs.readFileSync(full, 'utf8').slice(0, 1024)
        if (re.test(head)) return true
      }
    }
    return false
  }
  return dirs.some(d => walk(d))
}

function getEnabledChunkFiles (chunkKey, theme, rootDir = process.cwd()) {
  const files = ROUTE_CSS_CHUNKS[chunkKey]
  if (!files) return []
  if (chunkKey === '404.css') return theme.error_404?.enable ? files : []
  if (chunkKey === 'search.css') {
    if (!theme.search?.use) return []
    return ['minisearch', 'fuse', 'pagefind'].includes(theme.search.use) ? files : ['search/index.css']
  }
  if (chunkKey === 'shuoshuo.css') return hasContentPageType(rootDir, 'shuoshuo') ? files : []
  if (chunkKey === 'post-core.css') {
    return files.filter(f => {
      if (f === 'layout/relatedposts.css') return Boolean(theme.post?.related?.enable)
      if (f === 'features/article-link.css') return Boolean(theme.article_style?.link?.enable)
      if (f === 'features/article-link-external.css') return Boolean(theme.article_style?.link?.enable && theme.article_style?.link?.external_icon)
      if (f === 'highlight/height-limit.css') return Boolean(theme.code_blocks?.height_limit)
      if (f === 'highlight/fullpage.css') return Boolean(theme.code_blocks?.fullpage)
      if (f === 'tags/series.css') return Boolean(theme.series?.enable)
      return true
    })
  }
  if (chunkKey === 'post-extras.css') {
    const commentsUse = Array.isArray(theme.comments?.use)
      ? theme.comments.use
      : (typeof theme.comments?.use === 'string' && theme.comments.use.trim() ? [theme.comments.use.trim()] : [])
    return files.filter(f => {
      if (f === 'mode/readmode.css') return Boolean(theme.post?.readmode)
      if (f === 'features/encrypt.css') return theme.encrypt?.enable !== false
      if (f === 'layout/reward.css') return Boolean(theme.post?.reward?.enable)
      if (f === 'layout/comments.css') return commentsUse.length > 0
      if (f === 'features/artalk-vote.css') return commentsUse.includes('Artalk') && Boolean(theme.comments?.artalk?.vote)
      if (f === 'layout/echarts.css') return Boolean(theme.charts?.echarts?.enable)
      if (f === 'features/chartjs.css') return Boolean(theme.charts?.chartjs?.enable)
      if (f === 'features/mermaid.css') return Boolean(theme.charts?.mermaid?.enable)
      if (f === 'features/mermaid-open-btn.css') return Boolean(theme.charts?.mermaid?.enable && theme.charts?.mermaid?.open_in_new_tab)
      return true
    })
  }
  return files
}

export function dragonflyIntegration (options = {}) {
  return {
    name: 'dragonfly-astro',
    hooks: {
      async 'astro:config:setup' ({ config, updateConfig, addMiddleware, addWatchFile, injectRoute }) {
        const rootDir = config?.root ? fileURLToPath(config.root) : process.cwd()
        if (typeof addWatchFile === 'function') {
          addWatchFile(path.join(rootDir, 'dragonfly.config.yml'))
        }

        const { theme, i18n } = getBaseConfig()
        syncStaticAssets(rootDir, theme)
        if (theme.math?.katex?.mhchem !== false) {
          await import('katex/contrib/mhchem')
        }

        if (!options.disableMiddleware && typeof addMiddleware === 'function') {
          addMiddleware({
            entrypoint: fileURLToPath(new URL('./middleware.mjs', import.meta.url)),
            order: 'post'
          })
        }

        // 自动按配置注入主题全套路由（站点 src/pages/ 无需堆砌样板文件，且仍支持在 src/pages/ 中按需覆写）
        if (!options.disableRoutes && typeof injectRoute === 'function') {
          const routeEntry = rel => fileURLToPath(new URL(`./routes/${rel}`, import.meta.url))
          const addRoute = (pattern, rel) => injectRoute({ pattern, entrypoint: routeEntry(rel) })
          const locales = i18n.enable ? i18n.locales : [{ code: i18n.defaultLang, prefix: '' }]
          const hasPrefixedLocales = locales.some(l => Boolean(l.prefix))

          // 默认语言静态与动态路由
          addRoute('/', 'home.astro')
          addRoute('/page/[page]', 'home-page.astro')
          addRoute('/article/[abbrlink]', 'article.astro')
          addRoute('/archives/[...slug]', 'archives.astro')
          addRoute('/categories', 'categories-index.astro')
          addRoute('/categories/[...slug]', 'categories.astro')
          addRoute('/tags', 'tags-index.astro')
          addRoute('/tags/[...slug]', 'tags.astro')
          addRoute('/novels/[...slug]', 'novels.astro')
          addRoute('/docs/[...slug]', 'docs.astro')
          addRoute('/[...slug]', 'pages.astro')
          addRoute('/sitemap.txt', 'sitemap.txt.ts')
          if (theme.error_404?.enable !== false) addRoute('/404', '404.astro')

          // 其余多语言前缀路由（自动随 dragonfly.config.yml 的 i18n.locales 扩展）
          if (hasPrefixedLocales) {
            addRoute('/[lang]/page/[page]', 'locale-home-page.astro')
            addRoute('/[lang]/article/[abbrlink]', 'locale-article.astro')
            addRoute('/[lang]/archives/[...slug]', 'locale-archives.astro')
            addRoute('/[lang]/categories/[...slug]', 'locale-categories.astro')
            addRoute('/[lang]/tags/[...slug]', 'locale-tags.astro')
          }
          for (const loc of locales) {
            const pref = loc.prefix ? `/${loc.prefix}` : ''
            if (loc.prefix) {
              addRoute(pref, 'home.astro')
              addRoute(`${pref}/categories`, 'categories-index.astro')
              addRoute(`${pref}/tags`, 'tags-index.astro')
            }
            addRoute(`${pref}/rss2.xml`, 'rss.ts')
            addRoute(`${pref}/atom.xml`, 'atom.ts')
            if (theme.search?.use === 'minisearch' || theme.search?.use === 'fuse') {
              const baseFile = (theme.search.use === 'fuse' ? theme.search?.fuse?.path : theme.search?.minisearch?.path) || 'search.json'
              const sp = getLocaleSearchPath(baseFile, loc.code, i18n)
              addRoute(`/${sp.replace(/^\/+/, '')}`, 'search.ts')
            }
          }
        }

        const shikiConfig = {
          themes: {
            light: theme.code_blocks?.shiki?.themes?.light || 'material-theme-lighter',
            dark: theme.code_blocks?.shiki?.themes?.dark || 'material-theme-darker'
          },
          defaultColor: false,
          transformers: [createDragonflyShikiTransformer()]
        }
        const extraExcludeLangs = Array.isArray(theme.code_blocks?.shiki?.exclude_languages)
          ? theme.code_blocks.shiki.exclude_languages
          : []
        const syntaxHighlight = {
          type: 'shiki',
          excludeLangs: [...new Set(['math', 'mermaid', 'echarts', 'chartjs', ...extraExcludeLangs])]
        }
        const katexOptions = { strict: false, trust: true, ...(theme.math?.katex?.options || {}) }
        const extraRemark = Array.isArray(options.remarkPlugins) ? options.remarkPlugins : []
        const extraRehype = Array.isArray(options.rehypePlugins) ? options.rehypePlugins : []

        const buildLoadersCode = (curTheme) => {
          const browserDir = fileURLToPath(new URL('../browser', import.meta.url)).replace(/\\/g, '/')
          const entries = []
          const add = (key, rel) => entries.push(`  ${key}: () => import(${JSON.stringify(`${browserDir}/${rel}`)})`)
          const searchUse = curTheme.search?.use
          if (searchUse === 'minisearch') add('minisearch', 'search/minisearch.js')
          else if (searchUse === 'fuse') add('fuse', 'search/fuse.js')
          else if (searchUse === 'pagefind') add('pagefind', 'search/pagefind.js')
          const commentsEnabled = Array.isArray(curTheme.comments?.use)
            ? curTheme.comments.use.length > 0
            : Boolean(typeof curTheme.comments?.use === 'string' && curTheme.comments.use.trim())
          if (commentsEnabled) {
            add('comments_runtime', 'comments.js')
            if (curTheme.aside?.card_newest_comments?.enable) add('newest_comments', 'newest-comments.js')
          }
          if (hasContentPageType(rootDir, 'shuoshuo')) add('shuoshuo_runtime', 'shuoshuo.js')
          if (curTheme.encrypt?.enable !== false) add('encrypt_runtime', 'encrypt.js')
          if (curTheme.charts?.echarts?.enable) add('echarts_runtime', 'echarts.js')
          if (curTheme.charts?.mermaid?.enable) add('mermaid_runtime', 'mermaid.js')
          if (curTheme.charts?.chartjs?.enable) add('chartjs_runtime', 'chartjs.js')
          if (curTheme.home?.subtitle?.enable) add('subtitle_runtime', 'subtitle.js')
          const vc = curTheme.visitor_counter || {}
          if (vc.site_uv || vc.site_pv || vc.page_pv) add('vercount_runtime', 'vercount.js')
          return `window.__dfModuleLoaders = {\n${entries.join(',\n')}\n};\n`
        }

        const mdxComponentsDir = fileURLToPath(new URL('./components/mdx', import.meta.url)).replace(/\\/g, '/')
        const mdxComponentFiles = new Set(
          fs.existsSync(mdxComponentsDir)
            ? fs.readdirSync(mdxComponentsDir).filter(f => f.endsWith('.astro')).map(f => f.slice(0, -6))
            : []
        )

        const vitePlugin = {
          name: 'dragonfly-virtual-css',
          transform (code, id) {
            // 将 MDX 中的桶导入 `import { Tab, Tabs } from '@dragonfly/mdx'` 精确改写为按组件直连导入，
            // 避免未引用 Bento / Flink 的普通 MDX 文章被桶文件静态拖入 about.css（21+ KB）与 flink.css。
            if (!code.includes('@dragonfly/mdx')) return null
            const cleanId = id.split('?')[0]
            if (!/\.(?:mdx|astro|jsx|tsx|js|ts|mjs)$/i.test(cleanId)) return null
            let changed = false
            const next = code.replace(
              /import\s*\{([^}]+)\}\s*from\s*['"]@dragonfly\/mdx['"]\s*;?/g,
              (full, specifiers) => {
                const parts = specifiers.split(',').map(s => s.trim()).filter(Boolean)
                if (!parts.length) return full
                const lines = []
                for (const part of parts) {
                  const m = part.match(/^([A-Za-z0-9_]+)(?:\s+as\s+([A-Za-z0-9_]+))?$/)
                  if (!m || !mdxComponentFiles.has(m[1])) return full
                  const exported = m[1]
                  const local = m[2] || exported
                  lines.push(`import ${local} from ${JSON.stringify(`${mdxComponentsDir}/${exported}.astro`)};`)
                }
                changed = true
                return lines.join('\n')
              }
            )
            return changed ? { code: next, map: null } : null
          },
          resolveId (id) {
            if (id === VIRTUAL_CSS_ID) return RESOLVED_VIRTUAL_CSS_ID
            if (id === VIRTUAL_LOADERS_ID) return RESOLVED_VIRTUAL_LOADERS_ID
            if (id.startsWith(VIRTUAL_CHUNK_PREFIX)) {
              return RESOLVED_CHUNK_PREFIX + id.slice(VIRTUAL_CHUNK_PREFIX.length)
            }
          },
          load (id) {
            const { site, theme: curTheme } = getBaseConfig()
            if (id === RESOLVED_VIRTUAL_LOADERS_ID) {
              return buildLoadersCode(curTheme)
            }
            if (id === RESOLVED_VIRTUAL_CSS_ID) {
              const compiled = compileStyles({
                siteConfig: { syntax_highlighter: 'shiki', ...site },
                themeConfig: curTheme,
                excludeFiles: SPLIT_EXCLUDED_FILES
              })
              return typeof compiled === 'string' ? compiled : (compiled.css || compiled.code || '')
            }
            if (id.startsWith(RESOLVED_CHUNK_PREFIX)) {
              const chunkKey = id.slice(RESOLVED_CHUNK_PREFIX.length)
              const files = getEnabledChunkFiles(chunkKey, curTheme, rootDir)
              if (!files.length) return ''
              return compileStyleChunk(files, {
                siteConfig: { syntax_highlighter: 'shiki', ...site },
                themeConfig: curTheme,
                development: Boolean(curTheme.cdn?.development)
              })
            }
          },
          handleHotUpdate ({ file, server }) {
            if (file.endsWith('dragonfly.config.yml') || file.includes(path.join('themes', 'dragonfly', 'languages'))) {
              clearConfigCache()
            }
            if (file.includes(path.join('themes', 'dragonfly', 'styles')) || file.endsWith('dragonfly.config.yml')) {
              const mods = []
              for (const vid of [RESOLVED_VIRTUAL_CSS_ID, RESOLVED_VIRTUAL_LOADERS_ID, ...Object.keys(ROUTE_CSS_CHUNKS).map(k => RESOLVED_CHUNK_PREFIX + k)]) {
                const mod = server.moduleGraph.getModuleById(vid)
                if (mod) {
                  server.moduleGraph.invalidateModule(mod)
                  mods.push(mod)
                }
              }
              if (mods.length) return mods
            }
          }
        }

        const defaultConcurrency = Math.max(4, Math.min(8, os.availableParallelism ? os.availableParallelism() : os.cpus().length))
        updateConfig({
          prefetch: theme.navigation?.preload !== false,
          build: {
            concurrency: config?.build?.concurrency > 1 ? config.build.concurrency : defaultConcurrency
          },
          markdown: {
            syntaxHighlight,
            shikiConfig,
            processor: unified({
              gfm: false,
              remarkPlugins: [
                [remarkGfm, { singleTilde: false }],
                remarkMath,
                remarkDirective,
                remarkDragonfly,
                ...extraRemark
              ],
              rehypePlugins: [
                [rehypeKatex, katexOptions],
                rehypeDragonfly,
                ...extraRehype
              ]
            })
          },
          vite: {
            build: {
              // 将 <= 10KB 的零碎路由专属 CSS（如分类页、文档演示块等）直接内联进对应 HTML，消除弱网/高 RTT 下的小文件往返；
              // 保留 search-*.css 外置异步加载，保留 BaseLayout / Comments 等跨页共享大样式表外置强缓存。
              assetsInlineLimit (filePath, content) {
                if (typeof filePath === 'string' && filePath.endsWith('.css')) {
                  if (filePath.includes('search-')) return false
                  return content.byteLength <= 10240
                }
              }
            },
            resolve: {
              alias: {
                '@dragonfly/mdx': fileURLToPath(new URL('./components/mdx/index.ts', import.meta.url)),
                '@dragonfly': fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]+$/, '')
              }
            },
            plugins: [vitePlugin]
          }
        })
      },
      async 'astro:build:done' ({ dir, logger }) {
        flushEncryptCache()
        flushMermaidCache()

        const outDir = fileURLToPath(dir)
        const astroAssetDir = path.join(outDir, '_astro')
        if (fs.existsSync(astroAssetDir)) {
          const files = fs.readdirSync(astroAssetDir)
          const warmCssUrls = files
            .filter(f => f.endsWith('.css') && !f.startsWith('BaseLayout.') && !f.startsWith('search-'))
            .map(f => urlFor(`_astro/${f}`))
          if (warmCssUrls.length) {
            const replacement = warmCssUrls.map(u => JSON.stringify(u)).join(',')
            for (const f of files) {
              if (!f.endsWith('.js')) continue
              const jsPath = path.join(astroAssetDir, f)
              const code = fs.readFileSync(jsPath, 'utf8')
              if (!code.includes('__DF_WARM_CSS__')) continue
              fs.writeFileSync(jsPath, code.replace(/['"`]__DF_WARM_CSS__['"`]/g, replacement), 'utf8')
            }
          }
        }

        const { theme } = getBaseConfig()
        if (theme.search?.use !== 'pagefind') return
        const cfg = theme.search.pagefind || {}
        const bundlePath = String(cfg.bundle_path || 'pagefind').replace(/^\/+|\/+$/g, '') || 'pagefind'
        const outputPath = path.join(outDir, bundlePath)
        let pagefind
        try {
          pagefind = await import('pagefind')
        } catch {
          logger?.warn?.('[dragonfly] search.use 为 pagefind，但未安装 pagefind 包，已跳过静态索引生成。')
          return
        }
        const excludeSelectors = [
          'script', 'style', 'textarea', 'noscript', 'template', 'svg', 'math',
          '[aria-hidden="true"]', '[hidden]:not(.tab-item-content)',
          '.gutter', '.line-numbers-rows', '.katex', '.katex-html', '.katex-mathml',
          '.mermaid', '.language-mermaid', '.mermaid-wrap', '.mermaid-src',
          '.copy-button', '.code-expand-btn', '.echarts-container', '.chartjs-container',
          '.chartjs-src', '.gallery-items', '.header-anchor', '.headerlink',
          '.hide-button', '.post-notice'
        ]
        let index = null
        try {
          const created = await pagefind.createIndex({ excludeSelectors })
          if (created.errors?.length) throw new Error(created.errors.join('; '))
          index = created.index
          const added = await index.addDirectory({ path: outDir })
          if (added.errors?.length) throw new Error(added.errors.join('; '))
          const written = await index.writeFiles({ outputPath })
          if (written.errors?.length) throw new Error(written.errors.join('; '))
          logger?.info?.(`[dragonfly] Pagefind indexed ${added.page_count} page(s) -> /${bundlePath}/`)
        } finally {
          if (index) await index.deleteIndex().catch(() => {})
          await pagefind.close?.().catch(() => {})
        }
      }
    }
  }
}
