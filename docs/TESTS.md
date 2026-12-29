# Acceptance and demo
Record device models, OS, build, timestamps and outcomes without biometric data. Run both directions between iPhone and Android with Wi-Fi and mobile data off. Measure median and p95 from selection to saved receipt including human input. Record cold start and discovery separately.
 
| Exercise | Expected |
|---|---|
| Bluetooth off, denied, revoked, unsupported | Explain recovery, retain history |
| Same price and two Adas | Require explicit destination, reject swapped account |
| 15 vs 14 or different issuer | Refuse before signature |
| 100 reserved, 80 issued then 21 attempted | Block even after restart |
| Two distinct 15 orders for same merchant | Accept independently, 70 remains |
| Duplicate request, stale nonce, edited amount | No new debit, require new authorization on edit |
| Wrong hand, open without fist, replay, photo, poor light | Refuse or recapture, no signed claim |
| Cancel or biometric failure | No payment |
| Disconnect after signing, kill app, lost acknowledgment | Preserve debit and retry original payment once safely |
| Receiver reconnects alone | Pending until confirmed redemption, duplicate submission never pays twice |
| Compromised device gives two peers conflicting claims | Expose rejection and preserve dispute record, no false settlement |
| Refund, expired claim, account lacks asset eligibility | Explain outcome, preserve records |
| Large text, VoiceOver, TalkBack, reduced motion, either hand | Readable prompts, focus order, no clipping |
 
Measure false accepts, false rejects, spoof acceptance and time across consenting users, lighting and cameras. Record sample size. A successful demo cannot certify biometric accuracy.

