// SPDX-License-Identifier: Apache-2.0
// 从 Astro headings 数组构建带嵌套 .toc-child 层级的目录 HTML，对齐 Dragonfly 侧栏目录样式与折叠脚本。
function escapeHtml (str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function buildTocHtml (headings = [], { listNumber = true } = {}) {
  const list = (headings || []).filter(h => h && h.depth >= 1 && h.depth <= 6 && h.slug)
  if (!list.length) return ''

  const minDepth = Math.min(...list.map(h => h.depth))
  const counters = [0, 0, 0, 0, 0, 0]
  const root = { depth: minDepth - 1, children: [] }
  const stack = [root]

  for (const h of list) {
    const level = Math.max(1, h.depth - minDepth + 1)
    counters[level - 1]++
    for (let i = level; i < counters.length; i++) counters[i] = 0
    const numStr = counters.slice(0, level).filter(n => n > 0).join('.') + '. '
    const node = {
      depth: h.depth,
      slug: h.slug,
      text: h.text,
      numStr,
      children: []
    }
    while (stack.length > 1 && stack[stack.length - 1].depth >= h.depth) {
      stack.pop()
    }
    stack[stack.length - 1].children.push(node)
    stack.push(node)
  }

  const renderNodes = (nodes, isChild = false) => {
    if (!nodes.length) return ''
    const items = nodes.map(node => {
      const numHtml = listNumber ? `<span class="toc-number">${node.numStr}</span>` : ''
      const childrenHtml = node.children.length ? renderNodes(node.children, true) : ''
      return `<li class="toc-item toc-level-${node.depth}"><a class="toc-link" href="#${escapeHtml(node.slug)}">${numHtml}<span class="toc-text">${escapeHtml(node.text)}</span></a>${childrenHtml}</li>`
    }).join('')
    return `<ol class="${isChild ? 'toc-child' : 'toc'}">${items}</ol>`
  }

  return renderNodes(root.children, false)
}
