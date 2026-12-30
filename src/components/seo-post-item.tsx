import { TextLink } from '@/components/links'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Item, ItemContent, ItemTitle } from '@/components/ui/item'
import { Textarea } from '@/components/ui/textarea'
import type { SeoFields, SeoPost } from '../../shared/types'

/** Content with its current SEO texts, or with a proposal to edit. */
export function SeoPostItem({
  post,
  draft,
  saved,
  error,
  selected,
  disabled,
  onSelect,
  onEdit,
}: {
  post: SeoPost
  draft?: SeoFields
  saved: boolean
  error?: string
  selected: boolean
  disabled: boolean
  onSelect: (selected: boolean) => void
  onEdit: (draft: SeoFields) => void
}) {
  return (
    <Item variant="outline" role="listitem" className="items-start">
      <Checkbox
        aria-label={`Select ${post.title}`}
        checked={selected}
        disabled={disabled}
        onCheckedChange={onSelect}
      />
      <ItemContent className="min-w-0 gap-3">
        <ItemTitle className="flex-wrap">
          <TextLink href={post.editUrl ?? post.url}>{post.title}</TextLink>
          <Badge variant="outline">Score {post.score}</Badge>
          {saved && <Badge variant="secondary">Saved</Badge>}
          {error && <Badge variant="destructive">Failed</Badge>}
        </ItemTitle>
        {error && (
          <p className="wrap-anywhere text-destructive text-sm">{error}</p>
        )}
        <CurrentFields {...post.seo} />
        {draft && (
          <DraftFields
            id={post.id}
            draft={draft}
            disabled={disabled}
            onEdit={onEdit}
          />
        )}
      </ItemContent>
    </Item>
  )
}

function CurrentFields({ title, description, focusKeyword }: SeoFields) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted-foreground text-sm">
      <dt>Title</dt>
      <dd className="wrap-anywhere">{title || 'Rank Math default'}</dd>
      <dt>Description</dt>
      <dd className="wrap-anywhere">{description || 'Rank Math default'}</dd>
      <dt>Keyword</dt>
      <dd className="wrap-anywhere">{focusKeyword || 'None yet'}</dd>
    </dl>
  )
}

function DraftFields({
  id,
  draft,
  disabled,
  onEdit,
}: {
  id: number
  draft: SeoFields
  disabled: boolean
  onEdit: (draft: SeoFields) => void
}) {
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={`title-${id}`}>Proposed title</FieldLabel>
        <Input
          id={`title-${id}`}
          value={draft.title}
          disabled={disabled}
          onChange={(event) => onEdit({ ...draft, title: event.target.value })}
        />
        <FieldDescription>
          {draft.title.length} characters, preferably at most 60.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`description-${id}`}>
          Proposed description
        </FieldLabel>
        <Textarea
          id={`description-${id}`}
          value={draft.description}
          disabled={disabled}
          onChange={(event) =>
            onEdit({ ...draft, description: event.target.value })
          }
        />
        <FieldDescription>
          {draft.description.length} characters, preferably 120 to 155.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`keyword-${id}`}>Proposed keyword</FieldLabel>
        <Input
          id={`keyword-${id}`}
          value={draft.focusKeyword}
          disabled={disabled}
          onChange={(event) =>
            onEdit({ ...draft, focusKeyword: event.target.value })
          }
        />
      </Field>
    </FieldGroup>
  )
}
