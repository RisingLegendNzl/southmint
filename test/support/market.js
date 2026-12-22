// CoinGecko's live top 20 on 22 December 2026, trimmed to the fields Southmint reads.
// Note number 8: a tokenised pool of home loans, which Southmint leaves out.

const I = 'https://coin-images.coingecko.com/coins/images/';
const ROWS = [
  ['bitcoin', 'btc', 'Bitcoin', `${I}1/large/bitcoin.png?1696501400`, 45572, 916941686667, 23218677130, -0.17149],
  ['ethereum', 'eth', 'Ethereum', `${I}279/large/ethereum.png?1696501628`, 1489.7, 182184640639, 7617382304, -1.2099],
  ['tether', 'usdt', 'Tether', `${I}325/large/Tether.png?1696501661`, 0.999274, 170057021843, 36541387217, -0.03473],
  ['usd-coin', 'usdc', 'USDC', `${I}6319/large/USDC.png?1769615602`, 0.999724, 69092231472, 11365223436, -0.00839],
  ['binancecoin', 'bnb', 'BNB', `${I}825/large/bnb-icon2_2x.png?1696501970`, 443.77, 58360727584, 321356196, -0.3852],
  ['ripple', 'xrp', 'XRP', `${I}44/large/xrp-symbol-white-128.png?1696501442`, 0.754081, 48060834925, 935936989, -1.85383],
  ['solana', 'sol', 'Solana', `${I}4128/large/solana.png?1718769756`, 57.77, 34425928473, 1844851032, -2.47532],
  ['figure-heloc', 'figr_heloc', 'Figure Heloc', `${I}68480/large/figure.png?1755863954`, 1.001, 28569410739, 657409677, null],
  ['tron', 'trx', 'TRON', `${I}1094/large/photo_2026-04-13_09-59-16.png?1776048311`, 0.278089, 26446603374, 251974199, -0.51331],
  ['hyperliquid', 'hype', 'Hyperliquid', `${I}50882/large/hyperliquid.jpg?1729431300`, 64.94, 15275971888, 529057342, -3.70977],
  ['zcash', 'zec', 'Zcash', `${I}486/large/Brandmark-Yellow_%281%29.png?1785810558`, 612.04, 10457928729, 364805022, -7.30695],
  ['leo-token', 'leo', 'LEO Token', `${I}8418/large/leo-token.png?1696508607`, 9.04, 8319131741, 977389, 1.29914],
  ['usds', 'usds', 'USDS', `${I}39926/large/usds.webp?1726666683`, 1.0, 7526833008, 196869614, -0.01124],
  ['dogecoin', 'doge', 'Dogecoin', `${I}5/large/dogecoin.png?1696501409`, 0.04788824, 7525249460, 290222915, -0.68517],
  ['monero', 'xmr', 'Monero', `${I}69/large/monero_logo.png?1696501460`, 370.95, 6993626162, 61495110, -0.89463],
  ['chainlink', 'link', 'Chainlink', `${I}877/large/Chainlink_Logo_500.png?1760023405`, 7.65, 5951977532, 107920858, -2.07345],
  ['whitebit', 'wbt', 'WhiteBIT Coin', `${I}27045/large/wbt_token.png?1696526096`, 47.33, 5617931927, 74692969, -0.62775],
  ['ethena-usde', 'usde', 'Ethena USDe', `${I}33613/large/usde.png?1733810059`, 0.999298, 4806405514, 39062061, -0.04062],
  ['cardano', 'ada', 'Cardano', `${I}975/large/cardano.png?1696502090`, 0.125753, 4728806261, 186847653, -4.00016],
  ['dai', 'dai', 'Dai', `${I}9956/large/Badge_Dai.png?1696509996`, 1.0, 4215450621, 184546581, -0.00879],
];

export const marketRows = () => ROWS.map(([id, symbol, name, image, current_price, market_cap, total_volume, price_change_percentage_24h]) => ({
  id, symbol, name, image, current_price, market_cap, total_volume, price_change_percentage_24h, last_updated: null,
}));

export const exchangeRates = () => ({
  rates: Object.fromEntries([
    ['usd', 45491.401], ['nzd', 84830.091], ['aud', 70180.768], ['gbp', 35651.52], ['eur', 42574.583], ['cad', 65342.257],
  ].map(([code, value]) => [code, { name: code, unit: code, value, type: 'fiat' }])),
});

export const backupRates = () => ({ amount: 1, base: 'USD', date: '2026-12-21', rates: { AUD: 1.5426, CAD: 1.4412, EUR: 0.93397, GBP: 0.78213, NZD: 1.8635 } });
