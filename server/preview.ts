import type { PagePreview } from '../shared/types.ts'
import { getStatus } from './connector.ts'
import { callElementor } from './elementor.ts'
import { withTools } from './mcp.ts'
import type { Site } from './schema.ts'
import { WordPressError } from './wordpress.ts'

/** Asks Elementor for a public link to the page as it is now, live or not. */
const createLink = (site: Site, postId: number) =>
  withTools(site, async (tools) => {
    const link = await callElementor<{ url: string; edit_url: string }>(
      tools,
      'create-preview-link',
      { post_id: postId },
    )
    const url = URL.parse(link.url)
    if (url?.origin !== new URL(site.url).origin)
      throw new WordPressError('The preview link points to another site.')
    // Makes the connector correct what Elementor shows.
    url.searchParams.set('wpmc_preview', '1')
    return { url: url.href, editUrl: link.edit_url }
  })

/** Older connectors do not correct the preview, and could show visitors its changes. */
async function assertConnector(site: Site) {
  const status = await getStatus(site)
  if (!status?.plugins.some((plugin) => plugin.self && plugin.canUpdate))
    throw new WordPressError(
      'The preview needs WP Manage Connector 1.6.0 or newer. Install the latest version from the Updates page.',
    )
}

/**
 * Many sites forbid other pages to show them in a frame, so the app loads the
 * page itself. The browser must show it in a sandbox, apart from this app.
 */
export async function getPreview(
  site: Site,
  postId: number,
): Promise<PagePreview> {
  await assertConnector(site)
  const { url, editUrl } = await createLink(site, postId)
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null)
  if (!response?.ok)
    throw new WordPressError(
      `The preview did not load${response ? ` (HTTP ${response.status})` : ''}. Reload it.`,
    )
  // Links open in a new tab, which the sandbox blocks: they would leave the preview.
  const base = `<base href="${site.url}/" target="_blank">`
  const html = (await response.text()).replace(
    /<head[^>]*>/i,
    (head) => head + base,
  )
  return { url, editUrl, html }
}
