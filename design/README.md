# Airclasp visual handoff
**Money in your hands.** The three copper shapes echo the creases in an open palm. Use the standalone mark for the launcher. Reserve the dimensional finish for the welcome and reserve screens.

## Screen studies
![Wallet and receipt](wallet.svg)
![Checkout](checkout.svg)
![Handoff outcomes](handoff.svg)

Read these as groups of screens. A failed scan is a separate branch. The PRD governs ordering. Use the wallet board for functional layout and the other boards for gesture art and motion direction. Names, account endings and values are fixtures. Expand the destination on review for full verification. Show Testnet throughout. The pending receipt belongs to the recipient.

## Files and native use
- [Brand](../assets/brand) contains the master symbol, two vector lockups, a copper glass fallback and the beveled GLB. Light the model with a broad warm key and thin rim. Render it locally only if the device can hold frame rate. Use glass.svg immediately while loading or under reduced motion.
- [Launcher](../assets/icons) contains matching SVG and PNG pairs. Splash artwork sits centered on obsidian. Preserve padding on the adaptive foreground.
- [Controls](../assets/ui) are single-weight line icons. Keep a text label for payment actions and an accessible name on icon-only buttons. Decorative marks stay out of the focus order.
- [Illustrations](../assets/illustrations) cover authorization, three receipt outcomes and three empty states. Empty history says “Your payments will appear here.” Empty reserve offers “Add funds” online. Empty nearby says “Ask them to open Receive and enter the same amount.” Distinguish permission errors from empty results.
- [Motion](../assets/motion) includes browser SVG animation studies. Download and open individual files in a browser to replay. Native clients should animate equivalent paths and transforms using the platform animation engine. SVG playback is optional in previews. Never bake the guides into camera footage.
- [Tokens](tokens.json) use logical points and milliseconds. Apply each haptic once per event, respect system preferences and omit unavailable effects. Do not repeat feedback during reconciliation.

## Timing and state
| Trigger | Visual | Stop condition |
|---|---|---|
| Listening for requests | discover rings with actual peers only | End discovery on selection or exit |
| Device approval | authorize ring, then native prompt | Wait for platform result |
| Open hand | finger-trace follows segmented edges, scan-guide helps positioning | Hide on tracking loss |
| Valid fist | grab gathers copper flecks into the hand, capsule names recipient | Remain armed until release, cancellation or expiry |
| Fist opens at recipient | release spreads flecks, show Checking hand | Mismatch blocks signing and clears transient evidence |
| Sending signed claim | liquid ribbon, loading for longer work | Durable acknowledgment or delivery unknown |
| Claim saved | pending clock and explicit risk text | Replace only after a verified outcome |

Use scan guides for onboarding and the live camera during payment. An interrupted delivery offers “Check payment” with the original reference. Never show “No payment sent” after a signature may have left the device. Avoid confetti and automatic replay. Reduced motion uses still artwork and the same visible prompts. Validate on physical phones in sunlight and low light.
