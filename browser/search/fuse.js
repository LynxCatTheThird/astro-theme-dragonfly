// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
import { mountSearchController } from './dialog.js'
import { createFuseIndex, searchFuseIndex, getFuseFacets } from './fuse-core.js'

const initFuseSearch = () => {
  const initialConfig = GLOBAL_CONFIG.fuse
  if (!initialConfig) return

  let bundle = null

  mountSearchController({
    name: 'fuse',
    config: initialConfig,
    debounceMs: 100,
    load: async () => {
      const cfg = GLOBAL_CONFIG.fuse || initialConfig
      const response = await fetch(cfg.path)
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      const docs = await response.json()
      bundle = createFuseIndex(Array.isArray(docs) ? docs : [], {
        threshold: cfg.threshold ?? 0.35,
        minMatchCharLength: cfg.min_match_char_length ?? 1,
        useExtendedSearch: cfg.use_extended_search ?? true
      })
      return getFuseFacets(bundle)
    },
    search: (query, { category, tag }) => {
      const cfg = GLOBAL_CONFIG.fuse || initialConfig
      const items = searchFuseIndex(bundle, query, {
        topN: cfg.top_n_per_article ?? 1,
        subResultsLimit: cfg.sub_results ?? 3,
        category,
        tag,
        origin: location.origin
      })
      return {
        total: items.length,
        getPage: (start, end) => items.slice(start, end)
      }
    }
  })
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFuseSearch, { once: true })
else initFuseSearch()
