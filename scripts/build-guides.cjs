// Builds the search guide pages of the website (site/<slug>/index.html) from one template, so they
// all look the same and stay in step. Each page answers one thing people search for.
// Run: node scripts/build-guides.cjs   (then commit site/; the website deploys on push)
const fs = require('fs');
const path = require('path');

const SITE = 'https://dropwave.lalitaryan.com';
const STORE = 'https://apps.microsoft.com/detail/9MT1LJ95VB1H?mode=direct';
const APK = 'https://play.google.com/store/apps/details?id=com.dropwave.app';
const GH = 'https://github.com/lalitaryan1993/dropwave';
const site = path.join(__dirname, '..', 'site');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const T = {
  en: {
    home: 'Home', guides: 'Guides', get: 'Download', features: 'Features', install: 'Install',
    store: 'Get it from Microsoft Store', storeSmall: 'Windows 10/11 · free',
    apk: 'Get it on Google Play', apkSmall: 'Android 10+',
    cmd: 'Or in a terminal:', faq: 'Questions people ask', more: 'More guides',
    endH: 'Try it in two minutes', endP: 'Free and open source. No account, no ads, no cloud.',
    made: 'Made by <a href="https://lalitaryan.com">Lalit Aryan</a> · MIT license', privacy: 'Privacy', help: 'Help', source: 'Source code',
  },
  hi: {
    home: 'होम', guides: 'गाइड', get: 'डाउनलोड', features: 'फ़ीचर', install: 'इंस्टॉल',
    store: 'Microsoft Store से लें', storeSmall: 'Windows 10/11 · मुफ़्त',
    apk: 'Google Play से लें', apkSmall: 'Android 10+',
    cmd: 'या Terminal में:', faq: 'अक्सर पूछे जाने वाले सवाल', more: 'और गाइड',
    endH: 'दो मिनट में आज़माएँ', endP: 'मुफ़्त और ओपन-सोर्स. न अकाउंट, न विज्ञापन, न क्लाउड.',
    made: '<a href="https://lalitaryan.com">Lalit Aryan</a> ने बनाया · MIT लाइसेंस', privacy: 'प्राइवेसी', help: 'मदद', source: 'सोर्स कोड',
  },
};

const winIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 5.5 10.5 4.5v7H3zm0 13 7.5 1v-7H3zm8.5 1.1L21 21v-8.5h-9.5zm0-15.2V11.5H21V3z"/></svg>';
const droidIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.6 9.48l1.84-3.18a.38.38 0 0 0-.65-.38l-1.86 3.22a11.4 11.4 0 0 0-9.86 0L5.21 5.92a.38.38 0 1 0-.65.38L6.4 9.48A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z"/></svg>';

const cta = (t) => `<div class="cta">
      <a class="btn primary" href="${STORE}" target="_blank" rel="noopener">${winIcon}<span>${t.store}<small>${t.storeSmall}</small></span></a>
      <a class="btn ghost" href="${APK}" target="_blank" rel="noopener">${droidIcon}<span>${t.apk}<small>${t.apkSmall}</small></span></a>
    </div>
    <p class="cmd">${t.cmd} <code>winget install dropwave</code></p>`;

// ---------------------------------------------------------------- pages
const pages = [];

