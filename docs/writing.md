<!-- SPDX-License-Identifier: Apache-2.0；Dragonfly 项目文件，来源与署名见 NOTICE。 -->

# 文章写作

正文使用 Markdown，主题标签由 Hexo 在构建时展开。以下示例按内置 Markdown 渲染器编写，启用方式见[配置指南](configuration.md#markdown代码高亮与公式)。

## 文章头部

```yaml
---
title: 一篇示例文章
date: 2026-01-01
tags:
  - 技术
  - 随笔
ai: A1
cover: /img/example.jpg
math: katex
toc: true
comments: true
---
```

| 字段                       | 作用                                                              |
| -------------------------- | ----------------------------------------------------------------- |
| `tags`                     | 文章标签；主题按 Front matter 书写顺序渲染                        |
| `ai`                       | AI 参与等级（`A0`–`A4`、对象 `{ level, note, producer }` 或 `false`）；未填时兼容回退 `A0`–`A4` 标签 |
| `co_authors`               | 共同作者列表（兼容 `coauthors`），每项支持 `name`、`type`（`human` / `ai`）、`email` 与 `url`（或简写字符串） |
| `cover`                    | 文章列表封面，也可作为文章顶部图片的回退值                        |
| `top_img`                  | 当前页顶部图片；`false` 关闭顶部封面                          |
| `description`              | 摘要来源之一，是否使用由 `home.excerpt.method` 决定           |
| `math`                     | `katex`、`mathjax` 或 `false`，覆盖默认公式引擎               |
| `toc`                      | 当前文章或独立页面的目录开关                                  |
| `toc_number`、`toc_expand` | 覆盖目录编号与默认展开行为                                    |
| `toc_style_simple`         | 当前文章的简化目录布局                                        |
| `aside`                    | `false` 隐藏当前文章或独立页面的侧栏                          |
| `comments`                 | `false` 隐藏当前页评论区                                      |
| `outdate`                  | `false` 关闭当前文章的时效过期提示（兼容旧字段 `noticeOutdate`）|
| `indexing`                 | `false` 将当前文章或页面排除出内置搜索索引                    |
| `series`                   | 当前文章所属系列名称，用于系列标签与侧栏卡片                  |
| `lang`                     | 启用 `i18n` 时显式指定当前文章或页面语言（优先于目录与文件名后缀） |
| `translation_key`          | 启用 `i18n` 时显式关联不同语言版本的同一篇文章或页面          |
| `password`                 | 启用整篇文章内置加密；可同时覆写 `abstract`、`message`、`wrong_pass_message`、`cache_ttl`、`lock_button` |

目录根据正文标题生成。归档、标签和分类详情页的侧栏由主题 `aside.display` 控制。

## 多语言文章

开启 `i18n.enable: true` 后（配置见[配置指南](configuration.md#多语言站点i18n)），文章与独立页面支持三种语言标注方式，按以下优先级生效：

1. Front matter 中的 `lang`（或 `language`）字段，例如 `lang: en`。
2. 源文件目录前缀，例如 `source/_posts/en/hello.md` 或 `source/en/about/index.md`。
3. 文件名后缀，例如 `source/_posts/hello.en.md` 或 `source/about/index.en.md`。
4. 以上均未命中时归入 `i18n.default_lang`。

同篇文章的不同语言版本在去除语言目录或文件名后缀后的相对路径一致时会自动配对（例如 `_posts/hello.md` 与 `_posts/en/hello.md` 或 `_posts/hello.en.md`）；若文件名不同，可在各版本的 Front matter 中填写相同的 `translation_key` 手动关联。使用 `permalink: article/:abbrlink/` 时，不同语言版本可共用同一 `abbrlink`，构建时会自动区分路径前缀（如 `/article/a36a68fc/` 与 `/en/article/a36a68fc/`）。

## 代码块与扩展语法

内置 Markdown 渲染器默认开启以下常用行内与块级扩展（可在 `markdown.plugins` 中按项开关）：

- 剧透黑幕：`!!隐藏内容!!`（模糊遮罩，悬停或点击后显现）
- 文本高亮：`==重点内容==`、下划线 `++新增内容++`、上下标 `H~2~O` / `2^10^`
- 脚注 `[^1]`、定义列表、缩写说明与任务列表 `- [x] 已完成`

使用 `syntax_highlighter: shiki` 时，围栏代码块自动跟随深浅色模式切换，无需客户端高亮脚本；也可通过 Hexo 的 `codeblock` 标签附加标题、起始行号与重点行标记：

```markdown
{% codeblock demo.js lang:js first_line:10 mark:11 %}
const a = 1
const b = a + 1
{% endcodeblock %}
```

## 数学公式

行内使用 `$x^2$`，独立公式使用双美元符号：

```markdown
行内公式：$E = mc^2$。

$$
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$
```

化学公式如 `$\ce{H2O}$` 需要所选引擎的 `mhchem: true`。宏写在对应引擎的参数中，例如 KaTeX 的 `math.katex.options.macros`、MathJax 的 `math.mathjax.tex.macros`。代码块和行内代码中的公式保持字面量。

## 图表

### ECharts

开启 `charts.echarts.enable` 后，使用语言标记为 `echarts` 的 JSON 围栏：

````markdown
```echarts
{
  "xAxis": { "type": "category", "data": ["A", "B"] },
  "yAxis": { "type": "value" },
  "series": [{ "type": "bar", "data": [3, 5] }]
}
```
````

内容必须是 JSON 对象。全局 `charts.echarts.option` 与单图配置按顶层键合并；例如单图的 `series` 会替换同名默认值。解析失败会保留原代码块并输出构建警告。高度来自 `charts.echarts.height`，渲染器由 `charts.echarts.init_options.renderer` 选择；暗色模式默认使用内置透明底色主题 `dragonfly-dark`（融合卡片底色并适配暗色 Tooltip 与中性灰坐标轴），也可在 `charts.echarts.theme.dark` 中改回 ECharts 原生 `dark`；未显式写 `legend.top` / `legend.bottom` 时可通过 `charts.echarts.legend_position` 选择 `bottom`（默认，紧凑底边距自动避让横轴）或 `top`。切深浅色时通过 ECharts 6 `setTheme` 原地热切换以保留交互状态，且 JSON 任意配置项均支持 `{"light-mode": "...", "dark-mode": "..."}` 按主题自动取值。

### Mermaid

开启 `charts.mermaid.enable` 后，可直接使用标签：

```markdown
{% mermaid %}
flowchart LR
A[开始] --> B[完成]
{% endmermaid %}
```

`charts.mermaid.render` 默认为 `server`，在构建期使用 Mermaid 13 原生 Node.js 管线直接预渲染浅色与深色双套内联 SVG（浏览器端无需下载 Mermaid 运行时，切深浅色时通过 CSS 切换，仍保留拖拽缩放与新标签页打开）；如需浏览器端动态渲染可设为 `client`。`charts.mermaid.code_write: true` 可直接渲染普通 ` ```mermaid ` 围栏代码块：使用 `syntax_highlighter: shiki` 时会自动跳过 `mermaid` 围栏；使用 `highlight.js` 时需同时在站点 `_config.yml` 的 `highlight.exclude_languages` 中加入 `mermaid`。单图参数可写在标签首个参数中，例如 `{% mermaid {"theme":"forest"} %}`；使用紧凑 JSON，避免空格拆分参数。Mermaid 13 默认将节点内常见行内标记（`<b>`、`<i>`、`<br>`、`<a>` 等）直接转为 SVG 文本节点，不再默认渲染任意原始 HTML 表格或块级标签。

### Chart.js

开启 `charts.chartjs.enable`，将配置放在 `chart` 标记之间：

```markdown
{% chartjs 90,,example-chart %}

<!-- chart -->

{"type":"bar","data":{"labels":["A","B"],"datasets":[{"label":"数量","data":[3,5]}]}}

<!-- endchart -->
<!-- desc -->

两组数据的数量比较。

<!-- enddesc -->

{% endchartjs %}
```

三个参数依次为宽度百分比、并排布局标记和图表 ID。第二项留空或写 `false` 使用上下布局，填写 `true` 使用并排布局。ID 在同一页中保持唯一，`desc` 部分可省略。

## 常用标签

### 提示块与折叠内容

```markdown
{% note info flat %}
这是一条提示，支持 **Markdown**。
{% endnote %}

{% hideToggle 查看详情 %}
展开后显示的内容。
{% endhideToggle %}

{% btn /archives/,阅读归档,fas fa-archive,blue outline %}
```

`note` 末尾可选择 `simple`、`modern`、`flat`、`disabled`，省略时使用主题设置。`hideToggle` 使用原生折叠结构，内容仍在生成的页面中；需要真正的密码保护时，请使用文章头部 `password` 或下方 `{% encrypt %}` 标签。

按钮参数以逗号分隔，依次为链接、文字、图标和样式类。可选样式包括颜色、`outline`、`center`、`block`、`larger`。

### 标签页

```markdown
{% tabs example,1 %}

<!-- tab 第一项 -->

第一项的正文。

<!-- endtab -->
<!-- tab 第二项@fas fa-code -->

第二项的正文。

<!-- endtab -->

{% endtabs %}
```

标签参数依次为名称和默认选中序号；序号从 1 开始，省略或写 0 时选中第一项。小于 0 或超出范围时初始全部收起。分栏标记后换行再写正文。嵌套层使用 `subtabs`、`subsubtabs`，避免同名结束标签混淆层级。

### 图库

```markdown
{% gallery true,6,3 %}
![第一张](/img/one.jpg)
![第二张](/img/two.jpg "图片说明")
{% endgallery %}
```

参数依次为是否显示“加载更多”按钮、每批数量和首批数量；数量默认都是 10。使用 JSON 数据源时写 `{% gallery url,/gallery.json,true,6,3 %}{% endgallery %}`，数据结构如下：

```json
[
  { "url": "/img/one.jpg", "alt": "第一张", "title": "图片说明" },
  { "url": "/img/two.jpg", "alt": "第二张" }
]
```

图库内容中的图片地址按原值使用；子路径部署时，数据里的根路径地址应包含实际 `root`，例如 `/blog/img/one.jpg`。远程数据源需要允许浏览器访问。普通正文图片的路径改写规则见[图片配置](configuration.md#封面正文图片与灯箱)。

### 文章系列

启用 `series.enable`，并为相关文章设置相同的 `series` 名称。正文中的 `{% series %}` 使用当前文章的系列，`{% series 教程 %}` 指定系列。排序由 `series.order_by` 和 `series.order` 决定，`series.number` 控制编号列表。

### 局部内容加密

除了在 Front matter 中设置 `password` 对整篇文章加密外，也可以在公开文章中通过 `{% encrypt %}` 标签仅加密特定段落、代码块、公式或图表；同篇公开段落仍正常参与搜索索引与首页摘要：

```markdown
公开导语段落。

{% encrypt 123456 请输入访问口令 %}
这里支持完整的 **Markdown**、公式 $E = mc^2$、代码块与图表。
{% endencrypt %}

{% encrypt password:secret abstract:"仅限内部查看" message:"输入口令" cache_ttl:session lock_button:true %}
使用命名参数自定义提示文案、缓存有效期与重新锁定按钮。
{% endencrypt %}
```

参数支持位置形式（`密码 [提示文案]`）或命名键值形式（`password:`、`abstract:`、`message:`、`wrong_pass_message:`、`cache_ttl:`、`lock_button:`、`kdf_iterations:`）；整篇加密与任意文章均支持在 Front matter 中设置 `hidden: true`（仅通过直链访问，不出现在首页/归档/分类/标签列表）与 `kdf_iterations:` 单独覆盖迭代次数。全局默认值与安全模型见[配置指南](configuration.md#内置文章与局部内容加密)。

### 模块化关于页与 Bento 积木

关于页默认保留普通 Markdown 写作；若希望采用模块化卡片布局，可在 `source/about/index.md` 的 Front matter 中设置 `type: about`（无外层大卡片画布，如需恢复外层卡片可设 `card: true`，通常配合 `aside: false` 宽幅展示）。正文可通过 1 个网格容器与 11 个积木标签自由拼装，也可穿插任意原生 Markdown、`{% timeline %}` 或 `{% gallery %}`（所有标签同样可在普通页面或文章中单独使用，纯静态 HTML + CSS，零额外浏览器脚本）：

- `{% bento [cols:12], [gap:16], [style:default|minimal|glass|elevated] %} ... {% endbento %}`：12 列响应式 Bento 网格容器（平板自动 2 列、手机自动单列），支持 4 种整体视觉风格（默认卡片 / 极简无阴影细线 / 轻毛玻璃 / 立体悬浮）。
- `{% bento_card [标题], [icon:...], [span:half], [row:1], [tone:...], [badge:...] %}`：通用 Markdown 卡片，直接书写任意散文、列表或嵌套标签。
- `{% about_profile [span:full], [align:left|center], [tone:...] %}`：个人名片（YAML 字段 `avatar`、`cover`、`name`、`role`、`tagline`、`status`、`location`、`timezone`、`tags`、`links`，缺省自动回退站点作者、头像与 `social` 配置）。
- `{% about_banner [标题], [subtitle:...], [badge:...], [cover:...], [url:...], [cta:...], [height:210] %}`：视觉横幅与焦点封面卡片，带可读性遮罩、角标、副标题与行动按钮。
- `{% about_items [标题], [layout:pills|facts|now|meters], [updated:...], [data:...] %}`：支持分组胶囊标签（`pills`）、键值信息/工具栈（`facts`）、近况清单（`now`）与克制进度条（`meters`）。
- `{% about_projects [标题], [cols:2], [data:...] %}`：开源项目与作品卡片（支持 `name`、`desc`、`status`、`tags`、`icon`、`cover`、`url`、`demo`）。
- `{% about_stats [标题], [items:posts|words|categories|tags|runtime], [since:YYYY-MM-DD] %}`：构建期静态站点统计（自动跳过隐藏与草稿文章，正文可追加自定义 `label`/`value` YAML 项）。
- `{% about_quote [标题], [author:...], [tone:soft] %}`：座右铭 / 宣言引文卡片。
- `{% about_media [标题], [layout:grid|list], [cols:2], [data:...] %}`：书影音 / 游戏 / 收藏书架（支持 `title`、`subtitle`、`category`、`note`、`cover`、`icon`、`url`）。
- `{% about_timeline [标题], [data:...] %}`：紧凑型个人历程 / 教育与工作时间线（支持 `time`、`title`、`org`、`desc`、`current`、`url`）。
- `{% about_contact [标题], [cols:2], [data:...] %}`：联系与社交行动卡片网格（支持 `name`、`value`、`icon`、`note`、`url`）。
- `{% about_gallery [标题], [cols:3], [ratio:4/3|1/1|16/9], [data:...] %}`：轻量照片墙拼贴卡片（支持 `src`、`alt`、`caption`、`link`）。

所有卡片均支持 `span`（`full`=12、`wide`=8、`half`=6、`narrow`/`third`=4、`quarter`=3 或数字 `1-12`）、`row`（`1-4`）与 `tone`（`default` / `soft` / `accent` / `outline` / `mesh`）；`about_items`、`about_projects`、`about_media`、`about_timeline`、`about_contact`、`about_gallery` 均支持 `data:名称` 从 `source/_data/名称.yml` 读取数据：

```markdown
---
title: 关于我
type: about
aside: false
---

{% bento %}
{% about_profile span:wide %}
role: 独立博主 / 开发者
tagline: 写点记录，做点趁手的小工具。
status: 稳定运行中
location: 中国
{% endabout_profile %}

{% about_items 近况, layout:now, span:narrow, updated:2026-12 %}
- label: 在学
  text: 系统设计与生物化学
- label: 在做
  text: 维护 Dragonfly 主题
{% endabout_items %}

{% about_stats 站点一览, span:narrow, items:posts|words|categories|tags|runtime, since:2023-01-01 %}{% endabout_stats %}

{% about_quote 座右铭, span:wide, author: 自己 %}
保持好奇，务实落地。
{% endabout_quote %}
{% endbento %}
```
