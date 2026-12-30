import { useEffect, useState } from 'react'
import { api, errorMessage, useAction } from '@/api'
import { ErrorNote } from '@/components/page'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import type { ClaudeModel, ClaudeSettings } from '../../shared/types'

type Option = { id: string | null; name: string }

export function ModelCard({
  settings,
  onSaved,
}: {
  settings: ClaudeSettings
  onSaved: () => unknown
}) {
  const [models, setModels] = useState<ClaudeModel[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const { busy, error, run } = useAction()

  useEffect(() => {
    api<ClaudeModel[]>('GET', '/claude/models')
      .then(setModels)
      .catch((cause) => setLoadError(errorMessage(cause)))
  }, [])

  const automatic: Option = {
    id: null,
    name: `Bawaan Claude Code (${settings.defaultModel})`,
  }
  const options: Option[] = [automatic, ...(models ?? [])]
  const selected = settings.model
    ? (options.find(({ id }) => id === settings.model) ?? {
        id: settings.model,
        name: settings.model,
      })
    : automatic

  return (
    <Card>
      <CardHeader>
        <CardTitle>Model Claude</CardTitle>
        <CardDescription>
          Dipakai untuk Prompt di semua situs. Setelan Claude Code di terminalmu
          tidak berubah.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="model">Model</FieldLabel>
          <Combobox
            items={options}
            value={selected}
            itemToStringLabel={(option: Option) => option.name}
            isItemEqualToValue={(a: Option, b: Option) => a.id === b.id}
            disabled={!models || busy !== null}
            onValueChange={(option: Option | null) => {
              if (option && option.id !== settings.model)
                run('save', async () => {
                  await api('PUT', '/claude', { model: option.id })
                  await onSaved()
                })
            }}
          >
            <ComboboxInput
              id="model"
              placeholder="Cari model"
              aria-describedby="model-status"
            />
            <ComboboxContent>
              <ComboboxEmpty>Model tidak ditemukan.</ComboboxEmpty>
              <ComboboxList>
                {(option: Option) => (
                  <ComboboxItem key={option.id} value={option}>
                    <span className="break-all">{option.name}</span>
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          <FieldDescription id="model-status" role="status">
            {busy
              ? 'Menyimpan…'
              : models
                ? `${models.length} model tersedia. Ketik untuk mencari.`
                : loadError
                  ? ''
                  : 'Mengambil daftar model dari Claude Code…'}
          </FieldDescription>
        </Field>
        <ErrorNote>{error ?? loadError}</ErrorNote>
      </CardContent>
    </Card>
  )
}
