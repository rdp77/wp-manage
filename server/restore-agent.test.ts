import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

// Runs the real restore script. It needs PHP with mysqli, and an empty MySQL or MariaDB
// with the user root, whose tables it deletes.
const { TEST_DB_HOST, TEST_DB_PASSWORD = '', TEST_DB_NAME = 'wp' } = process.env
const options = { skip: !TEST_DB_HOST && 'TEST_DB_HOST is not set' }

process.env.DATABASE_PATH = ':memory:'
const { AGENT_GONE, createAgent } = await import('./site-backup/agent.ts')

const dir = mkdtempSync(join(tmpdir(), 'wp-manage-test-'))
const root = join(dir, 'site')
const folder = join(root, 'wp-content', 'wpmc-restore-test')
const plugin = join(root, 'wp-content', 'plugins', 'p')
const waiting = join(folder, 'new', 'wp-content', 'plugins', 'p')
const FILES = 3000
const names = Array.from({ length: FILES }, (_, index) => `${index}.php`)

let php: ChildProcess
let url = ''

/** Runs SQL through PHP, so the tests need no database library. */
async function sql(...statements: string[]) {
  const response = await fetch(`${url}/sql.php`, {
    method: 'POST',
    body: JSON.stringify(statements),
  })
  return (await response.json()) as string[][]
}

async function freePort() {
  const server = createServer()
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  await new Promise((done) => server.close(done))
  return port
}

before(async () => {
  if (options.skip) return
  mkdirSync(root)
  const login = [TEST_DB_HOST, 'root', TEST_DB_PASSWORD, TEST_DB_NAME]
  writeFileSync(
    join(root, 'sql.php'),
    `<?php $link = mysqli_connect(...${`json_decode('${JSON.stringify(login)}')`});
$rows = array();
foreach (json_decode(file_get_contents('php://input')) as $sql) {
	$result = $link->query($sql);
	if ($result instanceof mysqli_result) $rows = array_merge($rows, $result->fetch_all());
}
echo json_encode($rows);`,
  )
  const port = await freePort()
  url = `http://127.0.0.1:${port}`
  php = spawn(
    process.env.PHP_BINARY ?? 'php',
    ['-S', `127.0.0.1:${port}`, '-t', root],
    {
      stdio: 'ignore',
      // In a group of its own, so its workers can be stopped too.
      detached: true,
      // A hosting answers several requests at once too.
      env: { ...process.env, PHP_CLI_SERVER_WORKERS: '4' },
    },
  )
  for (let tries = 0; tries < 100; tries++) {
    if (await fetch(url).catch(() => null)) return
    await sleep(100)
  }
  throw new Error('PHP did not start.')
})
after(() => {
  if (php?.pid) process.kill(-php.pid)
  rmSync(dir, { recursive: true, force: true })
})

/** A site with new files and a table, and a backup of it that waits to replace them. */
beforeEach(async () => {
  if (options.skip) return
  rmSync(join(root, 'wp-content'), { recursive: true, force: true })
  mkdirSync(plugin, { recursive: true })
  mkdirSync(waiting, { recursive: true })
  for (const name of names) {
    writeFileSync(join(plugin, name), 'now')
    writeFileSync(join(waiting, name), 'backup')
  }
  const script = join(root, 'wpmc-restore-test.php')
  const source = new URL(
    '../wordpress/wp-manage-connector/restore/agent.php',
    import.meta.url,
  )
  // So little time that every action needs several requests, as on a slow host.
  const agent = readFileSync(source, 'utf8').replace(
    'const WPMC_SECONDS = 8;',
    'const WPMC_SECONDS = 0.01;',
  )
  writeFileSync(join(folder, 'agent.php'), agent)
  writeFileSync(
    script,
    "<?php require __DIR__ . '/wp-content/wpmc-restore-test/agent.php';",
  )
  const plan = {
    put: names.map((name) => `wp-content/plugins/p/${name}`),
    remove: [],
    tables: ['wp_options'],
  }
  writeFileSync(join(folder, 'plan.json'), JSON.stringify(plan))
  const state = {
    hash: createHash('sha256').update('key').digest('hex'),
    root: `${root}/`,
    folder,
    script,
    prefix: 'wp_',
    phase: 'prepare',
    database: {
      host: [TEST_DB_HOST, null, null, false],
      user: 'root',
      password: TEST_DB_PASSWORD,
      name: TEST_DB_NAME,
      flags: 0,
    },
    login: {},
  }
  writeFileSync(
    join(folder, 'state.php'),
    `<?php exit; ?>\n${JSON.stringify(state)}`,
  )
  await sql(
    'DROP TABLE IF EXISTS wp_options, wpmc_new_0, wpmc_old_0',
    'CREATE TABLE wp_options (v text)',
    "INSERT INTO wp_options VALUES ('now')",
    'CREATE TABLE wpmc_new_0 (v text)',
    "INSERT INTO wpmc_new_0 VALUES ('backup')",
  )
})

