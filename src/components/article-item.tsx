import type { ReactNode } from 'react'
import { TextLink } from '@/components/links'
import { Badge } from '@/components/ui/badge'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@/components/ui/item'
import { formatArticleSearch } from '@/format'
import type { Article, ArticleSearch } from '../../shared/types'

const POST_STATUS: Record<string, string> = {
  publish: 'published',
  future: 'scheduled',
  draft: 'draft',
  pending: 'pending review',
  private: 'private',
  trash: 'in the trash',
}

/** A keyword or video, with its status and the articles written from it. */
export function ArticleItem({
  title,
  status,
  failed,
  message,
  articles,
  select,
  action,
  children,
}: {
  title: string
  status: string
  failed: boolean
  message: string
  articles: (Article & { language?: string; google?: ArticleSearch | null })[]
  /** A checkbox in front. */
  select?: ReactNode
  action: ReactNode
  /** More about it, below. */
  children?: ReactNode
}) {
  return (
    <Item variant="outline" role="listitem">
      {select}
      <ItemContent className="min-w-48">
        <ItemTitle className="flex-wrap">
          <span className="wrap-anywhere">{title}</span>
          <Badge variant={failed ? 'destructive' : 'outline'}>{status}</Badge>
        </ItemTitle>
        {message && <ItemDescription>{message}</ItemDescription>}
        {articles.map((article) => (
          <p key={article.id} className="text-sm">
            <TextLink href={article.editUrl ?? article.url}>
              {article.title || 'Untitled'}
            </TextLink>{' '}
            <span className="text-muted-foreground">
              ({article.language && `${article.language.toUpperCase()}, `}
              {POST_STATUS[article.status] ?? article.status})
              {article.google && (
                <span className="block">
                  {formatArticleSearch(article.google)}
                </span>
              )}
            </span>
          </p>
        ))}
      </ItemContent>
      {action && <ItemActions>{action}</ItemActions>}
      {children}
    </Item>
  )
}
