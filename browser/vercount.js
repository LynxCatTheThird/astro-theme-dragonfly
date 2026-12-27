// SPDX-License-Identifier: Apache-2.0
// Dragonfly Vercount 访客统计运行时（支持全站 UV/PV 与文章页 PV，适配 ClientRouter 切页）。

(() => {
  const runCounter = async () => {
    if (!/^https?:$/.test(location.protocol)) return
    const marker = document.querySelector('script[data-vercount-config]')
    if (!marker) return
    let cfg
    try { cfg = JSON.parse(marker.dataset.vercountConfig || '{}') } catch { return }
    const api = cfg.api_url
    const ids = cfg.ids || {}
    if (!api || !Object.keys(ids).length) return

    const targets = Object.entries(ids)
      .map(([key, id]) => [key, document.getElementById(id)])
      .filter(([, el]) => Boolean(el))
    if (!targets.length) return

    const pageSignal = dragonfly.pageSignal
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    pageSignal.addEventListener('abort', onAbort, { once: true })
    const timeoutMs = Math.max(1000, Number(cfg.timeout) || 5000)
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const cookie = 'vercount_uv_' + location.host.replace(/[^a-zA-Z0-9_-]/g, '_')
      const isNewUv = !document.cookie.split(';').some(entry => entry.trim() === cookie + '=1')
      if (isNewUv) document.cookie = cookie + '=1; path=/; max-age=31536000; samesite=lax'
      const response = await fetch(api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: location.href, isNewUv }),
        signal: controller.signal
      })
      if (!response.ok) throw new Error(`Counter request failed: ${response.status}`)
      const result = await response.json()
      if (result.status !== 'success') throw new Error(result.message || 'Counter response failed')
      for (const [key, el] of targets) {
        if (el.isConnected) el.textContent = result.data?.[key] ?? '—'
      }
    } catch (error) {
      if (!pageSignal.aborted) {
        console.warn('[visitor_counter]', error)
        for (const [, el] of targets) {
          if (el.isConnected) el.textContent = '—'
        }
      }
    } finally {
      clearTimeout(timer)
      pageSignal.removeEventListener('abort', onAbort)
    }
  }

  dragonfly.addAppEventListener(document, 'theme:page-load', runCounter)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', runCounter, { once: true })
  else runCounter()
})()