const connect = () =>
  createAgent({ url: `${url}/wpmc-restore-test.php`, key: 'key' })

/** The different contents of the files and the table, and how many files there are. */
async function look() {
  const files = readdirSync(plugin)
  const contents = files.map((name) => readFileSync(join(plugin, name), 'utf8'))
  const [[table]] = await sql('SELECT v FROM wp_options')
  return { count: files.length, files: [...new Set(contents)].join(), table }
}

const NOW = { count: FILES, files: 'now', table: 'now' }
const BACKUP = { count: FILES, files: 'backup', table: 'backup' }

test(
  'a restore replaces files and tables, and cleans up',
  options,
  async () => {
    const agent = connect()
    await agent.finish('swap')
    assert.deepEqual(await look(), BACKUP)
    await agent.finish('commit')
    assert.deepEqual(await look(), BACKUP)
    assert.equal(existsSync(folder), false)
    await assert.rejects(agent.finish('commit'), { code: AGENT_GONE })
  },
)

test('a restore that stops halfway can be undone', options, async () => {
  const agent = connect()
  const { cursor } = await agent.call<{ cursor: number | null }>('swap')
  assert.notEqual(cursor, null, 'the first request must not do everything')
  await agent.finish('rollback')
  assert.deepEqual(await look(), NOW)
  await agent.finish('swap')
  await agent.finish('rollback')
  assert.deepEqual(await look(), NOW)
})

test(
  'kept files come back after an update replaced them',
  options,
  async () => {
    rmSync(join(folder, 'new'), { recursive: true })
    const plan = {
      put: names.map((name) => `wp-content/plugins/p/${name}`),
      remove: [],
      tables: [],
    }
    writeFileSync(join(folder, 'plan.json'), JSON.stringify(plan))
    const agent = connect()
    const { cursor } = await agent.call<{ cursor: number | null }>('keep')
    assert.notEqual(cursor, null, 'the first request must not do everything')
    await agent.finish('keep')
    for (const name of names) writeFileSync(join(plugin, name), 'updated')
    rmSync(join(plugin, names[0]))
    await agent.finish('swap')
    assert.deepEqual(await look(), NOW)
    await agent.finish('commit')
    assert.deepEqual(await look(), NOW)
    assert.equal(existsSync(folder), false)
  },
)

test('undoing during the clean-up loses no files', options, async () => {
  const agent = connect()
  await agent.finish('swap')
  const { cursor } = await agent.call<{ cursor: number | null }>('commit')
  assert.equal(cursor, 0, 'the first request must not do everything')
  await agent.finish('rollback')
  assert.deepEqual(await look(), BACKUP)
  await agent.finish('commit')
  assert.deepEqual(await look(), BACKUP)
})

test(
  'a request that was cut off and its repeat do not collide',
  options,
  async () => {
    const file = join(folder, 'agent.php')
    const slow = readFileSync(file, 'utf8')
      .replace('const WPMC_SECONDS = 0.01;', 'const WPMC_SECONDS = 8;')
      .replace('if ( ! rename(', 'usleep( 300 ); if ( ! rename(')
    writeFileSync(file, slow)
    // The connection breaks, but PHP goes on.
    await assert.rejects(
      fetch(`${url}/wpmc-restore-test.php`, {
        method: 'POST',
        body: new URLSearchParams({ key: 'key', action: 'swap', cursor: '0' }),
        signal: AbortSignal.timeout(300),
      }),
    )
    await connect().finish('swap')
    assert.deepEqual(await look(), BACKUP)
  },
)

test('another site in the same database is left alone', options, async () => {
  const file = join(folder, 'state.php')
  const [guard, json] = readFileSync(file, 'utf8').split('\n')
  const state = { ...JSON.parse(json), others: ['wp_dev_'] }
  writeFileSync(file, `${guard}\n${JSON.stringify(state)}`)
  // Backups of older versions hold its tables too.
  const plan = JSON.parse(readFileSync(join(folder, 'plan.json'), 'utf8'))
  plan.tables = ['wp_dev_options', 'wp_options']
  writeFileSync(join(folder, 'plan.json'), JSON.stringify(plan))
  writeFileSync(
    join(folder, 'database.sql'),
    `CREATE TABLE \`wp_dev_options\` (v text);
INSERT INTO \`wp_dev_options\` VALUES ('backup');
CREATE TABLE \`wp_options\` (v text);
INSERT INTO \`wp_options\` VALUES ('backup');
`,
  )
  await sql(
    'DROP TABLE wpmc_new_0',
    'DROP TABLE IF EXISTS wp_dev_options',
    'CREATE TABLE wp_dev_options (v text)',
    "INSERT INTO wp_dev_options VALUES ('staging')",
  )
  const agent = connect()
  await agent.finish('sql')
  await agent.finish('swap')
  await agent.finish('commit')
  assert.deepEqual(await look(), BACKUP)
  assert.deepEqual(await sql('SELECT v FROM wp_dev_options'), [['staging']])
  await sql('DROP TABLE wp_dev_options')
})
