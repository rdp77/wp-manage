import { Link } from '@tanstack/react-router'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

type Chat = { id: number; title: string; siteId: number; siteName?: string }

/** Shows nothing when there are no chats yet. */
export function RecentChats({ chats }: { chats: Chat[] }) {
  if (!chats.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent prompts</CardTitle>
        <CardDescription>
          Open one to continue the conversation.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-3">
          {chats.map((chat) => (
            <li key={chat.id} className="flex flex-col">
              <Link
                to="/sites/$siteId/prompt"
                params={{ siteId: String(chat.siteId) }}
                search={{ chat: chat.id }}
                className="truncate font-medium underline-offset-4 hover:underline"
              >
                {chat.title}
              </Link>
              {chat.siteName && (
                <span className="truncate text-muted-foreground text-sm">
                  {chat.siteName}
                </span>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
