import { resolveLangFromPathname } from '@dragonfly/core/config.mjs'
import { buildSearchJsonResponse } from '@dragonfly/core/routes.mjs'

export async function GET (context: { url: URL }) {
  const lang = resolveLangFromPathname(context.url.pathname)
  return buildSearchJsonResponse(lang)
}
