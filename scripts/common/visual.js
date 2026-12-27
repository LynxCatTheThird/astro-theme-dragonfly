// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
// 统一视觉材质配置解析：保持配色与设计语言一致，仅通过独立材质项调节表面、玻璃、阴影与微光。
'use strict'

const VISUAL_DEFAULTS = {
  surface: 'solid',
  nav_glass: 'frosted',
  dialog_glass: 'frosted',
  shadow: 'soft',
  glow: 'none'
}

const VALID_SURFACES = ['solid', 'translucent', 'frosted', 'liquid']
const VALID_GLASS = ['solid', 'translucent', 'frosted', 'liquid']
const VALID_SHADOWS = ['flat', 'soft', 'elevated']
const VALID_GLOWS = ['none', 'subtle', 'accent']

function resolveVisualConfig (themeConfig = {}) {
  const raw = themeConfig?.appearance?.visual || {}
  const resolveEnum = (val, allowed, fallback) => (
    typeof val === 'string' && allowed.includes(val) ? val : fallback
  )

  return {
    surface: resolveEnum(raw.surface, VALID_SURFACES, VISUAL_DEFAULTS.surface),
    nav_glass: resolveEnum(raw.nav_glass, VALID_GLASS, VISUAL_DEFAULTS.nav_glass),
    dialog_glass: resolveEnum(raw.dialog_glass, VALID_GLASS, VISUAL_DEFAULTS.dialog_glass),
    shadow: resolveEnum(raw.shadow, VALID_SHADOWS, VISUAL_DEFAULTS.shadow),
    glow: resolveEnum(raw.glow, VALID_GLOWS, VISUAL_DEFAULTS.glow)
  }
}

module.exports = {
  VISUAL_DEFAULTS,
  resolveVisualConfig
}
