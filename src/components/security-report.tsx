import { api, useAction } from '@/api'
import { Details } from '@/components/details'
import { ButtonLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Stat } from '@/components/stat'
import { Badge } from '@/components/ui/badge'
import { CardContent, CardFooter } from '@/components/ui/card'
import { formatNumber, formatTime } from '@/format'
import type { PluginReport, SecurityReport, SiteView } from '../../shared/types'

const LEVELS = ['', 'Dasar', 'Menengah', 'Lanjutan']

export function SecurityReportView({
  site,
  report: { score, maxScore, inactive, lockedIps, failedLogins },
  onChange,
}: {
  site: SiteView
  report: SecurityReport
  onChange: (result: PluginReport<SecurityReport>) => void
}) {
  const { busy, error, run } = useAction()
  const unlock = (ip: string) =>
    run(ip, async () => {
      await api('POST', `/sites/${site.id}/unlock-ip`, { ip })
      onChange(await api('GET', `/sites/${site.id}/security`))
    })
  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Skor keamanan" value={`${score}/${maxScore}`} />
          <Stat label="Perlindungan nonaktif" value={inactive.length} />
          <Stat label="IP terkunci" value={lockedIps.length} />
          <Stat
            label={`Login gagal, ${failedLogins.days} hari`}
            value={formatNumber(failedLogins.total)}
          />
        </dl>
        {lockedIps.length > 0 && (
          <section className="flex flex-col gap-3">
            <h3 className="font-medium text-sm">IP terkunci</h3>
            <ul className="flex flex-col gap-3 text-sm">
              {lockedIps.map(({ ip, user, until }) => (
                <li
                  key={`${ip} ${user} ${until}`}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="wrap-anywhere">{ip}</span>
                    <span className="wrap-anywhere text-muted-foreground">
                      {user && `Username ${user}, `}sampai {formatTime(until)}
                    </span>
                  </span>
                  <ConfirmButton
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    title={`Buka kunci ${ip}?`}
                    description="Alamat ini bisa mencoba login lagi. Lakukan hanya kalau kamu mengenalinya."
                    confirmLabel="Buka kunci"
                    onConfirm={() => unlock(ip)}
                  >
                    Buka kunci<span className="sr-only"> {ip}</span>
                  </ConfirmButton>
                </li>
              ))}
            </ul>
          </section>
        )}
        {inactive.length > 0 && (
          <Details title={`Lihat ${inactive.length} perlindungan nonaktif`}>
            {inactive.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-4"
              >
                <span className="flex flex-col">
                  {item.name}
                  {item.blocksThisApp && (
                    <span className="text-muted-foreground">
                      Biarkan nonaktif. Kalau dinyalakan, WP Manage tidak bisa
                      lagi terhubung ke situs ini.
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <Badge variant="outline">{LEVELS[item.level]}</Badge>
                  <span className="tabular-nums">+{item.points}</span>
                </span>
              </li>
            ))}
          </Details>
        )}
        {failedLogins.ips.length > 0 && (
          <Details title="Lihat IP dengan login gagal terbanyak">
            {failedLogins.ips.map(({ ip, attempts, latest }) => (
              <li key={ip} className="flex items-start justify-between gap-4">
                <span className="flex min-w-0 flex-col">
                  <span className="wrap-anywhere">{ip}</span>
                  <span className="text-muted-foreground">
                    Terakhir {formatTime(latest)}
                  </span>
                </span>
                <span className="tabular-nums">{attempts} kali</span>
              </li>
            ))}
          </Details>
        )}
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
      <CardFooter>
        <ButtonLink href={`${site.url}/wp-admin/admin.php?page=aiowpsec`}>
          Buka All-In-One Security
        </ButtonLink>
      </CardFooter>
    </>
  )
}
