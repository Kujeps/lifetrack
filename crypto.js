import { Problem } from './store.js'
import { addCoins, coinInfo, detectChain, formatCoin, fromUnits, normalizeAccounts, normalizeAddress, walletAddresses } from './shared.js'

const USDT = {
  eth: {contract: '0xdac17f958d2ee523a2206206994597c13d831ec7', decimals: 6},
  bsc: {contract: '0x55d398326f99059ff775485246999027b3197955', decimals: 18},
  tron: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'
}
const headers = {Accept: 'application/json', 'User-Agent': 'lifetrack'}
async function getJSON(url, options = {}) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    ...options,
    headers: {...headers, ...options.headers}
  })
  if (!response.ok) throw new Problem(`Не удалось получить рыночные данные (${response.status}).`, 502)
  return response.json()
}
async function tryJSON(url, options) {
  try { return await getJSON(url, options) }
  catch { return null }
}
async function rpc(urls, method, params) {
  let last
  for (const url of urls) {
    try {
      const data = await getJSON(url, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0', id:1, method, params})})
      if (data?.result != null) return data.result
      last = new Problem('Сеть не вернула баланс адреса.', 502)
    } catch (error) { last = error }
  }
  throw last || new Problem('Сеть не вернула баланс адреса.', 502)
}
function tokenCall(address) {
  return '0x70a08231' + address.replace(/^0x/, '').toLowerCase().padStart(64, '0')
}
function tokenUnits(raw) {
  if (raw == null || raw === '0x' || raw === '0x0') return 0n
  return BigInt(raw)
}
export async function fetchRates() {
  const [cbr, coins, binance, bybit] = await Promise.all([
    tryJSON('https://www.cbr-xml-daily.ru/daily_json.js'),
    tryJSON('https://api.coingecko.com/api/v3/simple/price?ids=tether,bitcoin,ethereum,tron,binancecoin&vs_currencies=rub'),
    tryJSON('https://api.binance.com/api/v3/ticker/price?symbols=%5B%22BTCUSDT%22%2C%22ETHUSDT%22%2C%22BNBUSDT%22%2C%22TRXUSDT%22%5D'),
    tryJSON('https://api.bybit.com/v5/market/tickers?category=spot')
  ])
  const usd = Number(cbr?.Valute?.USD?.Value) || 0
  const px = Object.fromEntries((Array.isArray(binance) ? binance : []).map(row => [row.symbol, Number(row.price)]))
  const fromBinance = symbol => usd && px[symbol] ? usd * px[symbol] : 0
  const bybitPx = Object.fromEntries((bybit?.result?.list || []).map(row => [row.symbol, Number(row.ask1Price || row.lastPrice)]))
  const rates = {
    USD: usd || Number(coins?.tether?.rub) || 0,
    USDT: Number(coins?.tether?.rub) || usd || 0,
    BTC: Number(coins?.bitcoin?.rub) || fromBinance('BTCUSDT'),
    ETH: Number(coins?.ethereum?.rub) || fromBinance('ETHUSDT'),
    TRX: Number(coins?.tron?.rub) || fromBinance('TRXUSDT'),
    BNB: Number(coins?.binancecoin?.rub) || fromBinance('BNBUSDT'),
    BYBIT_BTC: bybitPx.BTCUSDT || 0, BYBIT_ETH: bybitPx.ETHUSDT || 0,
    BYBIT_BNB: bybitPx.BNBUSDT || 0, BYBIT_TRX: bybitPx.TRXUSDT || 0,
    updated: new Date().toISOString()
  }
  if (!rates.USDT && !rates.BTC) throw new Problem('Не удалось обновить курс. Повторите позже.', 502)
  return rates
}
async function evmBalances(address) {
  const coins = []
  const chains = [
    ['ETH', ['https://ethereum.publicnode.com', 'https://eth.llamarpc.com', 'https://cloudflare-eth.com'], USDT.eth],
    ['BNB', ['https://bsc-dataseed.binance.org', 'https://bsc.publicnode.com', 'https://bsc-dataseed1.binance.org'], USDT.bsc]
  ]
  let usdt = 0n
  for (const [asset, urls, token] of chains) {
    const native = await rpc(urls, 'eth_getBalance', [address, 'latest'])
    const amount = fromUnits(tokenUnits(native), asset)
    if (amount !== '0') coins.push({asset, amount})
    const raw = await rpc(urls, 'eth_call', [{to: token.contract, data: tokenCall(address)}, 'latest'])
    const diff = token.decimals - coinInfo.USDT.decimals
    const units = tokenUnits(raw)
    usdt += diff > 0 ? units / 10n ** BigInt(diff) : units * 10n ** BigInt(-diff)
  }
  if (usdt > 0n) coins.push({asset:'USDT', amount: fromUnits(usdt, 'USDT')})
  return coins
}
async function tronBalances(address) {
  const data = await getJSON(`https://api.trongrid.io/v1/accounts/${address}`)
  const account = data?.data?.[0] || {}
  const coins = []
  if (account.balance) coins.push({asset:'TRX', amount: fromUnits(BigInt(account.balance), 'TRX')})
  const token = (account.trc20 || []).map(row => row[USDT.tron]).find(Boolean)
  if (token) coins.push({asset:'USDT', amount: fromUnits(BigInt(token), 'USDT')})
  return coins
}
async function btcBalances(address) {
  const id = normalizeAddress(address)
  let data = await tryJSON(`https://mempool.space/api/address/${id}`)
  if (!data?.chain_stats) data = await tryJSON(`https://blockstream.info/api/address/${id}`)
  if (!data?.chain_stats) throw new Problem('Не удалось прочитать биткоин-адрес. Повторите позже.', 502)
  const pending = data.mempool_stats || {funded_txo_sum: 0, spent_txo_sum: 0}
  const sats = BigInt(data.chain_stats.funded_txo_sum - data.chain_stats.spent_txo_sum + pending.funded_txo_sum - pending.spent_txo_sum)
  return sats > 0n ? [{asset:'BTC', amount: fromUnits(sats, 'BTC')}] : []
}
function mergeCoins(groups) {
  const totals = new Map()
  for (const coins of groups) for (const coin of coins) totals.set(coin.asset, addCoins(totals.get(coin.asset) || '0', coin.amount, coin.asset))
  return [...totals].map(([asset, amount]) => ({asset, amount: formatCoin(amount)}))
}
export async function readAddress(address) {
  const chain = detectChain(address)
  if (chain === 'btc') return btcBalances(address)
  if (chain === 'tron') return tronBalances(address)
  if (chain === 'evm') return evmBalances(address)
  throw new Problem('Нужен публичный адрес BTC, TRON или 0x. Сид-фраза и приватный ключ не подходят.')
}
export async function syncAccounts(accounts, {rates = true, addresses = true} = {}) {
  const next = normalizeAccounts(accounts)
  let rateError = null
  if (rates) {
    try { next.rates = await fetchRates() }
    catch (error) { rateError = error }
  }
  let addressError = null
  let synced = false
  if (addresses) {
    try {
      for (const wallet of next.wallets) {
        const addresses = walletAddresses(wallet)
        if (!addresses.length) continue
        wallet.coins = mergeCoins(await Promise.all(addresses.map(readAddress)))
        synced = true
      }
    } catch (error) { addressError = error }
  }
  if (addressError) throw addressError
  if (rateError && !next.rates.USDT && !synced) throw rateError instanceof Problem ? rateError : new Problem('Не удалось обновить курс. Повторите позже.', 502)
  return normalizeAccounts(next)
}
