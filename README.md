# Southmint

Crypto, made simple. A guest-checkout website for buying the ten largest cryptocurrencies by card.

**Real payments are switched off.** They stay off until Stripe has approved the business, your legal sign-off is recorded, and every item in the launch check is done. See [DEPLOYMENT.md](DEPLOYMENT.md).

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.13 or newer. There's nothing to install.

```
npm start
```

Then open http://localhost:3000. To put it online, see [DEPLOYMENT.md](DEPLOYMENT.md). Prices and coin logos load live from CoinGecko.

| Command | What it does |
| --- | --- |
| `npm start` | Runs the site |
| `npm test` | Runs the 70 automated tests |
| `npm run preflight` | Shows what's missing before launch |
| `npm run orders` | Lists paid orders waiting for you to send crypto |

## Where things are

| Folder | What's in it |
| --- | --- |
| `config/coins.js` | Coins on sale, their networks, network fees, and listings to leave out |
| `server/` | The backend: prices, orders, Stripe, wallet checks, security |
| `server/views/` | Every page, including the terms, privacy and risk pages |
| `public/` | Styles, browser scripts, logo files and fonts |
| `api/index.js`, `vercel.json` | How Vercel runs the site |
| `scripts/` | The launch check and the order-handling command |
| `test/` | Tests, with stand-ins for CoinGecko and Stripe |

It's plain JavaScript on Node's built-in web server, with no outside packages. Orders are kept in a SQLite file, or in Turso when it runs on Vercel. That means nothing to keep patched except Node itself, which suits a site that handles payments.

The typeface is DM Sans, used under the SIL Open Font License (`public/fonts/OFL.txt`).
