# iPhone app (TestFlight)

The iPhone app is a native shell (Capacitor) around a self-contained copy of
the web app. Drills, quiz, ranges, equity, solo play and the maths coach run
on the phone with no connection. The family table connects to the poker server.

## What is different from the website

- **Family server address.** The app has no server of its own, so the family
  screen has a "Family Server" field. Set a default at build time with
  `NEXT_PUBLIC_SERVER_URL`; anyone can change it in the app.
- **Reaching the server.** On home Wi-Fi the LAN address works
  (`http://192.168.x.x:3300`). Away from home, the phone needs to be on the
  same Tailscale network as the server and use its `https://...ts.net` address.
- **No AI coach or usage stats in the app.** Both need server routes; the
  maths coach (grades, live read, mistakes) works fully.

## One-time setup (on the Mac that builds)

1. Install Xcode from the App Store, open it once, and accept the licence.
2. Install CocoaPods: `brew install cocoapods`.
3. Sign in: Xcode > Settings > Accounts > add the Apple ID in the Apple
   Developer Program. (Or create an App Store Connect API key and use the
   `ASC_*` variables in `scripts/ios-testflight.sh`.)
4. In App Store Connect, create the app once: My Apps > + > New App, platform
   iOS, bundle id `com.art1sec8.pokertrainer` (register it under Certificates,
   Identifiers & Profiles if it is not offered). To use a different bundle id,
   change `appId` in `capacitor.config.ts` and `PRODUCT_BUNDLE_IDENTIFIER` in
   the Xcode project.

## Build and upload

```bash
git pull && npm ci
APPLE_TEAM_ID=YOURTEAMID \
NEXT_PUBLIC_SERVER_URL=https://your-mac.your-tailnet.ts.net:3300 \
npm run app:testflight
```

This builds the bundle into `./out` (it does not touch the server's `.next`
build), copies it into the Xcode project, archives, and uploads. Each run gets
a new build number from the clock. After Apple processes the build, add
testers in App Store Connect > TestFlight. People in your own team (internal
testers) get it without review; outside testers need a short beta review.

To try it on a simulator or your own phone first: `npm run app:build`, then
`npx cap open ios` and press Run in Xcode.

## How the pieces fit

- `scripts/build-app.sh`: static export (`APP_EXPORT=1`), with API routes set
  aside for that build.
- `capacitor.config.ts`: app id, name, and `webDir: out`.
- `ios/`: the Xcode project. `AppDelegate.swift` holds a small router so each
  page's own `index.html` is served on reload.
- `src/lib/native.ts`: detects the app and holds the family server address.
