import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.richard.spendlens',
  appName: 'SpendLens',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    // Native HTTP: the APK reads the Google Sheet without the WebView's CORS
    // rules, which is what makes "live data" work on the phone.
    CapacitorHttp: {
      enabled: true,
    },
    SplashScreen: {
      launchShowDuration: 900,
      backgroundColor: '#06070e',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#06070e',
    },
    SystemBars: {
      style: 'DARK',
      insetsHandling: 'css',
    },
  },
};

export default config;
