// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
import { createPageScriptsPlugin } from './page-scripts.js'

(() => {
  const settings = JSON.parse(document.querySelector('script[data-navigation]').dataset.navigation)
  const emit = name => document.dispatchEvent(new Event(name, { bubbles: true }))
  const run = async (key, clear = false, visit) => {
    const functions = window.globalFn?.[key] || {}
    if (clear && window.globalFn) delete window.globalFn[key]
    for (const fn of Object.values(functions)) {
      if (visit?.done) break
      try { await fn() } catch (error) { console.error(`[${key}]`, error) }
    }
  }

  const init = async () => {
    let preloadPlugin
    try {
      const pending = [
        dragonfly.getScript(settings.assets.swup),
        ...['head', 'a11y', 'scripts'].map(key => dragonfly.getScript(settings.assets[key]))
      ]
      if (settings.preload && settings.cache) {
        pending.push(dragonfly.getScript(settings.assets.preload)
          .then(() => { preloadPlugin = new SwupPreloadPlugin({ throttle: 2, preloadVisibleLinks: false, preloadInitialPage: false }) })
          .catch(error => console.warn('[preload]', error)))
      }
      await Promise.all(pending)
    } catch (error) {
      console.warn('[navigation]', error)
      return
    }
    const plugins = [
      createPageScriptsPlugin(settings.timeout),
      new SwupHeadPlugin({ persistAssets: true, awaitAssets: true }),
      new SwupA11yPlugin({ announcements: { visit: '{title}', url: '{url}' } })
    ]
    if (preloadPlugin) plugins.push(preloadPlugin)
    const swup = window.swup = new Swup({
      plugins,
      containers: ['#config-diff', '#body-wrap', '#rightside-config-hide', '#rightside-config-show', '.page-scripts'],
      animationSelector: false,
      animateHistoryBrowsing: true,
      cache: settings.cache,
      timeout: settings.timeout,
      linkSelector: 'a[href]:not([data-pswp-lightbox])',
      ignoreVisit: (url, { el } = {}) => Boolean(el?.closest('[data-no-swup]')) || settings.exclude.includes(new URL(url, location.href).pathname)
    })

    // 按历史记录条目的唯一随机标识记录滚动位置，支持浏览器前进/后退的平滑过渡与精准复位。
    const scrollHistory = new Map()
    const homeScrollByPath = new Map()
    const saveScroll = (key, y) => {
      if (key == null) return
      scrollHistory.delete(key)
      scrollHistory.set(key, y)
      if (scrollHistory.size > 60) scrollHistory.delete(scrollHistory.keys().next().value)
    }
    let currentHistoryKey = window.history.state?.random

    swup.hooks.replace('fetch:request', async (visit, args, fetchPage) => {
      const response = await fetchPage(visit, args)
      if (!response.ok) visit.cache.write = false
      if (!response.ok && response.status !== 404) throw new Error(`Navigation request failed: ${response.status}`)
      const type = response.headers.get('content-type')
      if (type && !type.includes('text/html') && !type.includes('application/xhtml+xml')) throw new Error('Navigation response is not HTML')
      return response
    })
    swup.hooks.on('visit:start', visit => {
      const departY = window.scrollY || document.documentElement.scrollTop || 0
      saveScroll(currentHistoryKey, departY)
      if (document.querySelector('#page-header.full_page')) {
        homeScrollByPath.set(location.pathname, departY)
      }
      visit.meta.fromPost = Boolean(document.getElementById('post'))
      if (visit.history?.popstate && visit.scroll) {
        // 历史前进/后退在 content:replace 内同步恢复原滚动位置，阻止 Swup 默认复位到 0。
        visit.scroll.reset = false
      }
      if (visit.a11y) visit.a11y.focus = { selector: '#content-inner', wait: true }
      // 等待目标页 HTML 就绪后再进入替换与过渡，避免慢网速时冻结旧画面。
      if (visit.animation) visit.animation.wait = true
      run('navigationStart')
    })
    swup.hooks.before('content:replace', async () => {
      // 清理回调仍需访问旧页面及其 signal；资源释放完成后再切换页面 scope。
      emit('theme:page-leave')
      await run('pageCleanup', true)
      dragonfly.resetPageScope()
      document.body.classList.remove('read-mode')
    })
    swup.hooks.replace('content:replace', (visit, args, defaultHandler) => {
      // 在单个同步回调内完成替换、滚动复位与顶栏显形，供 View Transitions 捕获准确新帧。
      const apply = () => {
        const result = defaultHandler(visit, args)
        const targetKey = window.history.state?.random
        currentHistoryKey = targetKey

        if (visit.history?.popstate) {
          const restoredY = scrollHistory.get(targetKey)
          if (typeof restoredY === 'number') {
            window.scrollTo({ top: restoredY, left: 0, behavior: 'instant' })
          }
        } else if (visit.scroll?.reset) {
          const hash = visit.scroll.target || visit.to?.hash
          const target = hash && swup.getAnchorElement(hash)
          if (target) {
            target.scrollIntoView({ behavior: 'instant' })
          } else if (visit.meta?.fromPost && document.querySelector('#page-header.full_page')) {
            // 从文章页点击返回全屏头图首页时，优先恢复上次首页列表位置或直达正文列表起点，避免反复退回全屏封面顶端。
            const contentInner = document.getElementById('content-inner')
            const minListTop = contentInner ? Math.max(0, Math.round(contentInner.getBoundingClientRect().top + window.scrollY)) : 0
            const savedHomeY = homeScrollByPath.get(location.pathname)
            const targetTop = typeof savedHomeY === 'number' && savedHomeY >= minListTop ? savedHomeY : minListTop
            window.scrollTo({ top: targetTop, left: 0, behavior: 'instant' })
            visit.scroll.reset = false
          } else {
            window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
          }
        }

        // 移动端抽屉位于 #body-wrap 之外，切页后同步更新其语言切换链接。
        const navI18n = document.querySelector('#nav .i18n-switcher ul.menus_item_child')
        const sideI18n = document.querySelector('#sidebar .i18n-switcher-mobile ul.menus_item_child')
        if (navI18n && sideI18n) sideI18n.innerHTML = navI18n.innerHTML

        document.getElementById('nav')?.classList.add('show')
        return result
      }

      const allowVt = settings.transition !== 'none' && visit.animation?.animate
      const vt = allowVt ? dragonfly.runViewTransition?.('page', apply) : null
      return vt ? vt.done : apply()
    })
    swup.hooks.before('scroll:top', (_visit, args) => {
      if (args?.options) args.options.behavior = 'instant'
    })
    swup.hooks.before('scroll:anchor', (visit, args) => {
      if (args?.options && visit.from?.url !== visit.to?.url) args.options.behavior = 'instant'
    })
    swup.hooks.on('content:replace', visit => {
      if (visit.done) return
      return run('pageLoad', false, visit)
    })
    swup.hooks.on('page:view', () => {
      dragonfly.syncThemeColor?.()
      emit('theme:page-load')
    })
    for (const hook of ['visit:end', 'visit:abort', 'visit:fail']) swup.hooks.on(hook, () => run('navigationEnd'))
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true })
  else init()
})()
