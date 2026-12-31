// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro Remark / Rehype / Shiki 插件（MD 与 MDX 双兼容）：
// :::note 容器、扩展行内/块级语法（==mark== / !!spoiler!! / ++ins++ / ^sup^ / ~sub~ / abbr / dl）、
// Mermaid 13 SSR、ECharts / Chart.js、Shiki 构建期工具栏、本地图片尺寸探测与外链/懒加载。
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { createRequire } from 'node:module'
import { visit, SKIP } from 'unist-util-visit'
import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import { getBaseConfig, THEME_DIR } from './config.mjs'

const require = createRequire(import.meta.url)
const { renderMermaidBlock } = require(path.join(THEME_DIR, 'scripts', 'common', 'mermaid.js'))
const { resolveIcon } = require(path.join(THEME_DIR, 'scripts', 'common', 'icons.js'))

// 将 Iconify SVG body 转为标准 HAST 节点树（MD 与 MDX 双兼容，无需 Base64 占位与中间件还原）
function parseSvgBodyToHast (body) {
  const root = { children: [] }
  const stack = [root]
  const tagRe = /<\/([a-zA-Z0-9:-]+)>|<([a-zA-Z0-9:-]+)([^>]*?)(\/?)>/g
  const attrRe = /([a-zA-Z0-9:-]+)="([^"]*)"/g
  let m
  while ((m = tagRe.exec(body)) !== null) {
    if (m[1]) {
      if (stack.length > 1) stack.pop()
      continue
    }
    const tagName = m[2]
    const rawAttrs = m[3] || ''
    const selfClosing = m[4] === '/'
    const properties = {}
    let am
    attrRe.lastIndex = 0
    while ((am = attrRe.exec(rawAttrs)) !== null) {
      properties[am[1]] = am[2]
    }
    const el = { type: 'element', tagName, properties, children: [] }
    stack[stack.length - 1].children.push(el)
    if (!selfClosing) stack.push(el)
  }
  return root.children
}

function buildHastIconNode (spec, extraClasses = [], extraProps = {}) {
  const icon = resolveIcon(spec)
  if (!icon) return null
  const classes = ['df-svg-icon', ...(icon.extraClasses || []), ...extraClasses].filter(Boolean)
  const svgNode = {
    type: 'element',
    tagName: 'svg',
    properties: {
      className: ['df-ic'],
      'data-ic': icon.key,
      'aria-hidden': 'true',
      viewBox: icon.viewBox
    },
    children: parseSvgBodyToHast(icon.body)
  }
  return {
    type: 'element',
    tagName: 'i',
    properties: { className: classes, ...extraProps },
    children: [svgNode]
  }
}

const localImgDimCache = new Map()
function probeLocalImageSize (src) {
  if (!src || !src.startsWith('/') || src.startsWith('//')) return null
  const cleanRel = decodeURIComponent(src.split('?')[0].split('#')[0]).replace(/^\/+/, '')
  if (!cleanRel) return null
  if (localImgDimCache.has(cleanRel)) return localImgDimCache.get(cleanRel)
  const abs = path.join(process.cwd(), 'public', cleanRel)
  let dims = null
  try {
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const ext = path.extname(abs).toLowerCase()
      if (ext === '.svg') {
        const head = fs.readFileSync(abs, 'utf8').slice(0, 2048)
        const vb = head.match(/\bviewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i)
        if (vb) dims = { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) }
      } else {
        const fd = fs.openSync(abs, 'r')
        try {
          const buf = Buffer.alloc(65536)
          const len = fs.readSync(fd, buf, 0, buf.length, 0)
          if (len >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
            const chunk = buf.toString('ascii', 12, 16)
            if (chunk === 'VP8 ' && len >= 30) {
              dims = { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
            } else if (chunk === 'VP8L' && len >= 25) {
              const b0 = buf[21], b1 = buf[22], b2 = buf[23], b3 = buf[24]
              dims = { width: 1 + (((b1 & 0x3f) << 8) | b0), height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)) }
            } else if (chunk === 'VP8X' && len >= 30) {
              dims = { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) }
            }
          } else if (len >= 24 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') {
            dims = { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
          } else if (len >= 10 && buf.toString('ascii', 0, 3) === 'GIF') {
            dims = { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
          } else if (len >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
            let off = 2
            while (off + 9 < len) {
              if (buf[off] !== 0xff) { off++; continue }
              const marker = buf[off + 1]
              if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                dims = { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) }
                break
              }
              const segLen = buf.readUInt16BE(off + 2)
              if (segLen < 2) break
              off += 2 + segLen
            }
          }
        } finally {
          fs.closeSync(fd)
        }
      }
    }
  } catch {}
  if (dims && (!(dims.width > 0) || !(dims.height > 0))) dims = null
  localImgDimCache.set(cleanRel, dims)
  return dims
}

