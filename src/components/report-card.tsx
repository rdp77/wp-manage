import type { ReactNode } from 'react'
import type { Loaded } from '@/api'
import { ErrorNote } from '@/components/page'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { PluginReport } from '../../shared/types'

export const isMissing = (
  result: Loaded<PluginReport<unknown>>,
  what: 'connector' | 'plugin',
) =>
  result !== null &&
  'data' in result &&
  'missing' in result.data &&
  result.data.missing === what

/** Shows nothing when the site lacks the plugin, or a connector that knows it. */
export function ReportCard<T>({
  title,
  description,
  result,
  onRetry,
  children,
}: {
  title: string
  description: string
  result: Loaded<PluginReport<T>>
  onRetry: () => void
  children: (report: T) => ReactNode
}) {
  if (isMissing(result, 'plugin') || isMissing(result, 'connector')) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      {result && 'data' in result && 'report' in result.data ? (
        children(result.data.report)
      ) : (
        <CardContent>
          {result && 'error' in result ? (
            <ErrorNote onRetry={onRetry}>{result.error}</ErrorNote>
          ) : (
            <div role="status" aria-label={`Loading ${title}`}>
              <Skeleton className="h-24" />
            </div>
          )}
        </CardContent>
      )}
    </Card>
  )
}
