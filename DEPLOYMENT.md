# Southmint deployment guide

## Where things stand

The website, checkout and order system are finished. Real payments are locked off in the code, and the site says so on every page. The lock opens only when all of these are in place:

| # | What | Who can do it |
| --- | --- | --- |
| 1 | Stripe approves you, in writing, to sell cryptocurrency | You, with Stripe |
| 2 | Your registration and anti-money-laundering setup are confirmed | You, with a lawyer or compliance adviser |
| 3 | A decision on collecting buyer details (see "Rules for crypto sellers") | You, with the same adviser |
| 4 | Your legal name, address and support email | You |
| 5 | Your own service fee | You |
| 6 | Live Stripe keys, a webhook, an encryption key and a domain with https | Whoever deploys the site |

Your private page at `/operator` shows which are still missing.

This guide is factual background, not legal advice.

---

## 1. Stripe

### Approval comes first

Stripe lists crypto exchanges as a [restricted business](https://stripe.com/legal/restricted-businesses): you need its approval before you take any payments. Its [crypto page](https://support.stripe.com/questions/crypto-supportability-and-availability-by-region) lists New Zealand among the places where it supports businesses that sell crypto for ordinary money, and lists cards, Apple Pay and Google Pay as payment methods. It says you'll be asked for extra documents and need explicit approval.

Contact Stripe through the "get in touch" link on that page. Tell it plainly that you sell cryptocurrency to the public by card, without customer accounts, and send it to wallet addresses customers provide. Have your registration, anti-money-laundering programme and website ready to show.

When approval arrives, put the case number or email date in `STRIPE_APPROVAL_REFERENCE`.

### Your existing payment link

`buy.stripe.com/3cIbJ22vie9i5zSeey4gg00` was opened on 22 December 2026, without entering anything.

| Question | Answer |
| --- | --- |
| Is it live? | Yes. Anyone with the link can pay you real money now |
| Can customers choose the amount? | Yes, they type it in |
| Why doesn't Southmint use it? | Customers would type the amount a second time, and nothing would tie it to the order. Stripe also [requires an email address](https://docs.stripe.com/payments/accept-a-payment?payment-ui=elements&api-integration=checkout) on its checkout pages, and yours must be optional |
| What name do customers see? | "Legend", not Southmint |
| Does it say what's being sold? | No. The product is called "Southmint" and crypto isn't mentioned |
| Anything else? | It says 1.5% of every purchase goes to Stripe Climate. See "Fees" in section 4 |

**Switch the link off until Stripe approves you** (Stripe dashboard, Payment Links). Change your public business name to Southmint too, so people recognise the charge on their statement.

Southmint uses Stripe's card form on its own payment page instead. The amount comes from the order, it's always in US dollars, no email is needed, and card details go straight to Stripe.

### Keys and webhook

1. In the Stripe dashboard, copy your live publishable key into `STRIPE_PUBLISHABLE_KEY`.
2. Create a restricted key that can write PaymentIntents and nothing else, and put it in `STRIPE_SECRET_KEY`. A full secret key also works.
3. Add a webhook endpoint:
   - Address: `https://YOUR-DOMAIN/api/stripe/webhook`
   - API version: `2026-12-16.endive`
   - Events: `payment_intent.succeeded`, `payment_intent.processing`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`
4. Copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
5. For Apple Pay and Google Pay, register your domain under payment method domains.

### Fraud

Card payments can be reversed for months. Crypto can't be reversed at all. That makes crypto sellers a target for stolen cards, and you lose both the crypto and the money. Southmint asks the customer's bank to verify every payment it can (`STRIPE_3D_SECURE=any`), keeps limits low, and never sends crypto by itself. Check each payment's risk score in Stripe before you send.

---

## 2. Rules for crypto sellers

This section assumes you'll run Southmint from New Zealand. If not, the same questions apply under your own country's rules.

**The no-account checkout is fine. Collecting no buyer details probably isn't.** Since 1 April 2026, New Zealand crypto providers must [collect each customer's](https://www.ird.govt.nz/en/international-tax/exchange-of-information/crypto-asset-reporting-framework/information-that-must-be-reported) name, date of birth, home address, country of tax residence and tax number, and report to Inland Revenue. The first reports are due by [30 June 2027](https://www.ird.govt.nz/updates/news-folder/2026/new-reporting-rules-for-crypto-asset-service-providers). No exemption for small sales turned up in this check, so confirm that with your adviser.

So Southmint has that form built in, switched off. Set `BUYER_DETAILS=collect` to turn it on. It adds one section to checkout, still with no account, and encrypts what people enter. If your adviser confirms you don't need it, set `BUYER_DETAILS=not-required`.

Also ask your adviser about:

- **Registration.** Crypto providers generally need to be on the [Financial Service Providers Register](https://www.fma.govt.nz/business/services/cryptocurrencies/) and, if they sell to the public, belong to a dispute resolution scheme.
- **Anti-money-laundering duties.** These include a risk assessment, a written programme and reporting suspicious activity. The Department of Internal Affairs has been the supervisor for every provider since 1 July 2026.
- **Identity checks.** One-off crypto sales of [NZ$1,000 or more](https://www.lexology.com/library/detail.aspx?g=3313647a-f5aa-4488-b68e-6f004ffcd83e) count as "occasional transactions", which need customer checks. Southmint's starting limits (US$500 per order, and US$500 per wallet every 30 days) were about NZ$932 on 22 December 2026, just under that. Repeat customers may need checks whatever they spend. Southmint doesn't verify identity documents, so don't raise the limits without adding that.
- **Sanctions.** Put addresses you must not send to in a text file, such as `config/blocked.txt`, and point `BLOCKED_ADDRESS_FILE` at it.
- **Other countries.** Each has its own rules, and offering prices in pounds or euros may count as selling there. Until you're cleared elsewhere, set `ALLOWED_COUNTRIES=NZ`. Vercel tells the site which country a visitor is in. On Cloudflare, also set `COUNTRY_HEADER=cf-ipcountry`.

The terms, privacy and risk pages describe what the software really does, but they are drafts. Have your adviser review them. They're in `server/views/legal.js`.

**Another route:** licensed crypto on-ramp companies handle the identity checks, payments and delivery themselves. Southmint would be the shopfront and earn a commission. That could be quicker than becoming a registered provider.

---

## 3. Put it on Vercel, from your phone

No commands are needed. You'll use five websites: GitHub, Turso, Vercel, Stripe and CoinGecko.

| Service | What it does | Plan |
| --- | --- | --- |
| Vercel | Runs the website | **Pro**. Its free Hobby plan is [for non-commercial use only](https://vercel.com/docs/limits/fair-use-guidelines) |
| Turso | Keeps your orders. Vercel has no permanent disk of its own | Check its current plans |
| CoinGecko | Live prices | A paid plan before launch (see section 4) |

### Step 1: the database

1. Sign up at turso.tech and create a database called `southmint`. Pick a location near your Vercel functions. Vercel's usual default is Washington, D.C., so choose the US East option unless you change Vercel's region.
2. Copy its URL, which starts with `libsql://`.
3. Create a token for it with read and write access and no expiry date, and copy that too.

### Step 2: the website

1. In Vercel, choose Add New, Project, and import the GitHub repository.
2. Leave the build settings alone. `vercel.json` already has them.
3. Under Environment Variables, add these for **Production**:

| Name | Value |
| --- | --- |
| `TURSO_DATABASE_URL` | From step 1 |
| `TURSO_AUTH_TOKEN` | From step 1 |
| `OPERATOR_KEY` | A long private password you make up, 20 characters or more. It opens your orders page |
| `CRON_SECRET` | Another long random password. Vercel uses it to run a daily tidy-up |

4. Tap Deploy. The site works now, with payments off.
5. Open `https://YOUR-SITE/operator` and enter your `OPERATOR_KEY`. You'll see the launch check and a fresh encryption key.
6. Copy that key into Vercel as `DATA_ENCRYPTION_KEY`, and save a copy in your password manager. **Set it once and never change it.** Without it, stored orders can't be read.

After any change to the settings, redeploy: Deployments, the menu on the latest one, Redeploy.

### Step 3: a test run with pretend money

1. In Stripe, switch to test mode. Copy the publishable key (`pk_test_`) and secret key (`sk_test_`).
2. Add a test webhook endpoint, using the address and events in section 1.
3. In Vercel, add `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `ALLOW_TEST_PAYMENTS=true`, then redeploy. A green "Test mode" bar appears.
4. Buy something with a test card, any future date and any security code:
   - `4242 4242 4242 4242` succeeds
   - `4000 0000 0000 9995` is declined
   - `4000 0025 0000 3155` asks for the bank's extra check
5. Check that the order says "Payment confirmed" and shows up on your operator page.

**Don't skip this.** The whole journey was tested with stand-ins for Stripe, Turso and CoinGecko. The real connections, and Vercel itself, haven't been tried yet.

### Hosting it somewhere else

Any host with Node.js 22.13 or newer works. Without the Turso settings, orders go in a file, so that host needs a permanent disk and should run one copy of the site. A `Dockerfile` is included but hasn't been built yet.

---

## 4. Settings

Every setting is explained in `.env.example`. These matter most:

| Setting | What to put |
| --- | --- |
| `BASE_URL` | Your own domain, starting with `https://`. Without it, your Vercel address is used |
| `DATA_ENCRYPTION_KEY` | The key your operator page makes for you |
| `TRUST_PROXY` | Leave it out on Vercel. Elsewhere, `1` on most hosts |
| `BUSINESS_LEGAL_NAME`, `BUSINESS_ADDRESS`, `SUPPORT_EMAIL` | Shown to customers |
| `BUSINESS_REGISTRATION`, `DISPUTE_RESOLUTION_SCHEME` | Shown in the footer and terms |
| `SERVICE_FEE_PERCENT` | Your fee. The site previews with 4.5 |
| `COINGECKO_API_KEY`, `COINGECKO_PLAN=paid` | See below |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | From section 1 |
| `STRIPE_APPROVAL_REFERENCE`, `COMPLIANCE_SIGNOFF`, `BUYER_DETAILS` | From sections 1 and 2 |
| `PAYMENTS_ENABLED` | `true`, last of all |

**CoinGecko.** The site runs without a key for testing. Its [pricing page](https://www.coingecko.com/en/api/pricing) lists a commercial licence on paid plans only, starting with Basic at US$35 a month, so you'll need one before launch. Refreshing every minute uses roughly half of that plan's monthly allowance. Keep the "Price data by CoinGecko" link in the footer.

**Fees.** Your payment page says 1.5% of each purchase goes to Stripe Climate. On a US$100 order that's US$1.50, a third of a 4.5% service fee, so turn it off in Stripe or allow for it. Set a service fee that also covers Stripe's card fee, the currency conversion fee if your bank account isn't in US dollars, the cost of buying the crypto, and some losses to fraud. Network fees are starting figures in `config/coins.js`. Compare them with what you really pay to send, and check them often.

---

## 5. Going live

1. Finish the test run in section 3.
2. In Vercel, replace the test keys with your live ones, including the live webhook's secret. Set `ALLOW_TEST_PAYMENTS=false`.
3. Fill in the rest of the table in section 4. The approval details are your own statements, so they have to be true.
4. Redeploy, then open `/operator`. Carry on when `PAYMENTS_ENABLED` is the only thing missing.
5. Set `PAYMENTS_ENABLED=true` and redeploy. The page should say "Payments are live".
6. Buy the smallest amount yourself with a real card. Check that the order says "Payment confirmed", the payment is in Stripe in US dollars, and the webhook shows no errors.
7. Refund yourself in Stripe and check that the order says "refunded".

To stop taking orders at any time, set `PAYMENTS_ENABLED=false` and redeploy.

Only then tell customers you're open.

---

## 6. Running it day to day

**Southmint doesn't send crypto automatically.** It never holds your coins or keys. When an order is paid:

1. Open `/operator` to see what to send, and where.
2. Check the payment in Stripe.
3. Send the crypto from your own wallet or exchange account.
4. Paste the transaction ID on the order and tap "Mark as sent". The customer's order page updates straight away.

You can also put an order on hold, and download paid orders for bookkeeping and tax. To be told about new orders, set `OPERATIONS_EMAIL` and the Resend settings, or turn on payment emails in Stripe.

If you have a computer, `npm run orders -- help` does the same jobs.

Refund customers in the Stripe dashboard. The order here updates by itself.

**The top ten changes by itself.** On 22 December 2026, CoinGecko's ranking put Dogecoin 14th and Cardano 19th, so the live list has Hyperliquid and Zcash instead. Dogecoin and Cardano are set up and appear as soon as they climb back. Southmint skips tokenised funds, such as Figure Heloc, a pool of home loans ranked 8th that day. If a coin that isn't set up reaches the top ten, it shows without a Buy button. Add it in `config/coins.js`.

---

## 7. What isn't included

- Checking identity documents
- Sending crypto automatically
- Filing reports with Inland Revenue (the export has the figures and details you need)
- Screening wallets against sanctions lists automatically
- Deleting old records automatically

---

## Sources

- Stripe: [restricted businesses](https://stripe.com/legal/restricted-businesses), [crypto by region](https://support.stripe.com/questions/crypto-supportability-and-availability-by-region), [customer email in Checkout](https://docs.stripe.com/payments/accept-a-payment?payment-ui=elements&api-integration=checkout), [card form options](https://docs.stripe.com/js/elements_object/create_payment_element), [security policy](https://docs.stripe.com/security/guide)
- Inland Revenue: [new reporting rules](https://www.ird.govt.nz/updates/news-folder/2026/new-reporting-rules-for-crypto-asset-service-providers), [information that must be reported](https://www.ird.govt.nz/en/international-tax/exchange-of-information/crypto-asset-reporting-framework/information-that-must-be-reported)
- Financial Markets Authority: [crypto asset service providers](https://www.fma.govt.nz/business/services/cryptocurrencies/)
- Lexology: [AML/CFT regulations and the NZ$1,000 threshold](https://www.lexology.com/library/detail.aspx?g=3313647a-f5aa-4488-b68e-6f004ffcd83e)
- Vercel: [fair use](https://vercel.com/docs/limits/fair-use-guidelines), [vercel.json](https://vercel.com/docs/project-configuration/vercel-json)
- Turso: [database requests over HTTP](https://docs.turso.tech/sdk/http/reference)
- CoinGecko: [API plans](https://www.coingecko.com/en/api/pricing), [market data](https://docs.coingecko.com/reference/coins-markets)

All read on 22 December 2026. Rules change, so check them again before launch.