pages.push({
  slug: 'phone-to-pc-file-transfer', lang: 'en',
  title: 'Transfer files from Android phone to PC without USB or internet | DropWave Hub',
  desc: 'Send photos, videos and files from an Android phone to a Windows PC at full quality, with no USB cable, no internet and even no router. Free and open source.',
  crumb: 'Phone to PC file transfer',
  h1: 'Send files from your phone to your PC <em>without a cable or internet</em>',
  lede: 'Move photos, videos, PDFs and any other file between an Android phone and a Windows PC at full quality. No USB cable, no WhatsApp compression, no cloud upload.',
  answer: 'Install DropWave Hub on the PC and the phone, scan the QR code the PC shows, then pick files on the phone and tap the PC. Both only need the same Wi-Fi, and that Wi-Fi doesn\'t need internet. No router at all? The PC makes its own Wi-Fi.',
  howto: {
    name: 'How to transfer files from an Android phone to a Windows PC without USB or internet',
    steps: [
      ['Install DropWave Hub on the PC', 'Get it from the Microsoft Store, or run <code>winget install dropwave</code>. It opens with a QR code.'],
      ['Install it on the phone', 'Download the Android app (Android 10 or newer) and open it.'],
      ['Scan the QR code once', 'The phone joins the PC and asks for the PIN shown on the PC. After that they find each other by themselves.'],
      ['Pick files and send', 'On the phone tap <b>Send files</b>, pick photos, videos or documents, and tap the PC. On the PC you can also drag files onto the phone.'],
    ],
  },
  body: `
  <div class="tip"><b>No Wi-Fi router?</b> On the PC open <i>Connect a phone</i> and choose <b>No Wi-Fi here</b>. The PC starts its own Wi-Fi and shows two codes: scan the first to join it, the second to open DropWave Hub. In our test this gave about 25 MB/s from phone to PC and 55 MB/s from PC to phone.</div>

  <figure class="shot"><img src="../img/p-qr.webp" alt="DropWave Hub on a Windows PC showing a QR code to connect a phone" width="1080" height="740" loading="lazy"><figcaption>The PC shows a QR code. Scan it once with the phone.</figcaption></figure>

  <section>
    <h2>Which way is best?</h2>
    <p>The usual ways to get files off a phone each have a catch. Here is how they compare.</p>
    <div class="tbl"><table>
      <thead><tr><th></th><th class="us">DropWave Hub</th><th>USB cable</th><th>WhatsApp to yourself</th><th>Google Drive / email</th></tr></thead>
      <tbody>
        <tr><td>Needs internet</td><td class="y">No</td><td class="y">No</td><td class="n">Yes</td><td class="n">Yes</td></tr>
        <tr><td>Full quality photos and videos</td><td class="y">Yes</td><td class="y">Yes</td><td class="m">Only as a document</td><td class="y">Yes</td></tr>
        <tr><td>File size limit</td><td class="y">None</td><td class="y">None</td><td class="m">Yes</td><td class="m">Email: small files only</td></tr>
        <tr><td>Needs a cable</td><td class="y">No</td><td class="n">Yes</td><td class="y">No</td><td class="y">No</td></tr>
        <tr><td>Pause and go on later</td><td class="y">Yes</td><td class="n">No</td><td class="n">No</td><td class="m">Sometimes</td></tr>
        <tr><td>Files leave your home</td><td class="y">Never</td><td class="y">Never</td><td class="n">Yes</td><td class="n">Yes</td></tr>
      </tbody>
    </table></div>
  </section>

  <section>
    <h2>Made for big files</h2>
    <div class="cards">
      <div class="card"><div class="ic">⏸️</div><h3>Pause and resume</h3><p>Stop a big video from the phone or the PC and go on from the same place. A dropped Wi-Fi picks up where it stopped.</p></div>
      <div class="card"><div class="ic">✅</div><h3>Checked at the end</h3><p>Every file is checked with SHA-256, so what arrives is exactly what was sent.</p></div>
      <div class="card"><div class="ic">📂</div><h3>Easy to find</h3><p>Received files have their own list on the PC and the phone. Open them, or open the folder they are in.</p></div>
      <div class="card"><div class="ic">🖼️</div><h3>Photos without picking</h3><p>Browse the phone's camera roll on the PC and copy what you need, or turn on photo backup.</p></div>
    </div>
    <figure class="shot"><img src="../img/f-files.webp" alt="Phone photos and files on the PC in DropWave Hub" width="540" height="370" loading="lazy"><figcaption>The phone's photos and files on the PC.</figcaption></figure>
  </section>`,
  faq: [
    ['Do I need internet to send files from my phone to my PC?', 'No. The phone and PC only need the same Wi-Fi, with or without internet on it. With no router at all, the PC can make its own Wi-Fi.'],
    ['Is there a file size limit?', 'No. Files go straight to the PC\'s disk, so a 20 GB video works like a small photo. Big files can be paused and resumed.'],
    ['Does it work with an iPhone?', 'An iPhone can send and receive files through its browser with no app: on the PC click <i>Phone or TV</i> and scan the code. The DropWave Hub app itself is for Android.'],
    ['Where do the files go on the PC?', 'Into <code>Downloads\\DropWave Hub</code>. You can change the folder in Settings.'],
    ['Is it really free?', 'Yes. It is open source (MIT), with no ads, no account and no paid version.'],
  ],
  related: ['phone-link-alternative', 'shareit-alternative', 'bina-internet-file-bheje'],
});

