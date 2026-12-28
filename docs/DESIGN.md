# Visual and interaction spec
Use original, quiet native surfaces. Obsidian #1B191A background, cream #F5EBDD body, muted warm grey #AC9E94 secondary on dark, copper #FF986E action fill with obsidian text. Use dark text on cream. Never rely on color alone. Prefer system type, tabular amounts, 48–60 pt balance, 28 pt titles, 17 pt actions, 14 pt metadata. Allow scaling and wrapping. 8 pt rhythm, 24 pt page inset, 48 pt minimum targets, safe areas and keyboard respected. No decorative imagery over live camera. Avoid stock photos.
 
## Screens
- Launch with the copper mark, transition to available offline balance, last sync, pending total, Send, Receive, Reserve and recent activity. Keep live wallet balance clearly separate.
- Amount entry shows USDC and exact decimal value, familiar keypad, backspace, available amount and one primary action. Discovery rows show verified name if available and account suffix. Display signed destination on review. 
- Scanner uses full-bleed preview with dark top/bottom falloff. Floating status capsule within safe area, persistent amount and recipient, reachable Cancel. Keep camera active across stages. Reuse measured capsule geometry and animate width gently. Never obscure sensor cutouts.
- Sender prompts “Open your palm”, “Close your hand”, “Ready to send to Ada”. Receiver prompts “Show your fist”, “Open your palm”, “Checking hand”. Show short corrective messages for blur, mismatch, interruption and timeout. No success animation on detection alone.
- Receipt shows amount, counterparty, time, reference, pending risk and sync action. Confirmed receipts add ledger link. Unknown delivery offers Check or retry, retaining the original ID.

## Motion assets
Use brand/airclasp-on-dark.svg on obsidian and airclasp-on-light.svg on cream. Maintain aspect ratio, at least a quarter symbol width of clear space. icons/icon.png is the opaque iOS master. Android uses adaptive.png over obsidian and monochrome.png for themed icons. splash.png is transparent. SVG masters export at 1024 square with no corner mask. The wordmarks use vector geometry without font dependencies. 
motion/scan-guide.svg is a framing illustration only. Live rendering must follow observed finger edges via segmentation, smooth jitter and mirror to camera coordinates. Sweep a narrow copper highlight from wrist to fingertips with tapered fading tail over ~600 ms. Hide when tracking is lost. No skeleton dots. Start immediately on detection, finish early on verification. Collapse to the mark on fist, light haptic once. Expand on release. Capsule transitions 180–240 ms. Rotate motion/loading.svg only during real work over 250 ms. Under reduced motion use static outlines, text and short dissolves. Announce state changes once. No forced animation delays.

See [visual handoff](../design/README.md) for the 15 views, transition states, motion assets and haptic mapping.
