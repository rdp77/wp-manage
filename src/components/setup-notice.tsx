import type { ReactNode } from 'react'
import { ConnectorDownload } from '@/components/links'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'

/** Says what a site still needs for a feature, and how to add it. */
export function SetupNotice({
  title,
  action,
  onRetry,
  children,
}: {
  title: string
  action: ReactNode
  onRetry: () => unknown
  children: ReactNode
}) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center">
        {action}
        <Button variant="outline" onClick={onRetry}>
          Check again
        </Button>
      </EmptyContent>
    </Empty>
  )
}

export function ConnectorNotice({
  feature,
  onRetry,
}: {
  feature: string
  onRetry: () => unknown
}) {
  return (
    <SetupNotice
      title="The latest WP Manage Connector is needed"
      action={<ConnectorDownload />}
      onRetry={onRetry}
    >
      Needed for {feature}. Download it, then upload it in wp-admin under
      Plugins, Add New, Upload Plugin. If an older version is installed, choose
      "Replace current with uploaded". From version 1.6.0 on, you can update it
      on the Updates page.
    </SetupNotice>
  )
}
