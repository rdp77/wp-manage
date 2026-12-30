import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { api } from '@/api'
import { ActivityList } from '@/components/activity-list'
import { Page } from '@/components/page'
import { Card, CardContent } from '@/components/ui/card'
import type { Activity } from '../../shared/types'

const LIMIT = 200

export const Route = createFileRoute('/sites/$siteId/activity')({
  loader: ({ params }) =>
    api<Activity[]>('GET', `/sites/${params.siteId}/activities?limit=${LIMIT}`),
  component: ActivityPage,
})
const siteRoute = getRouteApi('/sites/$siteId')

function ActivityPage() {
  const site = siteRoute.useLoaderData()
  const activities = Route.useLoaderData()
  return (
    <Page
      title="Change history"
      description={`${site.name}. The latest ${LIMIT}, only those made through this app.`}
    >
      <Card>
        <CardContent>
          <ActivityList activities={activities} />
        </CardContent>
      </Card>
    </Page>
  )
}
