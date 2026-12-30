import { CircleAlertIcon } from 'lucide-react'
import { TextLink } from '@/components/links'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { BackupProgram } from '../../shared/types'

export const PROGRAMS = {
  lzma: {
    name: '7-Zip',
    url: 'https://www.7-zip.org',
    install: 'sudo apt install 7zip',
  },
  zpaq: {
    name: 'zpaq',
    url: 'https://mattmahoney.net/dc/zpaq.html',
    install: 'sudo apt install zpaq',
  },
} as const

/** Says how to install the programs that some compressions need. */
export function MissingPrograms({
  title,
  programs,
  onRetry,
}: {
  title: string
  programs: BackupProgram[]
  onRetry: () => unknown
}) {
  if (!programs.length) return null
  return (
    <Alert>
      <CircleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        {programs.map((program) => {
          const { name, url, install } = PROGRAMS[program]
          return (
            <p key={program} className="wrap-anywhere">
              <TextLink href={url}>{name}</TextLink> is not installed on this
              computer. On Ubuntu: <code>{install}</code>
            </p>
          )
        })}
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Check again
        </Button>
      </AlertDescription>
    </Alert>
  )
}
