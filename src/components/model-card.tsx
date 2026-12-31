import { api, useAction, useApi } from '@/api'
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
import { formatNumber } from '@/format'
import type { ClaudeModel, ClaudeSettings } from '../../shared/types'

type Option = { id: string | null; name: string }

export function ModelCard({
  settings,
  onSaved,
}: {
  settings: ClaudeSettings
  onSaved: () => unknown
}) {
  const { result, reload } = useApi<ClaudeModel[]>('/claude/models')
  const { busy, error, run } = useAction()
  const models = result && 'data' in result ? result.data : null
  const loadError = result && 'error' in result ? result.error : null

  const automatic: Option = {
    id: null,
    name: `Claude Code default (${settings.defaultModel})`,
  }
  const options: Option[] = [automatic, ...(models ?? [])]
  const selected = settings.model
    ? (options.find(({ id }) => id === settings.model) ?? {
        id: settings.model,
        name: settings.model,
      })
    : automatic

  let status = 'Getting the models from Claude Code…'
  if (busy) status = 'Saving…'
  else if (models)
    status = `${formatNumber(models.length)} models available. Type to search.`
  else if (loadError) status = ''

  return (
    <Card>
      <CardHeader>
        <CardTitle>Claude model</CardTitle>
        <CardDescription>
          Used for Prompt on all sites. The Claude Code settings in your
          terminal stay the same.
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
              placeholder="Search models"
              aria-describedby="model-status"
            />
            <ComboboxContent>
              <ComboboxEmpty>No model found.</ComboboxEmpty>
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
            {status}
          </FieldDescription>
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <ErrorNote onRetry={reload}>{loadError}</ErrorNote>
      </CardContent>
    </Card>
  )
}
