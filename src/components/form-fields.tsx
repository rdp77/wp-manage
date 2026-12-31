import { type ComponentProps, type ReactNode, useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'

/** A text field with its label and an explanation. */
export function TextField({
  label,
  hint,
  ...props
}: ComponentProps<typeof Input> & { label: string; hint?: ReactNode }) {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} autoComplete="off" {...props} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}

export function CheckField({
  label,
  hint,
  ...props
}: ComponentProps<typeof Checkbox> & { label: string; hint: string }) {
  const id = useId()
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} {...props} />
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription>{hint}</FieldDescription>
      </FieldContent>
    </Field>
  )
}
