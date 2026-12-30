import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { ButtonLink, ConnectorDownload } from '@/components/links'
import { Page } from '@/components/page'
import { SiteForm } from '@/components/site-form'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

export const Route = createFileRoute('/sites/new')({ component: NewSite })

function NewSite() {
  const router = useRouter()
  const navigate = useNavigate()
  return (
    <Page title="Add site">
      <Card>
        <CardHeader>
          <CardTitle>1. Prepare the plugins you need</CardTitle>
          <CardDescription>
            Both are optional for connecting a site, and you can install them
            later. They need WordPress 6.9 or newer.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>
              Updates, SEO, security, Search Console, and editing posts through
              Prompt: WP Manage Connector. Upload it in wp-admin under Plugins,
              Add New, Upload Plugin.
            </li>
            <li>
              The Prompt page: turn on Elementor MCP in the menu Elementor,
              Elementor MCP. Without Elementor, install the MCP Adapter.
            </li>
          </ul>
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <ConnectorDownload />
          <ButtonLink href="https://github.com/WordPress/mcp-adapter/releases/latest">
            MCP Adapter
          </ButtonLink>
        </CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>2. Connect</CardTitle>
        </CardHeader>
        <CardContent>
          <SiteForm
            onSaved={async (site) => {
              await router.invalidate()
              await navigate({
                to: '/sites/$siteId',
                params: { siteId: String(site.id) },
              })
            }}
          />
        </CardContent>
      </Card>
    </Page>
  )
}
