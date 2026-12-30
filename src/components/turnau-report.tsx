import { type FormEvent, useState } from 'react'
import { api, useAction, usePolling } from '@/api'
import { ArticleItem } from '@/components/article-item'
import { ButtonLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { PluginActivity, PluginProblem } from '@/components/plugin-state'
import { Stat } from '@/components/stat'
import { Button } from '@/components/ui/button'
import { CardContent, CardFooter } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { ItemGroup } from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { formatLimit } from '@/format'
import type {
  PluginReport,
  SiteView,
  TurnauReport,
  TurnauStatus,
} from '../../shared/types'

const STATUS: Record<TurnauStatus, string> = {
  idea: 'Ide',
  queued: 'Antre',
  processing: 'Ditulis',
  done: 'Selesai',
  failed: 'Gagal',
  duplicate: 'Artikel serupa sudah ada',
}

const RESULT: Record<TurnauReport['mode'], string> = {
  draft: 'Artikelnya disimpan sebagai draf.',
  schedule: 'Artikelnya dijadwalkan terbit.',
  publish: 'Artikelnya langsung terbit.',
}

type Result = PluginReport<TurnauReport>

export function TurnauReportView({
  site,
  report,
  onChange,
}: {
  site: SiteView
  report: TurnauReport
  onChange: (result: Result) => void
}) {
  const { current, counts, keywords } = report
  const path = `/sites/${site.id}/turnau`
  const { busy, error, run } = useAction()
  const starting = keywords.find((keyword) => keyword.starting)
  const working = Boolean(current ?? starting)
  usePolling(path, working, onChange)

  const write = (id: number) =>
    run('write', async () => {
      await api('POST', `${path}/write`, { id })
      onChange(await api<Result>('GET', path))
    })

  const activity = current
    ? `Sedang menulis ${current.keyword}`
    : starting && `Menyiapkan ${starting.keyword}`

  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <PluginProblem plugin="Turnau">{report.problem}</PluginProblem>
        <PluginActivity title={activity ?? null}>
          {current?.step}
        </PluginActivity>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Ditulis hari ini"
            value={formatLimit(report.writtenToday, report.dailyLimit)}
          />
          <Stat label="Antre" value={counts.queued} />
          <Stat label="Ide" value={counts.idea} />
          <Stat label="Gagal" value={counts.failed} />
        </dl>
        <p className="text-muted-foreground text-sm">
          Penulisan otomatis {report.automatic ? 'aktif' : 'nonaktif'}.{' '}
          {RESULT[report.mode]} Token bulan ini{' '}
          {formatLimit(report.tokens, report.tokenBudget)}.
        </p>
        <AddKeywords path={path} onChange={onChange} />
        <ErrorNote>{error}</ErrorNote>
        {keywords.length === 0 && (
          <p className="text-muted-foreground text-sm">Belum ada kata kunci.</p>
        )}
        <ItemGroup>
          {keywords.map((item) => (
            <ArticleItem
              key={item.id}
              title={item.keyword}
              status={STATUS[item.status]}
              failed={item.status === 'failed'}
              message={item.message}
              articles={item.article ? [item.article] : []}
              action={
                item.canWrite && (
                  <ConfirmButton
                    variant="outline"
                    size="sm"
                    disabled={busy !== null || working || report.problem !== ''}
                    title={`Tulis artikel "${item.keyword}"?`}
                    description={`Ini memakai token AI di Turnau. ${RESULT[report.mode]}`}
                    confirmLabel="Tulis"
                    onConfirm={() => write(item.id)}
                  >
                    Tulis<span className="sr-only"> {item.keyword}</span>
                  </ConfirmButton>
                )
              }
            />
          ))}
        </ItemGroup>
      </CardContent>
      <CardFooter>
        <ButtonLink href={`${site.url}/wp-admin/admin.php?page=turnau`}>
          Buka Turnau
        </ButtonLink>
      </CardFooter>
    </>
  )
}

function AddKeywords({
  path,
  onChange,
}: {
  path: string
  onChange: (result: Result) => void
}) {
  const [keywords, setKeywords] = useState('')
  const [saved, setSaved] = useState('')
  const { busy, error, run } = useAction()

  const add = (queue: boolean) => {
    setSaved('')
    run(queue ? 'queue' : 'idea', async () => {
      const { added, skipped } = await api<{ added: number; skipped: number }>(
        'POST',
        `${path}/keywords`,
        { keywords, queue },
      )
      setKeywords('')
      setSaved(
        `${added} kata kunci ditambahkan.${skipped ? ` ${skipped} dilewati karena mirip dengan yang sudah ada atau terlalu panjang.` : ''}`,
      )
      onChange(await api<Result>('GET', path))
    })
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    add(true)
  }
  const disabled = busy !== null || !keywords.trim()

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="turnau-keywords">Tambah kata kunci</FieldLabel>
        <Textarea
          id="turnau-keywords"
          value={keywords}
          onChange={(event) => setKeywords(event.target.value)}
          placeholder="jasa website toko online | bahas biaya dan waktu pengerjaan"
        />
        <FieldDescription>
          Satu per baris. Isi artikel yang diinginkan bisa ditulis setelah tanda
          |.
        </FieldDescription>
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={disabled}>
          {busy === 'queue' && <Spinner data-icon="inline-start" />}
          Masukkan antrean
        </Button>
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => add(false)}
        >
          {busy === 'idea' && <Spinner data-icon="inline-start" />}
          Simpan sebagai ide
        </Button>
      </div>
      <p role="status" className="text-sm empty:hidden">
        {saved}
      </p>
      <ErrorNote>{error}</ErrorNote>
    </form>
  )
}
