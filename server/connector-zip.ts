import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'

const pluginsDir = fileURLToPath(new URL('../wordpress', import.meta.url))

/** The version that this app contains. */
export function connectorVersion() {
  const main = readFileSync(
    join(pluginsDir, 'wp-manage-connector/wp-manage-connector.php'),
    'utf8',
  )
  const version = main.match(/^ \* Version: (\S+)$/m)?.[1]
  if (!version) throw new Error('The connector has no version.')
  return version
}

/** The connector as a zip that WordPress can install. */
export function connectorZip() {
  const files = readdirSync(join(pluginsDir, 'wp-manage-connector'), {
    recursive: true,
    withFileTypes: true,
  }).filter((entry) => entry.isFile())
  const paths = files.map((file) => join(file.parentPath, file.name))
  return new Uint8Array(
    zipSync(
      Object.fromEntries(
        paths.map((path) => [
          relative(pluginsDir, path).replaceAll(sep, '/'),
          readFileSync(path),
        ]),
      ),
    ),
  )
}