pages.push({
  slug: 'phone-link-alternative', lang: 'en',
  title: 'Free Phone Link alternative for any Android phone | DropWave Hub',
  desc: 'DropWave Hub puts your Android phone on your Windows PC: notifications with reply, one-click OTP copy, calls, photos and fast file transfer. Any brand, no Microsoft account, open source.',
  crumb: 'Phone Link alternative',
  h1: 'A free <em>Phone Link alternative</em> for any Android phone',
  lede: 'See your phone\'s notifications, OTPs and calls on your Windows PC, and move files both ways at full speed. It works with any Android brand and needs no Microsoft account.',
  answer: 'DropWave Hub does what most people use Phone Link for: notifications with reply, calls, photos and files on the PC. It also copies OTPs in one click, sends files without internet, works as a TV remote, and keeps everything on your own Wi-Fi.',
  body: `
  <figure class="shot"><img src="../img/f-messages.webp" alt="Phone notifications with reply on the PC in DropWave Hub" width="540" height="370" loading="lazy"><figcaption>Reply to WhatsApp and other notifications from the PC keyboard.</figcaption></figure>

  <section>
    <h2>Everything your phone does, on your PC</h2>
    <div class="cards">
      <div class="card"><div class="ic">💬</div><h3>Notifications with reply</h3><p>WhatsApp, Telegram, Gmail and every other app. Answer from the keyboard.</p></div>
      <div class="card"><div class="ic">🔢</div><h3>OTP in one click</h3><p>A bank code arrives and you press <b>Copy code</b>. The phone stays in your pocket.</p></div>
      <div class="card"><div class="ic">📞</div><h3>Calls</h3><p>A popup over every window: answer, decline, silence, mute and speaker, for SIM and WhatsApp calls.</p></div>
      <div class="card"><div class="ic">📁</div><h3>Files both ways</h3><p>Full quality, no size limit, and it works with no internet or router.</p></div>
      <div class="card"><div class="ic">📷</div><h3>Phone as webcam</h3><p>Use the phone's camera in Zoom, Meet or Teams on Windows 11.</p></div>
      <div class="card"><div class="ic">📺</div><h3>TV remote</h3><p>Your phone and PC become the remote for Android TV and Google TV.</p></div>
    </div>
  </section>

  <section>
    <h2>DropWave Hub and Phone Link</h2>
    <p>Phone Link comes with Windows and works well for many people. Here is where the two differ, honestly.</p>
    <div class="tbl"><table>
      <thead><tr><th></th><th class="us">DropWave Hub</th><th>Phone Link</th></tr></thead>
      <tbody>
        <tr><td>Microsoft account</td><td class="y">Not needed</td><td>Needed</td></tr>
        <tr><td>Phone brands</td><td class="y">Any Android 10+</td><td>Android and iPhone; some features only on certain brands</td></tr>
        <tr><td>Send files with no internet or router</td><td class="y">Yes, the PC makes its own Wi-Fi</td><td>Needs the same network</td></tr>
        <tr><td>Phone to phone, TV remote, print and scan</td><td class="y">Built in</td><td>No</td></tr>
        <tr><td>Talk on a call through the PC</td><td class="n">No, voice stays on the phone</td><td class="y">Yes, over Bluetooth</td></tr>
        <tr><td>Already on your PC</td><td>Needs a 2-minute install</td><td class="y">Comes with Windows</td></tr>
        <tr><td>Open source</td><td class="y">Yes (MIT)</td><td>No</td></tr>
      </tbody>
    </table></div>
    <p class="note">Phone Link details can change with Windows updates; check Microsoft's own pages for the latest.</p>
  </section>

  <section>
    <h2>Safe by default</h2>
    <p>Devices pair with a PIN and talk only to each other on your network, encrypted (TLS 1.3 with pinned certificates). There is no server and no tracking. When a bank or UPI app opens on the phone, control from the PC switches itself off.</p>
    <figure class="shot"><img src="../img/f-otp.webp" alt="Copy an OTP from the phone on the PC in one click" width="540" height="370" loading="lazy"><figcaption>One-click OTP copy on the PC.</figcaption></figure>
  </section>`,
  faq: [
    ['Is DropWave Hub better than Phone Link?', 'It depends on what you need. DropWave Hub needs no Microsoft account, works with any Android brand, sends files without internet and adds tools like a TV remote. Phone Link comes with Windows and can carry call audio over Bluetooth, which DropWave Hub can\'t.'],
    ['Does it work on Windows 10?', 'Yes, Windows 10 and 11. The phone as a webcam needs Windows 11.'],
    ['Do I need a Microsoft or Google account?', 'No. Scan a QR code once and enter the PIN. There is no account of any kind.'],
    ['Can it read my SMS?', 'The GitHub version can show and send SMS on the PC if you turn it on. The Google Play version leaves SMS out because of Play\'s rules. Every feature has its own switch on the phone.'],
    ['Is it free?', 'Yes, free and open source (MIT), with no ads.'],
  ],
  related: ['phone-to-pc-file-transfer', 'shareit-alternative', 'bina-internet-file-bheje'],
});

