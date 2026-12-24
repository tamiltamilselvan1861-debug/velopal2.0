# VeloPal SOS Background Push & Escalation Setup

Follow these steps to enable **closed/background high-priority SOS pushes** (`SOS EMERGENCY`, repeating every 20 seconds up to 30 times until acknowledged or resolved):

## Option 1: Firebase Cloud Functions (Recommended)

1. Verify `functions/package.json` dependencies are installed:
   ```bash
   cd functions && npm install
   ```
2. Set the Admin Google email env var if overriding the default:
   ```bash
   firebase functions:secrets:set ADMIN_EMAIL
   ```
3. Deploy Cloud Functions:
   ```bash
   firebase deploy --only functions
   ```
   This deploys:
   - `onSosAlertCreatedPush`: fires immediately when a `sos_alerts/{alertId}` document is created, sends high-priority FCM pushes to all Admin devices (`users/{adminUid}/devices`), repeats every **20 seconds**, and cleans up invalid/unregistered tokens.
   - `repeatUnacknowledgedSosPush`: runs every 1 minute to continue 20-second repeats up to **30 attempts** total, stopping automatically as soon as the alert is marked `seen` (Acknowledged) or `resolved`.

## Option 2: Free Cloudflare Worker (HTTP v1 FCM)

If you prefer not to upgrade to Firebase Blaze for Cloud Functions, deploy `functions/cloudflare-sos-worker.js` to Cloudflare Workers' free tier:

1. Create a Service Account JSON key in Google Cloud IAM (never commit it to git).
2. Add encrypted secrets to your Cloudflare Worker:
   - `FIREBASE_PROJECT_ID`
   - `FIREBASE_CLIENT_EMAIL`
   - `FIREBASE_PRIVATE_KEY`
   - `SOS_WEBHOOK_SECRET`
3. Deploy:
   ```bash
   npx wrangler deploy functions/cloudflare-sos-worker.js --name velopal-sos-worker
   ```

## Frontend Notification Setup

1. Ensure `VITE_FIREBASE_VAPID_KEY` is configured in `.env`.
2. Sign in to the Admin account and tap **"Enable emergency alerts"** in the top banner or turn **"Alarm mode on"** in the Admin Panel.
3. On iPhone/iPad: open VeloPal in Safari, tap **Share -> Add to Home Screen**, then open from the Home Screen. Note that iOS only plays a standard system notification sound while closed.
4. Keep **"Alarm mode on"** in an open tab when monitoring live meets—browsers cannot play continuous looping alarms when an app tab is completely closed.
