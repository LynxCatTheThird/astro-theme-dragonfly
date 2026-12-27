import { getLocaleData } from '@dragonfly/core/content.mjs'
import { fullUrlFor, getBaseConfig } from '@dragonfly/core/config.mjs'

export async function GET () {
  const { i18n } = getBaseConfig()
  const localeCodes = i18n.enable ? i18n.locales.map((l: any) => l.code) : [i18n.defaultLang]
  const urls = new Set<string>()
  const addUrl = (p: string) => urls.add(encodeURI(fullUrlFor(p)))

  for (const code of localeCodes) {
    const data = await getLocaleData(code)
    const pref = data.prefix
    addUrl(`/${pref}`)
    addUrl(`/${pref}categories/`)
    addUrl(`/${pref}tags/`)
    addUrl(`/${pref}archives/`)
    for (const p of data.pages) {
      if (!p.hidden && !p.encrypted) addUrl(p.url)
    }
    for (const d of data.docs) {
      if (d.showInSitemap && !d.encrypted && !d.hidden) addUrl(d.url)
    }
    for (const c of data.categories) addUrl(c.url)
    for (const t of data.tags) addUrl(t.url)
  }
  return new Response([...urls].sort().join('\n') + '\n', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  })
}
