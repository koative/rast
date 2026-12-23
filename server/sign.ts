import { fromBase64Url, type Licence } from '../src/pro/licence'

export const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

/** `privateKey` is base64url PKCS#8, as keygen.ts writes it. The same claims always give the same licence. */
export async function signLicence(licence: Licence, kid: string, privateKey: string): Promise<string> {
  const key = await crypto.subtle.importKey('pkcs8', fromBase64Url(privateKey.trim()), 'Ed25519', false, ['sign'])
  const text = new TextEncoder()
  const signed = `CC1.${kid}.${toBase64Url(text.encode(JSON.stringify(licence)))}`
  return `${signed}.${toBase64Url(new Uint8Array(await crypto.subtle.sign('Ed25519', key, text.encode(signed))))}`
}
