# DropWave roadmap

Where DropWave is, what's being worked on, and what comes next. Updated with every release.
The reasoning and sources behind this plan: [reports/DropWave growth and earning plan.md](reports/DropWave%20growth%20and%20earning%20plan.md).

## Shipped

| Version | Highlights |
|---|---|
| 1.6 – 1.9 | Phone on PC: notifications and replies, SMS, call popups, OTP copy, webcam and mic, screen mirroring and control, apps in PC windows, PC↔PC/phone file transfer |
| 1.10 | Print and scan, one mouse for two PCs, 3D Nearby view, copy/paste files between PCs |
| 1.11 | Phone to phone without internet (own hotspot + QR, iPhone via browser, ask before receiving, trusted phones, Nearby without QR), TV remote for Android/Google TV on phone and PC (voice, typing, apps, several TVs), Vault (send later), new look (themes, accents, font) |
| 1.12 | Calls that ring (ringtone, incoming screen, modern phone call screen, video call from the PC, background ring with Answer / Decline), Show on TV (Chromecast) and DropWave TV for Android TV (PC or phone screen), Scan codes (QR / barcodes, UPI safety, type into the PC, Quick Settings tile), phone as the PC's remote (Restart, Shut down, PC status, Wake PC), locked phone reconnects by itself, Store updates |
| 1.13 | Print shop (counter QR, its own Wi-Fi, files back to the customer), dictation on the PC, phone battery alerts, Microsoft Store listing live |
| 1.14 | A new Home on the PC and the phone: every tool on one screen with search, quick actions and groups, the phone's battery and notifications at a glance, a recent-tools rail and a raised Scan button on the phone, in Hindi too |
| 1.17.4 | Talk to DropWave (an optional voice module, beta), AI apps (MCP), broken-screen kit (beta), notification replies and a timeline on the PC's Home, a page to install the TV app |
| 1.17.2, 1.17.3 | A glass look with the most used tools first, Storage rescue, Go live (beta, encrypted), the phone's apps as a second screen, movie player, PC library and files on the TV, a remote for Samsung, LG and Roku TVs (beta) |
| 1.17.1 | Transfers with no router (the PC's own Wi-Fi), an offline code scanner in the app, quicker routes between phone and PC, pause from both sides, a floating PC monitor, a first-start guide, a new Windows setup window, a What's new card, and the phone app's Settings without a PC |
| 1.17 | The app is now DropWave Hub; transfers with pause, resume, cancel, retry and a SHA-256 check, a Received area and a built-in viewer (photo, video, music, PDF, text), an iPhone save flow, game capture mode, a phone Home dashboard, Settings tab and in-app updates; offline file tools (drop anything, PDF, photo, ZIP, QR, Ctrl+K), Ghar intercom and family board, daily register, bill reminders, Photo studio |
| 1.16 | Exam and government forms (photo and signature at the exact size and KB with presets, My documents behind the fingerprint, sign a PC PDF with a finger on the phone); phone to phone receive fix, Files tab, Music and Wedding tiles on the phone tools screen |
| 1.15 | Music on the phone (background player, lock screen and Bluetooth buttons, playlists, favourites, equaliser and bass boost, sleep timer, sound output), Wedding photos (guests scan one QR and send full-quality photos and videos into their own folders, live view, TV slideshow, ZIP, posters and table cards) |

## Main idea

The biggest thing stopping people is **install warnings**, not missing features. SHAREit and Phone Link grew because they came preinstalled; a one-person app grows by word of mouth, and that only works once installs are clean and trusted. So trust and distribution come first, features second.

## Phase 1: next month (trust and reach)

- [x] Back up the release keystore offline (losing it blocks Google registration forever)
- [x] Build Windows + Android in GitHub Actions, with SignPath signing ready for release tags (`.github/workflows/build.yml`)
- [x] Apply to SignPath Foundation (free code signing for open source), applied 28 Nov 2026; not approved this time (see below)
- [x] Microsoft Store package, tiles, listing text and privacy policy
- [x] Microsoft Store developer account and the name "DropWave" reserved (28 Nov 2026, Store ID 9MT1LJ95VB1H; submit within 3 months)
- [x] First Microsoft Store submission (1.11.0, sent for certification 28 Nov 2026; English + Hindi listings) (free for individuals; the Store signs it, so no SmartScreen warning)
- [x] **Live in the Microsoft Store** (1.11.0, 1 Dec 2026, after fixing the keywords for policy 10.1.3): https://apps.microsoft.com/detail/9MT1LJ95VB1H. 1.13.0 update sent next
- [x] Play Console account; **live on Google Play** since 21 Dec 2026 (1.17.1): https://play.google.com/store/apps/details?id=com.dropwave.app
- [x] Release the done-but-unreleased work (1.12.0, 29 Nov 2026)
- [x] Reconnect fix: the locked phone keeps looking for the PC and rejoins by itself; opens any saved PC that is on (README "Stays connected")
- [ ] Reliability check on a real Windows restart, sleep and Windows update (needs the user's PC restart)
- [ ] SignPath: not approved yet (28 Nov 2026, too little public visibility). Reapply after stars, users and a few articles/videos
- [ ] Donations: GitHub Sponsors + UPI QR, and a "free features stay free" pledge
- [x] Website: [dropwave.lalitaryan.com](https://dropwave.lalitaryan.com) (GitHub Pages, deploys from `site/`)
- [ ] AlternativeTo listings (alternative to SHAREit, Xender, Phone Link, AirDroid)

## Next: everyday tools (chosen 30 Nov 2026)

From the research in [reports/Everyday super app for India.md](reports/Everyday%20super%20app%20for%20India.md). Built inside DropWave, on the phone + PC + home Wi-Fi, no server.

- [x] **QR drop (shared base)** (done as Print shop: counter QR, no app, no PIN): a page anyone on the Wi-Fi reaches by scanning a QR, no app and no PIN, that can only send files into one folder
- [x] **Print shop QR**: customers scan the counter QR and their files land in the shop PC's print list (name, copies, colour / black and white); no phone numbers or WhatsApp needed. The poster is printed once: same QR after restarts, the counter reopens by itself, the PC's own Wi-Fi (Mobile hotspot, always 192.168.137.1) with a two-QR poster, and a warning plus router guide if the address changes
- [x] **Wedding / function photo collector**: guests scan a QR and send photos and videos in full quality to the host's phone or PC, sorted by guest; works on DropWave's own Wi-Fi without internet (done, 1.15.0)
- [ ] (works on a real phone over USB; not yet tried over Wireless debugging or with the phone locked) **Second screen**: the phone’s apps on the PC monitor, one or two side by side, with mouse and keyboard, while the phone stays free; carry an app over and back
- [ ] (tried on a real phone against a test receiver, not yet on a real platform) **Go live**: camera or phone screen to YouTube, Twitch, Facebook and any RTMP/SRT address, up to 4 at once, straight from the phone (needs the internet). Phone games: sideways or upright, 60 frames, and an optional button over the game (mic, hide, moment, chat, end). Next: live control from the PC, alerts
- [x] (1.17.2, tried on a real phone; photos and videos only) **Phone storage rescue**: see what fills the phone, copy big videos and WhatsApp media to the PC, check every copy, then free the space
- [x] **Exam / government form helper**: photo and signature at the exact KB and size each exam asks for (presets), a fingerprint-locked "My documents" store, and signing a PC PDF with a finger on the phone (done, 1.16.0; now Photo studio)

Later, from the same research: family scam shield (share a message to check it), elders' mode, shop ledger on the PC. Not planned: UPI soundbox (RBI rules), SMS bills radar (Play policy), remote drawing on elders' screens (screen-sharing fraud warnings).

## Phase 2: 3 months (grow)

- [ ] Register the Android app with developer verification
- [ ] Play Store build without the risky permissions (no remote control, all-files access, APK installs or self-updater); full build stays on GitHub
- [ ] F-Droid build without Google libraries (IzzyOnDroid likely won't accept AI-assisted code)
- [ ] Launch: Show HN, a Hindi demo video, one-line pitch "SHAREit without the ads, plus your PC and TV"
- [ ] Phone as the PC's remote (ideas from PCLink, a phone-to-PC remote app): Now Playing on the phone (title and cover from the PC, with controls); browse and download the PC's files from the phone (only folders picked on the PC); Schedule and Scenes ("shut down at 1 AM", "Movie mode"), a good first Supporter unlock
- [ ] Phone to phone: resume after a drop, skip files already received
- [ ] Choose SIM for calls and SMS (dual SIM)
- [ ] Windows on ARM build
- [ ] More Indian languages
- [ ] First Supporter unlock (new convenience features only)

## Phase 3: 6–12 months (earn and scale)

- [ ] Apply for Play's SMS/call exception (as KDE Connect did)
- [ ] winget, Scoop, Chocolatey, Indus Appstore
- [ ] Call audio on PC (listen-only first)
- [ ] Phone as gamepad and key mapping
- [ ] Remote access outside home Wi-Fi (self-hosted / Tailscale) as a paid feature
- [ ] Classroom / Office pack pilot with 2–3 sites
- [ ] GST check with a CA before the first foreign sale, then re-price from real numbers

## Earning model

- **No ads, ever.** That's the difference from SHAREit/Xender.
- **Nothing free today goes behind a paywall** (Pushbullet's 2015 backlash).
- **One-time Supporter unlock** for new convenience features, like Join and Tasker:

| Offer | India | Abroad | Where |
|---|---|---|---|
| Android Supporter | ₹149 (test ₹99–199) | $4.99 | Play Billing |
| Windows Supporter | ₹399 (test ₹299–499) | $7.99 | Microsoft Store |
| All-devices family | ₹499 | $9.99 | Razorpay UPI page |
| Classroom / Office (yearly) | ₹4,999 per site | $99 per site | Direct invoice |

Prices are starting points to test, not proven numbers.

## Other ideas (not scheduled)

Scam Shield, keep photo dates, Bluetooth mouse/keyboard, Help Mode for parents, tablet as second screen, clipboard history, battery alerts, taskbar panel, photo map, Samsung/LG TV remote, storage cleaner.

## Known limits

- Settings can't be opened directly on the Mi TV Stick
- No real mouse pointer on the TV yet
- No call audio on the PC yet
- The Windows installer from GitHub isn't code-signed yet, so Windows shows a warning (the Microsoft Store version doesn't)
