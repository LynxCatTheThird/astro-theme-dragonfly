<!-- SPDX-License-Identifier: Apache-2.0；Dragonfly 项目修改，来源与署名见 NOTICE。 -->
<p align="center"><img src="source/img/dragonfly.svg" width="128" height="128" alt="Dragonfly 蜻蜓标志"></p>

# Dragonfly

基于 Astro 7 与 Vite 的静态博客主题，提供响应式卡片布局、深浅色与液态/磨砂玻璃材质系统、原生 ClientRouter 无刷新切页、搜索、数学公式与图表，并通过路由级 CSS 分包、SVG 图标精灵图与按需懒加载控制浏览器资源开销。

[![版本](https://img.shields.io/github/package-json/v/LynxCatTheThird/hexo-theme-dragonfly/astro)](package.json)
[![测试](https://img.shields.io/github/actions/workflow/status/LynxCatTheThird/hexo-theme-dragonfly/test.yml?branch=astro)](https://github.com/LynxCatTheThird/hexo-theme-dragonfly/actions/workflows/test.yml)
[![许可证](https://img.shields.io/github/license/LynxCatTheThird/hexo-theme-dragonfly)](LICENSE)
[![星标](https://img.shields.io/github/stars/LynxCatTheThird/hexo-theme-dragonfly?style=social)](https://github.com/LynxCatTheThird/hexo-theme-dragonfly)

[配置指南](https://www.lynx3.me/docs/dragonfly/configuration/) · [文章写作](https://www.lynx3.me/docs/dragonfly/writing/) · [常见问题](https://www.lynx3.me/docs/dragonfly/faq/) · [开发与分发](https://www.lynx3.me/docs/dragonfly/development/) · [迁移说明](https://www.lynx3.me/docs/dragonfly/migration/) · [鸣谢](https://www.lynx3.me/docs/dragonfly/acknowledgments/) · [报告问题](https://github.com/LynxCatTheThird/hexo-theme-dragonfly/issues)

> [!Caution]
> Dragonfly 的开发高度依赖 AI 编程工具。虽然开发者已经对全部由 AI 生成的代码尽力做过人工审核，但是由于知识和精力所限，并不能保证所做的修改没有任何问题。简而言之，您可以将本项目理解为许愿编程（Wish Coding）的产物。
>
> 因此，在您迁移之前，请完整备份旧的站点配置，用自己全部的文章在本地和预览环境测试，并详细检查全部功能，切勿直接推送至生产环境！

## 环境与接入

需要 Node.js 22.14+ 与 Astro 7（测试覆盖 Node.js 22、24）。

在 Astro 站点根目录：

1. 将本仓库放入 `themes/dragonfly/`（Git Submodule 或直接克隆）并安装站点依赖（`astro`、`@astrojs/mdx`、`@astrojs/rss`、`@astrojs/sitemap`、`katex`、`mermaid`、`minisearch`、`rehype-katex`、`remark-directive`、`remark-gfm`、`remark-math`、`js-yaml` 等）。
2. 在站点根目录维护统一的 `dragonfly.config.yml`（含 `site` 与 `theme` 两大区块），在 `astro.config.mjs` 中注册 `dragonflyIntegration()`。
3. 运行 `pnpm dev` 本地开发，或 `pnpm build` 生成静态产物到 `dist/`。

详细接入步骤与目录约定见在线文档：[开发与分发](https://www.lynx3.me/docs/dragonfly/development/) 及 [配置指南](https://www.lynx3.me/docs/dragonfly/configuration/)。

## 常用功能

- **布局与视觉**：响应式无描边卡片布局、侧栏、嵌套折叠目录、阅读模式、深色模式（View Transitions 波纹/淡入切换）、独立平铺的 `appearance.motion` 动效与 `appearance.visual` 材质（纯色 / 半透明 / 磨砂玻璃 / 液态玻璃）配置。
- **导航与性能**：基于 Astro 7 原生 `<ClientRouter />` 与 Prefetch 的 SPA 切页（支持多模式过渡动画与后退反向）、路由级 CSS 分包、内联 SVG 图标精灵图去重。
- **写作与渲染**：MD 与 MDX 双兼容；内置 `:::note` 容器、扩展行内语法（`==mark==`、`!!spoiler!!`、`++ins++`、`^sup^`、`~sub~`、缩写与定义列表）、`HideInline` / `HideBlock` / `HideToggle`、Shiki 构建期双主题代码高亮、KaTeX + `mhchem` 化学方程式、Mermaid 13 构建期双主题 SVG 预渲染、ECharts 与 Chart.js，以及 12 套模块化 Bento 关于页组件。
- **多语言与多模式内容**：内置多语言路由、语言隔离检索/RSS/Atom/Sitemap、`hreflang` 与语言切换器；支持 `post`（博文）、`novel`（连载）与 `docs`（文档）分路径索引模式。
- **站点能力**：MiniSearch / Pagefind 本地搜索、PhotoSwipe v5 灯箱、Web Crypto AES-256-GCM 静态文章加密、原生 Popover API 打赏、Artalk / Twikoo / Waline 评论、Vercount 访客计数、首页打字机副标题、复制附带版权与 TeX 源码、共同作者与 AI 透明标识（含 `AIGC` 元数据）。

## 贡献与许可证

欢迎通过 [Issue](https://github.com/LynxCatTheThird/hexo-theme-dragonfly/issues) 或 Pull Request 提交问题、改进与测试结果。Dragonfly 受益于 Astro、Butterfly、Melody、NexT 等开源项目，完整名单见 [鸣谢](https://www.lynx3.me/docs/dragonfly/acknowledgments/)。

主题采用 [Apache License 2.0](LICENSE)，原始来源、保留署名和第三方许可见 [NOTICE](NOTICE) 与 [LICENSES](LICENSES)。