let inlineMdProcessorPromise = null
function getInlineMdProcessor () {
  if (!inlineMdProcessorPromise) {
    inlineMdProcessorPromise = createMarkdownProcessor({ syntaxHighlight: false, gfm: true })
  }
  return inlineMdProcessorPromise
}

function stableId (prefix, text) {
  return `${prefix}-${crypto.createHash('sha1').update(text).digest('hex').slice(0, 10)}`
}

// 遵循严格边界规则，防止 C++、i++、===、!!! 等代码/普通文本被误解析为扩展语法。
const INLINE_EXT_RE = new RegExp([
  '(?<![=])==(?!=)(?!\\s)([^=\\r\\n]*?[^\\s=])==(?!=)',
  '(?<![!])!!(?!!)(?!\\s)([^!\\r\\n]*?[^\\s!])!!(?!!)',
  '(?<![A-Za-z0-9_+])\\+\\+(?!\\+)(?!\\s)([^+\\r\\n]*?[^\\s+])\\+\\+(?![A-Za-z0-9_+])',
  '(?<!\\^)\\^([^\\s^\\r\\n]+)\\^(?!\\^)',
  '(?<!~)~([^\\s~\\r\\n]+)~(?!~)'
].join('|'), 'g')

function splitHastInlineExtensions (text, abbrMap, plugins = {}) {
  const allowMark = plugins.mark !== false
  const allowSpoiler = plugins.spoiler !== false
  const allowIns = plugins.ins !== false
  const allowSup = plugins.sup !== false
  const allowSub = plugins.sub !== false
  const anyInlineEnabled = allowMark || allowSpoiler || allowIns || allowSup || allowSub

  INLINE_EXT_RE.lastIndex = 0
  const hasInline = anyInlineEnabled && INLINE_EXT_RE.test(text)
  INLINE_EXT_RE.lastIndex = 0
  if (!hasInline && (!abbrMap || abbrMap.size === 0)) return null

  const out = []
  let last = 0
  const pushTextWithAbbr = segment => {
    if (!segment) return
    if (!abbrMap || abbrMap.size === 0) {
      out.push({ type: 'text', value: segment })
      return
    }
    const keys = [...abbrMap.keys()]
      .sort((a, b) => b.length - a.length)
      .map(k => {
        const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        return /^[A-Za-z0-9_]+$/.test(k) ? `\\b${esc}\\b` : esc
      })
    const abbrRe = new RegExp(`(${keys.join('|')})`, 'g')
    let pos = 0
    let am
    while ((am = abbrRe.exec(segment)) !== null) {
      if (am.index > pos) out.push({ type: 'text', value: segment.slice(pos, am.index) })
      const term = am[1]
      out.push({
        type: 'element',
        tagName: 'abbr',
        properties: { title: abbrMap.get(term) },
        children: [{ type: 'text', value: term }]
      })
      pos = am.index + term.length
    }
    if (pos < segment.length) out.push({ type: 'text', value: segment.slice(pos) })
  }

  let m
  if (hasInline) {
    while ((m = INLINE_EXT_RE.exec(text)) !== null) {
      if (m.index > last) pushTextWithAbbr(text.slice(last, m.index))
      if (m[1] !== undefined && allowMark) {
        out.push({ type: 'element', tagName: 'mark', properties: {}, children: [{ type: 'text', value: m[1] }] })
      } else if (m[2] !== undefined && allowSpoiler) {
        out.push({ type: 'element', tagName: 'span', properties: { className: ['spoiler'], tabIndex: 0 }, children: [{ type: 'text', value: m[2] }] })
      } else if (m[3] !== undefined && allowIns) {
        out.push({ type: 'element', tagName: 'ins', properties: {}, children: [{ type: 'text', value: m[3] }] })
      } else if (m[4] !== undefined && allowSup) {
        out.push({ type: 'element', tagName: 'sup', properties: {}, children: [{ type: 'text', value: m[4] }] })
      } else if (m[5] !== undefined && allowSub) {
        out.push({ type: 'element', tagName: 'sub', properties: {}, children: [{ type: 'text', value: m[5] }] })
      } else {
        pushTextWithAbbr(m[0])
      }
      last = m.index + m[0].length
    }
  }

  if (last === 0) {
    pushTextWithAbbr(text)
    if (out.length === 1 && out[0].type === 'text') return null
    return out
  }
  if (last < text.length) pushTextWithAbbr(text.slice(last))
  return out
}

