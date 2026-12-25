// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro 集成：提供 virtual:dragonfly.css 原生 Vite 编译与 HMR、自动同步静态资源与 KaTeX 字体。
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { getBaseConfig, THEME_DIR } from './core/config.mjs'

const require = createRequire(import.meta.url)
const { compileStyles } = require(path.join(THEME_DIR, 'scripts', 'common', 'styles.js'))

const VIRTUAL_CSS_ID = 'virtual:dragonfly.css'
const RESOLVED_VIRTUAL_CSS_ID = '\0virtual:dragonfly.css'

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

function syncStaticAssets (rootDir) {
  const publicDir = path.join(rootDir, 'public')
  const sourceDir = path.join(rootDir, 'source')
  fs.mkdirSync(publicDir, { recursive: true })

  // 1. 清理此前 POC 留下的预构建 JS 目录，现在完全交由 Vite 原生输出到 /_astro/
  fs.rmSync(path.join(publicDir, 'js'), { recursive: true, force: true })
  fs.rmSync(path.join(publicDir, 'css'), { recursive: true, force: true })

  // 2. 同步主题默认图片与许可证
  syncTree(path.join(THEME_DIR, 'source', 'img'), path.join(publicDir, 'img'))
  for (const lf of ['LICENSE', 'NOTICE']) {
    copyIfChanged(path.join(THEME_DIR, lf), path.join(publicDir, 'licenses', 'dragonfly', lf))
  }

  // 3. 同步站点静态文件（favicon、CNAME、_headers、vercel.json、owo.json、img/）
  for (const file of ['favicon.ico', 'CNAME', '_headers', 'vercel.json', 'owo.json']) {
    copyIfChanged(path.join(sourceDir, file), path.join(publicDir, file))
  }
  syncTree(path.join(sourceDir, 'img'), path.join(publicDir, 'img'))

  // 4. 同步 KaTeX 样式与字体用于按需加载（从站点根目录解析，确保与 rehype-katex 使用的 katex 版本完全一致）
  try {
    const katexRoot = path.dirname(require.resolve('katex/package.json', { paths: [rootDir] }))
    const katexDest = path.join(publicDir, 'vendor', 'katex')
    copyIfChanged(path.join(katexRoot, 'dist', 'katex.min.css'), path.join(katexDest, 'katex.min.css'))
    syncTree(path.join(katexRoot, 'dist', 'fonts'), path.join(katexDest, 'fonts'))
  } catch {}
}

/**
 * 仅扫描 src/content/ 的 Front-matter 头部（绝不读取小说正文），返回加密或隐藏文档的 URL 集合供 Sitemap 过滤。
 */
export function collectNoindexPaths (rootDir = process.cwd()) {
  const contentDir = path.join(rootDir, 'src', 'content')
  const blocked = new Set()

  const readHead = file => {
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(1024)
      const bytes = fs.readSync(fd, buf, 0, buf.length, 0)
      return buf.subarray(0, bytes).toString('utf8')
    } finally {
      fs.closeSync(fd)
    }
  }

  const scan = (dir, kind) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        scan(full, kind)
      } else if (/\.(md|mdx)$/i.test(entry.name) && !entry.name.startsWith('_')) {
        const head = readHead(full)
        const fmMatch = head.match(/^---\r?\n([\s\S]*?)\r?\n---/)
        if (!fmMatch) continue
        const fm = fmMatch[1]
        const hasPassword = /^\s*password\s*:\s*\S+/m.test(fm)
        const isHidden = /^\s*hidden\s*:\s*true\b/m.test(fm)
        if (!hasPassword && !isHidden) continue
        if (kind === 'post') {
          const ab = fm.match(/^\s*abbrlink\s*:\s*['"]?([^\s'"]+)/m)
          if (ab) {
            blocked.add(`/article/${ab[1]}/`)
            blocked.add(`/en/article/${ab[1]}/`)
          }
        } else if (kind === 'novel') {
          const rel = path.relative(path.join(contentDir, 'novels'), full).replace(/\\/g, '/').replace(/\.(md|mdx)$/i, '')
          blocked.add(`/novels/${rel}/`)
          blocked.add(encodeURI(`/novels/${rel}/`))
        }
      }
    }
  }

  scan(path.join(contentDir, 'posts'), 'post')
  scan(path.join(contentDir, 'novels'), 'novel')
  return blocked
}

export function dragonflyIntegration () {
  return {
    name: 'dragonfly-astro',
    hooks: {
      'astro:config:setup' ({ updateConfig }) {
        const rootDir = process.cwd()
        syncStaticAssets(rootDir)

        const { site, theme } = getBaseConfig()
        const vitePlugin = {
          name: 'dragonfly-virtual-css',
          resolveId (id) {
            if (id === VIRTUAL_CSS_ID) return RESOLVED_VIRTUAL_CSS_ID
          },
          load (id) {
            if (id !== RESOLVED_VIRTUAL_CSS_ID) return
            const compiled = compileStyles({
              hexoConfig: { syntax_highlighter: 'shiki', ...site },
              themeConfig: theme
            })
            return typeof compiled === 'string' ? compiled : (compiled.css || compiled.code || '')
          },
          handleHotUpdate ({ file, server }) {
            if (file.includes(path.join('themes', 'dragonfly', 'styles')) || file.endsWith('dragonfly.config.yml')) {
              const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_CSS_ID)
              if (mod) {
                server.moduleGraph.invalidateModule(mod)
                return [mod]
              }
            }
          }
        }

        updateConfig({
          vite: {
            plugins: [vitePlugin]
          }
        })
      }
    }
  }
}
