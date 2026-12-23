import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { signLicence, toBase64Url } from '../../server/sign'
import { NoEd25519Error, verifyLicence, type Licence } from './licence'

async function keyPair() {
  const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair
  const bytes = async (format: 'raw' | 'pkcs8', key: CryptoKey) => toBase64Url(new Uint8Array(await crypto.subtle.exportKey(format, key)))
  return { privateKey: await bytes('pkcs8', pair.privateKey), publicKey: await bytes('raw', pair.publicKey) }
}

const LICENCE: Licence = { id: 'cs_test_a1b2c3d4e5f6', plan: 'pro', seats: 3, iat: 1_790_000_000 }
const ours = await keyPair()
const keys = { k1: ours.publicKey }
const token = await signLicence(LICENCE, 'k1', ours.privateKey)

describe('verifyLicence', () => {
  test('reads a licence we signed, also when pasted with spaces around it', async () => {
    expect(await verifyLicence(token, keys)).toEqual(LICENCE)
    expect(await verifyLicence(` ${token}\n`, keys)).toEqual(LICENCE)
  })

  test('refuses a licence signed with another key', async () => {
    const forger = await keyPair()
    expect(await verifyLicence(await signLicence(LICENCE, 'k1', forger.privateKey), keys)).toBeNull()
  })

  test('refuses an altered licence', async () => {
    const [version, kid, , signature] = token.split('.')
    const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ ...LICENCE, seats: 99 })))
    expect(await verifyLicence([version, kid, payload, signature].join('.'), keys)).toBeNull()
    expect(await verifyLicence(token.replace('SP1.k1.', 'SP1.k2.'), { ...keys, k2: ours.publicKey })).toBeNull()
  })

  test('refuses an unknown key id and anything that is not a licence', async () => {
    for (const text of ['', 'hello', 'SP1.k1..', 'SP1.k1.!!.!!', token.slice(0, -4), `${token}.x`, token.replace('SP1.k1.', 'SP1.k9.'), token.replace('SP1.k1.', 'SP1.toString.'), token.replace('SP1', 'SP2')])
      expect(await verifyLicence(text, keys)).toBeNull()
  })

  describe('without Ed25519', () => {
    const importKey = spyOn(crypto.subtle, 'importKey')
    afterEach(() => importKey.mockRestore())

    test('throws instead of calling the licence bad', async () => {
      importKey.mockRejectedValue(new DOMException('Unrecognized name.', 'NotSupportedError'))
      expect(verifyLicence(token, keys)).rejects.toBeInstanceOf(NoEd25519Error)
    })
  })
})
