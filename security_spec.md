# VeloPal Security, Config & Setup Guide

## 1. Environment Variables (`.env`)
Values are read once in `src/constants/env.ts` (falling back to provisioned `firebase-applet-config.json` for Firebase keys). Empty, placeholder, or demo strings are treated as `missing`. Raw values are never printed in UI, logs, or Self-check.

| Key | Required | Purpose | Fallback / Notes |
| --- | --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Yes | Firebase Web API key | Falls back to `firebase-applet-config.json` |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes | Firebase Auth domain | Falls back to `firebase-applet-config.json` |
| `VITE_FIREBASE_PROJECT_ID` | Yes | Firebase Project ID | Falls back to `firebase-applet-config.json` |
| `VITE_FIREBASE_STORAGE_BUCKET` | No | Firebase Storage bucket | Optional on Spark plan; Firestore base64/chunk fallback active |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Yes | Firebase Messaging Sender ID | Falls back to `firebase-applet-config.json` |
| `VITE_FIREBASE_APP_ID` | Yes | Firebase App ID | Falls back to `firebase-applet-config.json` |
| `VITE_ADMIN_EMAIL` | Yes | Single verified Admin Google email | Never rendered in UI (shown as "Admin"); match in `firestore.rules` |
| `VITE_UPI_ID` | Yes | Platform UPI VPA for customer payments | Rejects demo/placeholder VPAs; configurable in Admin → Settings |
| `VITE_RECAPTCHA_SITE_KEY` | No | reCAPTCHA v3 site key | Optional until abuse protection is enabled |
| `VITE_APP_CHECK_KEY` | No | Firebase App Check web key | Keep enforcement OFF until all flows pass |
| `VITE_EMAILJS_SERVICE_ID` | No | EmailJS service ID for SOS backup | Non-blocking; deduped once per SOS alert |
| `VITE_EMAILJS_TEMPLATE_ID` | No | EmailJS template ID (`user_name`, `user_role`, `map_link`, `booking_info`) | Required with Service ID & Public Key |
| `VITE_EMAILJS_PUBLIC_KEY` | No | EmailJS public key | Used by `sendSosEmail()` and Admin Self-check test email |

## 2. Firestore Rules Summary (`firestore.rules`)
- Default-deny catch-all at root prevents unauthorized reads/writes.
- Admin access gated by verified Google email matching the rule's configured admin email (`request.auth.token.email_verified == true && request.auth.token.email == '<ADMIN_EMAIL>'`).
- Split PII: `users/{uid}/private/{docId}` readable/writable only by owner and admin (also hosts the non-destructive Admin Self-check probe at `selfcheck`).
- `partner_verifications/{uid}` and video chunks accessible only to owner and admin.
- Clients cannot directly approve payments, confirm bookings, credit wallets, set `verifiedName`, or approve partners.
- Booking creation validates pricing against the partner's live rate.
- `sos_alerts` is never rate-limited.

## 3. Composite Indexes (`firestore.indexes.json`)
1. `partners`: `approved ASC, available ASC, district ASC, city ASC`
2. `bookings`: `customerId ASC, createdAt DESC`
3. `bookings`: `partnerId ASC, createdAt DESC`
4. `notifications`: `userId ASC, createdAt DESC`
5. `payments`: `status ASC, submittedAt DESC`
6. `payout_requests`: `partnerId ASC, createdAt DESC`
7. `sos_alerts`: `status ASC, createdAt DESC`

## 4. Wiring & Audit Fixes Applied
- Unified config in `src/constants/env.ts`; delegated `src/constants/config.ts` and `src/lib/firebase.ts` to it.
- Added request timeouts (`withTimeout`), per-alert EmailJS deduplication (`sendSosEmail`), and `sendTestEmail()` in `src/lib/firebase.ts`.
- Switched booking QR, booking UPI deep link, and Admin payouts to `buildValidatedUpiLink` / `generateUpiQrDataUrl` (exact 2-decimal `am`, URL-encoded `pn`/`tn`, rejects demo/placeholder VPAs, disables `SlideToConfirm` when unconfigured).
- Added `tileerror` / `tileload` offline fallback overlay to `LiveMap.tsx`.
- Wired `PermissionPreCheck` to `src/lib/permissions.ts` including Notifications status and blocked-permission hints.
- Fixed `NotificationsPage` **Undo** button to actually restore deleted notification documents via `setDoc`.
- Added double-tap guards and `try/catch` error feedback across `BookingsChatPages`, `PartnerPages` (wallet UPI & payout request), `AdminPages` (payments, payouts, refunds, settings), and `App.tsx` (`handleTriggerSos`).
- Upgraded Admin-only **Self-check** (`admin_self_check`) with **Run all checks**, **Send test email**, ₹1.00 QR preview, 11+ diagnostic categories, and exact fix hints without exposing key values.
- Removed demo fallback `'yourupi@okaxis'` from initial `App.tsx` state and added admin-only banner when required config keys are missing.

## 5. Remaining Manual Setup Steps
1. Populate `.env` (or hosting environment variables) with your live `VITE_ADMIN_EMAIL`, `VITE_UPI_ID`, and optional EmailJS / reCAPTCHA / App Check keys.
2. In **Firebase Console → Authentication → Sign-in method**, ensure **Google** and **Email link (passwordless)** are enabled.
3. In **Firebase Console → Authentication → Settings → Authorized domains**, add your deployed domain(s).
4. Review `firestore.rules` (confirm the admin email matches `VITE_ADMIN_EMAIL`) and deploy `firestore.indexes.json`.
5. Sign in as Admin, open **Admin Dashboard → Self-check**, click **Run all checks**, and verify every required item shows `PASS`. Test **Send test email** once EmailJS keys are added.
6. Keep Firebase App Check **unenforced** until all flows (login, KYC, booking, UPI proof, live tracking, SOS) are tested end-to-end on a real device.
