// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目修改；来源、原作者署名与第三方许可见 NOTICE。
/**
 * 文章默认封面（确定性分配，避免数组配置下每次构建产生随机伪变更）。
 */

'use strict'

const imgTestReg = /\.(png|jpe?g|gif|svg|webp|avif)(\?.*)?$/i
const remoteImgReg = /^(?:https?:)?\/\//i
const dataImgReg = /^data:image\//i

const isImage = value => (
  typeof value === 'string' &&
  (remoteImgReg.test(value) || dataImgReg.test(value) || imgTestReg.test(value))
)

const hashString = value => {
  const str = String(value ?? '')
  let hash = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * 基于文章稳定键确定性选取默认封面，并在列表长度 >= 2 时尽量避开与上一篇相邻重复。
 */
const resolveDeterministicCover = (defaultCover, key, prevIndex = -1) => {
  if (!defaultCover || (Array.isArray(defaultCover) && defaultCover.length === 0)) {
    return { cover: false, index: -1 }
  }
  if (!Array.isArray(defaultCover)) {
    return { cover: defaultCover, index: 0 }
  }
  if (defaultCover.length === 1) {
    return { cover: defaultCover[0], index: 0 }
  }
  const count = defaultCover.length
  let index = hashString(key) % count
  if (index === prevIndex) {
    index = (index + 1) % count
  }
  return { cover: defaultCover[index], index }
}

if (typeof hexo !== 'undefined' && hexo?.extend?.generator) {
  hexo.extend.generator.register('post', locals => {
    const { post_asset_folder: postAssetFolder } = hexo.config
    const { cover: { default_cover: defaultCover } } = hexo.theme.config

    const resolvePostAsset = (value, postPath) => {
      if (
        !postAssetFolder ||
        typeof value !== 'string' ||
        value.includes('/') ||
        !imgTestReg.test(value)
      ) {
        return value
      }

      return `${postPath}${value}`
    }

    let prevCoverIndex = -1

    const handleImg = data => {
      data.top_img = resolvePostAsset(data.top_img, data.path)
      data.cover = resolvePostAsset(data.cover, data.path)
      data.pagination_cover = resolvePostAsset(data.pagination_cover, data.path)

      if (data.cover === false) return data

      if (!data.cover) {
        const key = data.path || data.source || data.title || ''
        const picked = resolveDeterministicCover(defaultCover, key, prevCoverIndex)
        data.cover = picked.cover
        prevCoverIndex = picked.index
      }

      if (isImage(data.cover)) {
        data.cover_type = 'img'
      }

      return data
    }

    const posts = locals.posts.sort('date').toArray()
    const { length } = posts

    return posts.map((post, index) => {
      const data = post

      if (index > 0) {
        data.prev = posts[index - 1]
      }

      if (index < length - 1) {
        data.next = posts[index + 1]
      }

      data.__post = true

      return {
        data: handleImg(data),
        layout: 'post',
        path: data.path
      }
    })
  })
}

module.exports = {
  resolveDeterministicCover,
  isImage
}
