// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
import { mountSearchController } from './dialog.js'
import { createMiniSearchIndex, searchMiniIndex, getMiniSearchFacets } from './minisearch-core.js'

const initMiniSearch = () => {
  const initialConfig = GLOBAL_CONFIG.minisearch
  if (!initialConfig) return

  let index = null

  mountSearchController({
    name: 'minisearch',
    config: initialConfig,
    debounceMs: 100,
    load: async () => {
      const cfg = GLOBAL_CONFIG.minisearch || initialConfig
      const response = await fetch(cfg.path)
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      const docs = await response.json()
      index = createMiniSearchIndex(Array.isArray(docs) ? docs : [])
      return getMiniSearchFacets(index)
    },
    search: (query, { category, tag }) => {
      const cfg = GLOBAL_CONFIG.minisearch || initialConfig
      const items = searchMiniIndex(index, query, {
        topN: cfg.top_n_per_article ?? 1,
        subResultsLimit: cfg.sub_results ?? 3,
        fuzzyDistance: cfg.fuzzy_distance ?? 1,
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

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMiniSearch, { once: true })
else initMiniSearch()