/**
 * Remark 插件：处理 :::note 容器、```mermaid（SSR）、```echarts、```chartjs、定义列表与缩写收集。
 */
export function remarkDragonfly () {
  return async (tree, file) => {
    const { theme } = getBaseConfig()
    const mdPlugins = theme.markdown?.plugins || {}
    const mermaidJobs = []
    const chartDescJobs = []
    const abbrMap = new Map()

    // 0. 收集 *[ABBR]: Definition 缩写定义并传给 rehypeDragonfly（MD 与 MDX 均生效）
    if (mdPlugins.abbr !== false) {
      visit(tree, 'paragraph', (node, index, parent) => {
        if (!parent || typeof index !== 'number') return
        if (node.children?.length === 1 && node.children[0].type === 'text') {
          const lines = String(node.children[0].value || '').split(/\r?\n/)
          const remain = []
          let foundAbbr = false
          for (const line of lines) {
            const am = line.match(/^\*\[([^\]]+)\]:\s*(.+)$/)
            if (am) {
              abbrMap.set(am[1].trim(), am[2].trim())
              foundAbbr = true
            } else {
              remain.push(line)
            }
          }
          if (foundAbbr) {
            if (remain.join('\n').trim()) node.children[0].value = remain.join('\n')
            else parent.children.splice(index, 1)
            return index
          }
        }
      })
    }
    if (file?.data) file.data.dragonflyAbbr = abbrMap

    // 0.5 定义列表（Term\n: Definition），使用 hName/hChildren 以便 MD 与 MDX 同时生效
    if (mdPlugins.dl !== false) {
      visit(tree, 'paragraph', (node, index, parent) => {
        if (!parent || typeof index !== 'number') return
        if (node.children?.length === 1 && node.children[0].type === 'text') {
          const raw = String(node.children[0].value || '')
          if (!/\r?\n:\s+/.test(raw)) return
          const lines = raw.split(/\r?\n/)
          const pairs = []
          let curTerm = null
          for (const line of lines) {
            const dm = line.match(/^:\s+(.+)$/)
            if (dm && curTerm !== null) pairs.push({ dt: curTerm, dd: dm[1].trim() })
            else if (line.trim()) curTerm = line.trim()
          }
          if (pairs.length) {
            const hChildren = []
            for (const p of pairs) {
              hChildren.push({ type: 'element', tagName: 'dt', properties: {}, children: [{ type: 'text', value: p.dt }] })
              hChildren.push({ type: 'element', tagName: 'dd', properties: {}, children: [{ type: 'text', value: p.dd }] })
            }
            parent.children[index] = {
              type: 'dragonflyDl',
              data: { hName: 'dl', hProperties: {}, hChildren }
            }
          }
        }
      })
    }

    // 1. :::note{type="..." style="..." icon="..." noIcon="true"}
    visit(tree, 'containerDirective', node => {
      if (node.name !== 'note') return
      const attrs = node.attributes || {}
      const type = attrs.type || 'default'
      const style = attrs.style || theme.article_style?.note?.style || 'flat'
      const icon = attrs.icon || ''
      const noIcon = attrs.noIcon === 'true' || attrs.noIcon === true
      const classes = ['note', type]
      if (style && style !== 'disabled') classes.push(style)
      if (noIcon || theme.article_style?.note?.icons === false) classes.push('no-icon')
      const data = node.data || (node.data = {})
      data.hName = 'div'
      data.hProperties = { className: classes }
      if (icon && !noIcon) {
        const iconEl = buildHastIconNode(icon, ['note-icon'], { 'aria-hidden': 'true' })
        if (iconEl) {
          node.children.unshift({
            type: 'dragonflyNoteIcon',
            data: {
              hName: iconEl.tagName,
              hProperties: iconEl.properties,
              hChildren: iconEl.children
            }
          })
        }
      }
    })

    // 2. ```mermaid / ```echarts / ```chartjs 围栏代码块（用 hName/hProperties 以兼容 MDX）
    visit(tree, 'code', (node, index, parent) => {
      if (!parent || typeof index !== 'number') return
      const lang = String(node.lang || '').trim().toLowerCase()
      const val = String(node.value || '').trim()
      if (!val) return

      if (lang === 'echarts' && theme.charts?.echarts?.enable !== false) {
        try {
          const parsed = JSON.parse(val)
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('expected JSON object')
          const merged = { ...(theme.charts?.echarts?.option || {}), ...parsed }
          const id = stableId('echarts', `${index}:${val}`)
          const height = theme.charts?.echarts?.height || 400
          const jsonText = JSON.stringify(merged)
          parent.children[index] = {
            type: 'dragonflyEcharts',
            data: {
              hName: 'div',
              hProperties: { className: ['echarts-wrap'] },
              hChildren: [
                { type: 'element', tagName: 'div', properties: { id, className: ['echarts-container'], style: `height:${height}px;` }, children: [] },
                { type: 'element', tagName: 'textarea', properties: { id: `${id}-option`, hidden: true }, children: [{ type: 'text', value: jsonText }] }
              ]
            }
          }
          return
        } catch (err) {
          console.warn(`[dragonfly][echarts] Invalid JSON option: ${err?.message || err}`)
          return
        }
      }

      if (lang === 'chartjs' && theme.charts?.chartjs?.enable !== false) {
        const meta = String(node.meta || '').trim()
        const [widthRaw = '', abreastRaw = '', chartId = ''] = meta.split(',').map(s => s.trim())
        const chartMatch = val.match(/<!--\s*chart\s*-->\r?\n([\s\S]*?)<!--\s*endchart\s*-->/)
        const descMatch = val.match(/<!--\s*desc\s*-->\r?\n([\s\S]*?)<!--\s*enddesc\s*-->/)
        const chartConfig = chartMatch ? chartMatch[1] : val
        const descText = descMatch ? descMatch[1].trim() : ''
        const cls = ['chartjs-container']
        if (abreastRaw && abreastRaw !== 'false') cls.push('chartjs-abreast')
        const props = { className: cls, 'data-chartjs-id': chartId }
        if (widthRaw) props['data-width'] = `${widthRaw}%`
        const hChildren = [
          { type: 'element', tagName: 'pre', properties: { className: ['chartjs-src'], hidden: true }, children: [{ type: 'text', value: chartConfig }] }
        ]
        const chartNode = {
          type: 'dragonflyChartjs',
          data: { hName: 'div', hProperties: props, hChildren }
        }
        if (descText) {
          chartDescJobs.push({ descText, hChildren })
        }
        parent.children[index] = chartNode
        return
      }

      if (lang === 'mermaid' && theme.charts?.mermaid?.enable !== false) {
        let blockConfig = {}
        const metaStr = String(node.meta || '').trim()
        if (metaStr.startsWith('{') && metaStr.endsWith('}')) {
          try {
            const parsed = JSON.parse(metaStr)
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) blockConfig = parsed
          } catch {}
        }
        mermaidJobs.push({ parent, index, val, blockConfig, occurrence: mermaidJobs.length })
      }
    })

    // 并发渲染 Chart.js <!-- desc --> 内部 Markdown（含行内 HTML），经 base64 占位在中间件还原以兼容 MDX
    if (chartDescJobs.length) {
      const mdProc = await getInlineMdProcessor()
      await Promise.all(chartDescJobs.map(async job => {
        const { code } = await mdProc.render(job.descText)
        const wrapped = `<div class="chartjs-desc">${String(code || '').trim()}</div>`
        job.hChildren.push({
          type: 'element',
          tagName: 'div',
          properties: { 'data-df-raw-html': Buffer.from(wrapped, 'utf8').toString('base64') },
          children: []
        })
      }))
    }

    // 并发执行 Mermaid 13 SSR 预渲染（双主题内联 SVG）；若显式配置 render: 'client' 则交由客户端渲染
    if (mermaidJobs.length) {
      const mermaidConfig = theme.charts?.mermaid || {}
      const useClientOnly = mermaidConfig.render === 'client'
      const darkmodeEnabled = theme.darkmode?.enable !== false
      await Promise.all(mermaidJobs.map(async job => {
        if (useClientOnly) {
          job.parent.children[job.index] = {
            type: 'dragonflyMermaid',
            data: {
              hName: 'div',
              hProperties: { className: ['mermaid-wrap'] },
              hChildren: [{ type: 'element', tagName: 'pre', properties: { className: ['mermaid-src'] }, children: [{ type: 'text', value: job.val }] }]
            }
          }
          return
        }
        try {
          const html = await renderMermaidBlock({
            source: job.val,
            blockConfig: job.blockConfig,
            mermaidConfig,
            darkmodeEnabled,
            occurrence: job.occurrence
          })
          if (!html) throw new Error('Empty Mermaid SSR output')
          // 用 base64 占位节点在 middleware / EncryptedGate 中还原已渲染的双主题 SVG，兼容 MDX
          job.parent.children[job.index] = {
            type: 'dragonflyMermaid',
            data: {
              hName: 'div',
              hProperties: { 'data-df-mermaid-ssr': Buffer.from(html, 'utf8').toString('base64') },
              hChildren: []
            }
          }
        } catch (err) {
          console.warn(`[dragonfly][mermaid] SSR fallback to client runtime: ${err?.message || err}`)
          job.parent.children[job.index] = {
            type: 'dragonflyMermaid',
            data: {
              hName: 'div',
              hProperties: { className: ['mermaid-wrap'] },
              hChildren: [{ type: 'element', tagName: 'pre', properties: { className: ['mermaid-src'] }, children: [{ type: 'text', value: job.val }] }]
            }
          }
        }
      }))
    }
  }
}

