# OneNexa mobile app (Android and iPhone)

The OneNexa app for phones. It opens onenexa.in in its own app window, with the same sign-in, permissions and data as
the web app; there is nothing to set up. When the phone has no internet it shows a short "You're offline" page and
goes back to OneNexa by itself when the connection returns.

- **Android:** GitHub Actions builds `OneNexa.apk` on every push (Actions → Build OneNexa mobile app → artifacts).
  To install it, open the file on the phone and allow "Install unknown apps" for that one app. Publishing on Google
  Play needs a Play Console account and a signing key (to be added as repository secrets).
- **iPhone:** the Xcode project is made by `npx cap add ios` on a Mac. Installing on iPhones needs an Apple Developer
  account (TestFlight or the App Store); iPhones cannot install apps from a file.

Build by hand: `npm install`, `npx cap add android`, `npx capacitor-assets generate --android`, `npx cap sync android`,
then `cd android && ./gradlew assembleDebug`.
