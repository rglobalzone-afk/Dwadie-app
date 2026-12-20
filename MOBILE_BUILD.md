# Dwadie Ghana — Android & iOS Store Build Guide

This repository is prepared to be wrapped with **Capacitor** for native Google Play (`.aab`) and Apple App Store (`.ipa`) launches once your production HTTPS backend URL is live.

## 1. Install Capacitor (locally when ready to build native binaries)
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npm run build
npx cap add android
npx cap add ios
npx cap sync
```

> Note: Point API/WebSocket calls to your live HTTPS domain (e.g., `https://api.dwadie.gh`) via your build environment before running `npx cap sync`.

## 2. Required Native Permissions

### Android (`android/app/src/main/AndroidManifest.xml`)
```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
```

### iOS (`ios/App/App/Info.plist`)
```xml
<key>NSCameraUsageDescription</key>
<string>Dwadie uses your camera when you host or join a live video shopping room as a speaker.</string>
<key>NSMicrophoneUsageDescription</key>
<string>Dwadie uses your microphone when you speak in a live market room.</string>
```

## 3. App Store & Google Play Review Checklist
- **Privacy Policy URL:** `https://<your-domain>/privacy`
- **Terms of Service URL:** `https://<your-domain>/terms`
- **Support URL:** `https://<your-domain>/support`
- **In-App Account Deletion:** Available in Customer Dashboard → Location & Profile, and on `/privacy` and `/support` for signed-in users.
- **Live Room Safety Controls:** Report Room & Report Message buttons send alerts directly to the Head Admin queue (`/admin` → Disputes → Live Room Safety Reports).
- **Google Play Financial Features Declaration:** Declare Dwadie Shopping Balance truthfully as a **closed-loop prepaid marketplace credit** strictly for purchasing physical goods on Dwadie (non-transferable, no external cash-out).
- **Icon Assets:** Source PNG icons live in `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`, and `public/apple-touch-icon.png`.
- **iOS Build Requirement:** Building the final `.ipa` requires macOS with Xcode (or a cloud build service such as Codemagic).
- **Google Play Testing Requirement:** Personal developer accounts must run a 14-day closed test with 12 testers before public release (organization accounts are exempt).
