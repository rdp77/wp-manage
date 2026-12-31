import { CircleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'

/** Says why a plugin cannot work now. The reason comes from the plugin. */
export function PluginProblem({
  plugin,
  children,
}: {
  plugin: string
  children: string
}) {
  if (!children) return null
  return (
    <PluginWarning title={`${plugin} cannot write yet`}>
      {children} Fix it in the settings of {plugin}.
    </PluginWarning>
  )
}

export function PluginWarning({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <Alert>
      <CircleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="wrap-break-word">
        {children}
      </AlertDescription>
    </Alert>
  )
}

/** Shows what a plugin is doing in the background. */
export function PluginActivity({
  title,
  children,
}: {
  title: string | null
  children?: string
}) {
  return (
    <div role="status" className="empty:hidden">
      {title && (
        <Alert>
          <Spinner />
          <AlertTitle className="wrap-anywhere">{title}</AlertTitle>
          {children && <AlertDescription>{children}</AlertDescription>}
        </Alert>
      )}
    </div>
  )
}
