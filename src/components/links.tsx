import type { VariantProps } from 'class-variance-authority'
import { cn } from 'cn'
import { DownloadIcon, ExternalLinkIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { buttonVariants } from '@/components/ui/button'

const newTab = { target: '_blank', rel: 'noreferrer' }

/** A link in text to a page outside this app. */
export function TextLink({
  href,
  children,
}: {
  href: string
  children: ReactNode
}) {
  return (
    <a
      href={href}
      {...newTab}
      className="wrap-anywhere underline-offset-4 hover:underline"
    >
      {children}
    </a>
  )
}

/** A link that looks like a button, to a page outside this app. */
export function ButtonLink({
  href,
  variant = 'outline',
  children,
}: VariantProps<typeof buttonVariants> & {
  href: string
  children: ReactNode
}) {
  return (
    <a href={href} {...newTab} className={cn(buttonVariants({ variant }))}>
      {children}
      <ExternalLinkIcon data-icon="inline-end" />
    </a>
  )
}

export function ConnectorDownload() {
  return (
    <a href="/api/connector.zip" download className={cn(buttonVariants())}>
      <DownloadIcon data-icon="inline-start" />
      Download connector
    </a>
  )
}
