import { resolveLangFromPathname } from '@dragonfly/core/config.mjs'
import { buildAtomResponse } from '@dragonfly/core/routes.mjs'

export async function GET (context: { url: URL }) {
  const lang = resolveLangFromPathname(context.url.pathname)
  return buildAtomResponse(lang)
}
