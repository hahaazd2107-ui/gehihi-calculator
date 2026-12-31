import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.gehihi.calculator',
  appName: 'Gehihi Calculator',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#14171c',
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
