// SPDX-License-Identifier: Apache-2.0
// Dragonfly 统一评论运行时（Artalk / Twikoo / Waline，支持懒加载、双评论切换、暗色同步与灯箱联动）。

(() => {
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

  const mountArtalk = async (cfg, signal) => {
    const wrap = document.getElementById('artalk-wrap')
    if (!wrap || !wrap.isConnected || signal.aborted) return
    if (typeof window.Artalk?.init !== 'function') {
      await Promise.all([
        cfg.assets.artalk_css ? dragonfly.getCSS(cfg.assets.artalk_css) : Promise.resolve(),
        cfg.assets.artalk_js ? dragonfly.getScript(cfg.assets.artalk_js) : Promise.resolve()
      ])
    }
    if (signal.aborted || !wrap.isConnected || typeof window.Artalk?.init !== 'function') return

    const opt = cfg.artalk?.option || {}
    if (cfg.artalk?.vote && !wrap.previousElementSibling?.classList.contains('artalk-vote')) {
      const vote = document.createElement('div')
      vote.className = 'artalk-vote'
      vote.innerHTML = '<span class="artalk-page-vote-up"><i class="fas fa-thumbs-up" aria-hidden="true"></i><span class="artalk-page-vote-up-count"></span></span><span class="artalk-page-vote-down"><i class="fas fa-thumbs-down" aria-hidden="true"></i><span class="artalk-page-vote-down-count"></span></span>'
      wrap.before(vote)
    }

    let instance = window.Artalk.init({
      el: wrap,
      server: cfg.artalk?.server || '',
      site: cfg.artalk?.site || '',
      darkMode: document.documentElement.getAttribute('data-theme') === 'dark',
      pvEl: '#ArtalkPV',
      countEl: '#ArtalkCount',
      pageVote: Boolean(cfg.artalk?.vote),
      ...opt,
      pageKey: opt.pageKey || location.pathname
    })

    if (GLOBAL_CONFIG.lightbox !== 'null') {
      instance.on('list-loaded', () => {
        instance?.ctx?.get('list')?.getCommentNodes?.().forEach(comment => {
          const content = comment.getRender().$content
          if (content) dragonfly.loadLightbox(content.querySelectorAll('img:not([atk-emoticon])'))
        })
      })
    }

    dragonfly.addPageFn('themeChange', theme => {
      if (instance) instance.setDarkMode(theme === 'dark')
    }, 'artalk')
    dragonfly.addGlobalFn('pageCleanup', () => {
      if (instance) {
        instance.destroy()
        instance = null
      }
    }, 'destroyArtalk')
  }

  const mountTwikoo = async (cfg, signal) => {
    const wrap = document.getElementById('twikoo-wrap')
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
          dragonfly.loadLightbox(document.querySelectorAll('#twikoo .tk-content img:not(.tk-owo-emotion)'))
        }
      },
      ...opt,
      path: opt.path || location.pathname
    })

    if (cfg.count && GLOBAL_CONFIG_SITE.pageType === 'post') {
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
  const mountWaline = async (cfg, signal) => {
    const wrap = document.getElementById('waline-wrap')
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
      pageview: cfg.lazyload ? false : Boolean(cfg.waline?.pageview),
      dark: 'html[data-theme="dark"]',
      comment: cfg.lazyload ? false : Boolean(cfg.count),
      ...opt,
      path: opt.path || location.pathname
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
    dragonfly.addGlobalFn('pageCleanup', () => {
      if (destroyed) return
      destroyed = true
      lbObserver?.disconnect()
      waline?.destroy?.()
    }, 'waline')
  }

  const mountProvider = (name, cfg, signal) => {
    const fn = name === 'Artalk'
      ? mountArtalk
      : (name === 'Twikoo' ? mountTwikoo : (name === 'Waline' ? mountWaline : null))
    if (!fn) return
    fn(cfg, signal).catch(err => console.error(`[comments:${name}]`, err))
  }

  const init = () => {
    const marker = document.querySelector('#post-comment script[data-comments-config]')
    if (!marker) return
    let cfg
    try { cfg = JSON.parse(marker.dataset.commentsConfig || '{}') } catch { return }
    const providers = Array.isArray(cfg.use) ? cfg.use : []
    if (!providers.length) return
    const signal = dragonfly.pageSignal
    const loaded = new Set()

    const loadNamed = name => {
      if (loaded.has(name)) return
      loaded.add(name)
      mountProvider(name, cfg, signal)
    }

    const wrapFor = name => document.getElementById(`${name.toLowerCase()}-wrap`)
    const primary = providers[0]
    if (cfg.lazyload) {
      observeOnce(wrapFor(primary) || document.getElementById('post-comment'), () => loadNamed(primary))
    } else {
      loadNamed(primary)
    }

    const switchBtn = document.getElementById('switch-btn')
    if (switchBtn && providers.length > 1) {
      const commentWrap = document.querySelector('#post-comment .comment-wrap')
      dragonfly.addPageEventListener(switchBtn, 'click', () => {
        const checked = switchBtn.classList.toggle('move')
        switchBtn.setAttribute('aria-checked', checked ? 'true' : 'false')
        commentWrap?.classList.toggle('second', checked)
        if (checked) loadNamed(providers[1])
      })
    }
  }

  dragonfly.addAppEventListener(document, 'theme:page-load', init)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true })
  else init()
})()
