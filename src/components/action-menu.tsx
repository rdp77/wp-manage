import { EllipsisIcon } from 'lucide-react'
import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export type MenuAction = {
  label: string
  /** Asks first, and says what happens. */
  confirm?: string
  destructive?: boolean
  run: () => void
}

/** The less common actions of one item in a list. */
export function ActionMenu({
  name,
  actions,
  disabled,
}: {
  /** Of the item, for screen readers. */
  name: string
  actions: MenuAction[]
  disabled: boolean
}) {
  const [asked, setAsked] = useState<MenuAction | null>(null)
  // The text stays while the dialog fades out.
  const [open, setOpen] = useState(false)
  if (!actions.length) return null

  const choose = (action: MenuAction) => {
    if (!action.confirm) return action.run()
    setAsked(action)
    setOpen(true)
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={disabled}
              aria-label={`More actions for ${name}`}
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          {actions.map((action) => (
            <DropdownMenuItem
              key={action.label}
              variant={action.destructive ? 'destructive' : 'default'}
              onClick={() => choose(action)}
            >
              {action.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asked?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              {name}. {asked?.confirm}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={asked?.destructive ? 'destructive' : 'default'}
              onClick={() => {
                setOpen(false)
                asked?.run()
              }}
            >
              {asked?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
