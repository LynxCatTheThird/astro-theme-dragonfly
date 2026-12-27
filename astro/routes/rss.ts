import rss from '@astrojs/rss'
import { fullUrlFor, getLocaleBundle, resolveLangFromPathname } from '@dragonfly/core/config.mjs'
import { buildRssItems } from '@dragonfly/core/routes.mjs'

export async function GET (context: { url: URL }) {
  const lang = resolveLangFromPathname(context.url.pathname)
  const { site, prefix } = getLocaleBundle(lang)
  const items = await buildRssItems(lang)
  return rss({
    title: site.title,
    description: site.description,
    site: fullUrlFor(`/${prefix}`),
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: `<language>${lang}</language><atom:link href="${fullUrlFor(`/${prefix}rss2.xml`)}" rel="self" type="application/rss+xml" />`,
    items
  })
}
