# DropWave Hub on Google Play

The Android app comes in two builds of the same app (package `com.dropwave.app`, same release key):

| Build | Gradle | Where it goes | What's in it |
|---|---|---|---|
| **full** | `assembleFullRelease` (`-PtvBuild` for the Android 9 TV build) | GitHub Releases | Everything |
| **play** | `bundlePlayRelease` (AAB), `assemblePlayRelease` (APK for testing) | Google Play | Everything except what Play restricts to other kinds of apps (below) |

- `scripts/build-android.ps1` builds the GitHub APKs (phone and TV), as before.
- `scripts/build-play.ps1` builds `release/DropWave-Play-<ver>.aab` and `.apk`. It then fails if a restricted permission is still in the APK or if the APK isn't signed with the DropWave Hub key.
- `npm run test:play` checks the Play manifest and loads the phone pages as both builds (light and dark). The Play build must show no button for what it leaves out, and the GitHub build must still show all of it.

How it works:

- **Manifest.** `mobile/android/app/src/play/AndroidManifest.xml` removes the restricted permissions and the Accessibility service (`tools:node="remove"`). The full build's manifest is untouched.
- **Native code.** `BuildConfig.PLAY` is `true` only in the play build:
  - `requestSms`, `openFilesAccess` and `openControlAccess` answer "Not in the Google Play version".
  - Calls ask only for Phone (no call log).
  - "Work when locked" opens Android's battery list.
  - A received `.apk` opens the Downloads list, where Android's Files app can install it.
  - `phoneStatus` / `accessState` report `edition: "play"`.
- **Pages.** `assets/public/flavor.js` sets `window.DW_FLAVOR`. The play build's copy, in `src/play/assets`, replaces the one from `mobile/www`.
  - In `phone.js` (the PC page in the app), the Home cards for messages, phone files and control are left out. Privacy shows one plain "Not in this version" card instead of dead switches. Commands a PC sends for SMS or files get a clear answer.
  - In `p2p.html`, the "Give the app" tile is left out (the app comes from the Play Store), and a received app says *Find in Files* instead of *Install*.
