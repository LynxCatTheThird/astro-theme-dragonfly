// SPDX-License-Identifier: Apache-2.0
// Dragonfly Astro ClientRouter 导航桥接：驱动多模式 View Transitions、暗色状态保持、文章返主页定位与页面生命周期钩子。

(() => {
  const navScript = document.querySelector('script[data-navigation]')
  if (!navScript) return

  let settings = {}
  try {
    settings = JSON.parse(navScript.dataset.navigation || '{}')
  } catch {
    return
  }

  const emit = name => document.dispatchEvent(new Event(name, { bubbles: true }))
  const runSync = (key, clear = false) => {
    const functions = window.globalFn?.[key] || {}
    if (clear && window.globalFn) delete window.globalFn[key]
    for (const fn of Object.values(functions)) {
      try { fn() } catch (error) { console.error(`[${key}]`, error) }
    }
  }
  const runAsync = async (key, clear = false) => {
    const functions = window.globalFn?.[key] || {}
    if (clear && window.globalFn) delete window.globalFn[key]
    for (const fn of Object.values(functions)) {
      try { await fn() } catch (error) { console.error(`[${key}]`, error) }
    }
  }

  const excludeSet = new Set(Array.isArray(settings.exclude) ? settings.exclude : [])
  const homeScrollByPath = new Map()

  // 首屏完全安静不抢带宽；用户首次交互或页面空闲（5.5s 后，避开首屏关键期）时静默预热跨路由共享 CSS（如 About / 文章页），消除首次切页样式串行等待。
  const warmCssList = ['__DF_WARM_CSS__'].filter(href => href.startsWith('/') || href.startsWith('http'))
  if (warmCssList.length && settings.preload !== false) {
    let warmed = false
    let idleTimer = null
    const warmEvents = ['scroll', 'mouseover', 'touchstart', 'keydown']
    const warmRouteStyles = () => {
      if (warmed) return
      warmed = true
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null }
      for (const evt of warmEvents) window.removeEventListener(evt, warmRouteStyles)
      const conn = navigator.connection
      if (conn?.saveData || /^(?:slow-)?2g$/i.test(conn?.effectiveType || '')) return
      const loaded = new Set(
        Array.from(document.querySelectorAll('link[rel="stylesheet"], link[rel="prefetch"]'), el => {
          try { return new URL(el.href, location.origin).pathname } catch { return '' }
        })
      )
      for (const href of warmCssList) {
        let pathname = href
        try { pathname = new URL(href, location.origin).pathname } catch {}
        if (loaded.has(pathname)) continue
        loaded.add(pathname)
        const link = document.createElement('link')
        link.rel = 'prefetch'
        link.as = 'style'
        link.href = href
        document.head.appendChild(link)
      }
    }
    for (const evt of warmEvents) {
      window.addEventListener(evt, warmRouteStyles, { once: true, passive: true })
    }
    const scheduleIdleWarm = () => {
      if (warmed) return
      idleTimer = setTimeout(() => {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(warmRouteStyles, { timeout: 2000 })
        else warmRouteStyles()
      }, 5500)
    }
    if (document.readyState === 'complete') scheduleIdleWarm()
    else window.addEventListener('load', scheduleIdleWarm, { once: true })
  }

  let fromPost = false
  let pendingNavType = 'push'
  let pendingVtMode = ''
  let navStartAt = 0
  let hasSwapped = false
  let hasActiveViewTransition = false

  const resolveVtMode = direction => {
    const t = settings.transition
    if (t === 'none' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 'none'
    if (t === 'slide-up') return direction === 'back' ? 'page-slide-back' : 'page-slide-up'
    if (t === 'scale-fade' || t === 'blur-fade' || t === 'fade') return `page-${t}`
    return 'page-fade'
  }

  dragonfly.addAppEventListener(document, 'astro:before-preparation', ev => {
    if (ev.to && excludeSet.has(ev.to.pathname)) {
      ev.preventDefault()
      return
    }
    // 若主题切换等 View Transition 尚在进行中，先显式跳过，避免在 Firefox 中叠加两个 ViewTransition 异常
    if (dragonfly._activeVT) {
      try { dragonfly._activeVT.skipTransition() } catch {}
      dragonfly._activeVT = null
    }
    const departY = window.scrollY || document.documentElement.scrollTop || 0
    if (document.querySelector('#page-header.full_page')) {
      homeScrollByPath.set(location.pathname, departY)
    }
    fromPost = Boolean(document.getElementById('post'))
    pendingNavType = ev.navigationType || 'push'
    navStartAt = performance.now()
    pendingVtMode = resolveVtMode(ev.direction)
    if (pendingVtMode && pendingVtMode !== 'none') {
      document.documentElement.dataset.vtMode = pendingVtMode
    } else {
      delete document.documentElement.dataset.vtMode
    }
    runSync('navigationStart')
  })

  dragonfly.addAppEventListener(document, 'astro:before-swap', ev => {
    const newRoot = ev.newDocument?.documentElement
    const curRoot = document.documentElement
    // 命中预取或极快响应（< 120ms）时退化为无动画瞬间切换，改由顶部细进度条轻扫反馈，避免切页动画喧宾夺主。
    const isFastSwap = navStartAt > 0 && (performance.now() - navStartAt) < 120
    const useVt = Boolean(!isFastSwap && pendingVtMode && pendingVtMode !== 'none' && ev.viewTransition)
    hasActiveViewTransition = useVt
    if (newRoot) {
      const theme = curRoot.getAttribute('data-theme')
      if (theme) newRoot.setAttribute('data-theme', theme)
      newRoot.classList.toggle('hide-aside', curRoot.classList.contains('hide-aside'))
      dragonfly.syncGateState?.(newRoot, ev.to?.pathname || location.pathname)
      if (useVt) {
        newRoot.dataset.vtMode = pendingVtMode
        newRoot.classList.add('df-vt-swap', 'df-vt-entered')
      } else {
        newRoot.dataset.vtMode = 'page-none'
        newRoot.classList.remove('df-vt-swap')
        newRoot.classList.add('df-vt-entered')
      }
      ev.newDocument.getElementById('nav')?.classList.add('show')
      const themeColorMeta = ev.newDocument.head?.querySelector('meta[name="theme-color"]')
      if (themeColorMeta) {
        const activeThemeColor = document.head?.querySelector('meta[name="theme-color"]')?.getAttribute('content')
        themeColorMeta.setAttribute('content', activeThemeColor || (theme === 'dark' ? '#0d0d0d' : '#ffffff'))
      }
    }

    if (!useVt) {
      document.documentElement.dataset.vtMode = 'page-none'
      if (isFastSwap) document.dispatchEvent(new Event('dragonfly:quick-nav'))
    }
    if (ev.viewTransition?.finished) {
      const modeToClear = useVt ? pendingVtMode : 'page-none'
      ev.viewTransition.finished.finally(() => {
        hasActiveViewTransition = false
        document.documentElement.classList.remove('df-vt-swap')
        if (document.documentElement.dataset.vtMode === modeToClear) {
          delete document.documentElement.dataset.vtMode
        }
      })
    }

    // 清理旧页面事件与第三方实例后再切页
    emit('theme:page-leave')
    runSync('pageCleanup', true)
    dragonfly.resetPageScope()
    document.body?.classList.remove('read-mode')
    hasSwapped = true
  })

  dragonfly.addAppEventListener(document, 'astro:after-swap', () => {
    // View Transition 捕获新帧前同步完成顶栏宽度自适应、文章返主页滚动定位与右下角显隐，杜绝切页后二次跳变
    document.getElementById('nav')?.classList.add('show')
    dragonfly.syncHeaderLayout?.()
    if (pendingNavType !== 'traverse' && !location.hash && fromPost && document.querySelector('#page-header.full_page')) {
      const contentInner = document.getElementById('content-inner')
      const minListTop = contentInner ? Math.max(0, Math.round(contentInner.getBoundingClientRect().top + window.scrollY)) : 0
      const savedHomeY = homeScrollByPath.get(location.pathname)
      const targetTop = typeof savedHomeY === 'number' && savedHomeY >= minListTop ? savedHomeY : minListTop
      window.scrollTo({ top: targetTop, left: 0, behavior: 'instant' })
      if (targetTop > 72) {
        const hdr = document.getElementById('page-header')
        hdr?.classList.add('nav-fixed')
        hdr?.classList.remove('nav-visible')
        document.getElementById('rightside')?.classList.add('rightside-show')
      }
    }
  })

  dragonfly.addAppEventListener(document, 'astro:page-load', async () => {
    if (!hasSwapped) return
    hasSwapped = false
    // 仅在无 ViewTransition 接管时立即清理标记，避免在动画中途撕断 CSS 过渡选择器
    if (!hasActiveViewTransition) {
      document.documentElement.classList.remove('df-vt-swap')
      if (document.documentElement.dataset.vtMode === pendingVtMode) {
        delete document.documentElement.dataset.vtMode
      }
    }
    dragonfly.syncThemeColor?.()
    await runAsync('pageLoad')
    emit('theme:page-load')
  })
})()
