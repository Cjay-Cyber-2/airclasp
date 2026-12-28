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
