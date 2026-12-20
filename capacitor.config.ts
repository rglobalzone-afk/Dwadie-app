/**
 * Capacitor configuration for wrapping the Dwadie Ghana web app into
 * native Android (.aab for Google Play) and iOS (.ipa for Apple App Store).
 *
 * Replace server.url only when pointing to a live production HTTPS deployment,
 * or remove server.url to serve the bundled dist/ assets directly from device.
 */
const config = {
  appId: 'gh.dwadie.marketplace',
  appName: 'Dwadie Ghana',
  webDir: 'dist',
  bundledWebRuntime: false,
  backgroundColor: '#07193f',
  android: {
    allowMixedContent: false,
    backgroundColor: '#07193f',
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#07193f',
    preferredContentMode: 'mobile',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#07193f',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    StatusBar: {
      backgroundColor: '#07193f',
      style: 'LIGHT',
    },
  },
};

export default config;
