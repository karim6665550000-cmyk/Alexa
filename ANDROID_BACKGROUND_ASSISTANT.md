# Android background assistant and permission roadmap

## Current verified behavior
- Typed chat and the Gemini Live voice session run while the app is open.
- Live voice requests microphone access at session start and stops the stream when the session ends.
- Current device actions are limited to supported intents such as opening the dialer and preparing a WhatsApp message for the user to review.
- The current web/PWA build does not keep a microphone session alive after the app is closed or guarantee a wake phrase in the background.

## Android-native implementation required
1. Package a native Android application and add a Capacitor native plugin for assistant lifecycle controls.
2. Request RECORD_AUDIO and POST_NOTIFICATIONS in context, explain why they are needed, and let the user decline.
3. Start a microphone foreground service only after a clear user action while the app is visible. Show a persistent notification with a stop control and a clear microphone-in-use indicator.
4. Integrate an on-device wake-word engine for the phrase "Ya Alexa". Do not stream ambient audio to a cloud provider while waiting for the wake phrase. Process wake detection locally and open a voice session only after detection.
5. Handle Android microphone foreground-service restrictions, runtime permissions, battery optimization behavior, service restart limitations, and OEM-specific background restrictions. Do not claim guaranteed always-on behavior.
6. Use Android's public APIs and user-granted roles for each device function. Calls, SMS, accessibility, notifications, contacts, files, and app interactions require separate permission/role flows and may be restricted by Google Play policy.
7. Keep consequential actions behind a spoken or on-screen confirmation. Never bypass the lock screen, collect the device PIN/password, or silently send messages, place calls, or access private app content.
8. Provide a dashboard showing granted permissions, why each permission is used, and a direct way to revoke or stop each capability.

## Acceptance tests before release
- Start and stop background listening from the app and notification.
- Confirm the foreground-service notification remains visible while listening.
- Confirm wake-word detection runs locally and no audio is uploaded before wake detection.
- Deny each permission and verify the app remains usable with reduced capabilities.
- Test screen-off, app-swiped-away, reboot, battery saver, and Android 13+ notification permission behavior on real devices.
- Verify the service stops cleanly and releases the microphone.
- Run regression tests and build a signed release APK only after the above pass.

## Important limitation
The roadmap is not an implementation of background listening. The current app must continue to label this capability as "in development" until the native service and local wake-word engine are integrated and tested on a real Android phone.
