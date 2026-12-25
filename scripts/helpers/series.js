// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目修改；来源、原作者署名与第三方许可见 NOTICE。
'use strict'

// 优先从站点已发布文章读取实时封面信息，必要时回退到 tag/series.js 预先生成的系列分组，
// 再按侧栏卡片配置排序。
hexo.extend.helper.register('groupPosts', function () {
  let groups = Object.create(null)
  const posts = this.site?.posts
  if (posts && typeof posts.forEach === 'function') {
    posts.forEach(p => {
      if (p.published === false || !p.series) return
      if (!groups[p.series]) groups[p.series] = []
      groups[p.series].push({
        title: p.title,
        path: p.path,
        date: p.date ? p.date.valueOf() : 0,
        order: typeof p._content_order === 'number' ? p._content_order : null,
        cover: p.cover,
        cover_type: p.cover_type
      })
    })
  } else {
    groups = hexo._seriesGroups || {}
  }

  const { order_by: orderBy = 'date', order = 1 } = this.theme.aside?.card_post_series || {}

  const result = Object.create(null)
  Object.keys(groups).forEach(key => {
    const arr = groups[key].slice() // 复制后操作，保留共享分组的顺序。
    arr.sort((a, b) => {
      const hasOrdA = typeof a.order === 'number'
      const hasOrdB = typeof b.order === 'number'
      if (hasOrdA && hasOrdB && a.order !== b.order) return a.order - b.order
      if (hasOrdA !== hasOrdB) return hasOrdA ? -1 : 1
      if (orderBy === 'title') {
        const cmp = (a.title || '').toUpperCase().localeCompare((b.title || '').toUpperCase())
        return order === 1 ? cmp : -cmp
      }
      return order === 1 ? a.date - b.date : b.date - a.date
    })
    result[key] = arr
  })

  return result
})
