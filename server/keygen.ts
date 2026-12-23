/** Makes a signing key: `bun server/keygen.ts <key id> <file outside the repository>`. */
import { existsSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import { toBase64Url } from './sign'

const [kid, file] = process.argv.slice(2)
const stop = (message: string): never => {
  console.error(message)
  process.exit(1)
}

if (!file || !/^[a-z0-9]+$/.test(kid)) stop('Usage: bun server/keygen.ts <key id: a-z, 0-9> <file outside the repository>')
if (!existsSync(dirname(file))) stop(`${dirname(file)} does not exist`)
// Real paths, so a link into the repository is caught too.
const target = join(realpathSync(dirname(file)), basename(file))
const repo = realpathSync(join(import.meta.dir, '..'))
if (target.startsWith(repo + sep)) stop('Choose a place outside the repository: a private key must never be committed.')

const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair
const bytes = async (format: 'raw' | 'pkcs8', key: CryptoKey) => toBase64Url(new Uint8Array(await crypto.subtle.exportKey(format, key)))
// 'wx' refuses to replace a file: a lost key can't be made again.
writeFileSync(target, await bytes('pkcs8', pair.privateKey), { flag: 'wx', mode: 0o600 })
console.log(`Private key: ${target}\nKeep a copy offline. Public key for the app's "keys":\n\n  ${kid}: '${await bytes('raw', pair.publicKey)}',`)
