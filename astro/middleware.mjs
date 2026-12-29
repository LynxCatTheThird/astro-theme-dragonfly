// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro 中间件：解包 Mermaid/Chart.js Base64 占位容器，并将 Font Awesome <i> 转为内联 SVG Sprite。
import path from 'node:path'
import { createRequire } from 'node:module'
import { defineMiddleware } from 'astro:middleware'
import { getBaseConfig, THEME_DIR } from './core/config.mjs'

const require = createRequire(import.meta.url)
const { transformIconsHtml, deduplicateBodyWrapSvgs } = require(path.join(THEME_DIR, 'scripts', 'common', 'icons.js'))

export const onRequest = defineMiddleware(async (_context, next) => {
  const response = await next()
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('text/html')) return response

  const { theme } = getBaseConfig()
  let html = await response.text()
  let changed = false

  // 解包 MDX 兼容的 Base64 占位容器（Mermaid 13 双主题 SVG / Chart.js Markdown 描述）
  if (html.includes('data-df-mermaid-ssr=') || html.includes('data-df-raw-html=')) {
    html = html.replace(/<div\b[^>]*\bdata-df-(?:mermaid-ssr|raw-html)="([^"]+)"[^>]*><\/div>/g, (_, b64) =>
      Buffer.from(b64, 'base64').toString('utf8')
    )
    changed = true
  }

  if (theme.icons?.mode !== 'font') {
    const nextHtml = deduplicateBodyWrapSvgs(transformIconsHtml(html, theme))
    if (nextHtml !== html) {
      html = nextHtml
      changed = true
    }
  }

  // 搜索弹窗默认关闭（display:none），将其专属样式表降级为异步非阻塞加载，消除 ~10KB 首屏渲染阻塞且保持预热缓存
  if (html.includes('/_astro/search-')) {
    const asyncSearchHtml = html.replace(
      /<link\s+rel="stylesheet"\s+href="([^"]*\/_astro\/search-[^"]+\.css)"\s*\/?>/g,
      '<link rel="stylesheet" href="$1" data-df-search-css media="print" onload="this.media=\'all\'">'
    )
    if (asyncSearchHtml !== html) {
      html = asyncSearchHtml
      changed = true
    }
  }

  const headers = new Headers(response.headers)
  if (changed) headers.delete('content-length')
  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers
  })
})
