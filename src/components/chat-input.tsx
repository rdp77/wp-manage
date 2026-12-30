import { Link } from '@tanstack/react-router'
import { ArrowUpIcon, SquareIcon } from 'lucide-react'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group'

export function ChatInput({
  value,
  model,
  running,
  disabled,
  onChange,
  onSend,
  onStop,
}: {
  value: string
  model: string
  running: boolean
  disabled: boolean
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      <InputGroup>
        <InputGroupTextarea
          aria-label="Prompt"
          placeholder="Tulis perintah untuk situs ini"
          className="max-h-48"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              onSend()
            }
          }}
        />
        <InputGroupAddon align="block-end">
          <Link
            to="/"
            className="min-w-0 truncate text-xs underline underline-offset-4"
          >
            Model: {model}
          </Link>
          {running ? (
            <InputGroupButton
              variant="outline"
              size="sm"
              className="ml-auto"
              disabled={disabled}
              onClick={onStop}
            >
              <SquareIcon data-icon="inline-start" />
              Hentikan
            </InputGroupButton>
          ) : (
            <InputGroupButton
              type="submit"
              variant="default"
              size="sm"
              className="ml-auto"
              disabled={disabled}
            >
              <ArrowUpIcon data-icon="inline-start" />
              Kirim
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
