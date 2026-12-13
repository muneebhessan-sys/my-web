# AMS Works Native Android App

This project uses Kotlin, Jetpack Compose, and XML resources. It does not use HTML, CSS, JavaScript, or a web app runtime.

## Fixed company details
- ASHFAQ MUGHAL & SONS
- Gujranwala, Pakistan
- 03086555653
- The launcher name is only `AMS Works`.

## Official crest
The supplied crest is not available as a binary file inside the workspace. Replace `app/src/main/res/drawable/company_logo.xml` or place a transparent PNG at `app/src/main/res/drawable/ams_company_logo.png`. The current vector is a temporary corporate crest.

## Complete Android setup
1. Open Android Studio.
2. In Settings > Languages & Frameworks > Android SDK, install Android 14/API 35, Android SDK Platform-Tools, and Android SDK Build-Tools.
3. Open `android/` as a project in Android Studio.
4. Let Gradle Sync complete.
5. Connect an Android phone with USB Debugging enabled and choose Run.

## Features included
- Mobile-first Compose UI
- English/Urdu interface toggle
- Light/Dark liquid-glass theme
- Khata/client balance overview
- Live real-time bill preview
- Saved item catalog
- Saved bill history
- Fixed Paisa-style money calculations
- WhatsApp share composer
- Customer WhatsApp number support
- Local JSON backup export and restore
- Clean empty initial state
