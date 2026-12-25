// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const MOTION_PRESETS = {
  full: {
    enter: true,
    page_transition: 'auto',
    theme_transition: 'fade',
    home_parallax: true,
    micro: true
  },
  reduced: {
    enter: false,
    page_transition: 'auto',
    theme_transition: 'fade',
    home_parallax: false,
    micro: false
  },
  none: {
    enter: false,
    page_transition: 'none',
    theme_transition: 'none',
    home_parallax: false,
    micro: false
  }
}

function resolveMotionConfig (themeConfig = {}) {
  const raw = themeConfig?.appearance?.motion || {}
  const presetKey = Object.prototype.hasOwnProperty.call(MOTION_PRESETS, raw.preset) ? raw.preset : 'full'
  const base = MOTION_PRESETS[presetKey]

  const resolveBool = (val, fallback) => (val === undefined || val === null ? fallback : Boolean(val))
  const resolveEnum = (val, allowed, fallback) => (
    typeof val === 'string' && allowed.includes(val) ? val : fallback
  )

  return {
    preset: presetKey,
    enter: resolveBool(raw.enter, base.enter),
    page_transition: resolveEnum(raw.page_transition, ['auto', 'none'], base.page_transition),
    theme_transition: resolveEnum(raw.theme_transition, ['fade', 'ripple', 'none'], base.theme_transition),
    home_parallax: resolveBool(raw.home_parallax, base.home_parallax),
    micro: resolveBool(raw.micro, base.micro)
  }
}

module.exports = {
  MOTION_PRESETS,
  resolveMotionConfig
}
