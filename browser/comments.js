// SPDX-License-Identifier: Apache-2.0
// Dragonfly 统一评论运行时（Artalk / Twikoo / Waline，支持懒加载、双评论切换、说说单条评论、暗色同步与灯箱联动）。
import { renderIcon } from './shared/icons.js'
import { ICON_THUMBS_UP, ICON_THUMBS_DOWN } from './shared/ui-icons.js'

(() => {
  const activeCleanups = new Set()
  const runActiveCleanups = () => {
    for (const fn of activeCleanups) {
      try { fn() } catch {}
    }
    activeCleanups.clear()
  }

  const observeOnce = (el, cb) => {
    const signal = dragonfly.pageSignal
    if (!el || signal.aborted) return
    if (typeof IntersectionObserver !== 'function') {
      cb()
      return
    }
    const io = new IntersectionObserver(entries => {
      if (!signal.aborted && el.isConnected && entries.some(e => e.isIntersecting)) {
        io.disconnect()
        cb()
      }
    }, { rootMargin: '300px 0px', threshold: [0] })
    io.observe(el)
    signal.addEventListener('abort', () => io.disconnect(), { once: true })
  }

  const mountArtalk = async (cfg, signal, scopeRoot = document, pageKeyOverride = '') => {
    const wrap = scopeRoot.querySelector('#artalk-wrap')
    if (!wrap || !wrap.isConnected || signal.aborted) return
    if (typeof window.Artalk?.init !== 'function') {
      await Promise.all([
        cfg.assets.artalk_css ? dragonfly.getCSS(cfg.assets.artalk_css) : Promise.resolve(),
        cfg.assets.artalk_js ? dragonfly.getScript(cfg.assets.artalk_js) : Promise.resolve()
      ])
    }
    if (signal.aborted || !wrap.isConnected || typeof window.Artalk?.init !== 'function') return

    const opt = cfg.artalk?.option || {}
    if (cfg.artalk?.vote && !pageKeyOverride && !wrap.previousElementSibling?.classList.contains('artalk-vote')) {
      const vote = document.createElement('div')
      vote.className = 'artalk-vote'
      vote.innerHTML = `<span class="artalk-page-vote-up">${renderIcon(ICON_THUMBS_UP, 'fas fa-thumbs-up', 'aria-hidden="true"')}<span class="artalk-page-vote-up-count"></span></span><span class="artalk-page-vote-down">${renderIcon(ICON_THUMBS_DOWN, 'fas fa-thumbs-down', 'aria-hidden="true"')}<span class="artalk-page-vote-down-count"></span></span>`
      wrap.before(vote)
    }

    let instance = window.Artalk.init({
      el: wrap,
      server: cfg.artalk?.server || '',
      site: cfg.artalk?.site || '',
      darkMode: document.documentElement.getAttribute('data-theme') === 'dark',
      pvEl: '#ArtalkPV',
      countEl: '#ArtalkCount',
      pageVote: Boolean(cfg.artalk?.vote && !pageKeyOverride),
      ...opt,
      pageKey: pageKeyOverride || opt.pageKey || location.pathname
    })

    if (GLOBAL_CONFIG.lightbox !== 'null') {
      instance.on('list-loaded', () => {
        instance?.ctx?.get('list')?.getCommentNodes?.().forEach(comment => {
          const content = comment.getRender().$content
          if (content) dragonfly.loadLightbox(content.querySelectorAll('img:not([atk-emoticon])'))
        })
      })
    }

    const destroy = () => {
      activeCleanups.delete(destroy)
      if (instance) {
        instance.destroy()
        instance = null
      }
    }
    activeCleanups.add(destroy)
    dragonfly.addPageFn('themeChange', theme => {
      if (instance) instance.setDarkMode(theme === 'dark')
    }, 'artalk')
    dragonfly.addGlobalFn('pageCleanup', destroy, 'destroyArtalk')
  }

  const mountTwikoo = async (cfg, signal, scopeRoot = document, pageKeyOverride = '') => {
    const wrap = scopeRoot.querySelector('#twikoo-wrap')
    if (!wrap || !wrap.isConnected || signal.aborted) return
    if (typeof window.twikoo?.init !== 'function' && cfg.assets.twikoo) {
      await dragonfly.getScript(cfg.assets.twikoo)
    }
    if (signal.aborted || !wrap.isConnected || typeof window.twikoo?.init !== 'function') return

    const opt = cfg.twikoo?.option || {}
    window.twikoo.init({
      el: wrap,
      envId: cfg.twikoo?.env_id || '',
      region: cfg.twikoo?.region || undefined,
      onCommentLoaded: () => {
        if (GLOBAL_CONFIG.lightbox !== 'null') {
          dragonfly.loadLightbox(scopeRoot.querySelectorAll('#twikoo .tk-content img:not(.tk-owo-emotion)'))
        }
      },
      ...opt,
      path: pageKeyOverride || opt.path || location.pathname
    })

    if (cfg.count && !pageKeyOverride && GLOBAL_CONFIG_SITE.pageType === 'post') {
      const countEl = document.getElementById('twikoo-count')
      if (countEl && typeof window.twikoo.getCommentsCount === 'function') {
        window.twikoo.getCommentsCount({
          envId: cfg.twikoo?.env_id || '',
          region: cfg.twikoo?.region || undefined,
          urls: [location.pathname],
          includeReply: false
        }).then(res => {
          if (!signal.aborted && countEl.isConnected && res?.[0]) countEl.textContent = res[0].count
        }).catch(err => console.error('[twikoo]', err))
      }
    }
  }

  let cachedWalineInit = null
  const mountWaline = async (cfg, signal, scopeRoot = document, pageKeyOverride = '') => {
    const wrap = scopeRoot.querySelector('#waline-wrap')
    if (!wrap || !wrap.isConnected || signal.aborted) return
    if (!cachedWalineInit) {
      const [, mod] = await Promise.all([
        cfg.assets.waline_css ? dragonfly.getCSS(cfg.assets.waline_css) : Promise.resolve(),
        cfg.assets.waline_js ? import(/* @vite-ignore */ cfg.assets.waline_js) : Promise.resolve(null)
      ])
      cachedWalineInit = mod?.init || (typeof window.Waline !== 'undefined' ? window.Waline.init : null)
    }
    if (signal.aborted || !wrap.isConnected || typeof cachedWalineInit !== 'function') return

    const opt = cfg.waline?.option || {}
    const waline = cachedWalineInit({
      el: wrap,
      serverURL: cfg.waline?.server_url || '',
      pageview: (cfg.lazyload || pageKeyOverride) ? false : Boolean(cfg.waline?.pageview),
      dark: 'html[data-theme="dark"]',
      comment: (cfg.lazyload || pageKeyOverride) ? false : Boolean(cfg.count),
      ...opt,
      path: pageKeyOverride || opt.path || location.pathname
    })

    let lbObserver = null
    if (GLOBAL_CONFIG.lightbox !== 'null') {
      lbObserver = new MutationObserver(mutations => {
        const imgs = []
        mutations.forEach(m => m.addedNodes.forEach(node => {
          if (node.nodeType !== 1) return
          const found = node.matches?.('img') ? [node] : node.querySelectorAll('img')
          found.forEach(img => {
            if (img.closest('.wl-content') && !img.classList.contains('wl-emoji')) imgs.push(img)
          })
        }))
        if (imgs.length) dragonfly.loadLightbox(imgs)
      })
      lbObserver.observe(wrap, { childList: true, subtree: true })
    }

    let destroyed = false
    const destroy = () => {
      if (destroyed) return
      destroyed = true
      activeCleanups.delete(destroy)
      lbObserver?.disconnect()
      waline?.destroy?.()
    }
    activeCleanups.add(destroy)
    dragonfly.addGlobalFn('pageCleanup', destroy, 'waline')
  }

  const mountProvider = (name, cfg, signal, scopeRoot, pageKeyOverride) => {
    const fn = name === 'Artalk'
      ? mountArtalk
      : (name === 'Twikoo' ? mountTwikoo : (name === 'Waline' ? mountWaline : null))
    if (!fn) return
    fn(cfg, signal, scopeRoot, pageKeyOverride).catch(err => console.error(`[comments:${name}]`, err))
  }

  const mountCommentRoot = (commentRoot, { pageKey = '', immediate = false } = {}) => {
    if (!commentRoot || commentRoot.dataset.dfCommentsMounted === '1') return
    const marker = commentRoot.querySelector('script[data-comments-config]')
    if (!marker) return
    let cfg
    try { cfg = JSON.parse(marker.dataset.commentsConfig || '{}') } catch { return }
    const providers = Array.isArray(cfg.use) ? cfg.use : []
    if (!providers.length) return
    commentRoot.dataset.dfCommentsMounted = '1'
    const signal = dragonfly.pageSignal
    const loaded = new Set()

    const loadNamed = name => {
      if (loaded.has(name)) return
      loaded.add(name)
      mountProvider(name, cfg, signal, commentRoot, pageKey)
    }

    const wrapFor = name => commentRoot.querySelector(`#${name.toLowerCase()}-wrap`)
    const primary = providers[0]
    if (cfg.lazyload && !immediate) {
      observeOnce(wrapFor(primary) || commentRoot, () => loadNamed(primary))
    } else {
      loadNamed(primary)
    }

    const switchBtn = commentRoot.querySelector('#switch-btn')
    if (switchBtn && providers.length > 1) {
      dragonfly.addPageEventListener(switchBtn, 'click', () => {
        const checked = commentRoot.classList.toggle('move')
        switchBtn.setAttribute('aria-checked', checked ? 'true' : 'false')
        if (checked) loadNamed(providers[1])
      })
    }
  }

  window.shuoshuoComment = {
    destroyComments: runActiveCleanups,
    loadComment: (container, key) => {
      const commentRoot = container?.querySelector?.('#post-comment')
      if (commentRoot) mountCommentRoot(commentRoot, { pageKey: key, immediate: true })
    }
  }

  const init = () => {
    const commentRoot = document.getElementById('post-comment')
    if (commentRoot) mountCommentRoot(commentRoot)
  }

  dragonfly.addAppEventListener(document, 'theme:page-load', init)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true })
  else init()
})()
