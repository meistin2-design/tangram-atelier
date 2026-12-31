import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tangramatelier.app',
  appName: '칠교 아틀리에',
  webDir: 'dist',
  android: {
    backgroundColor: '#F7F3EC',
    allowMixedContent: false,
  },
};

export default config;
