# The licence server

A Cloudflare Worker without a database. Stripe knows who paid; the Worker turns a paid purchase into a licence signed with Ed25519, which the app checks on the device. Images never come near it.

| Route | Does |
|---|---|
| `POST /licence` `{session_id}` | Returns the signed licence, or why there is none |
| `POST /recover` `{email}` | Emails the licences bought with that address. Always answers the same |
| `POST /stripe-webhook` | Emails the licence after every purchase |
| `POST /withdraw` `{name, order, email}` | Emails the withdrawal to you and a confirmation to the buyer |

`worker.ts` holds the routes, `stripe.ts` the calls and the rules for who gets a licence, `src/pro/licence.ts` the check that the app shares. `bun test server` runs all of it against a stand-in for Stripe.

## Setting it up

Run every command from the repository's root, in this order. Do everything in Stripe's sandbox first. `…` stands for something you fill in.

### Once, by hand

1. **Stripe account.** Create it for the company and finish the business, identity and bank checks. Set a support email that somebody reads.
2. **Managed Payments.** Stripe Dashboard → Settings → Managed Payments → activate. If Stripe says no, stop here: the rest depends on it. Choose there whether Stripe may approve refunds without asking you. Ask a tax adviser whether `TAX_CODE` in `setup.ts` is right before you go live.
3. **Legal pages.** Fill in the seller's `address` and `email` in `shop.json` and publish: the terms, refund, contact and withdrawal pages appear with them. The app doesn't sell or limit anything yet. Then enter the terms and privacy addresses in Stripe's public business details and Checkout settings. The payment link asks buyers to accept the terms, and Stripe refuses to create it without them.
4. **Cloudflare.** `crispcompress.com` must use Cloudflare's DNS. The free plan is enough.
5. **Emails to buyers.** [Resend](https://resend.com) sends them, free up to 100 a day and 3,000 a month. Add the domain there and copy its records into Cloudflare's DNS, unproxied. Then create an API key with sending access for that domain only.
6. **Addresses.** `MAIL_FROM` in `server/wrangler.jsonc` is the sender, on the domain at Resend. `MAIL_SELLER` is the mailbox where withdrawals and replies go; `crispcompress@koative.com` lives in iCloud Mail.
7. **Signing keys**, one for each. Keep an offline copy of both files. The commands print the public keys for the app.

   ```sh
   bun server/keygen.ts sandbox1 ~/crispcompress-sandbox.key
   bun server/keygen.ts live1 ~/crispcompress-live.key
   ```

8. **Sign in to Cloudflare.**

   ```sh
   bunx wrangler login
   ```

### Sandbox

1. Put the Worker online. The command prints its address, `https://crispcompress-licence-sandbox.….workers.dev`.

   ```sh
   bunx wrangler deploy --config server/wrangler.jsonc --env sandbox
   ```

2. In the sandbox's Dashboard, under API keys, create two keys with custom permissions:
   - setup key, **write**: Products, Prices, Payment Links, Webhook Endpoints
   - server key, **read**: Checkout Sessions, Payment Intents, Charges

3. Create the product, price, payment link and webhook. Running it again changes nothing.

   ```sh
   STRIPE_SETUP_KEY=rk_test_… bun server/setup.ts http://localhost:5173/ https://crispcompress-licence-sandbox.….workers.dev
   ```

4. Give the Worker its secrets. The first three commands ask for the value: the server key, the `STRIPE_WEBHOOK_SECRET` that step 3 printed, then the Resend key.

   ```sh
   bunx wrangler secret put STRIPE_KEY --config server/wrangler.jsonc --env sandbox
   bunx wrangler secret put STRIPE_WEBHOOK_SECRET --config server/wrangler.jsonc --env sandbox
   bunx wrangler secret put RESEND_KEY --config server/wrangler.jsonc --env sandbox
   bunx wrangler secret put LICENCE_PRIVATE_KEY --config server/wrangler.jsonc --env sandbox < ~/crispcompress-sandbox.key
   ```

5. Copy `shop.json` to `~/crispcompress-sandbox.json` and put `buyUrl`, the Worker's address as `api`, and the `sandbox1` public key under `keys` into the copy. Run `SHOP_FILE=~/crispcompress-sandbox.json bun run dev` and buy with these cards, any future date and any CVC:

   | Card | Expect |
   |---|---|
   | `4242 4242 4242 4242` | Licence in the browser, and by email |
   | `4000 0027 6000 0016` | The same from Germany, with VAT |
   | `4000 0000 0000 3220` | An extra bank step, then the same |
   | `4000 0000 0000 0002` | Declined, no licence |
   | `4000 0000 0000 0259` | A licence, then a dispute: `/licence` answers 410 |

6. Also try these:
   - Refund the first purchase in the Dashboard: `/licence` answers 410.
   - Close the tab before Stripe sends you back: the email still comes.
   - Resend the webhook event from the Dashboard: the same licence comes again.
   - Ask for a lost licence with a capital letter in the address.
   - Send a withdrawal.

### Live

The same with live keys, `--env live` and `--live`:

```sh
bunx wrangler deploy --config server/wrangler.jsonc --env live
STRIPE_SETUP_KEY=rk_live_… bun server/setup.ts https://crispcompress.com/ https://licence.crispcompress.com --live
bunx wrangler secret put STRIPE_KEY --config server/wrangler.jsonc --env live
bunx wrangler secret put STRIPE_WEBHOOK_SECRET --config server/wrangler.jsonc --env live
bunx wrangler secret put RESEND_KEY --config server/wrangler.jsonc --env live
bunx wrangler secret put LICENCE_PRIVATE_KEY --config server/wrangler.jsonc --env live < ~/crispcompress-live.key
```

Put the live `buyUrl`, `https://licence.crispcompress.com` as `api` and the `live1` public key under `keys` into `shop.json` and publish. From then on Pro is for sale and the free limit counts. Buy once with a real card and refund it. Then delete both setup keys in Stripe.

## Later

- **Refund:** refund the whole payment in the Stripe Dashboard. The app drops the licence at its next check. A partial refund keeps it.
- **Withdrawal email:** refund that purchase within 14 days. The buyer already has the confirmation.
- **Webhook failures:** Stripe shows them in the Dashboard under Webhooks and keeps trying for three days.
- **New price:** change `AMOUNT` in `setup.ts` and run setup again. Publish the new `buyUrl`, then switch the old link off in the Dashboard. Old licences are not affected.
- **New address for the app:** change `SITE` in `wrangler.jsonc`, deploy, run setup with the new address and publish the new `buyUrl`.
- **Signing key lost or leaked:** make one with a new id, set `KID`, deploy, set the secret, and add the public key to the app. If it leaked, remove the old public key too. Buyers then get a new licence with their address under "I already have Pro".
