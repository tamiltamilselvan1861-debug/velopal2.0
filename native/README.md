# VeloPal Native Calling Bridges (Android & iOS)

In the browser/PWA, VeloPal uses WebRTC + Firestore signaling (`/calls/{callId}`), Service Worker notification actions (`Accept` / `Decline` in `public/firebase-messaging-sw.js`), and high-priority Cloud Messaging triggers (`onCallCreatedNotify` in `functions/src/index.ts`).

When packaging VeloPal as an Android or iOS app shell (e.g., Capacitor or native wrapper) for full OS lockscreen wake-up while the screen is locked:

1. **Android (`native/android/VeloPalCallConnectionService.kt`)**:
   - Register `VeloPalCallConnectionService` in `AndroidManifest.xml` with `android.permission.BIND_TELECOM_CONNECTION_SERVICE` and `MANAGE_OWN_CALLS`.
   - When `FirebaseMessagingService` receives an FCM payload where `data["type"] == "call"`, invoke `TelecomManager.addNewIncomingCall(...)` with `callId`, `callerName`, and `callType`.
   - Answering launches `/?call=<callId>&action=accept` directly into VeloPal's `CallOverlay`.

2. **iOS (`native/ios/VeloPalCallKitBridge.swift`)**:
   - Enable **Voice over IP**, **Push Notifications**, and **Audio, AirPlay, and Picture in Picture** background modes in Xcode.
   - Instantiate `VeloPalCallKitBridge` at app startup and call `registerVoIPPush()`.
   - Route `onCallAction(callId, action)` to open `/?call=<callId>&action=<action>` inside the VeloPal webview or native handler.