# Results · 28 December 2026
These are for the first version. The app has changed since: see [version 0.2](#29-december-2026--version-02).

"Browser" is the two-phone page. "Emulator" is two Android 14 emulators with a shared virtual Bluetooth radio. "Code" is an automated test of the same code the app runs. **No row has been tried on real phones or with a live person yet.**

| Exercise | Result | Where |
|---|---|---|
| Pay with no internet on either phone | Pass. No outside request was made | Browser |
| Settle when the receiver reconnects alone | Pass, transaction `e1f696d5…` | Browser, testnet |
| Receiver chosen explicitly, swapped account | Pass | Code |
| 15 vs 14, or a different contract | Refused before signing | Code |
| 100 reserved, 80 promised, then 21 more | Blocked, also after restart | Code |
| Two separate 15 payments to one person | Both settled | Code, testnet |
| Duplicate request, edited amount | No new debit | Code |
| Wrong hand | Refused, nothing sent | Browser, with drawn hands |
| Open without a fist | Not accepted | Code |
| Poor light, hand too far, blurred | Asks again | Code |
| Lost reply after signing, app killed | Money stays set aside, same payment is retried | Code |
| Same payment sent to the contract twice | Paid once | Code, testnet |
| Copied phone promises the same money twice | First claim paid, second refused and recorded, `c72d34e1…` | Testnet |
| Take money back early | Refused | Code, testnet |
| Take money back after the wait | Paid | Code, testnet, on a copy of the contract with a 5-second wait |
| Find, connect and pay over Bluetooth with Wi-Fi and mobile data off | Pass, transaction [`fa9832c1…`](https://stellar.expert/explorer/testnet/tx/fa9832c1f1cfbfd5c8fda8c9b39ceb2a5574428bb44111c942747ed4adb14cbf) | Emulator, with a drawn hand |
| Phone PIN asked before paying | Pass, one payment | Emulator |
| Camera reader starts inside the app with no internet needed for its files | Pass, it opened the camera and asked for a palm ([picture](android-camera/03-camera-reader.png), from the current app) | Emulator with Google's Android 14 image. The plain Android image cannot open a camera in any web page |
| Camera finds an open hand | 125 of 125 sample photos | Google's sample photos, not a live person |
| Camera finds a fist | 20 of 24 sample photos | Same |
| Whole palm teaching from a camera feed | Pass | Chrome, with a video made from still photos |

**Not tested:** real phones, live hands, a photo held up to the camera, a replayed palm code from a dishonest receiver, false accepts and rejects across people, iPhone, TalkBack and VoiceOver, connection times, Bluetooth being switched off or refused halfway.

## 29 December 2026 · Lagos

The browser test used two app instances, drawn hands and a simulated encrypted link. Stellar requests were routed through the workspace network proxy. The offline portion asserted zero external requests. [Testnet receipt](verification/result.json) and [transaction](https://stellar.expert/explorer/testnet/tx/7a616a62991e141ac617f7ff9b93d398ba4204b0e9b3ea8d268e734d54c12787).

| Step | Observation |
|---|---|
| [Setup](verification/02-loading.png) | The logo shows while the wallets are created. Both internet switches wait for the receiving phone to finish downloading the reserve. |
| [Grab](verification/06-ready-to-send.png) | Cjay reviews Ada and 15 USDC. A matching drawn palm and fist arm the payment. |
| [Offline](verification/08-received.png) | Ada stores the claim. The 100 USDC reserve has 85 USDC left. |
| [Hand switched at release](verification/14-release-refused.png) | The enrolled hand grabs, the other drawn hand opens. No new debit. An 86 USDC attempt is also blocked. |
| [Reconnection](verification/16-both-settled.png) | Ada redeems the 15 USDC claim, then Cjay reconnects and sees the same result. |

TypeScript passed. All 50 automated checks passed, including sender-only redemption, missing acknowledgments, a second hand, a paused camera and maximum Freighter swap cost. Android and iOS project generation, module discovery and JavaScript exports passed. The Swift source was syntax parsed on Linux. This does not compile CoreBluetooth or verify WKWebView capture. The Freighter route rendered and the transaction builder was tested locally. Extension signing and physical camera accuracy still require device testing.

The separate [contract run](testnet-run.json) used disposable accounts, an in-memory link and synthetic palms. It settled two 15 USDC purchases and a 20 USDC purchase, rejected replay and conflicting redemption, recorded the conflict and tested a refund on the short-window contract.

## 29 December 2026 · version 0.2
The app after the changes listed in [STATUS.md](STATUS.md). "Emulator" is two Android 14 emulators with a shared virtual Bluetooth radio, both with Wi-Fi and mobile data off while paying.

| Exercise | Result | Where |
|---|---|---|
| Types, and 67 automated tests | Pass | Code |
| Full payment on the new screens, then settled | Pass, transaction [`b83811d9…`](https://stellar.expert/explorer/testnet/tx/b83811d94e5809aa788b021e477dadb8aeb56c6e16e802b6b188cab1cc7ff423), [pictures](browser-run) | Browser, testnet |
| Wrong hand when closing, and another hand when opening | Refused, nothing sent | Browser, with drawn hands |
| App PIN asked before every payment | Pass | Browser, emulator |
| Three offline purchases, a copied phone, a repeated claim, early and late refunds | All as expected ([every transaction](testnet-run.json)) | Code, testnet |
| Pay between two Freighter accounts, with Freighter never asked while offline | Pass, transaction [`9a3ad3ca…`](https://stellar.expert/explorer/testnet/tx/9a3ad3ca3b945a776cf5c2d0cdbd8db408a42935f11b0ea656b6b965bcb5e500), [pictures](freighter-run) | Browser, testnet, with a stand-in for the extension |
| Bluetooth off: the app asks, one press on Allow turns it on | Pass ([picture](android-run/10-bluetooth-question.png)) | Emulator |
| Camera palm reader starts inside the app and asks for a palm | Pass ([picture](android-camera/03-camera-reader.png)) | Emulator with Google's Android 14 image |
| Find, connect and pay over Bluetooth, settles by itself when the internet returns | Pass, transaction [`14b2387a…`](https://stellar.expert/explorer/testnet/tx/14b2387a5fe35c9a55168713e63ea2e9fa76cda2f068a46b30dff69ff4caea4d), [pictures](android-run) | Emulator, with a drawn hand |

### Palm check, on public research photos
The photos were changed to look like bad phone pictures. 324 comparisons were of the same palm and 1,296 of different people's palms. The photos are not in this repository.

| Condition | Same palm missed |
|---|---|
| Normal, blurred, shaky, far away, dark with a torch | 0 |
| Badly tilted | 16.7% |

No stranger was accepted. The check it replaced missed 23% of torch-lit palms and 95% of tilted ones on the same photos.

### Failures found and fixed on the way
- New wallets failed to open, because Stellar's library reports an error for an account that has never held USDC.
- A Freighter account that had never held the test USDC could not be paid. Connecting now sets this up.
- Without the Freighter extension, connecting waited for ever.
- The older Freighter library dropped the account to sign with, so Freighter used whichever one was open.

**Tried by Cjay on a real Android phone, 29 December:** the app installs and opens, and the wallet page rightly says Freighter needs its project ID. The first hand drawing looked thin, so every hand is now a rendered 3D one (`assets/hand`).

**Freighter on Android, later that day:** Cjay made the WalletConnect project ID. With it, an emulated phone connected to a [stand-in wallet](android-freighter/result.json) over the real WalletConnect network, went to the wallet and back for each approval, and set 40 test USDC aside on Stellar. The stand-in says yes to everything with a throwaway key, so this checks Airclasp's side and not Freighter's.

**Seen, not fixed:** on the cream "Payment settled" screen the emulator kept Android's three buttons white, so they are hard to see. They still work.

**Not tested:** the real Freighter extension and app, real phones, live hands, a photo held up to the camera, TalkBack, and Bluetooth being switched off halfway.

## Real phone, December 29

- **Failed:** on Cjay's phone, version 0.2.0 stayed on "Waiting for Freighter" and the Varial app never opened. The app waited for WalletConnect with no time limit and did not say so. The emulator checks missed it because their internet always reached WalletConnect.
- **Changed:** the app tries both WalletConnect addresses, stops after a short wait, says why, and offers Cancel and Open my wallet again. The Android wallet check now starts with a phone that cannot find WalletConnect.
- **Emulator, after the change:** in [run 52519828850](https://github.com/Cjay-Cyber-2/airclasp/actions/runs/52519828850) the wallet, offline payment and camera checks passed. The wallet check saw the blocked-internet message and the MetaMask message, then connected a stand-in wallet and set money aside.
- **Unexplained:** in the run before it, with the same app file, the camera check failed because the emulator went back to its home screen while the reader was starting. The reason was not recorded. The check now records why Android closed the app if it happens again.
- **Not yet known:** whether Cjay's phone connects to Varial with this change.

**Worked, later that day:** Cjay completed payments between two real Android phones over Bluetooth, with a real hand, and the wallet connected. These are the first payments on real phones. Two things in the recordings were not good enough:

- **Failed:** the first Bluetooth connection hung (about 30 seconds on one recording) and then said it could not connect, with the phones side by side. The second try worked in about 3 seconds. The likely cause is that the paying phone kept searching at full power while it connected.
- **Slow:** the camera took about 5 seconds to start after the PIN, because the palm reader was only loaded then.

### Changes made after those recordings
| Change | Checked how |
|---|---|
| The search pauses before connecting. A try that hangs is dropped after 4 seconds and made again by itself, up to 4 times, at the other phone's newest address | Compiled, and paid over the emulators' virtual Bluetooth. **Not yet tried again on real phones** |
| A connection that breaks before anything is agreed is made again without asking the person | Browser edition with the pretend link broken on purpose twice in a row: it joined by itself and the payment finished |
| Bluetooth switched off halfway is noticed and said | Compiled only |
| The palm reader loads while the person checks the payment, so the camera opens at once | Chrome: camera stays off until needed, then starts in under half a second. Not timed on a real phone |
| The hand that puts the money down must match the saved palm and the hand that picked it up | Automated test |
| A palm that is only fairly close must match in two separate looks | Automated test, and the photos below |
| A silent WalletConnect line is replaced by a new one | Automated test |

The app with these changes passed all three emulator checks (payment over Bluetooth, camera reader, wallet), and only then replaced the download. In that run the phones connected in 0.2 seconds on the first try, both times. The virtual radio is kinder than a real one, so this does not prove the fix on real phones.

### Palm check with the stricter rule, on research photos
Photos of 600 palms, each taken on two days. The palm was saved from the first day and read on the second. The photos are not in this repository.

| Check | Result |
|---|---|
| Strangers, 9,000 tries on 450 of the palms, 4 looks each | 0 accepted. The closest scored 0.297. The limit is 0.28, twice, or 0.25 once |
| Owner, one check of 4 looks | 2 of 450 refused |
| Owner, a whole payment (closing the hand, opening it, and both hands agreeing) | 11 of 600 refused, about 2% |

Refused owners can try again. This is a test on photos taken with a steady camera, not on live people, and 0 in 9,000 does not mean it can never happen. The PIN is the real guard.

### Computer demo with a real hand · 29 December, evening
A fresh copy of this repository was started with `npm run demo`. It installed, built and opened. Then the whole demo was run in Chrome with a video of an open palm and a fist playing as the webcam. The video was made from still sample photos, with no live person, and is not in this repository.

| Exercise | Result |
|---|---|
| **My camera** after the phones are already set up | Failed before this change: the phones knew only the drawn palm. Now Cjay's phone learns the real hand first |
| Learn the palm, close the hand at Cjay's phone, open it at Ada's | Pass, 3 USDC received, nothing pressed at the hand steps |
| Drawn stranger's hand against the palm learned by camera | Refused, nothing sent |
| Back to **Drawn hand** | Learns it again, and the next payment passes |

Not tested: a person at a real webcam. Run it with `HAND_VIDEO=hand.y4m CHROME=/path/to/chrome node e2e/demo.ts --offline --camera` from `mobile`.

## Version 0.2.1 · light, evening of 29 December 2026
| Exercise | Result | Where |
|---|---|---|
| A dark room is noticed before any hand is found, and the light never goes out again during that scan | Pass | Automated test |
| Ordinary light, a passing shadow, or black pictures while the camera opens change nothing | Pass | Automated test |
| A washed-out palm asks the camera for a darker picture, in steps and within a limit | Pass | Automated test. Chrome's pretend camera has no such setting, so no real camera has done it yet |
| Teach a palm, pick up and drop, with a camera picture that starts almost black | Pass. The screen lit up in all three scans and the payment finished | Chrome, with a video as the camera |
| The same payment in ordinary light | Pass, as before | Chrome, with a video as the camera |

The video cannot show how well a real screen lights a real hand. **Not tested on real phones yet.**

### Everyday hands and places, same evening
One new photo each of 50 people (COEP research palms), changed on a computer to look like each case, read by the real hand finder and the unchanged palm code. "Read" means at least one look was close enough. Each photo was also compared with 3 other people.

| Case | Owner read | Strangers accepted |
|---|---|---|
| Ordinary photo | 50 of 50 | 0 of 150 |
| Palm darkened to about 55% and 35% of its brightness, for deeper skin and weak light | 50 and 50 of 50 | 0 of 300 |
| Very dark and grainy, no light on | 9 of 50, and in 31 no hand was found. This is what the new light is for | 0 of 57 |
| Strong sun | 50 of 50 | 0 of 150 |
| Bright window behind the hand | 50 of 50 | 0 of 150 |
| Hard shadow across half the palm | **37 of 50** | 0 of 141 |
| Blue light, yellow light | 50 and 50 of 50 | 0 of 300 |
| Cheap, low-detail camera | 50 of 50 | 0 of 150 |
| Hand small in the picture | 50 of 50 | 0 of 150 |
| A plaster, or one long cut | 50 and 50 of 50 | 0 of 300 |
| Wet, with shiny drops | **10 of 50** | 0 of 150 |
| Dirty, with dark patches | **10 of 50** | 0 of 150 |
| New henna or ink over the whole palm | **1 of 50** | 0 of 150 |
| Taught with that henna, then paid with it | 50 of 50 | **138 of 150 when the other person wore exactly the same design in the same place** |

So a wet, dirty, henna-covered or half-shaded palm is often refused, which sends nothing, and a palm must be taught bare. The app now says both. The henna result is the worst case, and the payer's PIN still comes first. These are edited photos, not real hands: darkening a photo is not the same as testing people with every skin tone, and that still has to be done.

Not tested at all: gloves (expected to fail), missing or bandaged fingers, and very small children's hands. The payment also needs a hand that can open and close. **Someone who cannot do that cannot pay by hand yet.**
