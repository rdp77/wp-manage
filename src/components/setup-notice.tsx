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
          Cek lagi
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
      title="Perlu WP Manage Connector versi terbaru"
      action={<ConnectorDownload />}
      onRetry={onRetry}
    >
      Dibutuhkan untuk {feature}. Unduh, lalu unggah di wp-admin lewat Plugins,
      Add New, Upload Plugin. Kalau versi lama sudah terpasang, pilih "Replace
      current with uploaded". Versi 1.6.0 ke atas cukup diupdate dari menu
      Update.
    </SetupNotice>
  )
}
