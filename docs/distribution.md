# Getting DropWave signed and into the stores

How the builds are made, and the one-time steps the maintainer has to do by hand.

## How the builds work

`.github/workflows/build.yml` runs on GitHub for every push, pull request and `v*` tag:

| Job | What it makes |
|---|---|
| **windows** | Builds the C++ helpers (camera, two-PC mouse), runs the tests, then makes `DropWave-Setup-<version>.exe`, `latest.yml` and the Microsoft Store package `DropWave-Store-<version>.appx` |
| **android** | Builds the phone pages and an **unsigned** APK (the release key stays on the maintainer's PC) |

Download the results from the run's **Artifacts** section.

On a `v*` tag, if SignPath is set up (below), the Windows app files and the installer are code-signed, and `latest.yml` is rewritten for the signed installer (`scripts/update-latest-yml.cjs`).

Local equivalents: `npm run dist` (installer) and `npm run dist:store` (Store package). Store tiles come from `build/icon.png` with `npx electron scripts/store-assets.cjs`.

## 1. SignPath (free code signing for open source)

1. Apply at https://signpath.org/apply with the text below.
2. When approved, in SignPath create:
   - project slug `dropwave`
   - signing policy slug `release-signing`
   - artifact configurations `app` and `installer`, from `.signpath/artifact-configurations/`
   - link the project to GitHub (trusted build system: GitHub.com) for `lalitaryan1993/dropwave`
3. In the GitHub repo, **Settings › Secrets and variables › Actions**:
   - secret `SIGNPATH_API_TOKEN` (a CI user token from SignPath)
   - variable `SIGNPATH_ORGANIZATION_ID`
4. Push a tag (`git tag v1.12.0 && git push origin v1.12.0`). The workflow signs automatically.

The certificate will name **SignPath Foundation** as the publisher. SmartScreen warnings fade as the signed installer gets downloads.

### Application text (draft)

> **Project:** DropWave, https://github.com/lalitaryan1993/dropwave
> **License:** MIT (OSI approved). All code, including the C++ helpers in `native/`, is in the repository.
> **What it is:** A Windows + Android app that connects a phone and PCs over the user's own Wi-Fi: notifications, SMS, calls, file transfer between PCs, phones and TVs, phone as webcam, TV remote. No server, no account, no telemetry.
> **What to sign:** `DropWave.exe` (Electron), `dwkvm.exe` and `dwcam.exe` / `DropWaveCam.dll` (our own C++ helpers), and the NSIS installer. All are built by GitHub Actions from the public repository (`.github/workflows/build.yml`).
> **Releases:** GitHub Releases, with an in-app updater (electron-updater).
> **Maintainer:** one developer in India; MFA is on for GitHub.

## 2. Microsoft Store (free for individual developers)

Done so far: developer account created, name **DropWave** reserved (Store ID `9MT1LJ95VB1H`, page https://apps.microsoft.com/detail/9MT1LJ95VB1H once published), identity values already in `package.json`. The reservation lapses if nothing is submitted within three months.

1. Sign up from https://developer.microsoft.com/microsoft-store/register (individual account, free). You do the sign-up and verification.
2. **Reserve the name** "DropWave" in Partner Center.
3. Open **Product identity** and copy three values into `package.json` › `build.appx`:
   - `Package/Identity/Name` → `identityName`
   - `Package/Identity/Publisher` → `publisher` (looks like `CN=XXXXXXXX-...`)
   - `Package/Properties/PublisherDisplayName` → `publisherDisplayName`
4. Build (`npm run dist:store` or take the `.appx` from the workflow) and upload it in a new submission.
5. Fill the listing with the text below, the screenshots in `docs/readme/`, and the privacy policy link: https://github.com/lalitaryan1993/dropwave/blob/main/PRIVACY.md
6. Category: **Productivity**. Age rating: answer the questionnaire (no user-generated content shared publicly, no purchases).

The Store signs the package itself, so Store installs show no warning, and the Store keeps the app updated (the GitHub updater is off in the Store build).

**Not in the Store build yet:** the Explorer right-click "Send with DropWave" (the installer adds it; a packaged app needs a shell extension) and the automatic firewall rule (Windows asks once instead; DropWave's Network check can fix it).

### Store listing text (draft)

**Short description**
Your Android phone on your PC, and files to any PC, phone or TV. On your own Wi-Fi: no cloud, no account, no ads.

**Description**
DropWave puts your Android phone on your Windows PC and moves files between all your devices over your own Wi-Fi.

On your PC:
• See and reply to phone notifications, read and send SMS, copy OTPs in one click
• Answer calls from a popup, use the phone as a webcam and mic
• Mirror and control the phone screen, open phone apps in PC windows

Files everywhere:
• Drag and drop files between PCs, phones and TVs on the same Wi-Fi
• Phone to phone without internet: DropWave makes its own Wi-Fi, the other phone scans a QR code (iPhones too, no app needed)
• Vault: anything you send while a device is away goes by itself later

And more:
• Remote for Android TV and Google TV, with voice search
• One mouse and keyboard for two PCs, copy and paste across them
• Print and scan from the phone

Private by design: no server, no account, no tracking. Free and open source (MIT).

**Keywords** (Store policy 10.1.3: at most 7 terms, relevant, and no names of products we don't publish, so not
Phone Link, Android, AirDrop or Nearby Share; certification failed on 30 Nov 2026 for "Phone link" and "Android")
file transfer, share files, phone to pc, sms, notifications, tv remote, webcam

**For the next Store submission (search ranking, 18 Dec 2026):** on 18 Dec the Store's own search (India) showed
DropWave first for "dropwave", but not in the top 100 for "file transfer", "phone to pc", "send files" or
"file sharing". Store search weighs the product name heavily, so:
- Reserve the name **DropWave Hub: Phone to PC File Transfer** in Partner Center › Manage app names, and use it as
  the package display name (this also does the planned "DropWave Hub" rename). If the Store refuses the long name,
  use **DropWave Hub**.
- Keywords (7): `file transfer, phone to pc, send files, wifi file transfer, offline file sharing, tv remote, notifications`
  (drops "sms" and "webcam", which few people search for in the Store).
- Ask early users for an honest Store rating; ratings and installs move Store ranking more than text.

**What's new** (fill per release from the GitHub release notes)

1.17.2:
• A new glass look, with the tools you use most first on Home
• Second screen: your phone's apps in a window on this PC, with mouse and keyboard, while the phone stays free
• Storage rescue: the phone copies big videos here, checks every copy, then frees its space
• The phone's controls, music and calls are now on Home

1.17.2 (हिन्दी):
• नया ग्लास लुक, सबसे ज़्यादा इस्तेमाल होने वाले टूल होम पर सबसे पहले
• दूसरी स्क्रीन: फ़ोन के ऐप इस PC पर एक विंडो में, माउस और कीबोर्ड के साथ, और फ़ोन खाली रहे
• स्टोरेज बचाएँ: फ़ोन बड़े वीडियो यहाँ कॉपी करता है, हर कॉपी जाँचता है, फिर अपनी जगह खाली करता है
• फ़ोन के कंट्रोल, संगीत और कॉल अब होम पर

1.17.1:
• Send without a router: this PC can make its own Wi-Fi for the phone, no internet needed
• Faster transfers: phone and PC pick the quickest way between them by themselves
• Pause a big file from the phone or the PC, then go on from the same place
• PC monitor: memory, processor and network speed in a small window on top
• A short guide on first start, and a What's new card after each update
• Fixed: sending from the phone could stay at 0%

1.17.1 (हिन्दी):
• बिना राउटर के भेजें: यह PC फ़ोन के लिए अपना Wi-Fi बना सकता है, इंटरनेट नहीं चाहिए
• तेज़ ट्रांसफ़र: फ़ोन और PC सबसे तेज़ रास्ता अपने आप चुनते हैं
• बड़ी फ़ाइल को फ़ोन या PC से रोकें, फिर वहीं से आगे बढ़ाएँ
• PC मॉनिटर: मेमोरी, प्रोसेसर और नेटवर्क की रफ़्तार एक छोटी खिड़की में
• पहली बार खोलने पर छोटी गाइड, और हर अपडेट के बाद “नया क्या है”
• ठीक किया: फ़ोन से भेजना कभी-कभी 0% पर रुक जाता था

1.17.0:
• The app is now called DropWave Hub
• Transfers: pause, resume, cancel and retry each file. A dropped Wi-Fi picks up where it stopped, and every file is checked at the end
• Received files in one place, with a built-in viewer for photos, video, music, PDF and text
• iPhone: sent files now save properly to Files or Photos
• Game capture mode: show the phone's screen on the PC like a capture card
• Phone app: a new Home dashboard, a Settings tab and in-app updates
• File tools that work offline: PDF merge, split and compress, photo compress, convert and resize, remove location, ZIP, QR and more
• Home tools: intercom and family board, daily register, bill and recharge reminders, and a Photo studio with passport, visa and exam sizes

1.17.0 (हिन्दी):
• ऐप का नया नाम DropWave Hub है
• ट्रांसफ़र: हर फ़ाइल को रोकें, फिर चालू करें, रद्द करें या दोबारा भेजें। Wi-Fi टूटने पर वहीं से शुरू होता है, और आख़िर में हर फ़ाइल की जाँच होती है
• मिली हुई फ़ाइलें एक जगह, फ़ोटो, वीडियो, गाने, PDF और टेक्स्ट के लिए अपने व्यूअर के साथ
• iPhone: भेजी गई फ़ाइलें अब ठीक से Files या Photos में सेव होती हैं
• गेम कैप्चर मोड: फ़ोन की स्क्रीन PC पर कैप्चर कार्ड की तरह
• फ़ोन ऐप: नया होम डैशबोर्ड, सेटिंग्स टैब और ऐप के अंदर अपडेट
• बिना इंटरनेट फ़ाइल टूल: PDF जोड़ें, बाँटें और छोटा करें, फ़ोटो छोटी करें, बदलें और साइज़ बदलें, लोकेशन हटाएँ, ZIP, QR और भी बहुत कुछ
• घर के टूल: इंटरकॉम और घर का बोर्ड, रोज़ का हिसाब, बिल और रिचार्ज की याद, और पासपोर्ट, वीज़ा और परीक्षा साइज़ वाला फ़ोटो स्टूडियो

1.16.0:
• Exam and government forms: get a photo or signature at the exact size and KB each exam asks for, with presets for common exams
• My documents: keep Aadhaar, marksheets and other papers on the phone behind your fingerprint
• Sign a PDF on the PC by drawing with a finger on the phone
• Phone to phone: the receiving phone now joins the sender's Wi-Fi on every phone (it failed on some phones with a permission error)
• Phone app: Music and Wedding photos now open from the tools screen when you're connected to a PC

1.16.0 (हिन्दी):
• परीक्षा और सरकारी फ़ॉर्म: फ़ोटो और साइन ठीक उसी साइज़ और KB में, जो हर परीक्षा माँगती है, आम परीक्षाओं के प्रीसेट के साथ
• मेरे दस्तावेज़: आधार, मार्कशीट और दूसरे कागज़ फ़ोन पर फ़िंगरप्रिंट लॉक के साथ
• PC की PDF पर फ़ोन से उंगली से साइन करें
• फ़ोन से फ़ोन: फ़ाइल लेने वाला फ़ोन अब हर फ़ोन पर भेजने वाले के Wi-Fi से जुड़ता है (कुछ फ़ोन पर permission की गड़बड़ी से रुक जाता था)
• फ़ोन ऐप: PC से जुड़े होने पर टूल वाली स्क्रीन से म्यूज़िक और शादी की फ़ोटो अब सीधे खुलते हैं

1.15.0:
• Wedding photos: make an event on the PC. Guests scan one QR and send photos and videos in full quality, with no app and no internet, each into their own folder
• Watch the photos arrive live, show them as a TV slideshow, and save them all as a copy or one ZIP. Posters and table cards are ready to print
• Music on the phone (DropWave Android app): playlists, favourites, an equaliser, a sleep timer, and lock screen and Bluetooth controls
• Hindi for the new screens

1.15.0 (हिन्दी):
• शादी की फ़ोटो: PC पर इवेंट बनाइए। मेहमान एक QR स्कैन करके फ़ोटो और वीडियो पूरी क्वालिटी में भेजें, बिना ऐप और बिना इंटरनेट। हर मेहमान का अलग फ़ोल्डर बनता है
• फ़ोटो आते ही दिखती हैं। TV पर स्लाइडशो चलाइए, और सब कॉपी या एक ZIP में सेव कीजिए। पोस्टर और टेबल कार्ड प्रिंट के लिए तैयार हैं
• फ़ोन पर म्यूज़िक (DropWave Android ऐप): प्लेलिस्ट, पसंदीदा गाने, इक्वलाइज़र, स्लीप टाइमर, और लॉक स्क्रीन व ब्लूटूथ से कंट्रोल
• नई स्क्रीन हिन्दी में भी

1.14.0:
• A new Home: every tool on one screen, with a search box, four quick actions and groups for phone on PC, send & share, TV, shop & paperwork and phone as remote
• Your phone's battery, charging and latest notifications beside the tools, with Copy code for an OTP
• The same tools home in the phone app, with a raised Scan button in the bottom bar
• Hindi for the new screens

1.14.0 (हिन्दी):
• नया होम: सारे टूल एक स्क्रीन पर, खोज बॉक्स, चार तेज़ काम और समूह — फ़ोन PC पर, भेजें और शेयर करें, TV, दुकान और कागज़, फ़ोन से रिमोट
• फ़ोन की बैटरी, चार्जिंग और ताज़ा सूचनाएँ टूल के बगल में, OTP के लिए Copy code
• फ़ोन ऐप में भी वही टूल होम, नीचे उठा हुआ Scan बटन
• नई स्क्रीन हिन्दी में भी

1.13.0 (first Store update after 1.11):
• Print shop: customers scan a counter QR and send files to print, no app or phone number. The QR stays the same after a restart, can use this PC's own Wi-Fi, and you can send files back to a customer.
• Calls that ring, with a modern call screen and video calls from the PC
• Scan QR codes and barcodes with the phone and type them on the PC
• Dictate on the PC by speaking into the phone
• Phone battery alerts when charged or low
• Restart, shut down, wake and check this PC from the phone
• Show the PC or phone screen on a TV

1.13.0 (हिन्दी):
• प्रिंट शॉप: ग्राहक काउंटर का QR स्कैन करके प्रिंट के लिए फ़ाइलें भेजें, बिना ऐप या फ़ोन नंबर के। QR रीस्टार्ट के बाद भी वही रहता है, PC का अपना Wi-Fi चल सकता है, और आप ग्राहक को फ़ाइल वापस भेज सकते हैं।
• घंटी बजने वाली कॉल, नई कॉल स्क्रीन और PC से वीडियो कॉल
• फ़ोन से QR और बारकोड स्कैन करें और PC पर टाइप करें
• फ़ोन में बोलकर PC पर लिखें
• फ़ोन की बैटरी भरने या कम होने पर सूचना
• फ़ोन से PC को रीस्टार्ट, बंद, चालू करें और उसकी हालत देखें
• PC या फ़ोन की स्क्रीन TV पर दिखाएँ
