// SPDX-License-Identifier: Apache-2.0
// 首屏无闪烁初始化脚本：本地存储、按需资产加载器、页面作用域与全局回调、暗色模式波纹切换与侧栏恢复。
export function buildHeadBootstrapJs (theme = {}) {
  const darkmode = theme.darkmode || {}
  const aside = theme.aside || {}
  const navigation = theme.navigation || {}
  const themeColor = theme.theme_color || {}
  const start = darkmode.start ?? 6
  const end = darkmode.end ?? 18
  const themeColorLight = (themeColor.enable && themeColor.meta_theme_color_light) || '#ffffff'
  const themeColorDark = (themeColor.enable && themeColor.meta_theme_color_dark) || '#0d0d0d'
  const resolvedMotion = theme._motion || {}
  const motionRaw = theme.appearance?.motion || {}
  const presetDefault = motionRaw.preset === 'none' ? 'none' : (motionRaw.preset === 'subtle' || motionRaw.preset === 'reduced' ? 'fade' : 'ripple')
  const transitionMode = resolvedMotion.theme_transition || (['fade', 'ripple', 'none'].includes(motionRaw.theme_transition) ? motionRaw.theme_transition : presetDefault)
  const autoMode = darkmode.auto_change
  const navEnable = Boolean(navigation.enable)

  const timeFallback = `
    const hour = new Date().getHours()
    const isNight = ${start} < ${end} ? (hour < ${start} || hour >= ${end}) : (hour >= ${start} || hour < ${end})
    isNight ? activateDarkMode() : activateLightMode()
  `
  const automatic = autoMode === 1
    ? `
    const dark = window.matchMedia('(prefers-color-scheme: dark)')
    const light = window.matchMedia('(prefers-color-scheme: light)')
    if (light.matches) activateLightMode()
    else if (dark.matches) activateDarkMode()
    else { ${timeFallback} }
    dark.addEventListener('change', e => {
      if (saveToLocal.get('theme') === undefined) {
        const nextMode = e.matches ? 'dark' : 'light'
        Promise.resolve(switchTheme(nextMode, null, '${transitionMode}' === 'ripple' ? 'fade' : '${transitionMode}')).then(() => {
          requestAnimationFrame(() => {
            Object.values(window.globalFn?.themeChange || {}).forEach(fn => {
              if (typeof fn === 'function') fn(nextMode)
            })
          })
        })
      }
    }, { signal: dragonfly.appSignal })
  `
    : (autoMode === 2 ? timeFallback : '')

  return `(() => {
  const saveToLocal = {
    set: (key, value, ttl) => {
      try {
        const data = { value }
        if (ttl != null) data.expiry = Date.now() + ttl * 86400000
        localStorage.setItem(key, JSON.stringify(data))
      } catch (e) { console.error(e) }
    },
    get: key => {
      try {
        const itemStr = localStorage.getItem(key)
        if (!itemStr) return
        const data = JSON.parse(itemStr)
        if (data.expiry && Date.now() > data.expiry) {
          localStorage.removeItem(key)
          return
        }
        return data.value
      } catch {
        try { localStorage.removeItem(key) } catch {}
      }
    }
  }
  const assetLoader = (tag, defaults, source) => {
    const cache = new Map()
    return (url, attributes = {}) => {
      if (cache.has(url)) return cache.get(url)
      const promise = new Promise((resolve, reject) => {
        const element = Object.assign(document.createElement(tag), defaults, { [source]: url })
        for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
        element.onload = resolve
        element.onerror = () => { cache.delete(url); element.remove(); reject(new Error('Failed to load ' + tag + ': ' + url)) }
        document.head.appendChild(element)
      })
      cache.set(url, promise)
      return promise
    }
  }
  const loadCSS = assetLoader('link', { rel: 'stylesheet' }, 'href')
  const appController = new AbortController()
  let pageController = new AbortController()
  let callbackId = 0
  const dragonfly = window.dragonfly = {
    get appSignal () { return appController.signal },
    get pageSignal () { return pageController.signal },
    resetPageScope: () => { pageController.abort(); pageController = new AbortController() },
    saveToLocal,
    getScript: assetLoader('script', { async: true }, 'src'),
    getCSS: (url, id) => loadCSS(url, id ? { id } : {}),
    addPageFn: (key, fn, name) => {
      const id = dragonfly.addGlobalFn(key, fn, name)
      if (id === undefined) return
      dragonfly.pageSignal.addEventListener('abort', () => {
        if (window.globalFn?.[key]?.[id] === fn) delete window.globalFn[key][id]
      }, { once: true })
    },
    addGlobalFn: (key, fn, name = false, parent = window) => {
      if (!${navEnable} && ['pageLoad', 'pageCleanup', 'navigationStart'].includes(key)) return
      const globalFn = parent.globalFn || {}
      globalFn[key] = globalFn[key] || {}
      const id = name || ('callback:' + ++callbackId)
      globalFn[key][id] = fn
      parent.globalFn = globalFn
      return id
    }
  }
  ${darkmode.enable ? `
  let themeSwitchFrame = 0
  const setTheme = theme => {
    const root = document.documentElement
    const changing = Boolean(document.body) && root.dataset.theme && root.dataset.theme !== theme
    if (changing) {
      root.classList.add('df-theme-switching')
      if (themeSwitchFrame) cancelAnimationFrame(themeSwitchFrame)
    }
    root.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? ${JSON.stringify(themeColorDark)} : ${JSON.stringify(themeColorLight)})
    if (changing) {
      void root.offsetHeight
      themeSwitchFrame = requestAnimationFrame(() => {
        themeSwitchFrame = 0
        root.classList.remove('df-theme-switching')
      })
    }
  }
  const activateDarkMode = dragonfly.activateDarkMode = () => setTheme('dark')
  const activateLightMode = dragonfly.activateLightMode = () => setTheme('light')
  const switchTheme = dragonfly.switchTheme = (next, event, overrideMode) => {
    const mode = overrideMode || ${JSON.stringify(transitionMode)}
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (mode === 'none' || reduce || typeof document.startViewTransition !== 'function') {
      setTheme(next)
      return Promise.resolve()
    }
    const root = document.documentElement
    root.dataset.vtMode = mode
    let x = window.innerWidth / 2
    let y = window.innerHeight / 2
    if (event && typeof event.clientX === 'number' && (event.clientX || event.clientY)) {
      x = event.clientX
      y = event.clientY
    } else {
      const btn = document.getElementById('darkmode')
      if (btn) {
        const rect = btn.getBoundingClientRect()
        if (rect.width || rect.height) {
          x = rect.left + rect.width / 2
          y = rect.top + rect.height / 2
        }
      }
    }
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
    if (dragonfly._activeVT) { try { dragonfly._activeVT.skipTransition() } catch {} dragonfly._activeVT = null }
    const transition = document.startViewTransition(() => { setTheme(next) })
    dragonfly._activeVT = transition
    if (mode === 'ripple') {
      transition.ready.then(() => {
        root.animate(
          { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + endRadius + 'px at ' + x + 'px ' + y + 'px)'] },
          { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' }
        )
      }).catch(() => {})
    } else {
      transition.ready.catch(() => {})
    }
    transition.finished.finally(() => {
      if (dragonfly._activeVT === transition) dragonfly._activeVT = null
      if (root.dataset.vtMode === mode) delete root.dataset.vtMode
    }).catch(() => {})
    return Promise.resolve(transition.updateCallbackDone).catch(() => {})
  }
  dragonfly.syncThemeColor = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
  const savedTheme = saveToLocal.get('theme')
  if (savedTheme === undefined) { ${automatic} }
  else {
    ${autoMode === 1 || autoMode === 2
      ? "savedTheme === 'light' ? activateLightMode() : activateDarkMode()"
      : "if (savedTheme === 'dark') activateDarkMode(); else if (savedTheme === 'light') activateLightMode()"}
  }` : ''}
  ${aside.enable && aside.button ? `const asideStatus = saveToLocal.get('aside-status')
  if (asideStatus !== undefined) document.documentElement.classList.toggle('hide-aside', asideStatus === 'hide')` : ''}
  const syncGateState = dragonfly.syncGateState = (root = document.documentElement, pathname = location.pathname) => {
    if (!root) return
    try {
      const ack = Number(sessionStorage.getItem('df-rating-ack-rank') || -1)
      if (ack >= 0) root.dataset.ratingAck = String(ack)
      else delete root.dataset.ratingAck
    } catch {}
    let hasEnc = false
    const encKey = 'df-enc:' + pathname + ':post'
    for (const store of [(() => { try { return sessionStorage } catch { return null } })(), (() => { try { return localStorage } catch { return null } })()]) {
      if (!store) continue
      try {
        const raw = store.getItem(encKey)
        if (!raw) continue
        const rec = JSON.parse(raw)
        if (rec && typeof rec.key === 'string' && (!rec.expires_at || Date.now() < rec.expires_at)) {
          hasEnc = true
          break
        }
      } catch {}
    }
    if (hasEnc) root.dataset.encryptAuto = '1'
    else delete root.dataset.encryptAuto
  }
  syncGateState(document.documentElement, location.pathname)
})()`
}
