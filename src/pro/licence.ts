/**
 * A licence is `CC1.<key id>.<payload>.<signature>`: base64url JSON claims, signed with Ed25519 by server/. It is
 * checked on the device, so it works offline and tells nobody. The app and the server share this file.
 */
export interface Licence {
  /** The purchase: a Stripe Checkout Session id. */
  id: string
  plan: string
  /** How many people it was bought for. Shown, never enforced. */
  seats: number
  /** When it was bought, in seconds since 1970. */
  iat: number
}

/** This browser or runtime can't check any licence. The licence itself may be fine, so never call it invalid. */
export class NoEd25519Error extends Error {
  override name = 'NoEd25519Error'
}

export const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))

/** The claims of a licence signed by one of `keys` (key id → base64url public key), or null for anything else. */
export async function verifyLicence(token: string, keys: Record<string, string>): Promise<Licence | null> {
  const [version, kid, payload, signature, ...rest] = token.trim().split('.')
  if (version !== 'CC1' || !signature || rest.length > 0 || !Object.hasOwn(keys, kid)) return null
  const raw = fromBase64Url(keys[kid])
  const key = await crypto.subtle.importKey('raw', raw, 'Ed25519', false, ['verify']).catch((cause: unknown) => {
    throw new NoEd25519Error('This browser is too old to check a licence. Update it and try again.', { cause })
  })
  try {
    const signed = new TextEncoder().encode(`CC1.${kid}.${payload}`)
    if (!(await crypto.subtle.verify('Ed25519', key, fromBase64Url(signature), signed))) return null
    return JSON.parse(new TextDecoder().decode(fromBase64Url(payload)))
  } catch {
    // Not base64: a mistyped or cut-off licence.
    return null
  }
}
