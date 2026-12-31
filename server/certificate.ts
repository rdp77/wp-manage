import { connect } from 'node:tls'
import type { Certificate } from '../shared/types.ts'
import { saveReport } from './reports.ts'
import type { Site } from './schema.ts'

/** When the certificate of an https address ends. It may be invalid or over already. */
const readExpiry = (address: string) =>
  new Promise<string>((resolve, reject) => {
    const { hostname, port } = new URL(address)
    const socket = connect(
      {
        host: hostname,
        port: Number(port) || 443,
        servername: hostname,
        // Only the date is read, and nothing is sent.
        rejectUnauthorized: false,
        timeout: 15_000,
      },
      () => {
        const { valid_to } = socket.getPeerCertificate()
        socket.destroy()
        resolve(new Date(valid_to).toISOString())
      },
    )
    socket.on('timeout', () => socket.destroy(new Error('No answer in time.')))
    socket.on('error', reject)
  })

export async function checkCertificate(site: Site) {
  if (!site.url.startsWith('https:')) return
  const expiresAt = await readExpiry(site.url)
  saveReport<Certificate>(site, 'certificate', { expiresAt })
}
