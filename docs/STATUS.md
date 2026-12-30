# Status · working prototype on Stellar testnet
Last updated 29 December 2026 (Lagos).

## Latest source
Cjay tried the app on real phones and asked for the changes below on 29 December. They replace earlier decisions where the two differ.

- **PIN.** The app has its own 4-digit PIN, chosen on first run. The PIN is stretched and sealed in the phone's secure storage, and wrong tries make the wait longer. No fingerprint, face or phone lock is needed any more.
- **Palm check.** Rebuilt after the receiver's camera refused a real hand held in torch light. The payer still decides the match. Later the same day it was made stricter: a palm that is only fairly close must match in two looks, and the hand that puts the money down must also match the hand that picked it up. No lines are drawn over the hand.
- **Settling.** Only the phone that was paid submits the claim. The payer's manual settlement was removed.
- **Bluetooth.** The app asks Android to turn Bluetooth on. Android shows one Allow button, and since Android 13 no app may skip it. Cjay paid between two real Android phones on 29 December, but the first connection hung and the second worked. The paying phone now stops searching before it connects, and drops and repeats a stuck try by itself. **That fix has not been tried on real phones yet.**
- **Camera.** The palm reader loads while the payer checks the payment, so the camera should open at once. Not timed on a real phone yet.
- **Wallets.** Pick the Airclasp wallet or Freighter on first run and change it later. Offline steps are signed by a key on the phone, so Freighter is only asked online. One signed message lets the phone receive for a Freighter account.
- **Wallet connection.** On Cjay's phone the first WalletConnect build waited for ever and Varial (Freighter's new name) never opened. The app now has a time limit, says why it stopped, and can try again. MetaMask, Phantom and Solflare are listed with the reason they cannot be used. Cjay has since connected it on a real phone. A connection that stays silent is now replaced by itself.
- **Screens.** Home, Activity, Wallet and Settings, with Set aside, Add money, Send online, Receipt and How it works pages. The three-piece logo shows loading. No 3D art or glow.
- **Android only.** The iPhone radio was removed.
- **Public.** Cjay made this repository public on 29 December. The README links the demo video (two real phones), the launch film (a staged animation) and the direct app download. The hackathon entry and the Drips application were submitted that evening.
- **Computer demo with your own hand.** Until the evening of 29 December the demo's ready-made phones knew only the drawn palm, so **My camera** was always refused after **Set up both phones**. Picking My camera now makes Cjay's phone learn the real hand first. Tested with a video as the webcam, not yet by a person at a webcam.
- **Light, version 0.2.1.** Cjay saw the screen light up their palm in the dark only some of the time, and asked for it every time, plus help in strong light, without touching the palm check. The light used to wait until a palm had already been found, and went out again when anything changed. Now the whole picture is measured, so a dark room lights the screen at full brightness before any hand is found, and it stays lit until that scan ends. This covers teaching, picking up and dropping. A washed-out palm makes the camera darker where the phone allows it. `palm.ts` and `scan.ts` were not changed. **Not tried on real phones yet.** On 30 December Cjay put the 0.2.1 file behind the submitted v0.2.0 link, so the README, DoraHacks and Drips links all download 0.2.1. A public download matched it (sha256 `301c6694…`).
- **Also in 0.2.1.** The screen no longer goes to sleep while paying, being paid or scanning. Leaving the app during a scan and coming back opens the camera again. If nobody is found nearby after 10 seconds, the app says what to check.
- **Hands people really have.** Cjay asked for the edge cases of a palm check for people everywhere. The unchanged palm code was tried on 50 people's research photos in 16 cases. Wet, dirty, half-shaded and newly hennaed palms are often refused, so the teaching screen and both "didn't match" messages now say what to do. Numbers and gaps are in [TESTS.md](TESTS.md). The final 0.2.1 build passed all three emulator checks, including the dark-room screen, coming back to the app during a scan and giving the brightness back.
- A receiver with internet looks up a new reserve by itself, also in the middle of a payment. A receiver that has been offline since the reserve was opened cannot check it, so it refuses.

## Works, and seen working
- **Contract** (`contracts/reserve`): deployed on testnet. 11 tests pass.
- **Payment rules** (`mobile/src/core`): encrypted session, saved debit before signing, saved claim before acknowledging, crash recovery, retries with the same bytes. Tests in `npm test`.
- **Settlement** (`mobile/src/chain`): real testnet transactions in [testnet-run.json](testnet-run.json).
- **Browser edition**: full payment with both phones cut off from the internet, then settled. Pictures and the transaction are in [browser-run](browser-run).
- **Android app** (`mobile/src/entry.tsx`, `mobile/modules/airclasp-radio`): two emulated Android 14 phones made their own accounts, went offline, found each other over Bluetooth, paid 15 test USDC and settled. Secure storage was Android's own. The hand was drawn. Pictures are in [android-run](android-run). The camera palm reader also starts in the app ([android-camera](android-camera)), but no live hand has been shown to it there. If it cannot start within 45 seconds the app says so. The workflow is `.github/workflows/android.yml`.

Details, and what was not tested, are in [TESTS.md](TESTS.md).

## Decisions made while building
- **Reserve trust.** Every phone downloads the open reserves while online and refuses a payer it cannot find there. A list older than 24 hours is refused. This replaces signed snapshots, so no server has to be trusted, but the list grows with the number of open reserves.
- **One key per reserve.** A reserve is locked to a single device key that is never reused. Overlapping device permissions are impossible.
- **Refunds.** A reserve pays for 7 days. The owner can take the rest back one day after that, so late claims still have time to arrive.
- **Overspending.** Anyone holding a signed claim the reserve cannot cover can record it on Stellar. Phones that have synced then refuse that reserve.
- **Hand evidence.** MediaPipe finds the hand. Our own code reads the palm lines. No licensed palm check was used, so the PIN is the real guard and the palm is a second step.
- **Test wallet.** The app can make its own testnet account, or use a Freighter account.
- **Test USDC.** Issued by us on testnet. It is not Circle's.
- **Android first.** The person being paid is the Bluetooth host and the payer connects to them.

## Next
1. Try version 0.2.1 on the two real phones, in the dark and in strong light. The links already serve it. Fix what fails before 1 January, 17:00 UTC.
2. Repeat the payment on the two real phones and time the first Bluetooth connection and the camera. Record results in TESTS.md.
3. Try real hands in different light.
4. Measure the palm check on consenting people, or replace it with a licensed one.
5. Replace the full reserve list with something smaller for large numbers of users.
6. Outside review of the contract before any talk of real money.

## Build verification
The Android workflow builds the app, pays between two emulated phones, and publishes `airclasp.apk` on the Releases page only when that payment succeeds. See [the latest run](TESTS.md#29-december-2026--version-02).
