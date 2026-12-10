import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const [command, ...args] = process.argv.slice(2)
if (!command) throw new Error('Supply the activation command and its arguments')

const validator = fileURLToPath(new URL('./validate-release-db.mjs', import.meta.url))
const gate = spawnSync(process.execPath, [validator, '--ready'], { stdio: 'inherit' })
if (gate.error) throw gate.error
if (gate.status !== 0) {
  process.exitCode = gate.status ?? 1
} else {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
