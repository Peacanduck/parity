// Fails if any secret value from the local env files appears in a built APK or anywhere in git history.
// Run: node scripts/check-apk-secrets.mjs path/to/app.apk
// Prints only the names of secrets, never their values.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

const root = fileURLToPath(new URL('..', import.meta.url))
const apk = process.argv[2]
if (!apk) {
  console.error('Usage: node scripts/check-apk-secrets.mjs path/to/app.apk')
  process.exit(2)
}

const secrets = new Map()
for (const file of ['.env', 'services/api/.dev.vars']) {
  if (!existsSync(root + file)) continue
  for (const line of readFileSync(root + file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/.exec(line)
    if (!match) continue
    const value = match[2].replace(/^["']|["']$/g, '')
    // A plain URL is only secret if it carries a key.
    if (value.length < 12 || (/^https?:/.test(value) && !/key|token|\/[a-z0-9-]{20,}/i.test(value))) continue
    secrets.set(value, match[1])
  }
}
if (secrets.size === 0) {
  console.error('No secrets found to look for. Is .env missing?')
  process.exit(2)
}
console.log(`Looking for: ${[...new Set(secrets.values())].join(', ')}`)

/** Minimal zip reader: walks the central directory so compressed entries are searched uncompressed. */
function* entries(buffer) {
  let end = buffer.length - 22
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('Not a zip file')
  let offset = buffer.readUInt32LE(end + 16)
  for (let i = buffer.readUInt16LE(end + 10); i > 0; i--) {
    const method = buffer.readUInt16LE(offset + 10)
    const size = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)
    const local = buffer.readUInt32LE(offset + 42)
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28)
    const data = buffer.subarray(start, start + size)
    yield { data: method === 0 ? data : inflateRawSync(data), name }
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32)
  }
}

let leaks = 0
let count = 0
for (const { data, name } of entries(readFileSync(apk))) {
  count++
  for (const [value, label] of secrets) {
    // Hermes stores non-ASCII strings as UTF-16, so check both encodings.
    if (data.includes(value) || data.includes(Buffer.from(value, 'utf16le'))) {
      console.error(`LEAK: ${label} is inside ${name}`)
      leaks++
    }
  }
}
console.log(`Checked ${count} files in the APK`)

for (const [value, label] of secrets) {
  const commits = execFileSync('git', ['log', '--all', '--oneline', `-S${value}`], { cwd: root, encoding: 'utf8' }).trim()
  const staged = execFileSync('git', ['diff', '--cached', '--name-only', `-S${value}`], { cwd: root, encoding: 'utf8' }).trim()
  if (commits || staged) {
    console.error(`LEAK: ${label} is in git ${commits ? 'history' : 'staged files'}`)
    leaks++
  }
}

if (leaks) process.exit(1)
console.log('Clean: no secrets found')
