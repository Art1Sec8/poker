import type { CapacitorConfig } from '@capacitor/cli';

// The iPhone app: a native shell around the bundle built by scripts/build-app.sh.
const config: CapacitorConfig = {
  appId: 'com.art1sec8.pokertrainer',
  appName: 'Poker Trainer',
  webDir: 'out',
  backgroundColor: '#06080b',
  ios: { contentInset: 'always', backgroundColor: '#06080b' },
};

export default config;
