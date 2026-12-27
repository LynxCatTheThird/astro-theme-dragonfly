// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro 客户端入口：严格按序先注册按需懒加载表，再挂载核心运行时与 ClientRouter 导航。
import 'virtual:dragonfly-loaders.js'
import '../../browser/utils.js'
import '../../browser/main.js'
import '../../browser/navigation.js'
