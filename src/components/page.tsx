import type { ErrorComponentProps } from '@tanstack/react-router'
import { useRouter } from '@tanstack/react-router'
import { CircleAlertIcon } from 'lucide-react'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { errorMessage } from '@/api'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

/**
 * The scrolling area of every page except the chat. `relative` keeps hidden
 * text (`sr-only`) inside it, which otherwise gives the window a second scrollbar.
 */
function ScrollArea({ children }: { children: ReactNode }) {
  return <div className="relative h-full overflow-y-auto">{children}</div>
}

export function Page({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <ScrollArea>
      <div className="mx-auto flex max-w-4xl flex-col gap-6 p-4 md:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="wrap-break-word font-semibold text-2xl">{title}</h1>
            {description && (
              <p className="wrap-break-word text-muted-foreground text-sm">
                {description}
              </p>
            )}
          </div>
          {actions}
        </div>
        {children}
      </div>
    </ScrollArea>
  )
}

/** With `onRetry` it has a button to try again. */
export function ErrorNote({
  children,
  onRetry,
}: {
  children: ReactNode
  onRetry?: () => void
}) {
  if (!children) return null
  const note = (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle>Failed</AlertTitle>
      <AlertDescription className="wrap-break-word">
        {children}
      </AlertDescription>
    </Alert>
  )
  if (!onRetry) return note
  return (
    <div className="flex flex-col items-start gap-3">
      {note}
      <Button variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}

/** A button that asks for confirmation first. */
export function ConfirmButton({
  title,
  description,
  confirmLabel,
  destructive,
  onConfirm,
  ...props
}: ComponentProps<typeof Button> & {
  title: string
  description: string
  confirmLabel: string
  destructive?: boolean
  onConfirm: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button {...props} />} />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? 'destructive' : 'default'}
            onClick={() => {
              setOpen(false)
              onConfirm()
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function LoadError({ error }: ErrorComponentProps) {
  const router = useRouter()
  return (
    <Page title="The page could not be loaded">
      <ErrorNote onRetry={() => router.invalidate()}>
        {errorMessage(error)}
      </ErrorNote>
    </Page>
  )
}

export function Loading() {
  return (
    <ScrollArea>
      <div
        role="status"
        aria-label="Loading"
        className="mx-auto flex max-w-4xl flex-col gap-6 p-4 md:p-8"
      >
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    </ScrollArea>
  )
}

export function NotFound() {
  return (
    <Page title="Page not found">
      <p>Go back to the list of sites with the menu above.</p>
    </Page>
  )
}
