// SPDX-License-Identifier: Apache-2.0
// 注册 Vite 原生按需懒加载模块映射（必须在 main.js 执行之前作为独立 ESM 模块导入，避免 import 提升覆盖顺序）。
window.__dfModuleLoaders = {
  minisearch: () => import('../../browser/search/minisearch.js'),
  pagefind: () => import('../../browser/search/pagefind.js'),
  encrypt_runtime: () => import('../../browser/encrypt.js'),
  echarts_runtime: () => import('../../browser/echarts.js'),
  mermaid_runtime: () => import('../../browser/mermaid.js'),
  chartjs_runtime: () => import('../../browser/chartjs.js')
}
