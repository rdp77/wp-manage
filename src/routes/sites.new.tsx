import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { DownloadIcon, ExternalLinkIcon } from 'lucide-react'
import { Page } from '@/components/page'
import { SiteForm } from '@/components/site-form'
import { Button } from '@/components/ui/button'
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
    <Page title="Tambah situs">
      <Card>
        <CardHeader>
          <CardTitle>1. Pasang plugin di WordPress</CardTitle>
          <CardDescription>
            Unduh connector, lalu unggah di wp-admin lewat Plugins, Add New,
            Upload Plugin. Butuh WordPress 6.9 atau lebih baru.
          </CardDescription>
        </CardHeader>
        <CardContent>
          Untuk fitur prompt, aktifkan juga Elementor MCP di menu Elementor,
          Elementor MCP. Kalau situsnya tidak memakai Elementor, pasang plugin
          MCP Adapter.
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button
            render={<a href="/api/connector.zip" download />}
            nativeButton={false}
          >
            <DownloadIcon data-icon="inline-start" />
            Unduh connector
          </Button>
          <Button
            variant="outline"
            render={
              <a
                href="https://github.com/WordPress/mcp-adapter/releases/latest"
                target="_blank"
                rel="noreferrer"
              />
            }
            nativeButton={false}
          >
            MCP Adapter
            <ExternalLinkIcon data-icon="inline-end" />
          </Button>
        </CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>2. Hubungkan</CardTitle>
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
