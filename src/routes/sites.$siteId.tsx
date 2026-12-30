import { createFileRoute } from '@tanstack/react-router'
import { api } from '@/api'
import { installedContentPlugins } from '@/installed-plugins'
import type { Overview, SiteView } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId')({
  loader: async ({ params: { siteId } }) => {
    const [site, overview] = await Promise.all([
      api<SiteView>('GET', `/sites/${siteId}`),
      api<Overview>('GET', '/overview'),
    ])
    const status = overview[Number(siteId)]?.status?.data
    return { ...site, contentPlugins: installedContentPlugins(status) }
  },
})
