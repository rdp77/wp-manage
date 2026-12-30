import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'

const pluginsDir = fileURLToPath(new URL('../wordpress', import.meta.url))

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
