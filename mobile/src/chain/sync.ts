import {ChainError, ContractError, type Chain, type Signer} from './chain.ts'
import type {Incoming, Outgoing, Wallet} from '../core/wallet.ts'

export type SettlementChain = Pick<Chain, 'listReserves' | 'balance' | 'redeem' | 'reportOverdraft' | 'isPaid'>

/**
 * Bring a phone up to date: refresh its copy of the reserve list, cash in every claim it
 * holds, and check which of its own payments have landed. `signer` is the phone's own key: it pays the
 * small network fee, and the contract only ever pays the account named in the claim.
 * Safe to run again at any time.
 */
export async function sync(
  chain: SettlementChain, wallet: Wallet, signer: Signer, deviceKey: string | null, now: () => number,
): Promise<void> {
  const startedAtMs = now()
  // Oldest first: the first claim to arrive is the one that gets paid.
  // One that cannot settle yet must not hold up the ones behind it.
  const failures: unknown[] = []
  for (const payment of [...wallet.state.incoming].reverse()) {
    if (payment.status === 'pending') await settle(chain, wallet, signer, payment).catch(error => failures.push(error))
  }
  for (const payment of [...wallet.state.outgoing].reverse()) {
    if (!payment.settled) await reconcile(chain, wallet, payment)
  }
  const listings = await chain.listReserves()
  wallet.setListings(listings, startedAtMs)
  // Finds the reserve again if the app closed between opening it and saving it.
  if (!wallet.state.reserve && deviceKey) {
    const own = listings.find(entry => entry.deviceKey === deviceKey && entry.owner === wallet.state.account && !entry.closed)
    if (own) wallet.setReserve(own)
  }
  const {usdc, xlm} = await chain.balance(wallet.state.account!)
  wallet.setWalletBalance(usdc, xlm)
  if (failures.length) throw failures[0]
}

async function settle(chain: SettlementChain, wallet: Wallet, signer: Signer, payment: Incoming) {
  const {paymentId, signed} = payment
  try {
    const {tx} = await chain.redeem(signer, signed)
    wallet.updateIncoming(paymentId, {status: 'settled', tx, note: null})
  } catch (error) {
    const code = error instanceof ChainError ? error.code : null
    if (code === ContractError.AlreadyPaid || await chain.isPaid(signed.claim.reserveId, paymentId).catch(() => false)) {
      wallet.updateIncoming(paymentId, {status: 'settled', note: 'Already paid into your account'})
    } else if (code === ContractError.InsufficientReserve) {
      await report(chain, wallet, signer, payment)
    } else if (code === ContractError.ClaimExpired || code === ContractError.ReserveClosed) {
      wallet.updateIncoming(paymentId, {status: 'expired', note: 'Not cashed in before the deadline'})
    } else {
      wallet.updateIncoming(paymentId, {status: 'pending', note: 'Could not reach Stellar. It will be tried again'})
      throw error
    }
  }
}

/** The payer signed for more than the reserve holds. Put their signature on public record. */
async function report(chain: SettlementChain, wallet: Wallet, signer: Signer, payment: Incoming) {
  const note = 'The payer promised this money to someone else first. Their signature is now on public record'
  try {
    const {tx} = await chain.reportOverdraft(signer, payment.signed)
    wallet.updateIncoming(payment.paymentId, {status: 'overdrawn', tx, note})
  } catch (error) {
    if (!(error instanceof ChainError) || error.code !== ContractError.AlreadyReported) throw error
    wallet.updateIncoming(payment.paymentId, {status: 'overdrawn', note})
  }
}

/** The person who was paid cashes the payment in. The payer only looks whether that has happened. */
async function reconcile(chain: SettlementChain, wallet: Wallet, payment: Outgoing) {
  if (await chain.isPaid(payment.reserveId, payment.paymentId)) wallet.markPaid(payment.paymentId, null)
}
