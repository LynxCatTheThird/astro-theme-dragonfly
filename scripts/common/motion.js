// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
// 统一动效配置解析：各项直配，无预设继承；系统开启 prefers-reduced-motion 时由 CSS/JS 自动降级。
'use strict'

const MOTION_CURVES = {
  smooth: {
    easeOut: 'cubic-bezier(0.22, 1, 0.36, 1)',
    easeIn: 'cubic-bezier(0.4, 0, 1, 1)',
    easeSpring: 'cubic-bezier(0.34, 1.32, 0.64, 1)',
    easeSpringLinear: 'linear(0, 0.008, 0.031 2.2%, 0.125, 0.255 6.8%, 0.68 13.5%, 0.91 18.2%, 1.005 24%, 1.032 29%, 1.036 33%, 1.022 41%, 1.004 52%, 0.998 66%, 1)',
    durFast: '160ms',
    durBase: '260ms',
    durSlow: '440ms'
  },
  spring: {
    easeOut: 'cubic-bezier(0.18, 1.04, 0.32, 1)',
    easeIn: 'cubic-bezier(0.42, 0, 1, 1)',
    easeSpring: 'cubic-bezier(0.34, 1.48, 0.64, 1)',
    easeSpringLinear: 'linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1)',
    durFast: '170ms',
    durBase: '300ms',
    durSlow: '500ms'
  },
  crisp: {
    easeOut: 'cubic-bezier(0.16, 1, 0.3, 1)',
    easeIn: 'cubic-bezier(0.4, 0, 1, 1)',
    easeSpring: 'cubic-bezier(0.2, 0, 0, 1)',
    easeSpringLinear: null,
    durFast: '120ms',
    durBase: '200ms',
    durSlow: '320ms'
  },
  linear: {
    easeOut: 'ease-out',
    easeIn: 'ease-in',
    easeSpring: 'ease-out',
    easeSpringLinear: null,
    durFast: '120ms',
    durBase: '180ms',
    durSlow: '240ms'
  }
}

const MOTION_DEFAULTS = {
  curve: 'smooth',
  enter: 'fade-up',
  page_transition: 'slide-up',
  theme_transition: 'ripple',
  home_parallax: true,
  micro: true
}

const VALID_CURVES = Object.keys(MOTION_CURVES)
const VALID_ENTERS = ['none', 'fade', 'fade-up', 'stagger-up', 'scale-up']
const VALID_PAGE_TRANSITIONS = ['none', 'fade', 'slide-up', 'scale-fade', 'blur-fade']
const VALID_THEME_TRANSITIONS = ['none', 'fade', 'ripple']

function resolveMotionConfig (themeConfig = {}) {
  const raw = themeConfig?.appearance?.motion || {}

  const resolveBool = (val, fallback) => (val === undefined || val === null ? fallback : Boolean(val))
  const resolveEnum = (val, allowed, fallback) => (
    typeof val === 'string' && allowed.includes(val) ? val : fallback
  )

  let enterVal = MOTION_DEFAULTS.enter
  if (raw.enter === true) enterVal = 'fade-up'
  else if (raw.enter === false) enterVal = 'none'
  else if (typeof raw.enter === 'string' && VALID_ENTERS.includes(raw.enter)) enterVal = raw.enter

  const curve = resolveEnum(raw.curve, VALID_CURVES, MOTION_DEFAULTS.curve)

  return {
    curve,
    curveTokens: MOTION_CURVES[curve],
    enter: enterVal,
    page_transition: resolveEnum(raw.page_transition, VALID_PAGE_TRANSITIONS, MOTION_DEFAULTS.page_transition),
    theme_transition: resolveEnum(raw.theme_transition, VALID_THEME_TRANSITIONS, MOTION_DEFAULTS.theme_transition),
    home_parallax: resolveBool(raw.home_parallax, MOTION_DEFAULTS.home_parallax),
    micro: resolveBool(raw.micro, MOTION_DEFAULTS.micro)
  }
}

module.exports = {
  MOTION_CURVES,
  MOTION_DEFAULTS,
  resolveMotionConfig
}
