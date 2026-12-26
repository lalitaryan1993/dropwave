# DropWave privacy policy

_Last updated: 22 December 2026_

DropWave connects your own devices (PCs, phones, TVs) directly over your own Wi-Fi or a USB cable. It has **no server, no account, no ads and no analytics or tracking**. The developer never receives your files, messages, notifications, calls, contacts, photos or anything else.

## What stays on your devices

Everything DropWave shows or moves (files, notifications, SMS, call details, contacts, photos, clipboard, screen and camera pictures) goes **only between devices you have paired**, on your own network, encrypted where the connection supports it. Settings, history, trusted devices and the Vault are stored on your own devices and can be deleted from the app or by uninstalling it.

**Home camera.** When you start it, the phone's camera and microphone record until you stop it, also with the screen off, and a notification shows the whole time. The recordings go only to your own PC, which must first say yes to that phone, and are deleted from the phone once the PC has them. People are found on the phone itself; no picture leaves your network. Only record places and people you are allowed to record.

## When DropWave goes on the internet

Only in these cases. Only the first two send anything of yours, and only when you turn them on:

- **Go live** (Android app): when you start a live stream, the camera or screen picture and the sound go from your phone straight to the services you chose (for example YouTube, Twitch, Facebook or an address you typed), and their privacy policies apply. If you show Twitch chat, the app connects to Twitch to read it. The stream keys you enter are stored on your phone and sent only to the service they belong to. Nothing goes through the developer.
- **AI apps, and "Claude helps it understand"** (Windows app, both off until you turn them on): an AI app you connect yourself, such as Claude or Cursor, gets what it asks DropWave for (for example the names of your devices or received files), and with that switch on, the written words of a voice command that DropWave could not understand go to Claude through the Claude app on your PC. That AI company's privacy policy applies. Sound is never sent.
- **Talk to DropWave** (Windows app, an optional module): when you install it, its speech files are downloaded once from Hugging Face. After that your voice is understood on the PC itself; sound is not saved or sent.
- **Updates** (Windows app downloaded from GitHub): it checks GitHub Releases for a newer version. The Microsoft Store version is updated by the Store instead.
- **USB connection**: the first time you use it, the PC app downloads Google's free Android platform tools from `dl.google.com`.
- **Google parts of the Android app**:
  - The code and document scanners use Google's ML Kit. It sends Google basic diagnostics: phone model, Android version and a one-time id for each scan. It never sends the picture or the code.
  - "Show on TV" uses Google Cast.
  - Dictation and TV voice search use Android's own speech service, usually the Google app.

  Google's privacy policy covers these. DropWave itself receives none of it.
- **Links you open**: if you tap a link or an app button (for example YouTube on the TV remote), that app or website opens on your device and its own privacy policy applies.

## Permissions on Android

The Android app asks for each permission only when you turn on the feature that needs it (for example notifications to show them on the PC, SMS to read and send texts from the PC, the camera to use the phone as a webcam). You can turn any of them off in Android settings at any time.

The version on Google Play doesn't ask for SMS, the call log, all files access, Accessibility (control from PC) or installing apps, and it doesn't have those features.

## Children

DropWave does not knowingly collect any information from anyone, including children.

## Contact

Questions: open an issue at https://github.com/lalitaryan1993/dropwave/issues
