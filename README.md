<picture><source media="(prefers-color-scheme: dark)" srcset="assets/brand/airclasp-on-dark.svg"><img alt="Airclasp" src="assets/brand/airclasp-on-light.svg" width="220"></picture>

# Airclasp
**Money in your hands.**

Airclasp lets two people pay each other with test USDC on Stellar when neither phone has internet. You set money aside while online. Later you close your hand to "hold" a payment and open it over the other person's phone to let it go. The phones talk over Bluetooth, and the payment settles on Stellar when a phone is back online.

**Who it is for:** market sellers, riders, event stalls and anyone else who gets paid where the network drops.

**Testnet only.** No real money. This is a hackathon prototype, not a finished wallet.

**Watch:** [the demo on two real Android phones](https://youtu.be/lw9Ne-NoY6U) and [the launch film](https://youtu.be/trNKxtJ7k1k), which is a staged animation.

**Try it on Android:** [download the app](https://github.com/Cjay-Cyber-2/airclasp/releases/download/v0.2.0/airclasp.apk). Android only for now.

**Don't want to install an app?** Try the short two-phone demo on your computer with one command, `npm run demo`. Both phones run side by side on one page, with a drawn hand or your own hand through your camera. The payments settle on Stellar's test network. The Bluetooth is simulated, and "no internet" is a switch on the page. [Steps below](#how-to-run).

![Airclasp paying offline between two phones](docs/browser-run/07-in-your-hand.png)

## How to run
You need [Node 22.18 or newer](https://nodejs.org) and a recent Chrome, Edge, Safari or Firefox. There are no keys, accounts or settings to fill in.

```sh
npm run demo
```

Run it from the top folder. It installs, builds, and then prints `Airclasp is ready: http://localhost:4173`. Open that address and:

1. Press **Set up both phones**. This makes two new accounts on Stellar's test network and locks 100 test USDC in the contract. It takes a minute or so.
2. Turn off **internet** under both phones.
3. On Ada's phone press **Receive**, type 15, press **Ask for it**.
4. On Cjay's phone press **Send**, type 15, press **Find them**, pick Ada, press **Continue** and type the PIN **1234**.
5. Follow the hand steps on each phone. The payment moves with both phones offline.
6. Turn Ada's internet back on. The payment settles, and the receipt links to it on a public Stellar explorer.

Try **A stranger's hand** as well. The payment is refused and nothing is sent.

**Use your own hand:** pick **My camera** at the top and allow the camera. Press **Send** on Cjay's phone, and it learns your palm first with three quick looks. Then pay as above: close your hand at Cjay's phone, and open it at Ada's. The picture stays in the page.

### On Android phones
[Download `airclasp.apk`](https://github.com/Cjay-Cyber-2/airclasp/releases/download/v0.2.0/airclasp.apk) from this repository's [Releases](https://github.com/Cjay-Cyber-2/airclasp/releases) page onto two phones with Android 8 or newer and open it. Android will ask you to allow the install, because the app is not in the Play Store. The phones need no screen lock, fingerprint or face set up.

1. Online, on both phones: press **Get started**, type a name, choose a 4-digit PIN and pick a wallet. The built-in **Airclasp wallet** is ready in seconds with free test money.
2. On the paying phone: press **Set money aside**, choose an amount and type your PIN. Then press **Send** and teach it your palm.
3. Keep the other phone open and online for a moment. It picks up the new reserve by itself, or pull down to refresh.
4. Turn off Wi-Fi and mobile data on both. Pay as in the steps above. If Bluetooth is off, the app asks to turn it on and you press **Allow** once.

To build it yourself you need the Android SDK and Java 17: `cd mobile && npm install && npx expo run:android --variant release`.

### Your own wallet
The wallet choice at the start can be changed later in **Settings**. With Freighter (renamed Varial in 2026) your account and money stay in Freighter, and it asks you to approve each online step: connecting, adding test money, setting money aside and taking it back. Switch it to **Test Net** first. On Android, **Another wallet** opens any other wallet app that takes WalletConnect; it must support Stellar's test network. MetaMask, Phantom and Solflare are listed with a plain note that they do not. Paying offline is approved with the PIN and your palm instead, because Freighter cannot sign without internet.

| Where | How | State |
|---|---|---|
| Computer | The Freighter extension in Chrome. In the demo press **Start over with new phones**, then **Get started** on one phone and pick Freighter | Works on the test network with a [stand-in for the extension](docs/freighter-run) that answers the same messages. Not yet tried with the real one |
| Android phone | The Freighter app, through WalletConnect | Works on the test network with a [stand-in for the app](docs/android-freighter) at the other end of the real WalletConnect network: it connected and set money aside. Not yet tried with the real one |

You can also open [Fund a phone](http://localhost:4173/#fund) in the running demo and send test USDC from a Freighter extension to any phone's address.

### Checks
| Command | What it checks |
|---|---|
| `cd contracts && cargo test` | The Stellar contract |
| `cd mobile && npm install && npm test` | Payment rules, encryption, palm code, Bluetooth framing |
| `cd mobile && npm run build:web && CHROME=/path/to/chrome node e2e/demo.ts --offline` | The whole demo in a browser with no internet |
| `cd mobile && npm run build:web && CHROME=/path/to/chrome node e2e/freighter.ts` | A test network payment between two Freighter-style accounts |
| `cd mobile && node scripts/testnet.ts` | A full set of real test network payments, including cheating attempts |

## On Stellar's test network
| | |
|---|---|
| Reserve contract | [`CBNX6XE6WJD25MVGFMP5SZ5VUIU64TEAZRXVREZ47FGSHWGQB4TG7BID`](https://stellar.expert/explorer/testnet/contract/CBNX6XE6WJD25MVGFMP5SZ5VUIU64TEAZRXVREZ47FGSHWGQB4TG7BID) |
| Test USDC issuer (ours, not Circle's) | `GBW7HZ6HQZGDDTVD67KJOPFAIE3LUUA7MNLEWE444HEXWY6YAQCGNGUU` |
| An offline payment made on screen, then settled | [`b83811d9…`](https://stellar.expert/explorer/testnet/tx/b83811d94e5809aa788b021e477dadb8aeb56c6e16e802b6b188cab1cc7ff423) |
| The same between two Freighter-style accounts | [`9a3ad3ca…`](https://stellar.expert/explorer/testnet/tx/9a3ad3ca3b945a776cf5c2d0cdbd8db408a42935f11b0ea656b6b965bcb5e500) |
| The same between two emulated Android phones, over Bluetooth | [`14b2387a…`](https://stellar.expert/explorer/testnet/tx/14b2387a5fe35c9a55168713e63ea2e9fa76cda2f068a46b30dff69ff4caea4d), [pictures](docs/android-run) |
| A copied phone's second promise, caught and recorded | [`c72d34e1…`](https://stellar.expert/explorer/testnet/tx/c72d34e1876d1e0789fe25e8c5968b971ac68c03d524dceeaa667dba7415effc) |

Every transaction from our test run is in [docs/testnet-run.json](docs/testnet-run.json).

## How it works
1. **Set aside.** While online, your money moves from your account into the contract. It is tied to one key that lives only on your phone.
2. **Sync.** Every phone downloads the list of open reserves. That lets the person being paid check, with no internet, that your reserve is real and holds enough.
3. **Agree.** The phones connect and encrypt what they say. Both people must have typed the same amount. You see the name, the end of their account and the amount, then type your Airclasp PIN to approve.
4. **Close and open your hand.** Your phone reads your palm as you close your hand. The other phone's camera reads it again as you open it, and sends the reading back. Only if your own phone says it matches does it sign the payment.
5. **Save first, then send.** Your phone writes the payment down and takes it off your balance before anything leaves it. A crash or a lost connection cannot make it forget.
6. **Settle.** The phone that was paid submits the saved claim by itself once it has internet. The claim can only ever pay the person named in it, and only once.

## What to be honest about
**A payment made offline can still fail.** Your own app will not let you spend the same money twice. But someone who breaks into their own phone and copies it could promise the same money to two people who are both offline. Neither can know until they get online. The contract pays whoever arrives first, refuses the other, and records proof that the owner overspent. New payments from that reserve are then refused by every phone that has synced. The second person still loses out. No offline system without special hardware can fully prevent this, so the app calls each offline payment "pending" and says it may fail.

**Palm matching is experimental.** Google's MediaPipe finds the hand and our own code compares the palm lines. We measured it on public research photos: 324 comparisons of the same palm and 1,296 between different people. It accepted no stranger. It read every normal, blurred, shaky, far-away and torch-lit photo, and missed about 20 in 100 when the hand was badly tilted. With the stricter rule used now, on clear photos of 600 palms taken on two different days, 9,000 tries by strangers were all refused, and the real owner was refused in about 2 of 100 whole payments and would have to try again. These are tests on photos, not a certified result on live people, and no palm check is right every time. A wet or dirty palm, a hard shadow, or new henna or ink often gets refused, so use a clean, dry, bare hand and teach it again if your palm changes. We have not tested enough people of every skin tone, and it needs a hand that can open and close. A good photo of a palm may fool it, and the other person's phone has to be trusted with the reading it takes. That is why the PIN always comes first and the palm alone can never spend. Palm pictures are never saved or sent. Your phone keeps a code made from your palm lines, and the paid phone sends yours one such code for each payment.

**A reserve is locked for a while.** You can pay from it for 7 days. After that there is a one-day wait so late payments can still arrive, and then you can take back what is left.

### Real and simulated
| Part | Browser demo | Android app |
|---|---|---|
| Contract, accounts, settlement | Real, test network | Real, test network |
| Payment rules and encryption | Real | Real, same code |
| Link between phones | **Simulated**, inside one page | Bluetooth, real app code |
| Hand | **Drawn** by default, or your own camera | Camera |
| PIN | Real, 1234 for the two ready-made phones | Real, chosen by you |
| "No internet" | A switch that blocks the app's requests | Real |

### Not finished
- **iPhone.** Not supported. The app is for Android, and the demo runs in any desktop browser.
- **Real hands and real phones.** Payments between two real Android phones with a real hand have worked. The first Bluetooth connection hung there and needed a second try. We changed how it connects and tested that on two emulated phones, with a drawn hand from a test build, but not yet again on real ones. The app you download only accepts the camera.
- **Freighter.** See the table above for what each connection still needs.
- **USDC from other networks.** Airclasp pays only with test USDC that is already on Stellar. Money on another network has to be moved to Stellar first, online. That step is not in the app.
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
| `mobile/modules/airclasp-radio` | Android Bluetooth in Kotlin |
| `mobile/scanner` | The camera page that finds the hand |

[Product](docs/PRD.md) · [Interface and motion](docs/DESIGN.md) · [Trust and architecture](docs/ARCHITECTURE.md) · [Tests and results](docs/TESTS.md) · [Current status](docs/STATUS.md) · [Asset guide](design/README.md)

Hand finding uses Google's [MediaPipe](https://ai.google.dev/edge/mediapipe) hand model (Apache 2.0). Text is set in [Inter](https://rsms.me/inter/) (OFL).

## Licence
Airclasp is open source under the [MIT licence](LICENSE).
