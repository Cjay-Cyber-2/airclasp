<picture><source media="(prefers-color-scheme: dark)" srcset="assets/brand/airclasp-on-dark.svg"><img alt="Airclasp" src="assets/brand/airclasp-on-light.svg" width="220"></picture>

# Airclasp
**Money in your hands.**

Airclasp lets two people pay each other with test USDC on Stellar when neither phone has internet. You set money aside while online. Later you close your hand to "hold" a payment and open it over the other person's phone to let it go. The phones talk over Bluetooth, and the payment settles on Stellar when either phone is back online.

**Who it is for:** market sellers, riders, event stalls and anyone else who gets paid where the network drops.

**Testnet only.** No real money. This is a hackathon prototype, not a finished wallet.

![Airclasp paying offline between two phones](docs/verification/06-ready-to-send.png)

## How to run
You need [Node 22.18 or newer](https://nodejs.org) and a recent Chrome, Edge, Safari or Firefox. There are no keys, accounts or settings to fill in.

```sh
npm run demo
```

Run it from the top folder. It installs, builds, and then prints `Airclasp is ready: http://localhost:4173`. Open that address and:

1. Press **Set up both phones**. This makes two new accounts on Stellar's test network and locks 100 test USDC in the contract. It takes a minute or so.
2. Turn off **internet** under both phones.
3. On Ada's phone press **Receive**, type 15, press **Request**.
4. On Cjay's phone press **Send**, type 15, press **Find recipient**, pick Ada, press **Authorize**.
5. Follow the hand steps on each phone. The money moves with both phones offline.
6. Turn Ada's internet back on. The payment settles, and **View transaction** opens it on a public Stellar explorer.

Try **A stranger's hand** as well. The payment is refused and nothing is sent.

### On Android phones
Download `airclasp.apk` from this repository's **Releases** page onto two phones with Android 8 or newer and open it. Android will ask you to allow the install, because the app is not in the Play Store. Release downloads may predate this source. Current camera builds require strong device biometrics for enrollment and approval.

1. Online, on both phones: open Airclasp, type a name, press **Create test wallet**.
2. On the paying phone: press **Reserve**, **Add funds**, and set some money aside. Then press **Send** and teach it your palm.
3. On the other phone: press **Sync now**, so it knows about the new reserve.
4. Turn off Wi-Fi and mobile data on both. Leave Bluetooth on. Pay as in the steps above.

To build it yourself you need the Android SDK and Java 17: `cd mobile && npm install && npx expo run:android --variant release`.

### On iPhone

Use a Mac with Xcode, CocoaPods and an Apple signing team. Run `cd mobile && npm ci && npx expo run:ios --device --configuration Release`. Connect two physical phones and follow the Android steps. Both phones stay in the foreground. Expo Go does not contain the Airclasp radio. This path is awaiting a device run.

### Optional Freighter funding

Run the browser demo and open [Fund a phone](http://localhost:4173/#fund) on a computer with the Freighter extension. In the app, open **My wallet** from the person icon. Copy its public G address. Verify the full address on both displays. Connect a funded Testnet wallet in the browser. Review the test XLM cost, then approve the payment in Freighter. After confirmation tap **Sync now** on the phone, then **Reserve → Add funds**. The extension never has to send its secret key to Airclasp. No extension is needed for the built-in demo.

This page uses the pilot issuer's offer at 10 test USDC per test XLM, plus the transaction fee. If liquidity disappears the swap can fail. After an interrupted submission check the transaction before retrying. The form does not prove ownership of the destination.

### Checks
| Command | What it checks |
|---|---|
| `cd contracts && cargo test` | The Stellar contract |
| `cd mobile && npm install && npm test` | Payment rules, encryption, palm code, Bluetooth framing |
| `cd mobile && npm run build:web && CHROME=/path/to/chrome node e2e/demo.ts --offline` | The whole demo in a browser with no internet |
| `cd mobile && node scripts/testnet.ts` | A full set of real test network payments, including cheating attempts |

## On Stellar's test network
| | |
|---|---|
| Reserve contract | [`CBNX6XE6WJD25MVGFMP5SZ5VUIU64TEAZRXVREZ47FGSHWGQB4TG7BID`](https://stellar.expert/explorer/testnet/contract/CBNX6XE6WJD25MVGFMP5SZ5VUIU64TEAZRXVREZ47FGSHWGQB4TG7BID) |
| Test USDC issuer (ours, not Circle's) | `GBW7HZ6HQZGDDTVD67KJOPFAIE3LUUA7MNLEWE444HEXWY6YAQCGNGUU` |
| An offline payment made on screen, then settled | [`e1f696d5…`](https://stellar.expert/explorer/testnet/tx/e1f696d5c34fd0263968bfb394ae619d1f493b950142347e0216fc8f21362f08) |
| The same between two emulated Android phones, over Bluetooth | [`fa9832c1…`](https://stellar.expert/explorer/testnet/tx/fa9832c1f1cfbfd5c8fda8c9b39ceb2a5574428bb44111c942747ed4adb14cbf) |
| A copied phone's second promise, caught and recorded | [`c72d34e1…`](https://stellar.expert/explorer/testnet/tx/c72d34e1876d1e0789fe25e8c5968b971ac68c03d524dceeaa667dba7415effc) |

Every transaction from our test run is in [docs/testnet-run.json](docs/testnet-run.json).

## How it works
1. **Set aside.** While online, your money moves from your account into the contract. It is tied to one key that lives only on your phone.
2. **Sync.** Every phone downloads the list of open reserves. That lets the person being paid check, with no internet, that your reserve is real and holds enough.
3. **Agree.** The phones connect and encrypt what they say. Both people must have typed the same amount. You see the name, the end of their account and the amount, then unlock your phone to approve.
4. **Close and open your hand.** Your phone reads your palm as you close your hand. The other phone's camera reads it again as you open it, and sends the reading back. Only if your own phone says it matches does it sign the payment.
5. **Save first, then send.** Your phone writes the payment down and takes it off your balance before anything leaves it. A crash or a lost connection cannot make it forget.
6. **Settle.** Either phone can submit the saved claim after acknowledgment. If the acknowledgment is lost, the sender checks the original reference before deciding whether to submit it manually. It can only ever pay the person named in it, and only once.

## What to be honest about
**A payment made offline can still fail.** Your own app will not let you spend the same money twice. But someone who breaks into their own phone and copies it could promise the same money to two people who are both offline. Neither can know until they get online. The contract pays whoever arrives first, refuses the other, and records proof that the owner overspent. New payments from that reserve are then refused by every phone that has synced. The second person still loses out. No offline system without special hardware can fully prevent this, so the app calls each offline payment "pending" and says it may fail.

**Palm matching is experimental.** It compares palm lines with ordinary code we wrote ourselves. It has not been measured on real people, so we make no claim about how often it is wrong. A good photo may fool it, and the other person's phone has to be trusted with the reading it takes. That is why your phone’s biometric prompt guards camera payments, and the palm alone can never spend. Palm pictures are never saved or sent. Your phone keeps a code made from your palm lines, and the phone you pay sees one such code for that payment.

**A reserve is locked for a while.** You can pay from it for 7 days. After that there is a one-day wait so late payments can still arrive, and then you can take back what is left.

### Real and simulated
| Part | Browser demo | Android app |
|---|---|---|
| Contract, accounts, settlement | Real, test network | Real, test network |
| Payment rules and encryption | Real | Real, same code |
| Link between phones | **Simulated**, inside one page | Bluetooth, real app code |
| Hand | **Drawn** by default, or your own camera | Camera |
| Phone lock | **Simulated** button | Strong device biometrics in camera builds |
| "No internet" | A switch that blocks the app's requests | Real |

### Not finished
- **iPhone.** The Swift radio and scanner integration need a signed Xcode build and cross-device testing.
- **Real hands and real phones.** We paid between two emulated Android phones over their virtual Bluetooth, using the drawn hand. The app's camera palm reader starts on an emulated phone too. We have not yet tried two physical phones or a live person's hand. Our camera checks used sample photos.
- **Outside wallets.** Browser funding supports Freighter on Testnet. The phone still owns its separate test account. Direct mobile WalletConnect signing is outstanding.
- **Large scale.** Each phone downloads every open reserve. That is fine for a pilot, not for millions of people.
- **Not audited.** Do not use this with real money.

## Where things are
| Folder | What is in it |
|---|---|
| `contracts/reserve` | The Soroban contract, in Rust |
| `mobile/src/core` | Payment rules, encryption, palm code. No screens or network |
| `mobile/src/chain` | Everything that talks to Stellar |
| `mobile/src/screens`, `src/ui` | The app |
| `mobile/src/demo` | The two-phone browser page and the drawn hand |
| `mobile/modules/airclasp-radio` | Android Bluetooth in Kotlin and iOS CoreBluetooth in Swift |
| `mobile/scanner` | The camera page that finds the hand |

[Product](docs/PRD.md) · [Interface and motion](docs/DESIGN.md) · [Trust and architecture](docs/ARCHITECTURE.md) · [Tests and results](docs/TESTS.md) · [Current status](docs/STATUS.md) · [Asset guide](design/README.md)

Hand finding uses Google's [MediaPipe](https://ai.google.dev/edge/mediapipe) hand model (Apache 2.0). Text is set in [Inter](https://rsms.me/inter/) (OFL).

## Licence
Airclasp is open source under the [MIT licence](LICENSE).
