import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'

/** A list that stays closed until its button is pressed. */
export function Details({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <Collapsible className="flex flex-col items-start gap-3">
      <CollapsibleTrigger render={<Button variant="outline" size="sm" />}>
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="w-full">
        <ul className="flex flex-col gap-3 text-sm">{children}</ul>
      </CollapsibleContent>
    </Collapsible>
  )
}