- **PC app.** When the phone is the Play build, Messages, Phone files, Recent calls and the mirror window say so instead of asking the user to allow something they can't.
- **Target SDK.** The play flavor targets **API 36**, because Play requires Android 16 for new apps and updates from 31 Aug 2026 ([target API levels](https://support.google.com/googleplay/android-developer/answer/11926878)). `compileSdk` is now 36 for both builds. The full build still targets 35.

## Permissions and features

Policy pages read on 3 Dec 2026 are linked in the table. Verdict for the **play** build:

| Permission / feature | Used for | Play rule | Play build |
|---|---|---|---|
| `READ_SMS`, `SEND_SMS`, `RECEIVE_SMS` | Messages on the PC | Default SMS/phone/assistant apps only. The "cross-device sync" exception needs a declaration and Google's approval, and doesn't list READ_SMS ([SMS & Call Log](https://support.google.com/googleplay/android-developer/answer/10208820)) | **Remove**. Maybe apply later in an update |
| `READ_CALL_LOG` | Caller number and recent calls on the PC | Same policy | **Remove**. Ringing, answer, decline and dial still work |
| `READ_PHONE_STATE`, `ANSWER_PHONE_CALLS`, `CALL_PHONE` | Ringing alert, answer, decline, dial from the PC | Not restricted | **Keep** |
| AccessibilityService (`ControlService`) | Control the phone from the PC | Non-accessibility tools need an in-app disclosure, a declaration and a video. "Automation tools" don't qualify as accessibility tools. Approval is discretionary ([Accessibility API](https://support.google.com/googleplay/android-developer/answer/10964491)) | **Remove**. The screen can still be shown on the PC |
| `MANAGE_EXTERNAL_STORAGE` | Browse all phone storage from the PC | Only file managers, backup, antivirus, document management, search, encryption and device migration. File transfer isn't listed ([All files access](https://support.google.com/googleplay/android-developer/answer/10467955)) | **Remove**. Files still go out via Share › DropWave Hub, the photo picker and the file picker |
| `REQUEST_INSTALL_PACKAGES` | Install an app another phone sent | Only if sending/receiving app packages is the app's *core* purpose, never for self-updates ([Install packages](https://support.google.com/googleplay/android-developer/answer/12085295)) | **Remove**. Received APKs are saved; Android's Files app installs them |
| Self-updater that downloads APKs | — | Play apps may not update themselves outside Play ([Device & Network Abuse](https://support.google.com/googleplay/android-developer/answer/9888379)) | **None in the play build.** Settings › App updates there uses Google Play's own [in-app updates](https://developer.android.com/guide/playcore/in-app-updates) (`com.google.android.play:app-update`, play flavor only), so Play downloads and installs the update. The full (GitHub) build downloads `DropWave-Android-<ver>.apk` from GitHub Releases, checks it against `SHA256SUMS.txt`, and hands it to Android's installer; nothing installs without the user. That code isn't in the play build (`src/full/java/.../StoreUpdate.kt` is a stub there and the page hides the GitHub path). "Give the DropWave Hub app" (phone to phone) is hidden in the play build |
| `QUERY_ALL_PACKAGES` | — | Restricted ([Package visibility](https://support.google.com/googleplay/android-developer/answer/10158779)) | **Not declared.** A `<queries>` LAUNCHER intent is used, which needs no declaration |
| `USE_FULL_SCREEN_INTENT` | A PC call over the lock screen | Only alarm and calling apps by default on Android 14+, with a declaration ([permissions](https://support.google.com/googleplay/android-developer/answer/9888170)) | **Remove**. The call shows as a heads-up notification |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | "Work when locked" | Only for apps whose core function needs it. Risky in review | **Remove**. Opens Android's battery list instead, where the user picks Unrestricted |
| `FOREGROUND_SERVICE_SPECIAL_USE` (`KeepAliveService`) | Keeps the link to the user's own PC open, and phone-to-phone sharing | specialUse only "in limited scenarios", with a description and the user impact ([FGS](https://support.google.com/googleplay/android-developer/answer/13392821)) | **Keep with declaration** |
| `FOREGROUND_SERVICE_MEDIA_PROJECTION` (`MirrorService`) | Phone screen on the PC or TV, after Android's consent prompt | FGS declaration and a video | **Keep with declaration** |
| `FOREGROUND_SERVICE_MICROPHONE` (`MicService`, `MirrorService` sound) | Phone as the PC's microphone | FGS declaration and a video | **Keep with declaration** |
| `FOREGROUND_SERVICE_CAMERA` (`WebcamService`) | Phone as the PC's webcam | FGS declaration and a video | **Keep with declaration** |
| `FOREGROUND_SERVICE_CAMERA`, `_MICROPHONE`, `_MEDIA_PROJECTION` (`live.LiveService`) | Go live: the stream runs on while the user is in a game or another app; its notification ends it | Add this use, with a video, to the three declarations already filed | **Keep with declaration** |
| `SYSTEM_ALERT_WINDOW` (`live.LiveBubble`) | Go live's optional button and chat over games | Special access the user grants in Android's own settings; off until they turn it on | **Keep** |
| Notification listener (`PhoneListener`) | Phone notifications and what's playing on the PC | No Play form. Show an in-app disclosure before sending the user to settings (the Home card does) | **Keep** |
| `CAMERA`, `RECORD_AUDIO` | Webcam, mic, calls, dictation, TV voice search | Runtime permissions and Data safety | **Keep** |
| `ACCESS_FINE_LOCATION` (maxSdk 32), `NEARBY_WIFI_DEVICES` (neverForLocation) | DropWave Hub's own Wi-Fi for phone to phone | Background-location rules apply only to `ACCESS_BACKGROUND_LOCATION`, which isn't declared ([location](https://support.google.com/googleplay/android-developer/answer/9799150)). From API 37 targets, fine location needs a declaration | **Keep** |
| `READ_MEDIA_IMAGES/VIDEO/AUDIO`, `READ_MEDIA_VISUAL_USER_SELECTED`, `READ_EXTERNAL_STORAGE` (≤32) | Photos on the PC, phone to phone, Music | Normal media access | **Keep** |
| `ACCESS_MEDIA_LOCATION` | Storage rescue copies originals whole, with the place a photo was taken | Normal media access; nothing leaves the user's devices | **Keep** |
| `READ_CONTACTS` | Contacts on the PC, sending contacts phone to phone | Runtime permission, Data safety | **Keep** |
| `PACKAGE_USAGE_STATS` | Recent apps on the PC, and screen sharing stops when a banking app opens | No Play form; the user turns it on in settings | **Keep** |
| `WRITE_SETTINGS`, `ACCESS_NOTIFICATION_POLICY`, `REQUEST_DELETE_PACKAGES` | Brightness, Do Not Disturb, uninstall (Android always asks) | No Play form | **Keep** |
| `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `WAKE_LOCK`, `VIBRATE`, `MODIFY_AUDIO_SETTINGS`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `FOREGROUND_SERVICE` | Local network, notifications, the TV build starting with the TV | Normal | **Keep** |

The Play APK's actual permissions, from `aapt dump permissions` on both APKs built on 3 Dec 2026 (`diff full play`):

```
< uses-permission: name='android.permission.MANAGE_EXTERNAL_STORAGE'
< uses-permission: name='android.permission.READ_CALL_LOG'
< uses-permission: name='android.permission.READ_SMS'
< uses-permission: name='android.permission.RECEIVE_SMS'
< uses-permission: name='android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'
< uses-permission: name='android.permission.REQUEST_INSTALL_PACKAGES'
< uses-permission: name='android.permission.SEND_SMS'
< uses-permission: name='android.permission.USE_FULL_SCREEN_INTENT'
```

In the merged manifest, `ControlService` appears once in the full APK and is absent from the play APK. The full APK built after this change has the **same** permissions and `aapt dump badging` output as the 1.14.0 build from before it. Only the compile SDK in the manifest header changed (35 → 36).

## Play App Signing

Both builds are signed with the DropWave Hub release key: SHA-256 `c4861041eca67cddb8a121938ebfa57b7ebd86b9b74c51647230736f82dc87c2`. The key lives in `%USERPROFILE%\.dropwave\keystore.properties` and is never committed. Check it with `apksigner verify --print-certs`, or `keytool -printcert -jarfile` for the AAB.

When creating the app, Play Console asks how to sign it ([Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)). The recommended choice:

1. **Use the existing DropWave Hub key as the app signing key.** Choose *Export and upload a key from Java keystore* and encrypt it with Google's PEPK tool, which Play Console gives you.
   - The Play install and the GitHub APK then carry the same signature.
   - A user can move between them without uninstalling. They can't install one over the other if the versionCode is lower.
2. **Use the same key as the upload key too.** You keep signing AABs exactly as now. Google recommends a separate upload key; you can add one later (*Request upload key reset*).

If you let Google generate a new app signing key instead, the Play install and the GitHub APK can't update each other: users must uninstall one first. Decide this before the first upload, because it can't be undone.

## Data safety form

"Collected" means data that leaves the device to the developer or a third party ([Data safety](https://support.google.com/googleplay/android-developer/answer/10787469)). DropWave Hub has no server. Files, notifications, contacts, photos, the clipboard, screen, camera and mic go only to the user's own paired PC, phone or TV on their own network, which the user starts. That is not collection by the developer. What does leave the device is Google's own SDKs inside the app:

- **ML Kit** (document scanner, and the barcode reader bundled in the app) sends device info (maker, model, OS) for diagnostics and a per-scan session id ([ML Kit data disclosure](https://developers.google.com/ml-kit/android-data-disclosure)).
- **Go live** (since 1.17.3 on Play) sends the camera or screen picture and the sound to the services the user picked. The Play build streams over the internet only to `rtmps://` addresses (`LiveLogic.problem`), so "encrypted in transit" stays true.
- **Google Cast** is used for "Show on TV".
- **Dictation and TV voice search** use Android's speech service (the Google app). Audio goes from that service, not from DropWave.

Answers:

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes**: the diagnostics collected by Google's ML Kit SDK |
| Data types | **App info and performance › Diagnostics** (and *Device or other IDs*, for the ML Kit session id) |
| Go live: **Photos and videos › Videos** and **Audio › Voice or sound recordings** | Collected (it leaves the device), **not shared** (the user starts it and picks the service), not ephemeral, **optional**, purpose **App functionality** |
| Collected / shared (diagnostics) | Collected; **not shared** |
| Processed ephemerally? | No |
| Required or optional | Required (part of the scanners) |
| Purpose | **Analytics** (the SDK's own diagnostics) |
| Encrypted in transit | **Yes** (HTTPS) |
| Can users request deletion? | No account and no developer server, so nothing is held by the developer. Say so in the form |
| Everything else (location, personal info, messages, photos, audio, files, contacts, calendar, app activity, web history) | **Not collected.** It stays on the device or goes only to the user's own devices on their network. Apart from Go live, photos, audio and contacts are handled on-device, or sent device to device at the user's request |
| Independent security review | No |
| Privacy policy URL | `https://github.com/lalitaryan1993/dropwave/blob/main/PRIVACY.md` (updated for the Play build in this change) |

Re-check the Cast SDK's current data disclosure page before submitting; Google updates these.

## Store listing

**App name:** DropWave Hub: Phone, PC & TV (30 characters max)

### English

**Short description** (80 max):
> Share files, notifications and your screen between phone, PC and TV. No cloud.

**Full description:**
> DropWave Hub links your Android phone with your own PCs and TVs over your Wi-Fi. No cloud, no account, no ads.
>
> **Phone on your PC**
> • Your phone's notifications on the PC: reply, copy one-time codes, control music
> • Clipboard: copy on one, paste on the other
> • Photos and videos on the PC, with auto-backup to your PC
> • Know when the phone rings, and answer, decline or dial from the PC
> • Use the phone as the PC's webcam or microphone
> • Show the phone's screen on your PC or TV
> • Find my phone: ring it from the PC, even on silent
>
> **Files, any direction**
> • Send files between phone, PC and TV at Wi-Fi speed, any size
> • Phone to phone without internet: DropWave Hub makes its own Wi-Fi. The other phone only scans a QR code, even an iPhone without the app
> • Share › DropWave Hub from any app
>
> **Everyday tools**
> • TV remote for Android TV and Google TV, with voice search
> • Show photos and videos on a Chromecast TV
> • Scan QR codes, barcodes, UPI and Wi-Fi codes
> • Dictate on your PC in English or Hindi
> • Music player for the songs on your phone
> • Vault for private files
>
> **Private by design**
> Everything stays on your own Wi-Fi, encrypted between your devices. Each feature asks for its permission only when you turn it on, and you can switch any of them off in Privacy. Banking and UPI apps are never shown on the PC. DropWave Hub is free and open source (MIT).
>
> Needs the free DropWave Hub app on Windows for the PC features (Microsoft Store or GitHub).

### हिन्दी

**छोटा विवरण** (80 तक):
> फ़ोन, PC और TV के बीच फ़ाइलें, सूचनाएँ और स्क्रीन शेयर करें। बिना क्लाउड।

**पूरा विवरण:**
> DropWave Hub आपके Android फ़ोन को आपके अपने PC और TV से आपके Wi-Fi पर जोड़ता है। न क्लाउड, न अकाउंट, न विज्ञापन।
>
> **PC पर आपका फ़ोन**
> • फ़ोन की सूचनाएँ PC पर: जवाब दें, OTP कॉपी करें, गाने कंट्रोल करें
> • क्लिपबोर्ड: एक पर कॉपी, दूसरे पर पेस्ट
> • फ़ोटो और वीडियो PC पर, PC में अपने-आप बैकअप
> • फ़ोन बजे तो PC पर पता चले, वहीं से उठाएँ, काटें या डायल करें
> • फ़ोन को PC का वेबकैम या माइक बनाएँ
> • फ़ोन की स्क्रीन PC या TV पर दिखाएँ
> • फ़ोन ढूँढें: PC से बजाएँ, साइलेंट पर भी
>
> **फ़ाइलें, किसी भी तरफ़**
> • फ़ोन, PC और TV के बीच Wi-Fi की रफ़्तार से फ़ाइलें भेजें, कितनी भी बड़ी
> • बिना इंटरनेट फ़ोन से फ़ोन: DropWave Hub अपना Wi-Fi बनाता है। दूसरा फ़ोन बस QR स्कैन करता है, बिना ऐप वाला iPhone भी
> • किसी भी ऐप से Share › DropWave Hub
>
> **रोज़ के टूल**
> • Android TV और Google TV का रिमोट, आवाज़ से खोज के साथ
> • Chromecast TV पर फ़ोटो और वीडियो दिखाएँ
> • QR, बारकोड, UPI और Wi-Fi कोड स्कैन करें
> • PC पर हिन्दी या अंग्रेज़ी में बोलकर लिखें
> • फ़ोन के गानों के लिए म्यूज़िक प्लेयर
> • निजी फ़ाइलों के लिए Vault
>
> **शुरू से निजी**
> सब कुछ आपके अपने Wi-Fi पर रहता है, आपके डिवाइसों के बीच एन्क्रिप्टेड। हर फ़ीचर अपनी अनुमति तभी माँगता है जब आप उसे चालू करते हैं, और Privacy में आप कोई भी बंद कर सकते हैं। बैंकिंग और UPI ऐप्स कभी PC पर नहीं दिखते। DropWave Hub मुफ़्त और ओपन सोर्स (MIT) है।
>
> PC वाले फ़ीचर के लिए Windows पर मुफ़्त DropWave Hub ऐप चाहिए (Microsoft Store या GitHub)।

The listing doesn't mention SMS, the call log, phone files, control from PC or the GitHub APK. Pointing Play users to a sideloaded build can read as getting around Play's rules.

## Screenshots

Phone, 1080×2400 (9:20), 2 to 8 images. Demo data only: demo PC name, no real notifications, numbers or photos.

1. Home: the tools (Send files, Control PC, Clipboard, TV remote, PC remote, Send & share, TV)
2. Phone to phone: Send, with the tiles
3. Phone to phone: the QR for the other phone
4. TV remote
5. Show on TV (Chromecast)
6. Scan codes: a demo QR result
7. Music: the library
8. Privacy: the per-feature switches and "Not in this version"

Also needed:

- A feature graphic, 1024×500. Start from `docs/hero.png`.
- The icon, 512×512 (`electron/web/icon-512.png`).
- Optional 7" and 10" tablet shots.

Don't upload TV screenshots unless you opt into Android TV (see below).

**Android TV.** The manifest has a Leanback launcher, so Play may offer the TV form factor. Don't opt in for the first release: TV apps get their own review, and the TV build needs minSdk 28. Ship phone and tablet first.

## Closed testing (new personal account)

Personal developer accounts created after 13 Nov 2023 must run a **closed test with at least 12 testers, each opted in for 14 days in a row**, before they can apply for production ([testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465)).

Plan:

| Day | What |
|---|---|
| 0 | Create the app, fill in App content (privacy policy, Data safety, ads: none, content rating, target audience 13+, FGS declarations with videos), and upload the signed AAB to **Closed testing**. Add a Google Group or an email list of **15+ testers**, a buffer in case some drop out |
| 0–1 | Send testers the opt-in link. Each must **opt in and install**, and stay opted in. Check the count under *Testers* |
| 1–14 | Testers use it weekly: PC link, phone to phone, TV remote, Show on TV, scanner, music. Collect feedback (a simple form or GitHub issues) and ship at least one update in the test (for example 1.14.1). Google asks about this in the application |
| 15+ | Dashboard › **Apply for production**. Answer about the test (how testers were recruited, the feedback, what changed), the app, and production readiness. Review usually takes about 7 days |
| After approval | Staged rollout to production (20% → 100%) |

Foreground service videos to record (unlisted YouTube links). Use demo data and show the user starting each one:

1. specialUse: connecting to a PC, the "Connected" notification, a file arriving with the app in the background
2. mediaProjection: the PC asks to see the screen, Android's "Start recording or casting?", the screen on the PC
3. camera: Phone as webcam from the PC, the notification, the picture on the PC
4. microphone: Phone as the PC's microphone, the notification

## Upload steps

1. Build: `powershell -File scripts\build-play.ps1`. It writes `release\DropWave-Play-<ver>.aab` and `.apk`, and checks the permissions and the key.
2. Test the APK on a phone: `adb install -r release\DropWave-Play-<ver>.apk`. The checklist is below.
3. Play Console › **Create app**: name DropWave Hub, default language English (United States) with a Hindi (hi-IN) translation, App, Free, accept the declarations.
4. **App signing**: upload the existing key with PEPK, as described under Play App Signing above.
5. **App content**:
   - privacy policy URL, ads: no
   - app access: all features work without a login
   - content rating questionnaire (utility, no user-generated content), target audience
   - Data safety (above)
   - foreground service declarations (above)
   - government app: no, financial features: none, health: none
6. **Store listing**: the text and screenshots above, in English and Hindi.
7. **Testing › Closed testing**: create a track, upload the AAB, add testers, and roll it out to the track.
8. After 14 days with 12+ testers: **Apply for production**.

Version codes: Play needs every upload to have a higher `versionCode` than the last. The code comes from `mobile/package.json` (`1.14.0` → `11400`). The GitHub and Play builds share it, so bump the version for each release.

## On-device checklist (play APK)

Install over the GitHub build (same key) or fresh. Check:

| Feature | What to check |
|---|---|
| Home | Tools load; no messages, phone files or control cards |
| Privacy | No SMS or Phone files rows. Calls asks only for Phone. "Not in this version" lists the four missing features. "Work when locked" opens Android's battery list |
| PC link | Pair with the PC, send files both ways, notifications on the PC (after Notification access), clipboard |
| Calls | Ringing shows on the PC, answer and decline from the PC, dial a contact. No number is shown |
| Phone to phone | Send and receive. No "Give the app" tile. A received APK says *Find in Files* and opens Downloads |
| TV remote | Pair and use, voice search |
| Show on TV | Cast a photo |
| Scan codes | Camera scan and scan from a photo |
| Dictate | Dictate on the PC |
| Print shop, Music, Vault | Open and use |
| Screen on PC | Shows. The PC says control isn't in this version |

### Results on a Realme RMX3392 (Android 14), 3 Dec 2026

The play APK was installed over the GitHub 1.14.0 install with `adb install -r`. It works because both are signed with the same key, and the app's data and pairings were kept.

| Check | Result |
|---|---|
| Installed package | targetSdk 36. None of the 8 removed permissions is held. `ControlService` is not registered; `PhoneListener` is |
| Launch, Android 16 target | Opens without a crash. Edge-to-edge layout is fine (status bar and gesture bar) |
| PC link | Connected to the PC, encrypted, ~30 ms. Notification access stayed on across the swap |
| Home › Phone on PC | Only the notifications card. No messages, phone files or control cards |
| Privacy | No SMS or Phone files rows. The "Not in this version" card lists Messages, Caller number and recent calls, Phone files and Control from PC. The note says only Notification access is changed in settings |
| Phone to phone | 5 tiles, no "Give the app" tile, even grid |
| Scan codes | The page opens, and Google's camera scanner opens and closes |
| TV remote | Opens, and the paired TV is still listed. The TV was off, so no keys were sent |
| Show on TV | Opens, and the Cast search runs |
| Logcat | No crash and no JavaScript errors. The only chromium SSL handshake lines are the expected tries before the pinned PC certificate |
| Back to the GitHub build | `adb install -r` of the full APK works and the app runs (targetSdk 35) |

Not checked on the device:

- a call ringing on the PC
- a received APK (*Find in Files*)
- dictation, print, music and Vault (unchanged code, and covered by the page tests)
- the PC pages that explain the Play edition

Going from play back to full, Android drops SMS, call log and All files access. Realme blocks `adb shell pm grant`, so allow them again in DropWave Hub (Privacy) after moving back.

## Android TV track

DropWave Hub TV ships to Android TV and Google TV through Play's separate **Android TV** track. It is the same app (`com.dropwave.app`, same key), not a second listing.

**The TV build**
- `scripts/build-play.ps1` builds it after the phone bundle: `bundlePlayRelease -PtvBuild`, saved as `release/DropWave-PlayTV-<ver>.aab` (plus an APK for adb).
- It runs on Android 9+, while the phone app stays Android 10+, because phone features use Android 10 APIs. On a TV only `tvhome.html` runs.
- It requires `android.software.leanback`, so Play never offers it to phones.
- Its version code is 1,000,000 + the phone's (1.17.1 → 1011701), so the two tracks never clash. `settings.js` drops the 1,000,000 when it shows a version.
- It has the same Play restrictions as the phone bundle; the script checks the permissions and the signing key.

**Graphics**
- `node scripts/play-tv-shots.cjs` writes `release/play-store/tv/`:
  - 3 TV screenshots at 1920×1080: ready, family board, announcement
  - `tv-banner.png` at 1280×720
- Demo data only.

**One-time Play Console setup (Lalit)**
1. Test and release → Advanced settings → **Form factors** → **+ Add form factor** → **Android TV**. Accept the TV terms, and choose **dedicated track**.
2. Store presence → Main store listing → Android TV section: upload `tv-banner.png` and the 3 TV screenshots.
3. Test and release → the Android TV track (closed testing first, then production): create a release, upload `DropWave-PlayTV-<ver>.aab`, and add the same release notes.
4. Send for review. Google checks TV quality: no touch needed, works with the D-pad, Back leaves, and there is a banner and a home-screen launcher. The TV screen has no buttons; Back stops sharing or goes home, and OK closes an announcement.

**Requirements already met:** 64-bit (no own native code), the leanback launcher, the banner, and `touchscreen required=false`. Check 16 KB page alignment with `zipalign -c -P 16 -v 4 <apk>` if native libraries are ever added.
