import {ChainError, ContractError, type Chain} from './chain.ts'
import type {Incoming, Outgoing, Wallet} from '../core/wallet.ts'

export type SettlementChain = Pick<Chain, 'listReserves' | 'balance' | 'redeem' | 'reportOverdraft' | 'isPaid'>

/**
 * Bring a phone up to date: refresh its copy of the reserve list, cash in every claim it
 * holds, and check which of its own payments have landed. Safe to run again at any time.
 */
export async function sync(
  chain: SettlementChain, wallet: Wallet, accountSecret: Uint8Array, deviceKey: string | null, now: () => number,
): Promise<void> {
  const startedAtMs = now()
  // Oldest first: the first claim to arrive is the one that gets paid.
  for (const payment of [...wallet.state.incoming].reverse()) {
    if (payment.status === 'pending') await settle(chain, wallet, accountSecret, payment)
  }
  for (const payment of [...wallet.state.outgoing].reverse()) {
    if (!payment.settled) await reconcile(chain, wallet, payment, accountSecret, now())
  }
  const listings = await chain.listReserves()
  wallet.setListings(listings, startedAtMs)
  // Finds the reserve again if the app closed between opening it and saving it.
  if (!wallet.state.reserve && deviceKey) {
    const own = listings.find(entry => entry.deviceKey === deviceKey && entry.owner === wallet.state.account && !entry.closed)
    if (own) wallet.setReserve(own)
  }
  wallet.setWalletBalance(await chain.balance(wallet.state.account!))
}

async function settle(chain: SettlementChain, wallet: Wallet, secret: Uint8Array, payment: Incoming) {
  const {paymentId, signed} = payment
  try {
    const {tx} = await chain.redeem(secret, signed)
    wallet.updateIncoming(paymentId, {status: 'settled', tx, note: null})
  } catch (error) {
    const code = error instanceof ChainError ? error.code : null
    if (code === ContractError.AlreadyPaid || await chain.isPaid(signed.claim.reserveId, paymentId).catch(() => false)) {
      wallet.updateIncoming(paymentId, {status: 'settled', note: 'Already paid into your account'})
    } else if (code === ContractError.InsufficientReserve) {
      await report(chain, wallet, secret, payment)
    } else if (code === ContractError.ClaimExpired || code === ContractError.ReserveClosed) {
      wallet.updateIncoming(paymentId, {status: 'expired', note: 'Not cashed in before the deadline'})
    } else {
      wallet.updateIncoming(paymentId, {status: 'pending', note: 'Could not reach Stellar. It will be tried again'})
      throw error
    }
  }
}

/** The payer signed for more than the reserve holds. Put their signature on public record. */
async function report(chain: SettlementChain, wallet: Wallet, secret: Uint8Array, payment: Incoming) {
  const note = 'The payer promised this money to someone else first. Their signature is now on public record'
  try {
    const {tx} = await chain.reportOverdraft(secret, payment.signed)
    wallet.updateIncoming(payment.paymentId, {status: 'overdrawn', tx, note})
  } catch (error) {
    if (!(error instanceof ChainError) || error.code !== ContractError.AlreadyReported) throw error
    wallet.updateIncoming(payment.paymentId, {status: 'overdrawn', note})
  }
}

async function reconcile(chain: SettlementChain, wallet: Wallet, payment: Outgoing, secret: Uint8Array, now: number) {
  if (await chain.isPaid(payment.reserveId, payment.paymentId)) {
    wallet.markPaid(payment.paymentId, null)
    return
  }
  // An acknowledgment proves the recipient saved this exact claim. Never initiate
  // redemption automatically when delivery was ambiguous. The receipt offers a manual retry.
  if (payment.delivery !== 'delivered' || !payment.signed || now >= payment.signed.claim.expiresAt * 1000) return
  try {
    const {tx} = await chain.redeem(secret, payment.signed)
    wallet.markPaid(payment.paymentId, tx)
  } catch (error) {
    if (error instanceof ChainError && error.code === ContractError.AlreadyPaid) {
      wallet.markPaid(payment.paymentId, null)
      return
    }
    // A simultaneous recipient submission can win after simulation.
    if (await chain.isPaid(payment.reserveId, payment.paymentId)) {
      wallet.markPaid(payment.paymentId, null)
      return
    }
    throw error
  }
}
