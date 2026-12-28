# Status · working prototype on Stellar testnet
Last updated 28 December 2026.

## Works, and seen working
- **Contract** (`contracts/reserve`): deployed on testnet. 11 tests pass.
- **Payment rules** (`mobile/src/core`): encrypted session, saved debit before signing, saved claim before acknowledging, crash recovery, retries with the same bytes. Tests in `npm test`.
- **Settlement** (`mobile/src/chain`): real testnet transactions in [testnet-run.json](testnet-run.json).
- **Browser edition**: full payment with both phones cut off from the internet, then settled. Pictures and the transaction are in [browser-run](browser-run).
- **Android app** (`mobile/src/entry.tsx`, `mobile/modules/airclasp-radio`): two emulated Android 14 phones made their own accounts, went offline, found each other over Bluetooth, paid 15 test USDC and settled. The PIN prompt and secure storage were Android's own. The hand was drawn. Pictures are in [android-run](android-run). The camera palm reader also starts in the app ([android-camera](android-camera)), but no live hand has been shown to it there. If it cannot start within 45 seconds the app says so. The workflow is `.github/workflows/android.yml`.

Details, and what was not tested, are in [TESTS.md](TESTS.md).

## Decisions made while building
- **Reserve trust.** Every phone downloads the open reserves while online and refuses a payer it cannot find there. A list older than 24 hours is refused. This replaces signed snapshots, so no server has to be trusted, but the list grows with the number of open reserves.
- **One key per reserve.** A reserve is locked to a single device key that is never reused. Overlapping device permissions are impossible.
- **Refunds.** A reserve pays for 7 days. The owner can take the rest back one day after that, so late claims still have time to arrive.
- **Overspending.** Anyone holding a signed claim the reserve cannot cover can record it on Stellar. Phones that have synced then refuse that reserve.
- **Hand evidence.** MediaPipe finds the hand. Our own code reads the palm lines. No licensed palm check was used, so the phone's own lock is the real guard and the palm is a second step.
- **Test wallet.** The app makes its own testnet account. Connecting an outside wallet needs a WalletConnect project ID, which we do not have.
- **Test USDC.** Issued by us on testnet. It is not Circle's.
- **Android first.** The person being paid is the Bluetooth host and the payer connects to them.

## Next
1. Try two real Android phones, then real hands in different light. Record results in TESTS.md.
2. Write the iPhone half of `mobile/modules/airclasp-radio`. The TypeScript side needs no change.
3. Measure the palm check on consenting people, or replace it with a licensed one.
4. Replace the full reserve list with something smaller for large numbers of users.
5. Outside review of the contract before any talk of real money.
