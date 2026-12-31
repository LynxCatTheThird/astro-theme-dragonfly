// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const AI_LEVEL_PATTERN = /^A([0-4])$/i

const isAiLevelTag = name => typeof name === 'string' && AI_LEVEL_PATTERN.test(name.trim())

const shouldHideAiTags = themeConfig => Boolean(themeConfig?.notice?.ai?.enable && themeConfig?.notice?.ai?.hide_tags)

module.exports = {
  isAiLevelTag,
  shouldHideAiTags
}
