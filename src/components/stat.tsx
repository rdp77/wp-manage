import type { ReactNode } from 'react'

/** A key number. Put several in a `<dl>` grid. */
export function Stat({
  label,
  value,
  note,
}: {
  label: string
  value: ReactNode
  note?: string
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border p-4">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="flex h-8 items-center font-semibold text-2xl tabular-nums">
        {value}
      </dd>
      {note && <dd className="text-muted-foreground text-sm">{note}</dd>}
    </div>
  )
}
