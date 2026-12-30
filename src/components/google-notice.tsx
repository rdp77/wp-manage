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
          title="Site Kit by Google is not active"
          action={
            <ButtonLink
              variant="default"
              href={`${site.url}/wp-admin/plugin-install.php?s=google-site-kit&tab=search&type=term`}
            >
              Open wp-admin
            </ButtonLink>
          }
          onRetry={onRetry}
        >
          Install and activate the Site Kit by Google plugin on this site, then
          connect your Google account.
        </SetupNotice>
      )
    case 'google-account':
      return (
        <SetupNotice
          title="Google account not connected"
          action={
            <ButtonLink
              variant="default"
              href={`${site.url}/wp-admin/admin.php?page=googlesitekit-splash`}
            >
              Open Site Kit
            </ButtonLink>
          }
          onRetry={onRetry}
        >
          Log in to wp-admin as {site.username}, then connect your Google
          account in Site Kit. Every WordPress user has a separate connection.
        </SetupNotice>
      )
  }
}
