import { Link } from '@tanstack/react-router'
import { EyeIcon, HistoryIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { ConfirmButton } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { ChatSummary, SiteView } from '../../shared/types'

export function ChatHeader({
  site,
  chats,
  open,
  running,
  onNew,
  onDelete,
  onPreview,
}: {
  site: SiteView
  chats: ChatSummary[]
  /** Whether a chat is open, or a new one is about to start. */
  open: boolean
  running: boolean
  onNew: () => void
  onDelete: () => void
  /** Only when there is a page to show. */
  onPreview?: () => void
}) {
  const siteId = String(site.id)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="min-w-0 truncate font-semibold">Prompt: {site.name}</h1>
      <div className="flex flex-wrap gap-2">
        {onPreview && (
          <Button
            variant="outline"
            size="sm"
            className="lg:hidden"
            onClick={onPreview}
          >
            <EyeIcon data-icon="inline-start" />
            Pratinjau
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" />}
            disabled={chats.length === 0}
          >
            <HistoryIcon data-icon="inline-start" />
            Riwayat
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuGroup>
              {chats.map((item) => (
                <DropdownMenuItem
                  key={item.id}
                  render={
                    <Link
                      to="/sites/$siteId/prompt"
                      params={{ siteId }}
                      search={{ chat: item.id }}
                    />
                  }
                >
                  <span className="truncate">{item.title}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {open && (
          <>
            <Button variant="outline" size="sm" onClick={onNew}>
              <PlusIcon data-icon="inline-start" />
              Baru
            </Button>
            <ConfirmButton
              variant="ghost"
              size="icon-sm"
              aria-label="Hapus percakapan"
              disabled={running}
              title="Hapus percakapan ini?"
              description="Perubahan yang sudah dibuat di situs tetap ada."
              confirmLabel="Hapus"
              destructive
              onConfirm={onDelete}
            >
              <Trash2Icon />
            </ConfirmButton>
          </>
        )}
      </div>
    </div>
  )
}
