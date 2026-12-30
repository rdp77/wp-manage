import { ButtonLink } from '@/components/links'
import { ConnectorNotice, SetupNotice } from '@/components/setup-notice'
import type { MissingForGoogle, SiteView } from '../../shared/types'

/** Says what a site still needs before it can report from Google. */
export function GoogleNotice({
  site,
  missing,
  feature,
  onRetry,
}: {
  site: SiteView
  missing: MissingForGoogle
  feature: string
  onRetry: () => unknown
}) {
  switch (missing) {
    case 'connector':
      return <ConnectorNotice feature={feature} onRetry={onRetry} />
    case 'site-kit':
      return (
        <SetupNotice
          title="Site Kit by Google belum aktif"
          action={
            <ButtonLink
              variant="default"
              href={`${site.url}/wp-admin/plugin-install.php?s=google-site-kit&tab=search&type=term`}
            >
              Buka wp-admin
            </ButtonLink>
          }
          onRetry={onRetry}
        >
          Pasang dan aktifkan plugin Site Kit by Google di situs ini, lalu
          hubungkan akun Google-mu.
        </SetupNotice>
      )
    case 'google-account':
      return (
        <SetupNotice
          title="Akun Google belum terhubung"
          action={
            <ButtonLink
              variant="default"
              href={`${site.url}/wp-admin/admin.php?page=googlesitekit-splash`}
            >
              Buka Site Kit
            </ButtonLink>
          }
          onRetry={onRetry}
        >
          Login ke wp-admin sebagai {site.username}, lalu hubungkan akun Google
          di Site Kit. Setiap user WordPress punya sambungan sendiri.
        </SetupNotice>
      )
  }
}
