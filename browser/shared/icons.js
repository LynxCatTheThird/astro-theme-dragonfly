// SPDX-License-Identifier: Apache-2.0
// Dragonfly 浏览器端动态图标渲染（Iconify SVG 元组：[viewBox, innerBody]）。
const svgMarkup = icon => icon
  ? `<svg class="df-ic" aria-hidden="true" viewBox="${icon[0]}">${icon[1]}</svg>`
  : ''

export const renderIcon = (icon, className = '', attrs = '') => {
  const attrPart = attrs ? ` ${attrs}` : ''
  const cls = className ? `df-svg-icon ${className}` : 'df-svg-icon'
  return `<i class="${cls}"${attrPart}>${svgMarkup(icon)}</i>`
}

export const updateIcon = (el, icon, className = '') => {
  if (!el) return
  el.className = className ? `df-svg-icon ${className}` : 'df-svg-icon'
  el.innerHTML = svgMarkup(icon)
}
