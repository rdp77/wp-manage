import { createFileRoute } from '@tanstack/react-router'
import { api } from '@/api'
import type { SiteView } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId')({
  loader: ({ params }) => api<SiteView>('GET', `/sites/${params.siteId}`),
})