pages.push({
  slug: 'shareit-alternative', lang: 'en',
  title: 'ShareIt and Xender alternative without ads: send files phone to phone offline | DropWave Hub',
  desc: 'Send photos, videos, apps and contacts from phone to phone without internet and without ads. The other phone needs no app, iPhones too. Free and open source.',
  crumb: 'ShareIt and Xender alternative',
  h1: 'Send files phone to phone <em>without internet or ads</em>',
  lede: 'A free alternative to ShareIt and Xender. Send photos, videos, apps and contacts to any phone nearby. The other phone doesn\'t even need the app.',
  answer: 'Open DropWave Hub, tap <b>Phone to phone</b>, pick what to send and tap <b>Share</b>. The other phone scans two codes with its camera: one joins the Wi-Fi DropWave Hub makes, one opens the download page. No app, no internet and no mobile data on either phone.',
  howto: {
    name: 'How to send files from one phone to another without internet',
    steps: [
      ['Open Phone to phone', 'In DropWave Hub on your phone, open <b>Phone to phone</b>.'],
      ['Pick what to send', 'Photos, videos, installed apps, contacts or any file. Then tap <b>Share</b>.'],
      ['The other phone scans', 'Code 1 joins DropWave Hub\'s own Wi-Fi, code 2 opens the page. It works in any phone\'s camera or browser, iPhones included.'],
      ['Done', 'Files download at Wi-Fi speed, in full quality. With DropWave Hub on both phones, they find each other on the same Wi-Fi without any code.'],
    ],
  },
  body: `
  <section>
    <h2>Why people switch</h2>
    <div class="cards">
      <div class="card"><div class="ic">🚫</div><h3>No ads</h3><p>No ads, no pop-ups, no "boost" buttons. Just the files.</p></div>
      <div class="card"><div class="ic">📱</div><h3>The other phone needs nothing</h3><p>It downloads in its browser. iPhones and old phones too.</p></div>
      <div class="card"><div class="ic">🛡️</div><h3>Asks first</h3><p>Nobody can send you files until you tap <b>Accept</b>. Trusted phones can skip the question.</p></div>
      <div class="card"><div class="ic">📦</div><h3>Moving to a new phone</h3><p>All photos, videos and contacts in one go, or only the contacts you pick.</p></div>
    </div>
  </section>

  <section>
    <h2>DropWave Hub, ShareIt and Xender</h2>
    <div class="tbl"><table>
      <thead><tr><th></th><th class="us">DropWave Hub</th><th>ShareIt / Xender</th></tr></thead>
      <tbody>
        <tr><td>Ads</td><td class="y">None</td><td class="n">Yes</td></tr>
        <tr><td>Works without internet</td><td class="y">Yes</td><td class="y">Yes</td></tr>
        <tr><td>Other phone needs the app</td><td class="y">No, a browser is enough</td><td>Usually yes</td></tr>
        <tr><td>Phone to PC and TV too</td><td class="y">Yes, plus notifications and calls on the PC</td><td>Partly</td></tr>
        <tr><td>Open source</td><td class="y">Yes (MIT)</td><td>No</td></tr>
      </tbody>
    </table></div>
  </section>

  <section>
    <h2>Also for your PC and TV</h2>
    <p>The same app sends files to a Windows PC at full speed, shows the phone's notifications and calls on the PC, and turns the phone into a remote for Android TV and Google TV.</p>
    <figure class="shot"><img src="../img/p-pcpc.webp" alt="Drag and drop files between devices in DropWave Hub" width="1080" height="740" loading="lazy"><figcaption>Drop files on any phone, PC or TV in the house.</figcaption></figure>
  </section>`,
  faq: [
    ['Can I send files to an iPhone without internet?', 'Yes. The iPhone scans the two codes with its camera, joins DropWave Hub\'s Wi-Fi and downloads the files in Safari. It needs no app.'],
    ['Does it use mobile data?', 'No. Phones talk directly over Wi-Fi that DropWave Hub makes, so no data is used.'],
    ['Can I send apps and contacts?', 'Yes. Pick installed apps (sent as APK files) and all or some contacts. Contacts import in one tap on the other phone.'],
    ['Is it safe?', 'Nothing arrives until you accept it, and files go only between the two phones. There is no server and no tracking.'],
    ['Is it free?', 'Yes, free and open source, with no ads and no paid version.'],
  ],
  related: ['phone-to-pc-file-transfer', 'phone-link-alternative', 'bina-internet-file-bheje'],
});