/**
 * 原生 Shiki Transformer：构建期一次性输出与 Dragonfly 样式对齐的
 * figure.highlight.shiki > (.highlight-tools + table > tr > (td.gutter + td.code)) 结构，
 * 避免客户端异步注入 .highlight-tools 导致切页或首屏 34px 布局下跳，同时让工具栏图标参与 SVG Sprite 去重。
 */
export function createDragonflyShikiTransformer () {
  const { theme } = getBaseConfig()
  const cbCfg = theme.code_blocks || {}
  const shikiCfg = cbCfg.shiki || {}
  const showLineNum = shikiCfg.line_number !== false
  const lineThreshold = Number(shikiCfg.line_threshold) || 0
  const enableCopy = cbCfg.copy !== false
  const enableLang = cbCfg.language !== false
  const enableFullpage = cbCfg.fullpage !== false
  const enableMacStyle = cbCfg.mac_style !== false
  const codeShrink = cbCfg.shrink === 'none' ? undefined : Boolean(cbCfg.shrink)
  const isShowTool = enableCopy || enableLang || codeShrink !== undefined || enableFullpage || enableMacStyle

  return {
    name: 'dragonfly-shiki-table',
    root (hast) {
      const pre = hast.children?.find(c => c && c.type === 'element' && c.tagName === 'pre')
      if (!pre) return

      const rawLang = String(this.options?.lang || pre.properties?.dataLanguage || 'plain').trim() || 'plain'
      const langClass = rawLang.toLowerCase().replace(/[^a-z0-9_-]+/g, '')
      const codeEl = pre.children?.find(c => c && c.type === 'element' && c.tagName === 'code')

      // 提取全部 .line 节点（Shiki HAST 可能用 properties.class 字符串或 properties.className 数组）
      const hasLineClass = props => {
        if (!props) return false
        if (Array.isArray(props.className)) return props.className.includes('line')
        if (typeof props.className === 'string') return props.className.split(/\s+/).includes('line')
        if (Array.isArray(props.class)) return props.class.includes('line')
        if (typeof props.class === 'string') return props.class.split(/\s+/).includes('line')
        return false
      }
      const lineNodes = (codeEl?.children || []).filter(
        c => c && c.type === 'element' && hasLineClass(c.properties)
      )
      const lineCount = lineNodes.length
      const useGutter = showLineNum && lineCount > lineThreshold

      // 从 <pre style="..."> 提取 --shiki-* 颜色与背景变量，提升至 <figure>
      const rawStyle = String(pre.properties?.style || '')
      const shikiVars = rawStyle
        .split(';')
        .map(s => s.trim())
        .filter(s => s.startsWith('--shiki-'))
        .join(';')

      const codePreChildren = []
      const gutterPreChildren = []
      for (let i = 0; i < lineCount; i++) {
        codePreChildren.push(lineNodes[i])
        codePreChildren.push({ type: 'element', tagName: 'br', properties: {}, children: [] })
        if (useGutter) {
          gutterPreChildren.push({
            type: 'element',
            tagName: 'span',
            properties: { className: ['line'] },
            children: [{ type: 'text', value: String(i + 1) }]
          })
          gutterPreChildren.push({ type: 'element', tagName: 'br', properties: {}, children: [] })
        }
      }

      const rowChildren = []
      if (useGutter) {
        rowChildren.push({
          type: 'element',
          tagName: 'td',
          properties: { className: ['gutter'] },
          children: [{ type: 'element', tagName: 'pre', properties: {}, children: gutterPreChildren }]
        })
      }
      rowChildren.push({
        type: 'element',
        tagName: 'td',
        properties: { className: ['code'] },
        children: [{ type: 'element', tagName: 'pre', properties: {}, children: codePreChildren }]
      })

      const figureChildren = []
      if (isShowTool) {
        const toolChildren = [
          {
            type: 'element',
            tagName: 'div',
            properties: { className: ['mac-style'], 'aria-hidden': 'true' },
            children: [
              { type: 'element', tagName: 'div', properties: { className: ['mac-close'] }, children: [] },
              { type: 'element', tagName: 'div', properties: { className: ['mac-minimize'] }, children: [] },
              { type: 'element', tagName: 'div', properties: { className: ['mac-maximize'] }, children: [] }
            ]
          }
        ]
        if (codeShrink !== undefined) {
          const expandIcon = buildHastIconNode('tabler:chevron-down', ['expand'], {
            role: 'button',
            tabIndex: 0,
            'aria-label': 'Toggle code block',
            'aria-expanded': codeShrink === true ? 'false' : 'true'
          })
          if (expandIcon) toolChildren.push(expandIcon)
        }
        if (enableLang) {
          const displayLang = (!rawLang || rawLang === 'plain' || rawLang === 'text' || rawLang === 'shiki') ? 'Code' : rawLang
          toolChildren.push({
            type: 'element',
            tagName: 'div',
            properties: { className: ['code-lang'] },
            children: [{ type: 'text', value: displayLang }]
          })
        }
        if (enableCopy) {
          const copyIcon = buildHastIconNode('tabler:copy', ['copy-button'], {
            role: 'button',
            tabIndex: 0,
            'aria-label': 'Copy code'
          })
          if (copyIcon) toolChildren.push(copyIcon)
        }
        if (enableFullpage) {
          const fullpageIcon = buildHastIconNode('tabler:arrows-maximize', ['fullpage-button'], {
            role: 'button',
            tabIndex: 0,
            'aria-label': 'Toggle fullscreen code block',
            'aria-pressed': 'false'
          })
          if (fullpageIcon) toolChildren.push(fullpageIcon)
        }
        const toolClasses = codeShrink === true ? ['highlight-tools', 'closed'] : ['highlight-tools']
        figureChildren.push({
          type: 'element',
          tagName: 'div',
          properties: { className: toolClasses },
          children: toolChildren
        })
      }

      figureChildren.push({
        type: 'element',
        tagName: 'table',
        properties: {},
        children: [{
          type: 'element',
          tagName: 'tbody',
          properties: {},
          children: [{
            type: 'element',
            tagName: 'tr',
            properties: {},
            children: rowChildren
          }]
        }]
      })

      const figureClasses = langClass && langClass !== 'shiki'
        ? ['highlight', 'shiki', langClass]
        : ['highlight', 'shiki']

      const figureProps = {
        className: figureClasses,
        'data-lang': rawLang
      }
      if (shikiVars) figureProps.style = shikiVars

      hast.children = [{
        type: 'element',
        tagName: 'figure',
        properties: figureProps,
        children: figureChildren
      }]
    }
  }
}

