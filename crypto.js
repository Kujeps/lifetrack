import { Problem } from './store.js'
import { coinInfo, detectChain, formatCoin, fromUnits, normalizeAccounts } from './shared.js'

const USDT = {
  eth: {contract: '0xdac17f958d2ee523a2206206994597c13d831ec7', decimals: 6},
  bsc: {contract: '0x55d398326f99059ff775485246999027b3197955', decimals: 18},
  tron: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'
}
async function getJSON(url, options) {
  const response = await fetch(url, {signal: AbortSignal.timeout(15000), ...options})
  if (!response.ok) throw new Problem(`Не удалось получить рыночные данные (${response.status}).`, 502)
  return response.json()
}
async function rpc(url, method, params) {
  const data = await getJSON(url, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0', id:1, method, params})})
  if (!data?.result) throw new Problem('Сеть не вернула баланс адреса.', 502)
  return data.result
}
function tokenCall(address) {
  return '0x70a08231' + address.replace(/^0x/, '').toLowerCase().padStart(64, '0')
}
export async function fetchRates() {
  const [cbr, coins] = await Promise.all([
    getJSON('https://www.cbr-xml-daily.ru/daily_json.js'),
    getJSON('https://api.coingecko.com/api/v3/simple/price?ids=tether,bitcoin,ethereum,tron,binancecoin&vs_currencies=rub')
  ])
  const usd = cbr?.Valute?.USD?.Value
  return {
    USD: usd || coins?.tether?.rub || 0,
    USDT: coins?.tether?.rub || usd || 0,
    BTC: coins?.bitcoin?.rub || 0,
    ETH: coins?.ethereum?.rub || 0,
    TRX: coins?.tron?.rub || 0,
    BNB: coins?.binancecoin?.rub || 0,
    updated: new Date().toISOString()
  }
}
async function evmBalances(address) {
  const coins = []
  const chains = [
    ['ETH', 'https://ethereum.publicnode.com', USDT.eth],
    ['BNB', 'https://bsc-dataseed.binance.org', USDT.bsc]
  ]
  let usdt = 0n
  for (const [asset, url, token] of chains) {
    const native = await rpc(url, 'eth_getBalance', [address, 'latest'])
    const amount = fromUnits(BigInt(native), asset)
    if (amount !== '0') coins.push({asset, amount})
    const raw = await rpc(url, 'eth_call', [{to: token.contract, data: tokenCall(address)}, 'latest'])
    const diff = token.decimals - coinInfo.USDT.decimals
    usdt += diff > 0 ? BigInt(raw) / 10n ** BigInt(diff) : BigInt(raw) * 10n ** BigInt(-diff)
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
  const data = await getJSON(`https://mempool.space/api/address/${address}`)
  const sats = BigInt(data.chain_stats.funded_txo_sum - data.chain_stats.spent_txo_sum)
  return sats > 0n ? [{asset:'BTC', amount: fromUnits(sats, 'BTC')}] : []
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
  if (rates) {
    try { next.rates = await fetchRates() }
    catch { if (!next.rates.USDT) throw new Problem('Не удалось обновить курс. Повторите позже.', 502) }
  }
  if (addresses) {
    for (const wallet of next.wallets) {
      if (!wallet.address) continue
      wallet.coins = (await readAddress(wallet.address)).map(coin => ({asset: coin.asset, amount: formatCoin(coin.amount)}))
    }
  }
  return next
}