pages.push({
  slug: 'bina-internet-file-bheje', lang: 'hi',
  title: 'बिना इंटरनेट फ़ोन से लैपटॉप या PC में फ़ाइल कैसे भेजें | DropWave Hub',
  desc: 'बिना USB केबल, बिना इंटरनेट और बिना राउटर, Android फ़ोन से लैपटॉप या PC में फ़ोटो, वीडियो और फ़ाइलें पूरी क्वालिटी में भेजें. फ़ोन से फ़ोन भी. मुफ़्त, बिना विज्ञापन.',
  crumb: 'बिना इंटरनेट फ़ाइल भेजें',
  h1: 'बिना इंटरनेट फ़ोन से लैपटॉप में <em>फ़ाइल कैसे भेजें</em>',
  lede: 'Android फ़ोन से Windows लैपटॉप या PC में फ़ोटो, वीडियो, PDF, कुछ भी, पूरी क्वालिटी में. न USB केबल, न WhatsApp, न इंटरनेट. राउटर न हो तब भी.',
  answer: 'लैपटॉप और फ़ोन दोनों पर DropWave Hub इंस्टॉल करें, लैपटॉप पर दिखा QR कोड फ़ोन से एक बार स्कैन करें, फिर फ़ोन पर फ़ाइलें चुनें और लैपटॉप चुनें. दोनों बस एक ही Wi-Fi पर हों, उस पर इंटरनेट हो या न हो. Wi-Fi ही नहीं है? लैपटॉप अपना Wi-Fi बना लेता है.',
  howto: {
    name: 'बिना इंटरनेट फ़ोन से लैपटॉप में फ़ाइल कैसे भेजें',
    steps: [
      ['लैपटॉप पर DropWave Hub इंस्टॉल करें', 'Microsoft Store से लें, या Terminal में <code>winget install dropwave</code> चलाएँ. खुलते ही यह एक QR कोड दिखाता है.'],
      ['फ़ोन पर इंस्टॉल करें', 'Android ऐप डाउनलोड करें (Android 10 या नया) और खोलें.'],
      ['QR कोड एक बार स्कैन करें', 'फ़ोन लैपटॉप से जुड़ जाता है और लैपटॉप पर दिखा PIN माँगता है. इसके बाद दोनों एक-दूसरे को ख़ुद ढूँढ लेते हैं.'],
      ['फ़ाइलें चुनें और भेजें', 'फ़ोन पर <b>Send files</b> दबाएँ, फ़ोटो, वीडियो या डॉक्यूमेंट चुनें और लैपटॉप चुनें. लैपटॉप से फ़ोन पर फ़ाइल खींचकर भी डाल सकते हैं.'],
    ],
  },
  body: `
  <div class="tip"><b>राउटर नहीं है?</b> लैपटॉप पर <i>Connect a phone</i> खोलें और <b>No Wi-Fi here</b> चुनें. लैपटॉप अपना Wi-Fi बना लेता है और दो कोड दिखाता है: पहला Wi-Fi से जोड़ता है, दूसरा DropWave Hub खोलता है. हमारे टेस्ट में फ़ोन से लैपटॉप लगभग 25 MB/s और लैपटॉप से फ़ोन 55 MB/s.</div>

  <figure class="shot"><img src="../img/p-qr.webp" alt="Windows PC पर DropWave Hub, फ़ोन जोड़ने के लिए QR कोड" width="1080" height="740" loading="lazy"><figcaption>PC पर QR कोड दिखता है. फ़ोन से एक बार स्कैन करें.</figcaption></figure>

  <section>
    <h2>कौन-सा तरीक़ा सबसे अच्छा?</h2>
    <div class="tbl"><table>
      <thead><tr><th></th><th class="us">DropWave Hub</th><th>USB केबल</th><th>WhatsApp</th><th>Google Drive / ईमेल</th></tr></thead>
      <tbody>
        <tr><td>इंटरनेट चाहिए</td><td class="y">नहीं</td><td class="y">नहीं</td><td class="n">हाँ</td><td class="n">हाँ</td></tr>
        <tr><td>पूरी क्वालिटी</td><td class="y">हाँ</td><td class="y">हाँ</td><td class="m">सिर्फ़ डॉक्यूमेंट बनाकर</td><td class="y">हाँ</td></tr>
        <tr><td>साइज़ की सीमा</td><td class="y">कोई नहीं</td><td class="y">कोई नहीं</td><td class="m">है</td><td class="m">ईमेल में छोटी फ़ाइलें ही</td></tr>
        <tr><td>केबल चाहिए</td><td class="y">नहीं</td><td class="n">हाँ</td><td class="y">नहीं</td><td class="y">नहीं</td></tr>
        <tr><td>बीच में रोककर फिर आगे</td><td class="y">हाँ</td><td class="n">नहीं</td><td class="n">नहीं</td><td class="m">कभी-कभी</td></tr>
      </tbody>
    </table></div>
  </section>

  <section>
    <h2>फ़ोन से फ़ोन भी, बिना इंटरनेट</h2>
    <p>ShareIt और Xender जैसा, लेकिन बिना विज्ञापन. <b>Phone to phone</b> खोलें, फ़ोटो, वीडियो, ऐप या कॉन्टैक्ट चुनें और <b>Share</b> दबाएँ. दूसरा फ़ोन कैमरे से दो कोड स्कैन करता है और ब्राउज़र में डाउनलोड करता है. उसमें ऐप की ज़रूरत नहीं, iPhone में भी नहीं.</p>
  </section>

  <section>
    <h2>और क्या-क्या करता है</h2>
    <div class="cards">
      <div class="card"><div class="ic">🔢</div><h3>OTP एक क्लिक में</h3><p>फ़ोन पर आया OTP लैपटॉप पर <b>Copy code</b> से कॉपी करें.</p></div>
      <div class="card"><div class="ic">💬</div><h3>नोटिफ़िकेशन और कॉल</h3><p>WhatsApp का जवाब कीबोर्ड से, कॉल उठाएँ या काटें.</p></div>
      <div class="card"><div class="ic">📺</div><h3>TV का रिमोट</h3><p>Android TV और Google TV के लिए फ़ोन बने रिमोट.</p></div>
      <div class="card"><div class="ic">📝</div><h3>फ़ॉर्म की फ़ोटो</h3><p>परीक्षा फ़ॉर्म के लिए फ़ोटो और सिग्नेचर सही साइज़ और KB में.</p></div>
    </div>
  </section>`,
  faq: [
    ['क्या फ़ोन से लैपटॉप में फ़ाइल भेजने के लिए इंटरनेट चाहिए?', 'नहीं. फ़ोन और लैपटॉप बस एक ही Wi-Fi पर हों, उस पर इंटरनेट हो या न हो. राउटर न हो तो लैपटॉप अपना Wi-Fi बना लेता है.'],
    ['क्या बड़ी फ़ाइल भेज सकते हैं?', 'हाँ, कोई सीमा नहीं. 20 GB का वीडियो भी जाता है, और बीच में रोककर वहीं से आगे बढ़ा सकते हैं.'],
    ['फ़ाइलें लैपटॉप में कहाँ जाती हैं?', '<code>Downloads\\DropWave Hub</code> में. Settings में फ़ोल्डर बदल सकते हैं.'],
    ['क्या यह मुफ़्त है?', 'हाँ, पूरी तरह मुफ़्त और ओपन-सोर्स. न विज्ञापन, न अकाउंट, न कोई पेड वर्ज़न.'],
    ['क्या यह हिन्दी में है?', 'हाँ, पूरी ऐप हिन्दी और अंग्रेज़ी दोनों में है.'],
  ],
  related: ['phone-to-pc-file-transfer', 'shareit-alternative', 'phone-link-alternative'],
});