const SKIP_SUBTREE_TAGS = new Set(['code', 'pre', 'script', 'style', 'textarea', 'abbr', 'math', 'annotation', 'svg', 'kbd', 'samp'])
const SKIP_SUBTREE_CLASSES = ['highlight', 'shiki', 'katex', 'mermaid-wrap', 'echarts-wrap', 'echarts-container', 'chartjs-src']

/**
 * Rehype 插件：扩展行内语法（MD & MDX 双兼容）、站外链接安全 rel/target、原生图片懒加载。
 */
export function rehypeDragonfly () {
  return (tree, file) => {
    const { site, theme } = getBaseConfig()
    const siteHost = (() => {
      try { return new URL(site.url).hostname } catch { return '' }
    })()
    const abbrMap = file?.data?.dragonflyAbbr || null
    const mdPlugins = theme.markdown?.plugins || {}
    const clickToScroll = Boolean(theme.post?.anchor?.click_to_scroll)

    visit(tree, (node, index, parent) => {
      // 0. 遇到代码块、数学公式、图表、SVG 等子树直接 SKIP，跳过内部文本改写
      if (node.type === 'element') {
        const tag = node.tagName ? String(node.tagName).toLowerCase() : ''
        if (SKIP_SUBTREE_TAGS.has(tag)) return SKIP
        const rawCls = node.properties?.className ?? node.properties?.class
        const clsStr = Array.isArray(rawCls) ? rawCls.join(' ') : String(rawCls || '')
        if (clsStr && SKIP_SUBTREE_CLASSES.some(c => clsStr.includes(c))) return SKIP
      }

      // 1. HAST 文本节点扩展语法（==mark== / !!spoiler!! / ++ins++ / ^sup^ / ~sub~ / abbr）
      if (node.type === 'text' && parent && typeof index === 'number') {
        const replaced = splitHastInlineExtensions(String(node.value || ''), abbrMap, mdPlugins)
        if (replaced) {
          parent.children.splice(index, 1, ...replaced)
          return index + replaced.length
        }
        return
      }

      if (node.type !== 'element') return

      // 1.5 标题点击跳转锚点（theme.post.anchor.click_to_scroll）
      if (clickToScroll && /^h[1-6]$/.test(node.tagName) && node.properties?.id) {
        const hasAnchor = Array.isArray(node.children) && node.children.some(
          c => c.type === 'element' && c.tagName === 'a' && String(c.properties?.className || '').includes('headerlink')
        )
        if (!hasAnchor) {
          node.children = node.children || []
          node.children.unshift({
            type: 'element',
            tagName: 'a',
            properties: {
              className: ['headerlink'],
              href: `#${node.properties.id}`,
              'aria-hidden': 'true',
              tabIndex: -1
            },
            children: []
          })
        }
      }

      // 2. 站外链接添加 target="_blank" 与安全 rel（遵循 theme.seo.nofollow 配置）
      if (node.tagName === 'a' && node.properties?.href) {
        const href = String(node.properties.href)
        if (/^https?:\/\//i.test(href)) {
          try {
            const u = new URL(href)
            if (!siteHost || u.hostname !== siteHost) {
              const nofollowCfg = theme.seo?.nofollow || {}
              const nofollowEnable = nofollowCfg.enable !== false
              const excludes = Array.isArray(nofollowCfg.exclude) ? nofollowCfg.exclude : []
              const excluded = excludes.some(host => host && (u.hostname === host || u.hostname.endsWith(`.${host}`)))
              node.properties.target = '_blank'
              node.properties.rel = (nofollowEnable && !excluded)
                ? 'noopener external nofollow noreferrer'
                : 'noopener noreferrer'
            }
          } catch {}
        }
      }

      // 3. 图片原生懒加载 + 构建期本地图片宽高自动补全（防 CLS 布局偏移）
      if (node.tagName === 'img') {
        const cls = Array.isArray(node.properties?.className)
          ? node.properties.className.join(' ')
          : String(node.properties?.className || '')
        if (!cls.includes('no-lazyload')) {
          if (!node.properties.loading) node.properties.loading = 'lazy'
          if (!node.properties.decoding) node.properties.decoding = 'async'
        }
        if (!node.properties.width && !node.properties.height && typeof node.properties.src === 'string') {
          const dims = probeLocalImageSize(node.properties.src)
          if (dims) {
            node.properties.width = dims.width
            node.properties.height = dims.height
          }
        }
      }

      // 3.5 构建期预包裹普通 Markdown 表格 .table-wrap，减少客户端二次包裹 DOM 重排
      if (node.tagName === 'table' && parent && typeof index === 'number') {
        const parentCls = Array.isArray(parent.properties?.className)
          ? parent.properties.className.join(' ')
          : String(parent.properties?.className || parent.properties?.class || '')
        if (!parentCls.includes('table-wrap') && !parentCls.includes('highlight')) {
          parent.children[index] = {
            type: 'element',
            tagName: 'div',
            properties: { className: ['table-wrap'] },
            children: [node]
          }
        }
      }

      // 4. GFM 任务列表复选框无障碍名称
      if (node.tagName === 'input' && node.properties?.type === 'checkbox' && !node.properties['aria-label']) {
        node.properties['aria-label'] = node.properties.checked ? 'Completed task' : 'Incomplete task'
      }
    })
  }
}
