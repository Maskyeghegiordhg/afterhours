# iOS

## Today: the PWA

Open an invite link in Safari, tap **Share**, then **Add to Home Screen**. This works against any AfterHours: the hosted site, a friend's self-hosted server, or a friend's Windows app over an internet invite.

Joining a Windows host over **local Wi-Fi** works too, but Safari shows a certificate warning first, because the PC made its own certificate. Tap *Show Details → visit this website* once. Internet invites have a normal certificate and show no warning.

This works:

- Voice and video calls (WebRTC is fully supported in iOS Safari 14.3+)
- Front/rear camera switching, safe-area layout, landscape cinema view
- Watching synced YouTube, other people's screen shares, chat, reactions
- "Watch in sync" with a local file (pick it from Files)

These can't be done in any iOS browser, so AfterHours hides them rather than showing buttons that don't work:

- **Sharing your screen.** `getDisplayMedia` isn't available on iOS.
- **Streaming a file to others.** `HTMLVideoElement.captureStream` isn't available.
- Choosing an audio output device, and Picture-in-Picture of the YouTube iframe.

Audio playback on iOS needs a tap after joining. AfterHours resumes automatically on your first touch.

## Later: the native app

Screen sharing from an iPhone needs a **ReplayKit Broadcast Upload Extension**. That is a small native extension that receives the screen frames and sends them into a WebRTC connection. Practical route: a Capacitor or SwiftUI shell around the web app, plus a broadcast extension using the Google WebRTC iOS SDK (or the LiveKit Swift SDK if the SFU is added).

### Signing and distribution: what you actually need

- **An Apple Developer Program membership** (US$99 a year). Without it, an app can only be installed on your own device from Xcode, and that install expires after 7 days.
- **TestFlight** is the realistic way to share with friends: up to 10,000 testers by email or link, with a light review. Builds expire after 90 days.
- **The App Store** needs a full review and a privacy policy.
- **An unsigned `.ipa` from GitHub cannot be installed** on a normal iPhone. AfterHours won't publish one that pretends otherwise.
- EU users: alternative marketplaces exist under the DMA, but they still need Apple notarisation and the developer account.