// ---------------------------------------------------------------- template
const bySlug = Object.fromEntries(pages.map((p) => [p.slug, p]));

function render(p) {
  const t = T[p.lang];
  const url = `${SITE}/${p.slug}/`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'DropWave Hub', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: p.crumb, item: url } ] },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: strip(q), acceptedAnswer: { '@type': 'Answer', text: strip(a) } })) },
    { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'DropWave Hub', applicationCategory: 'UtilitiesApplication', operatingSystem: 'Windows 10, Windows 11, Android 10+', offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' }, url: `${SITE}/`, installUrl: STORE, author: { '@type': 'Person', name: 'Lalit Aryan', url: 'https://lalitaryan.com' } },
  ];
  if (p.howto) ld.push({ '@context': 'https://schema.org', '@type': 'HowTo', name: p.howto.name, inLanguage: p.lang, step: p.howto.steps.map(([n, x], i) => ({ '@type': 'HowToStep', position: i + 1, name: strip(n), text: strip(x) })) });

  const steps = p.howto ? `
  <section>
    <h2>${p.lang === 'hi' ? '4 आसान स्टेप' : 'How to do it, step by step'}</h2>
    <ol class="steps">${p.howto.steps.map(([n, x]) => `
      <li><h3>${n}</h3><p>${x}</p></li>`).join('')}
    </ol>
  </section>` : '';

  const faq = p.faq.map(([q, a]) => `
      <details><summary>${q}</summary><p>${a}</p></details>`).join('');
  const more = p.related.map((s) => `
      <a href="../${s}/" hreflang="${bySlug[s].lang}">${bySlug[s].crumb}<span>${strip(bySlug[s].lede).slice(0, 90).replace(/\s\S*$/, '')}…</span></a>`).join('');

  return `<!doctype html>
<html lang="${p.lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.desc)}" />
<link rel="canonical" href="${url}" />
<meta name="theme-color" content="#07080f" />
<link rel="icon" href="../favicon.png" type="image/png" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="DropWave Hub" />
<meta property="og:title" content="${esc(strip(p.h1))}" />
<meta property="og:description" content="${esc(p.desc)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${SITE}/img/og.png" />
${p.lang === 'hi' ? '<meta property="og:locale" content="hi_IN" />\n' : ''}<meta name="twitter:card" content="summary_large_image" />
${ld.map((x) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`).join('\n')}
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Plus+Jakarta+Sans:wght@400;500;700&family=Mukta:wght@400;600;800&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="../guides.css" />
</head>
<body>
<header class="bar">
  <div class="wrap">
    <a class="logo" href="../${p.lang === 'hi' ? 'hi/' : ''}"><img src="../img/icon-192.png" alt="" width="30" height="30">DropWave Hub</a>
    <nav aria-label="Site">
      <a href="../${p.lang === 'hi' ? 'hi/' : ''}#features">${t.features}</a>
      <a href="../${p.lang === 'hi' ? 'hi/' : ''}#install">${t.install}</a>
      <a href="${GH}">GitHub</a>
    </nav>
    <a class="get" href="../${p.lang === 'hi' ? 'hi/' : ''}#install">${t.get}</a>
  </div>
