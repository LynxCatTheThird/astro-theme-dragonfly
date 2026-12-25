// SPDX-License-Identifier: Apache-2.0
// 从 Astro headings 数组构建与 Dragonfly 样式/脚本 100% 一致的目录 HTML。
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
  const items = list.map(h => {
    const level = Math.max(1, h.depth - minDepth + 1)
    counters[level - 1]++
    for (let i = level; i < counters.length; i++) counters[i] = 0
    const numStr = counters.slice(0, level).filter(n => n > 0).join('.') + '. '
    const numHtml = listNumber ? `<span class="toc-number">${numStr}</span>` : ''
    return `<li class="toc-item toc-level-${h.depth}"><a class="toc-link" href="#${escapeHtml(h.slug)}">${numHtml}<span class="toc-text">${escapeHtml(h.text)}</span></a></li>`
  })
  return `<ol class="toc">${items.join('')}</ol>`
}
