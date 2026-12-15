#!/usr/bin/env bash
# Build the iPhone app and upload it to TestFlight. Run on a Mac with Xcode.
# See docs/ios.md for the one-time setup.
#
#   APPLE_TEAM_ID=ABCDE12345 NEXT_PUBLIC_SERVER_URL=https://mini.example.ts.net:3300 npm run app:testflight
#
# Signing uses the Apple ID signed in to Xcode, or an App Store Connect API key:
#   ASC_KEY_PATH=~/keys/AuthKey_XXXX.p8 ASC_KEY_ID=XXXX ASC_ISSUER_ID=uuid
set -euo pipefail
cd "$(dirname "$0")/.."

: "${APPLE_TEAM_ID:?Set APPLE_TEAM_ID to your Apple Developer team id}"
command -v xcodebuild >/dev/null || { echo "Xcode is not installed on this machine" >&2; exit 1; }

bash scripts/build-app.sh
npx cap sync ios

auth=()
if [ -n "${ASC_KEY_PATH:-}" ]; then
  auth=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "${ASC_KEY_ID:?}" -authenticationKeyIssuerID "${ASC_ISSUER_ID:?}")
fi

archive="ios/App/build/PokerTrainer.xcarchive"
rm -rf ios/App/build

xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" \
  -allowProvisioningUpdates ${auth[@]+"${auth[@]}"} \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CURRENT_PROJECT_VERSION="$(date +%Y%m%d%H%M)" \
  archive

xcodebuild -exportArchive -archivePath "$archive" -exportPath ios/App/build/export \
  -exportOptionsPlist ios/ExportOptions.plist -allowProvisioningUpdates ${auth[@]+"${auth[@]}"}

echo "Uploaded. The build appears in TestFlight after Apple finishes processing (usually 5 to 15 minutes)."