</header>

<main class="wrap">
  <p class="crumbs"><a href="../${p.lang === 'hi' ? 'hi/' : ''}">DropWave Hub</a> › ${p.crumb}</p>
  <h1>${p.h1}</h1>
  <p class="lede">${p.lede}</p>
  <div class="answer"><b>${p.lang === 'hi' ? 'छोटा जवाब' : 'Short answer'}</b><p>${p.answer}</p></div>
  ${cta(t)}
${steps}
${p.body}

  <section>
    <h2>${t.faq}</h2>
    <div class="faq">${faq}
    </div>
  </section>

  <section>
    <h2>${t.more}</h2>
    <div class="more">${more}
    </div>
  </section>

  <div class="end">
    <h2>${t.endH}</h2>
    <p>${t.endP}</p>
    ${cta(t)}
  </div>
</main>

<footer>
  <div class="wrap">
    <span>${t.made}</span>
    <a href="${GH}">${t.source}</a>
    <a href="${GH}/blob/main/PRIVACY.md">${t.privacy}</a>
    <a href="${GH}/issues">${t.help}</a>
  </div>
</footer>
</body>
</html>
`;
}

for (const p of pages) {
  const dir = path.join(site, p.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), render(p));
  console.log(`site/${p.slug}/index.html`);
}
module.exports = { pages };
