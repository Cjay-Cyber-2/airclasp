// Pure preflight for a previously authenticated request. No signing or persistence.
export function parseAmount(input: string): bigint {
  const match = /^(0|[1-9]\d{0,11})(?:\.(\d{1,7}))?$/.exec(input)
  if (!match) throw new Error('Enter a valid amount')
  const units = BigInt(match[1]) * 10_000_000n + BigInt((match[2] ?? '').padEnd(7, '0'))
  if (units <= 0n || units > 9_223_372_036_854_775_807n) throw new Error('Amount out of range')
  return units
}

type Terms = {
  requestId: string
  recipient: string
  assetId: string
  amount: string
}

type Reserve = {
  assetId: string
  available: bigint
  validUntilMs: number
  committedRequests: ReadonlySet<string>
}

export function preflight(
  approved: Terms,
  request: Terms & {expiresAtMs: number},
  reserve: Reserve,
  nowMs: number,
) {
  if (![nowMs, request.expiresAtMs, reserve.validUntilMs].every(Number.isSafeInteger) ||
      nowMs >= Math.min(request.expiresAtMs, reserve.validUntilMs)) {
    throw new Error('Refresh request or reserve')
  }
  for (const field of ['requestId', 'recipient', 'assetId'] as const) {
    if (!approved[field].trim() || approved[field] !== request[field]) {
      throw new Error('Payment details changed')
    }
  }
  if (reserve.assetId !== request.assetId) throw new Error('Wrong asset')
  if (reserve.committedRequests.has(request.requestId)) throw new Error('Already committed')
  const units = parseAmount(request.amount)
  if (units !== parseAmount(approved.amount)) throw new Error('Amounts differ')
  if (units > reserve.available) throw new Error('Insufficient offline funds')
  return {units, remainingIfCommitted: reserve.available - units}
}
