# Product requirements · prototype
Cjay wants nearby customers and merchants in unreliable network conditions to exchange a signed payment offline in under seven seconds from recipient selection through durable receipt. Measure setup, discovery and settlement separately. Include human authorization time in the seven seconds. This is a target, not a measured result.

## Current scope
The native build creates a Testnet account. The optional Freighter browser page funds that account using the public address and a Testnet-only payment. Authenticated cross-device pairing and direct signing from mobile wallets remain future work. See STATUS.md for the difference between requirements and tested behavior.

## First use, online
1. Explain provisional acceptance, privacy and reconnection. Set up a Stellar testnet account connection. Support Varial (formerly Freighter) mobile via WalletConnect after testing signing and return links. Extension users need a companion browser page with a short-lived authenticated pairing request and same-account confirmation on both screens. Never ask for a seed phrase.
2. Enroll either hand from multiple clear angles, check focus and lighting, explain local storage and revocation. Require device authentication to enroll, replace or remove. Request permissions with reasons.
3. Customer with 200 USDC approves moving 100 to a general Soroban reserve. Wait for ledger confirmation. Any Airclasp recipient can be chosen later. Keep wallet funds and pending receipts out of available offline funds. Show last sync time. Recipient prepares an eligible Stellar account online. Cache verified reserve evidence and keys before offline use.

## Checkout
1. Check Bluetooth on entry. If off, offer Android system enable prompt or iOS alert with settings guidance. Allow dismissal and wallet/history access. Advertise only during Receive. Internet and Wi-Fi can be off.
2. Ada enters 15 USDC and opens Receive. Start a fresh request and scanner. Sender enters 15. Show matching nearby requests, including distinct account suffixes for identical names. Never auto-select by price or proximity. Hide amounts from public advertisements.
3. Sender selects Ada. Airlock checks exact units and asset issuer, signed request and recipient identity, local reserve after all commitments, expiry and device readiness. Refuse stale, unsupported or unverifiable inputs. Display amount and account. Require device approval bound to these terms before arming the gesture.
4. Sender presents open enrolled palm. After successful capture, closing that palm into a camera-facing fist arms the payment. Show “Ready to send to Ada”. No payment has left the phone. Cancel or time out safely before signing.
5. Present that fist at Ada’s camera and open it. Send fresh capture evidence through the protected session to the sender for comparison to enrollment and current grab. Block mismatches, uncertainty, stale scans and failed liveness. Only a successful release plus valid authorization permits signing.
6. Sender durably commits funds and delivers the signed claim. Ada verifies, saves and acknowledges it. Her screen says “Received offline · pending settlement”. Show a clear risk warning before she accepts. Never count provisional receipts as spendable.
7. On reconnect, Ada can submit without sender presence. Verify ledger result before showing Settled. Track conflicts, expiry and failed submissions. Sender reconciles when online. Support multiple distinct purchases from Ada and Bolu against one reserve.

Out of scope for the prototype are strangers without Airclasp setup, mainnet, onward spending of claims and silent fallback around identity verification. Support either hand, screen readers, large type and reduced motion. An alternate authorization route for people unable to gesture needs a separately approved policy.
