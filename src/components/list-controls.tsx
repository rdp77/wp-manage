import { type ReactNode, useId } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { formatCount, formatNumber } from '@/format'
import type { Paged } from '../../shared/types'

/** A choice in a list, with its label. */
export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Record<string, string>
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <Field className="w-auto">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <NativeSelect
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {Object.entries(options).map(([key, text]) => (
          <NativeSelectOption key={key} value={key}>
            {text}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  )
}

/** Searches when Enter is pressed or the button is clicked. */
export function SearchField({
  value,
  onSearch,
}: {
  value: string
  onSearch: (text: string) => void
}) {
  const id = useId()
  return (
    <form
      className="flex min-w-48 flex-1 items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        onSearch(String(new FormData(event.currentTarget).get('search')).trim())
      }}
    >
      <Field>
        <FieldLabel htmlFor={id}>Search</FieldLabel>
        <Input id={id} name="search" type="search" defaultValue={value} />
      </Field>
      <Button type="submit" variant="outline">
        Search
      </Button>
    </form>
  )
}

/** Goes through the pages of a list. Shows nothing when there is only one. */
export function Pager({
  page,
  pages,
  total,
  noun,
  disabled,
  onPage,
}: Paged & {
  noun: string
  disabled: boolean
  onPage: (page: number) => void
}) {
  if (pages <= 1) return null
  return (
    <nav
      aria-label="Pages"
      className="flex flex-wrap items-center justify-between gap-2 text-sm"
    >
      <span className="text-muted-foreground">
        Page {formatNumber(page)} of {formatNumber(pages)},{' '}
        {formatCount(total, noun)}
      </span>
      <span className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </span>
    </nav>
  )
}

/** Chooses all rows of the page, and shows what can be done with the chosen ones. */
export function SelectionBar({
  label = 'Select page',
  keys,
  chosen,
  onChange,
  children,
}: {
  label?: string
  /** The rows that can be chosen. */
  keys: string[]
  chosen: string[]
  onChange: (keys: string[]) => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Field orientation="horizontal" className="w-auto">
        <Checkbox
          id={id}
          checked={keys.length > 0 && chosen.length === keys.length}
          indeterminate={chosen.length > 0 && chosen.length < keys.length}
          disabled={!keys.length}
          onCheckedChange={(checked) => onChange(checked ? keys : [])}
        />
        <FieldLabel htmlFor={id}>
          {chosen.length ? `${chosen.length} selected` : label}
        </FieldLabel>
      </Field>
      {chosen.length > 0 && children}
    </div>
  )
}
