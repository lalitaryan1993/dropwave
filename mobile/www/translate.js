// DropWave in Hindi (and later other languages): translates what's on screen, both in the PC app
// and on the phone page. Exact English strings and a few patterns are swapped for the chosen
// language as the page renders; anything without a translation stays in English.
//   window.DWTranslate.set('hi' | 'en')
(function () {
  const HI = {
    // ---- navigation & pages ----
    'Home': 'होम', 'Photos': 'फ़ोटो', 'Messages': 'मैसेज', 'Contacts': 'संपर्क', 'Apps': 'ऐप्स', 'Phone files': 'फ़ोन की फ़ाइलें',
    'Nearby': 'आस-पास', 'Chats': 'चैट', 'Activity': 'गतिविधि', 'Settings': 'सेटिंग्स', 'Nearby devices': 'आस-पास के डिवाइस',
    'Received files': 'आई हुई फ़ाइलें', 'Search commands…': 'कमांड खोजें…', 'Type a command or a device…': 'कमांड या डिवाइस लिखें…',
    'Your phone, right here on your PC': 'आपका फ़ोन, यहीं आपके PC पर', 'Bring your phone to your PC': 'अपना फ़ोन PC पर लाएँ',
    'Personalise how DropWave works on this computer': 'इस कंप्यूटर पर DropWave को अपने हिसाब से चलाएँ',
    // ---- home ----
    'Connected': 'जुड़ा है', 'Encrypted': 'एन्क्रिप्टेड', 'Screen': 'स्क्रीन', 'Send files': 'फ़ाइलें भेजें', 'Clipboard': 'क्लिपबोर्ड',
    'Find phone': 'फ़ोन ढूँढें', 'Call': 'कॉल', 'Stop': 'रोकें', 'Notifications': 'सूचनाएँ', 'Clear all': 'सब हटाएँ', 'Reply': 'जवाब दें',
    'Mark as read': 'पढ़ा हुआ करें', 'Dismiss': 'हटाएँ', 'Copy code': 'कोड कॉपी करें', 'Nothing playing': 'कुछ नहीं चल रहा',
    'Music and videos on the phone show up here': 'फ़ोन के गाने और वीडियो यहाँ दिखते हैं', 'Phone volume': 'फ़ोन की आवाज़', 'Now playing': 'अभी चल रहा', 'Paused': 'रुका हुआ', 'Music': 'संगीत',
    'Recent calls': 'हाल की कॉल', 'Dial': 'डायल', 'Missed': 'मिस्ड', 'Incoming': 'आने वाली', 'Outgoing': 'जाने वाली', 'No recent calls.': 'हाल में कोई कॉल नहीं।',
    'Phone controls': 'फ़ोन कंट्रोल', 'Torch': 'टॉर्च', 'DND': 'DND', 'Ring': 'रिंग', 'Vibrate': 'वाइब्रेट', 'Silent': 'साइलेंट', 'Lock': 'लॉक',
    'Ringtone': 'रिंगटोन', 'Alarms': 'अलार्म', 'Brightness': 'ब्राइटनेस', 'Auto': 'ऑटो', 'Asking the phone…': 'फ़ोन से पूछ रहे हैं…',
    'Camera': 'कैमरा', 'Take photo': 'फ़ोटो लें', 'Video': 'वीडियो', 'Webcam': 'वेबकैम', 'photo, video or live webcam': 'फ़ोटो, वीडियो या लाइव वेबकैम',
    'Timeline': 'टाइमलाइन', 'View all': 'सब देखें', 'See all': 'सब देखें', 'Connect phone': 'फ़ोन जोड़ें', 'Get the Android app': 'Android ऐप लें',
    'Connect the DropWave Android app': 'DropWave Android ऐप जोड़ें', 'Find my phone': 'फ़ोन ढूँढें', 'Touchpad & Deck': 'टचपैड और डेक',
    'Ring it, even on silent': 'साइलेंट पर भी बजाएँ', 'Copy on one, paste on the other': 'एक पर कॉपी, दूसरे पर पेस्ट',
    'May sleep when locked': 'लॉक होने पर सो सकता है', 'No notifications. You’re all caught up.': 'कोई सूचना नहीं। सब देख लिया।',
    // ---- common buttons ----
    'Open': 'खोलें', 'Close': 'बंद करें', 'Cancel': 'रद्द करें', 'Accept': 'स्वीकार करें', 'Decline': 'मना करें', 'Allow': 'अनुमति दें',
    'Allow once': 'एक बार अनुमति दें', 'Always allow': 'हमेशा अनुमति दें', 'Deny': 'मना करें', 'Copy': 'कॉपी', 'Delete': 'मिटाएँ', 'Remove': 'हटाएँ',
    'Rename': 'नाम बदलें', 'Refresh': 'रीफ़्रेश', 'Search': 'खोजें', 'Share': 'शेयर', 'Send': 'भेजें', 'Done': 'हो गया', 'Next': 'अगला',
    'Previous': 'पिछला', 'Play': 'चलाएँ', 'Change': 'बदलें', 'Clear': 'साफ़ करें', 'Try again': 'फिर कोशिश करें', 'Start again': 'फिर शुरू करें',
    'Show in folder': 'फ़ोल्डर में दिखाएँ', 'Open settings': 'सेटिंग्स खोलें', 'Open on the phone': 'फ़ोन पर खोलें', 'New': 'नया', 'Message': 'मैसेज',
    'Download to PC': 'PC पर डाउनलोड करें', 'Check now': 'अभी जाँचें', 'Up': 'ऊपर', 'View': 'देखें', 'Forget': 'भूल जाएँ', 'Answer on the phone': 'फ़ोन पर उठाएँ',
    'Hang up': 'कॉल काटें', 'Copy again': 'फिर कॉपी करें', 'Play it': 'चलाएँ', 'Open link': 'लिंक खोलें', 'Copy address': 'पता कॉपी करें',
    // ---- photos, messages, files, contacts, apps ----
    'All': 'सब', 'Screenshots': 'स्क्रीनशॉट', 'Videos': 'वीडियो', 'Today': 'आज', 'Yesterday': 'कल', 'Auto-backup': 'ऑटो-बैकअप',
    'Auto-backup new photos to this PC': 'नई फ़ोटो अपने आप इस PC पर', 'Open the backup folder': 'बैकअप फ़ोल्डर खोलें',
    'No photos or videos in this view.': 'यहाँ कोई फ़ोटो या वीडियो नहीं।', 'Pick a conversation': 'कोई बातचीत चुनें', 'Text message': 'मैसेज',
    'This folder is empty.': 'यह फ़ोल्डर खाली है।', 'Internal storage': 'फ़ोन स्टोरेज', 'Pick a contact': 'कोई संपर्क चुनें', 'Favourites': 'पसंदीदा',
    'Call from the phone, send an SMS, or copy a number.': 'फ़ोन से कॉल करें, SMS भेजें या नंबर कॉपी करें।',
    'Recent': 'हाल के', 'All apps': 'सभी ऐप्स', 'Search apps': 'ऐप खोजें', 'Name': 'नाम', 'Most used (7 days)': 'सबसे ज़्यादा इस्तेमाल (7 दिन)',
    'Recently updated': 'हाल में अपडेट', 'Recently installed': 'हाल में इंस्टॉल', 'Size': 'साइज़', 'Usage access': 'Usage access',
    'Couldn’t list the apps': 'ऐप्स की लिस्ट नहीं मिली', 'No phone connected': 'कोई फ़ोन नहीं जुड़ा', 'Switched off on the phone': 'फ़ोन पर बंद है',
    'Allow photos on the phone': 'फ़ोन पर फ़ोटो की अनुमति दें', 'Allow messages on the phone': 'फ़ोन पर मैसेज की अनुमति दें',
    'Allow file access on the phone': 'फ़ोन पर फ़ाइलों की अनुमति दें', 'Allow contacts on the phone': 'फ़ोन पर संपर्कों की अनुमति दें',
    // ---- nearby, chats, activity ----
    'Looking for nearby devices…': 'आस-पास के डिवाइस ढूँढ रहे हैं…', 'Connect phone or TV': 'फ़ोन या TV जोड़ें', 'Add by IP': 'IP से जोड़ें',
    'Drop to send': 'भेजने के लिए छोड़ें', 'Transfers': 'ट्रांसफ़र', 'Sent': 'भेजा', 'Received': 'मिला', 'Completed': 'पूरा', 'Failed': 'नहीं हुआ',
    'Cancelled': 'रद्द', 'Declined': 'मना किया', 'Sending…': 'भेज रहे हैं…', 'Waiting for approval': 'मंज़ूरी का इंतज़ार', 'No transfers yet': 'अभी कोई ट्रांसफ़र नहीं',
    'Clear history': 'इतिहास साफ़ करें', 'Start a conversation': 'बातचीत शुरू करें', 'Pick a device to chat with': 'चैट के लिए डिवाइस चुनें',
    // ---- settings ----
    'This device': 'यह डिवाइस', 'Phones & TVs': 'फ़ोन और TV', 'Phone (Android app)': 'फ़ोन (Android ऐप)', 'Appearance': 'दिखावट',
    'Behaviour': 'व्यवहार', 'Trusted devices': 'भरोसेमंद डिवाइस', 'Updates': 'अपडेट', 'Style': 'स्टाइल', 'Accent colour': 'मुख्य रंग',
    'Light': 'लाइट', 'Dark': 'डार्क', 'System': 'सिस्टम', 'Language': 'भाषा', 'Save to': 'यहाँ सेव करें', 'Check for updates': 'अपडेट जाँचें',
    'Restart to update': 'अपडेट के लिए रीस्टार्ट करें', 'Start with Windows': 'Windows के साथ शुरू करें', 'Keep running when closed': 'बंद करने पर भी चलता रहे',
    'Closing the window hides DropWave to the system tray': 'विंडो बंद करने पर DropWave ट्रे में छिप जाता है',
    'Run quietly in the tray so others can always send to you': 'ट्रे में चुपचाप चलता रहे ताकि कोई भी आपको भेज सके',
    'Show a Windows notification for incoming files': 'आने वाली फ़ाइलों पर Windows सूचना दिखाएँ', 'Clipboard sync': 'क्लिपबोर्ड सिंक',
    'Phone notifications on this PC': 'फ़ोन की सूचनाएँ इस PC पर',
    'Connect over a USB cable too': 'USB केबल से भी जोड़ें',
    'Connect over USB or Wireless debugging': 'USB या Wireless debugging से जोड़ें',
    'Also works when the Wi-Fi link is slow, and lets phone apps open in their own windows here. Uses Android’s developer options.': 'Wi-Fi धीमा हो तब भी चलता है, और फ़ोन के ऐप्स यहाँ अलग विंडो में खुलते हैं। Android के developer options इस्तेमाल होते हैं।',
    'Pairing code': 'पेयरिंग कोड', 'Pair': 'पेयर करें', 'Type the address': 'पता लिखें',
    'Apps in PC windows': 'PC की विंडो में ऐप्स', 'Open Wireless debugging': 'Wireless debugging खोलें',
    'Stay safe from scams': 'धोखाधड़ी से बचें',
    'One mouse, two PCs': 'एक माउस, दो PC', 'Use this mouse and keyboard on another PC': 'यही माउस और कीबोर्ड दूसरे PC पर चलाएँ',
    'Push the pointer off the edge of this screen and it carries on on the other PC; the keyboard follows, and what you copy comes along (text and pictures).': 'पॉइंटर को इस स्क्रीन के किनारे से आगे ले जाएँ, वह दूसरे PC पर पहुँच जाएगा; कीबोर्ड भी साथ जाएगा और कॉपी किया हुआ (टेक्स्ट और फ़ोटो) भी।',
    'The other PC': 'दूसरा PC', 'is on the': 'है इस स्क्रीन के', 'of this screen': 'तरफ़', 'left': 'बाएँ', 'right': 'दाएँ',
    'The other PC asks once before it lets this mouse in. Ctrl+Alt+Home always brings the mouse back here.': 'दूसरा PC पहली बार इजाज़त माँगेगा। Ctrl+Alt+Home दबाने से माउस हमेशा वापस यहाँ आ जाता है।',
    'PCs that may use this screen': 'जो PC इस स्क्रीन को चला सकते हैं',
    'DropWave works only with your own PC, on your Wi-Fi or a USB cable. Banks, police and customer care never ask you to install it or to share your screen. If a caller asks, hang up. Banking and UPI apps are never shown on the PC.': 'DropWave सिर्फ़ आपके अपने PC के साथ, आपके Wi-Fi या USB केबल पर चलता है। बैंक, पुलिस या कस्टमर केयर कभी इसे इंस्टॉल करने या स्क्रीन शेयर करने को नहीं कहते। कोई कॉल पर ऐसा कहे तो फ़ोन काट दें। बैंक और UPI ऐप PC पर कभी नहीं दिखते।',
    'Print &amp; scan': 'प्रिंट और स्कैन', 'Print & scan': 'प्रिंट और स्कैन', 'Print on PC': 'PC से प्रिंट करें', 'Scan to PC': 'PC पर स्कैन करें',
    'Scan document': 'डॉक्यूमेंट स्कैन करें', 'Save as PDF': 'PDF सेव करें', 'Print': 'प्रिंट', 'Printer': 'प्रिंटर', 'Copies': 'कॉपी', 'Paper': 'पेपर', 'Look': 'रूप',
    'Black & white (saves ink)': 'ब्लैक एंड व्हाइट (इंक बचाएँ)', 'Both sides (if the printer can)': 'दोनों तरफ़ (अगर प्रिंटर कर सके)', 'Crop': 'काटें', 'Rotate': 'घुमाएँ', 'Remove': 'हटाएँ', 'Find edges': 'किनारे ढूँढें', 'Whole photo': 'पूरी फ़ोटो', 'Done': 'हो गया',
    'Your PC is controlling this phone': 'आपका PC यह फ़ोन चला रहा है',
    'Microphone': 'माइक्रोफ़ोन', 'phone as PC mic': 'फ़ोन बने PC का माइक', 'Use as mic': 'माइक बनाएँ',
    'Microphone for the PC': 'PC के लिए माइक्रोफ़ोन',
    'Use this phone as the PC’s microphone in calls and recordings. A notification shows whenever it’s on.': 'कॉल और रिकॉर्डिंग में इस फ़ोन को PC का माइक्रोफ़ोन बनाएँ। चालू रहने पर नोटिफ़िकेशन दिखता है।',
    'For when the Wi-Fi is slow or not there. Needs USB debugging on the phone (Android developer options).': 'जब Wi-Fi धीमा हो या न हो। फ़ोन पर USB debugging चालू होनी चाहिए (Android developer options)।',
    'Copy one-time codes by themselves': 'OTP अपने आप कॉपी करें',
    'When an OTP arrives on the phone it’s copied here, ready for Ctrl+V, and cleared again after a minute': 'फ़ोन पर OTP आते ही यहाँ कॉपी हो जाता है, Ctrl+V के लिए तैयार, और एक मिनट बाद हट जाता है',
    'Install APK': 'APK इंस्टॉल करें', 'Download adb': 'adb डाउनलोड करें', 'Auto-accept from trusted devices': 'भरोसेमंद डिवाइस से अपने आप लें',
    'Network check': 'नेटवर्क जाँच', 'Connection PIN': 'कनेक्शन PIN', 'Security code': 'सुरक्षा कोड',
    'Aurora': 'ऑरोरा', 'Frost': 'फ़्रॉस्ट', 'Petal': 'पेटल', 'Ink': 'इंक', 'Dots': 'डॉट्स',
    // ---- longer lines ----
    'Your phone shows up here with its battery, notifications and music. Everything stays on your Wi-Fi, encrypted, with no account.': 'आपका फ़ोन यहाँ अपनी बैटरी, सूचनाओं और गानों के साथ दिखता है। सब कुछ आपके Wi-Fi पर, एन्क्रिप्टेड, बिना किसी अकाउंट के।',
    'See them here, reply, copy one-time codes': 'यहाँ देखें, जवाब दें, OTP कॉपी करें',
    'Use the phone as this PC’s mouse, keyboard and remote': 'फ़ोन को इस PC का माउस, कीबोर्ड और रिमोट बनाएँ',
    'see and control it': 'देखें और चलाएँ', 'or drop them here': 'या यहाँ छोड़ें', 'send what you copied': 'कॉपी किया हुआ भेजें',
    'even on silent': 'साइलेंट पर भी', 'voice over Wi-Fi': 'Wi-Fi पर आवाज़', 'ringing now…': 'बज रहा है…',
    'Open the DropWave app on your Android phone. Its photos and videos show up here.': 'अपने Android फ़ोन पर DropWave ऐप खोलें। उसकी फ़ोटो और वीडियो यहाँ दिखेंगे।',
    'Open the DropWave app on your Android phone. Its text messages show up here.': 'अपने Android फ़ोन पर DropWave ऐप खोलें। उसके मैसेज यहाँ दिखेंगे।',
    'Open the DropWave app on your Android phone. Its contacts show up here.': 'अपने Android फ़ोन पर DropWave ऐप खोलें। उसके संपर्क यहाँ दिखेंगे।',
    'Open the DropWave app on your Android phone. Its apps show up here.': 'अपने Android फ़ोन पर DropWave ऐप खोलें। उसके ऐप्स यहाँ दिखेंगे।',
    'Open the DropWave app on your Android phone to browse its files here.': 'फ़ोन की फ़ाइलें देखने के लिए Android फ़ोन पर DropWave ऐप खोलें।',
    'No devices nearby yet. Open DropWave on another PC or connect a phone.': 'अभी आस-पास कोई डिवाइस नहीं। दूसरे PC पर DropWave खोलें या फ़ोन जोड़ें।',
    'No devices nearby yet. Open DropWave on another PC, or connect a phone.': 'अभी आस-पास कोई डिवाइस नहीं। दूसरे PC पर DropWave खोलें या फ़ोन जोड़ें।',
    'Files you send and receive will show up here.': 'भेजी और आई फ़ाइलें यहाँ दिखेंगी।', 'Files, clipboard and more will show up here.': 'फ़ाइलें, क्लिपबोर्ड और बाकी सब यहाँ दिखेगा।',
    'Send links, notes or anything on your clipboard. It stays on your network.': 'लिंक, नोट या क्लिपबोर्ड की कोई भी चीज़ भेजें। सब आपके नेटवर्क पर ही रहता है।',
    'Can’t see your other devices? Run a network check': 'दूसरे डिवाइस नहीं दिख रहे? नेटवर्क जाँच चलाएँ',
    'Find and fix why a device can’t be seen': 'पता करें और ठीक करें कि डिवाइस क्यों नहीं दिख रहा', 'Checking network, firewall and ports…': 'नेटवर्क, फ़ायरवॉल और पोर्ट जाँच रहे हैं…',
    'Connect a phone or TV': 'फ़ोन या TV जोड़ें', 'Scan this code with the camera': 'इस कोड को कैमरे से स्कैन करें',
    'Or open the address below in its browser and enter the PIN': 'या नीचे का पता उसके ब्राउज़र में खोलें और PIN डालें',
    'Connect the phone or TV to the same Wi-Fi': 'फ़ोन या TV को उसी Wi-Fi से जोड़ें', 'Works in any browser — no app needed.': 'किसी भी ब्राउज़र में चलता है — ऐप की ज़रूरत नहीं।',
    'They connect from their web browser using a QR code or PIN': 'वे QR कोड या PIN से अपने ब्राउज़र से जुड़ते हैं', 'Allow phones, tablets and TVs': 'फ़ोन, टैबलेट और TV को अनुमति दें',
    'Files from these devices are saved without asking': 'इन डिवाइस की फ़ाइलें बिना पूछे सेव होती हैं',
    'Rings the phone, even on silent': 'फ़ोन बजाता है, साइलेंट पर भी', 'See and control the phone in a window': 'फ़ोन को एक विंडो में देखें और चलाएँ',
    'Notifications, battery and music': 'सूचनाएँ, बैटरी और गाने', 'What you copied on this PC': 'इस PC पर जो कॉपी किया',
    'Lands on this PC and in the clipboard': 'इस PC पर और क्लिपबोर्ड में आती है', 'Live camera in a window, front or back': 'विंडो में लाइव कैमरा, आगे या पीछे का',
    'Copy on the phone, paste on this PC, and the other way round': 'फ़ोन पर कॉपी, इस PC पर पेस्ट, और उल्टा भी',
    'New notifications from the phone pop up here while DropWave isn’t in front': 'DropWave सामने न हो तब भी फ़ोन की नई सूचनाएँ यहाँ आती हैं',
    'The phone dials with its SIM. Talk on the phone.': 'फ़ोन अपनी SIM से कॉल करता है। बात फ़ोन पर करें।',
    'Turn on notification access on the phone': 'फ़ोन पर notification access चालू करें',
    'Only allow your own phone. You can stop it any time from Home.': 'सिर्फ़ अपने फ़ोन को अनुमति दें। होम से कभी भी रोक सकते हैं।',
    'Take back your mouse and keyboard': 'अपना माउस और कीबोर्ड वापस लें',
    'Use this if a device shows a security warning because DropWave was reinstalled on it.': 'अगर DropWave दोबारा इंस्टॉल होने से कोई डिवाइस सुरक्षा चेतावनी दिखाए तो इसका इस्तेमाल करें।',
    'This is a small preview. Download it for the full quality original.': 'यह छोटा प्रीव्यू है। पूरी क्वालिटी के लिए डाउनलोड करें।',
    'Watch it now, while it copies': 'कॉपी होते-होते अभी देखें', 'Preview before accepting': 'लेने से पहले देखें', 'Always accept from this device': 'इस डिवाइस से हमेशा लें',
    'Keep working when the phone is locked': 'फ़ोन लॉक होने पर भी काम करता रहे',
    'Android pauses apps a few minutes after the screen goes off, so the PC stops reaching this phone. Tap Allow on Android’s question. On Realme / Oppo / Vivo / Xiaomi also set App info › Battery › “Allow background activity”.':
      'स्क्रीन बंद होने के कुछ मिनट बाद Android ऐप्स को रोक देता है, फिर PC इस फ़ोन तक नहीं पहुँच पाता। Android के सवाल पर Allow दबाएँ। Realme / Oppo / Vivo / Xiaomi पर App info › Battery › “Allow background activity” भी चालू करें।',
    'Brightness from the PC: allow “Modify system settings” on the phone': 'PC से ब्राइटनेस: फ़ोन पर “Modify system settings” की अनुमति दें',
    // ---- phone screen & webcam windows ----
    'Waiting for the phone…': 'फ़ोन का इंतज़ार…', 'Starting the camera…': 'कैमरा शुरू हो रहा है…', 'Camera stopped': 'कैमरा रुक गया',
    'Couldn’t start the camera': 'कैमरा शुरू नहीं हुआ', 'DropWave Camera on': 'DropWave Camera चालू', 'Stopped': 'रुक गया',
    // ---- phone page ----
    'Chat': 'चैट', 'Privacy': 'प्राइवेसी', 'Control PC': 'PC चलाएँ', 'Deck': 'डेक', 'Send clipboard': 'क्लिपबोर्ड भेजें', 'Lock PC': 'PC लॉक करें',
    'Sleep': 'स्लीप', 'Phone on PC': 'PC पर फ़ोन', 'Look': 'लुक', 'Touchpad': 'टचपैड', 'Left click': 'लेफ़्ट क्लिक', 'Right click': 'राइट क्लिक',
    'Reconnecting…': 'फिर जोड़ रहे हैं…', 'Local network': 'लोकल नेटवर्क', 'Pause sharing': 'शेयर करना रोकें', 'Share with PC': 'PC के साथ शेयर',
    'Notifications & music': 'सूचनाएँ और गाने', 'Photos & videos': 'फ़ोटो और वीडियो', 'Calls': 'कॉल', 'Messages (SMS)': 'मैसेज (SMS)',
    'Screen on PC': 'PC पर स्क्रीन', 'Phone controls from PC': 'PC से फ़ोन कंट्रोल', 'Camera for the PC': 'PC के लिए कैमरा', 'Recent apps': 'हाल के ऐप्स',
    'Work when locked': 'लॉक होने पर भी चले', 'Turn off': 'बंद करें', 'Turn on': 'चालू करें', 'Manage': 'मैनेज करें', 'On': 'चालू', 'Off': 'बंद', 'Partly': 'आंशिक',
    'Turn off now': 'अभी बंद करें', 'Open Android’s app settings': 'Android की ऐप सेटिंग्स खोलें', 'Allow calls': 'कॉल की अनुमति दें',
    'Allow messages': 'मैसेज की अनुमति दें', 'Allow photos': 'फ़ोटो की अनुमति दें', 'App battery settings': 'ऐप बैटरी सेटिंग्स',
    'Keep working when the phone is locked': 'फ़ोन लॉक होने पर भी काम करता रहे', 'Show phone notifications on PC': 'फ़ोन की सूचनाएँ PC पर दिखाएँ',
    'Show calls on PC': 'PC पर कॉल दिखाएँ', 'Show messages on PC': 'PC पर मैसेज दिखाएँ', 'Browse phone files from PC': 'PC से फ़ोन की फ़ाइलें देखें',
    // ---- Google Play version (what it leaves out) ----
    'Not in this version': 'इस वर्ज़न में नहीं', 'Google Play version': 'Google Play वर्ज़न',
    'Google Play lets only certain kinds of apps read SMS and the call log, open every file or control the phone through Accessibility. So this version leaves them out. Everything else works the same.': 'Google Play सिर्फ़ कुछ ख़ास तरह के ऐप्स को SMS और कॉल लॉग पढ़ने, हर फ़ाइल खोलने या Accessibility से फ़ोन चलाने देता है। इसलिए यह वर्ज़न इन्हें छोड़ देता है। बाक़ी सब वैसा ही चलता है।',
    'Reading and replying to SMS from the PC': 'PC से SMS पढ़ना और जवाब देना', 'Caller number and recent calls': 'कॉल करने वाले का नंबर और हाल की कॉल',
    'The PC still shows a ringing call and can answer or dial': 'PC पर बजती कॉल फिर भी दिखती है, और वहाँ से उठा या डायल कर सकते हैं',
    'Browsing all of this phone’s storage from the PC. Send files from Share or the Files tile instead.': 'PC से इस फ़ोन की पूरी स्टोरेज देखना। इसकी जगह Share या Files टाइल से फ़ाइलें भेजें।',
    'Taps and typing from the PC. The PC can still show this screen.': 'PC से टैप और टाइपिंग। PC पर यह स्क्रीन फिर भी दिख सकती है।',
    'Know when the phone rings, answer / decline / dial from the PC.': 'फ़ोन बजे तो पता चले, PC से उठाएँ / काटें / डायल करें।',
    'Know when the phone rings, answer, decline or dial from the PC. Android asks for Phone.': 'फ़ोन बजे तो पता चले, PC से उठाएँ, काटें या डायल करें। Android फ़ोन की अनुमति माँगता है।',
    'Not in the Google Play version': 'Google Play वर्ज़न में नहीं',
    'Control this phone from PC': 'PC से इस फ़ोन को चलाएँ', 'Share photos with PC': 'PC के साथ फ़ोटो शेयर करें', 'Control from PC': 'PC से कंट्रोल',
    'switched off on the phone': 'फ़ोन पर बंद', 'Mute': 'म्यूट', 'Unmute': 'अनम्यूट', 'Speaker': 'स्पीकर', 'Speaker off': 'स्पीकर बंद', 'Silence the ringtone': 'रिंगटोन बंद करें', 'Decline with a message': 'मैसेज भेजकर काटें', 'Incoming call': 'आने वाली कॉल', 'Decline': 'काटें',
    'Recent': 'हाल के', 'Usage access settings are open': 'Usage access सेटिंग खुल गई',
    'Android pauses apps a few minutes after the screen goes off, so the PC stops reaching this phone. Tap Allow on Android’s question.': 'स्क्रीन बंद होने के कुछ मिनट बाद Android ऐप्स को रोक देता है, फिर PC इस फ़ोन तक नहीं पहुँच पाता। Android के सवाल पर Allow दबाएँ।',
    'Open Xiaomi settings': 'Xiaomi सेटिंग्स खोलें', 'Open Realme settings': 'Realme सेटिंग्स खोलें', 'Open Oppo settings': 'Oppo सेटिंग्स खोलें', 'Open Vivo settings': 'Vivo सेटिंग्स खोलें',
    'Open OnePlus settings': 'OnePlus सेटिंग्स खोलें', 'Open Samsung settings': 'Samsung सेटिंग्स खोलें', 'Open Huawei settings': 'Huawei सेटिंग्स खोलें',
    'Drop to send to': 'भेजने के लिए छोड़ें', 'Turn on': 'चालू करें', 'In the DropWave app, tap': 'DropWave ऐप में दबाएँ', 'and allow DropWave.': 'और DropWave को अनुमति दें।',
    'Android asks once; you can turn it off there any time.': 'Android एक बार पूछता है; आप वहाँ कभी भी बंद कर सकते हैं।',
    // ---- tools home (PC) ----
    'Good morning': 'सुप्रभात', 'Good afternoon': 'नमस्ते', 'Good evening': 'शुभ संध्या', 'Search tools…': 'टूल खोजें…',
    'Nothing leaves your network': 'कुछ भी आपके नेटवर्क से बाहर नहीं जाता', 'No devices yet': 'अभी कोई डिवाइस नहीं',
    'My phone': 'मेरा फ़ोन', 'Phone screen': 'फ़ोन की स्क्रीन', 'See and control it': 'देखें और चलाएँ', 'Drop on any device': 'किसी भी डिवाइस पर छोड़ें',
    'Rings even on silent': 'साइलेंट पर भी बजता है', 'Stop ringing': 'बजना बंद करें', 'Connect': 'जोड़ें', 'A phone or a TV': 'फ़ोन या TV',
    // ---- wedding photos ----
    'Wedding photos': 'शादी की फ़ोटो', 'Start collecting': 'फ़ोटो लेना शुरू करें', 'Slideshow on TV': 'TV पर स्लाइडशो', 'Open folder': 'फ़ोल्डर खोलें',
    'Save everything': 'सब सेव करें', 'Poster & table card': 'पोस्टर और टेबल कार्ड', 'Guests scan to send': 'मेहमान स्कैन करके भेजें',
    'Big QR on screen': 'स्क्रीन पर बड़ा QR', 'Pause': 'रोकें', 'Venue Wi-Fi': 'वेन्यू का Wi-Fi', 'Venue’s Wi-Fi': 'वेन्यू का Wi-Fi', 'This PC’s Wi-Fi': 'इस PC का Wi-Fi',
    'Disk': 'डिस्क', 'New event': 'नया इवेंट', 'Guests': 'मेहमान', 'Videos': 'वीडियो', 'Received': 'मिला', 'Edit': 'बदलें',
    'Event name': 'इवेंट का नाम', 'Date (optional)': 'तारीख़ (वैकल्पिक)', 'Save photos in': 'फ़ोटो यहाँ सेव करें', 'Add a cover photo': 'कवर फ़ोटो जोड़ें',
    'Change cover photo': 'कवर फ़ोटो बदलें', 'Earlier events': 'पिछले इवेंट', 'Collecting · guests can send now': 'चालू है · मेहमान अभी भेज सकते हैं',
    'Waiting for the first photos…': 'पहली फ़ोटो का इंतज़ार…', 'Copy to a folder or pen drive': 'किसी फ़ोल्डर या पेन ड्राइव में कॉपी करें', 'One ZIP file': 'एक ZIP फ़ाइल',
    'Poster (A4)': 'पोस्टर (A4)', 'Table card': 'टेबल कार्ड', 'Wedding & function photos': 'शादी और फ़ंक्शन की फ़ोटो', 'Scan the QR': 'QR स्कैन करें',
    'Send & share': 'भेजें और शेयर', 'Add a PC': 'PC जोड़ें', 'Shop & paperwork': 'दुकान और कागज़', 'Print shop': 'प्रिंट शॉप',
    'Print from phone': 'फ़ोन से प्रिंट', 'Scan codes': 'कोड स्कैन', 'Phone as remote': 'फ़ोन रिमोट की तरह', 'Dictate': 'बोलकर लिखें',
    'Lock & wake': 'लॉक और चालू', 'TV remote': 'TV रिमोट', 'Show on TV': 'TV पर दिखाएँ', 'New tools': 'नए टूल', 'COMING': 'जल्द',
    'Wedding photos': 'शादी की फ़ोटो', 'Exam forms': 'परीक्षा फ़ॉर्म', 'Storage rescue': 'स्टोरेज बचाएँ', 'Recent': 'हाल के',
    'Coming soon. Tell us what you need on GitHub.': 'जल्द आ रहा है। GitHub पर बताएँ आपको क्या चाहिए।',
    'Connect the DropWave Android app first': 'पहले DropWave Android ऐप जोड़ें', 'From your phone': 'आपके फ़ोन से',
    'Bring your phone here': 'अपना फ़ोन यहाँ लाएँ', 'This PC': 'यह PC', 'Battery': 'बैटरी', 'Android': 'Android', 'Update': 'अपडेट',
    'Install DropWave on Android and scan the code. Notifications, photos, calls and SMS show up on this PC.': 'Android पर DropWave लगाएँ और कोड स्कैन करें। सूचनाएँ, फ़ोटो, कॉल और SMS इस PC पर दिखेंगे।',
    'Try “print”, “OTP”, “TV” or “photo”. Press Ctrl K for every command.': '“print”, “OTP”, “TV” या “photo” लिखकर देखें। सभी कमांड के लिए Ctrl K दबाएँ।',
    'No tool found': 'कोई टूल नहीं मिला', 'All your tools': 'आपके सारे टूल',
    // ---- tools home (phone) ----
    'Send to': 'इन्हें भेजें', 'Music & photos': 'संगीत और फ़ोटो', 'Scan the event’s QR to send your photos': 'फ़ोटो भेजने के लिए फ़ंक्शन का QR स्कैन करें', 'PC remote': 'PC रिमोट', 'TV': 'TV', 'Coming soon': 'जल्द आ रहा है', 'Show less': 'कम दिखाएँ', 'No tools match': 'कोई टूल नहीं मिला',
    'Switch': 'बदलें', 'Same Wi-Fi': 'वही Wi-Fi', 'Send a note': 'नोट भेजें', 'Phone to phone': 'फ़ोन से फ़ोन', 'Scan': 'स्कैन',
    'Exam form helper': 'परीक्षा फ़ॉर्म मददगार', 'View screen': 'स्क्रीन देखें', 'Video call': 'वीडियो कॉल', 'Dictate on PC': 'PC पर बोलकर लिखें',
    'Connecting…': 'जुड़ रहा है…',
    'Tools': 'टूल', 'Keep for PC': 'PC के लिए रखें', 'Your phone and PC, working as one': 'आपका फ़ोन और PC, एक साथ',
    // ---- exam forms (PC and phone) ----
    'Photo and signature at the exact size each form asks for. Sign PDFs with your finger on the phone.': 'हर फ़ॉर्म के हिसाब से फ़ोटो और हस्ताक्षर का सही साइज़। फ़ोन पर उँगली से PDF पर हस्ताक्षर करें।',
    'Stays on this PC': 'इसी PC पर रहता है', 'Photo & signature': 'फ़ोटो और हस्ताक्षर', 'Sign a PDF': 'PDF पर हस्ताक्षर', 'Exam or form': 'परीक्षा या फ़ॉर्म',
    'What is it': 'क्या है', 'Photo': 'फ़ोटो', 'Signature': 'हस्ताक्षर', 'Thumb': 'अँगूठा', 'Declaration': 'घोषणा', 'Custom': 'अपना साइज़',
    'Railway RRB': 'रेलवे RRB', 'State PSC': 'राज्य PSC', 'PAN card': 'पैन कार्ड', 'Passport size': 'पासपोर्ट साइज़',
    'Width': 'चौड़ाई', 'Height': 'ऊँचाई', 'Min size': 'कम से कम', 'Max size': 'ज़्यादा से ज़्यादा', 'Width (px)': 'चौड़ाई (px)', 'Height (px)': 'ऊँचाई (px)',
    'Sizes from recent notices. Always check your exam’s latest notice.': 'साइज़ हाल के नोटिस से हैं। अपनी परीक्षा का नया नोटिस ज़रूर देखें।',
    'Clean up the paper': 'काग़ज़ साफ़ करें', 'White background, darker ink. Best for signatures.': 'सफ़ेद बैकग्राउंड, गहरी स्याही। हस्ताक्षर के लिए सबसे अच्छा।',
    'White background, darker ink': 'सफ़ेद बैकग्राउंड, गहरी स्याही', 'Name and date under the photo': 'फ़ोटो के नीचे नाम और तारीख़', 'Some forms ask for it': 'कुछ फ़ॉर्म में माँगा जाता है',
    'Your name': 'आपका नाम', 'Result': 'नतीजा', 'Pick a picture to see its size here.': 'साइज़ देखने के लिए कोई फ़ोटो चुनें।', 'Save JPG': 'JPG सेव करें',
    'Too big for this size': 'इस साइज़ के लिए बहुत बड़ी', 'Does not fit': 'फ़िट नहीं', 'Too big': 'बहुत बड़ी',
    'Drop a photo or signature here': 'फ़ोटो या हस्ताक्षर यहाँ छोड़ें', 'A phone photo is fine. Sign on white paper with a dark pen, then take a photo in good light.': 'फ़ोन की फ़ोटो चलेगी। सफ़ेद काग़ज़ पर गहरे पेन से साइन करें, फिर अच्छी रोशनी में फ़ोटो लें।',
    'Choose picture': 'फ़ोटो चुनें', 'or paste one with Ctrl + V': 'या Ctrl + V से पेस्ट करें', 'Fit': 'पूरा', 'Drop to use this picture': 'यह फ़ोटो लेने के लिए छोड़ें',
    'Turn left': 'बाएँ घुमाएँ', 'Turn right': 'दाएँ घुमाएँ', 'Zoom': 'ज़ूम',
    'Drop a PDF here to sign it': 'हस्ताक्षर के लिए PDF यहाँ छोड़ें', 'A form, an affidavit, a letter. The original stays as it is; you get a signed copy next to it.': 'फ़ॉर्म, हलफ़नामा, चिट्ठी। असली फ़ाइल वैसी ही रहती है; उसके पास हस्ताक्षर वाली कॉपी बनती है।',
    'Choose PDF': 'PDF चुनें', '1. Pick the PDF': '1. PDF चुनें', 'Any PDF on this PC.': 'इस PC की कोई भी PDF।', '2. Mark the spot': '2. जगह चुनें',
    'Click on the page where the signature goes.': 'पेज पर वहाँ क्लिक करें जहाँ हस्ताक्षर करना है।', '3. Sign on the phone': '3. फ़ोन पर साइन करें',
    'Your phone shows a signing pad. Sign with your finger.': 'फ़ोन पर साइन पैड खुलता है। उँगली से साइन करें।',
    'Drag the box to move it, the corner to resize': 'बॉक्स खींचकर हटाएँ, कोने से छोटा-बड़ा करें', 'Click where the signature goes': 'जहाँ हस्ताक्षर करना है वहाँ क्लिक करें',
    'Sign here': 'यहाँ साइन करें', 'Signing on the phone…': 'फ़ोन पर साइन हो रहा है…', 'Tap Send on the phone when done': 'हो जाए तो फ़ोन पर भेजें दबाएँ',
    'The signing pad is opening on the phone': 'फ़ोन पर साइन पैड खुल रहा है', 'Draw with the mouse': 'माउस से बनाएँ', 'Sign on the phone': 'फ़ोन पर साइन करें',
    'Sign again on the phone': 'फ़ोन पर फिर से साइन करें', 'Sign on': 'साइन करें:', 'Sign again on': 'फिर से साइन करें:',
    'Mark the spot on a page': 'पेज पर जगह चुनें', 'Signature ready': 'हस्ताक्षर तैयार', 'Add your signature': 'अपना हस्ताक्षर जोड़ें',
    'Save signed copy': 'हस्ताक्षर वाली कॉपी सेव करें', 'Save as…': 'इस नाम से सेव करें…', 'Saved': 'सेव हो गया', 'Folder': 'फ़ोल्डर',
    'Draw your signature': 'अपना हस्ताक्षर बनाएँ', 'Use the mouse, a touchpad or a pen. A phone gives a more natural signature.': 'माउस, टचपैड या पेन से बनाएँ। फ़ोन पर हस्ताक्षर ज़्यादा असली लगता है।',
    'Sign above the line': 'लाइन के ऊपर साइन करें', 'Undo': 'वापस लें', 'Use this signature': 'यह हस्ताक्षर लें', 'Blue ink': 'नीली स्याही', 'Black ink': 'काली स्याही',
    'Exact size and KB for SSC, UPSC, IBPS, Railway, PAN…': 'SSC, UPSC, IBPS, रेलवे, पैन… के लिए सही साइज़ और KB', 'My documents': 'मेरे दस्तावेज़',
    'Aadhaar, marksheets, certificates. Opens with your fingerprint.': 'आधार, मार्कशीट, सर्टिफ़िकेट। फ़िंगरप्रिंट से खुलते हैं।',
    'In the DropWave app for Android': 'Android के DropWave ऐप में', 'In the DropWave app': 'DropWave ऐप में', 'Sign a PDF on the PC': 'PC की PDF पर हस्ताक्षर',
    'On the PC: Exam forms › Sign a PDF. This phone becomes the signing pad.': 'PC पर: परीक्षा फ़ॉर्म › PDF पर हस्ताक्षर। यह फ़ोन साइन पैड बन जाता है।',
    'Everything stays on this phone. Nothing is uploaded; a file leaves only when you send it.': 'सब कुछ इसी फ़ोन पर रहता है। कुछ अपलोड नहीं होता; फ़ाइल तभी जाती है जब आप भेजें।',
    'Take a photo': 'फ़ोटो लें', 'Plain light wall behind you': 'पीछे सादी हल्की दीवार', 'White paper, dark pen': 'सफ़ेद काग़ज़, गहरा पेन', 'From gallery': 'गैलरी से', 'Any photo': 'कोई भी फ़ोटो',
    'Save': 'सेव करें', 'To PC': 'PC पर', 'Keep': 'रखें', 'Making it…': 'बन रहा है…', 'Unlock': 'खोलें', 'Add a document': 'दस्तावेज़ जोड़ें', 'Name this document': 'दस्तावेज़ का नाम',
    'Send to PC': 'PC पर भेजें', 'Opening…': 'खुल रहा है…', 'Deleted': 'मिटा दिया', 'Sign here with your finger': 'यहाँ उँगली से साइन करें',
    'Turn the phone sideways for more room': 'ज़्यादा जगह के लिए फ़ोन तिरछा करें', 'Sending…': 'भेज रहे हैं…',
    'Locked again when you leave the app or after 3 minutes.': 'ऐप छोड़ते ही या 3 मिनट बाद फिर लॉक हो जाता है।',
    'Never uploaded. A document leaves this phone only when you send or share it.': 'कभी अपलोड नहीं होता। दस्तावेज़ तभी जाता है जब आप भेजें या शेयर करें।',
    'Aadhaar, PAN, marksheets and certificates, ready for any form. Kept encrypted on this phone; they open only with your fingerprint or screen lock.': 'आधार, पैन, मार्कशीट और सर्टिफ़िकेट, हर फ़ॉर्म के लिए तैयार। इसी फ़ोन पर एन्क्रिप्ट होकर रहते हैं; सिर्फ़ फ़िंगरप्रिंट या स्क्रीन लॉक से खुलते हैं।',
    'Add your documents once, then send them to any form in seconds.': 'दस्तावेज़ एक बार जोड़ें, फिर किसी भी फ़ॉर्म के लिए सेकंडों में भेजें।',
    'My documents keeps your Aadhaar, marksheets and certificates locked on your phone. It needs the DropWave app for Android.': 'मेरे दस्तावेज़ आपके आधार, मार्कशीट और सर्टिफ़िकेट फ़ोन पर लॉक रखता है। इसके लिए Android का DropWave ऐप चाहिए।',
    'The PC cancelled the signature': 'PC ने हस्ताक्षर रद्द कर दिया', 'Aadhaar': 'आधार', '10th marksheet': '10वीं की मार्कशीट', '12th marksheet': '12वीं की मार्कशीट',
    'Graduation': 'ग्रेजुएशन', 'Caste certificate': 'जाति प्रमाण पत्र', 'Domicile': 'मूल निवास', 'Income certificate': 'आय प्रमाण पत्र',
    'Change picture': 'फ़ोटो बदलें', 'Turn': 'घुमाएँ',
    // ---- transfers, received files, viewer ----
    'Now': 'अभी', 'Earlier': 'पहले के', 'History': 'इतिहास', 'Documents': 'दस्तावेज़', 'Other': 'अन्य', 'Text & code': 'टेक्स्ट और कोड',
    'Grid': 'ग्रिड', 'List': 'लिस्ट', 'Open folder': 'फ़ोल्डर खोलें', 'Pause': 'रोकें', 'Resume': 'फिर शुरू करें', 'Retry': 'फिर भेजें',
    'Verified': 'जाँचा गया', 'Show files': 'फ़ाइलें दिखाएँ', 'Hide files': 'फ़ाइलें छिपाएँ', 'Folder': 'फ़ोल्डर', 'Play now': 'अभी चलाएँ',
    'Checked with SHA-256': 'SHA-256 से जाँचे गए', 'transfers': 'ट्रांसफ़र', 'transfer': 'ट्रांसफ़र',
    'Everything you\'ve sent and received, and the files that came in': 'जो भेजा, जो मिला, और आई हुई फ़ाइलें — सब यहाँ',
    'Sent, received, and received files with a viewer': 'भेजी, मिली और आई हुई फ़ाइलें, देखने के साथ',
    'Every file was checked with SHA-256 and matches': 'हर फ़ाइल SHA-256 से जाँची गई और सही है',
    'Every piece was checked (SHA-256)': 'हर हिस्सा जाँचा गया (SHA-256)',
    'Nothing here yet': 'अभी यहाँ कुछ नहीं', 'Files you send and receive will show up here.': 'जो फ़ाइलें आप भेजेंगे और पाएँगे, यहाँ दिखेंगी।',
    'No received files yet': 'अभी कोई फ़ाइल नहीं आई', 'No matches': 'कुछ नहीं मिला', 'Try another filter or search.': 'दूसरा फ़िल्टर या खोज आज़माएँ।',
    'Files sent to this PC from phones and other PCs show up here, ready to open.': 'फ़ोन और दूसरे PC से आई फ़ाइलें यहाँ दिखती हैं, खोलने के लिए तैयार।',
    'Search name or device': 'नाम या डिवाइस खोजें', 'Open with the PC\'s app': 'PC के ऐप में खोलें',
    'Nothing moving right now': 'अभी कुछ नहीं चल रहा',
    'Files you send show up here with their speed and time left. Pause, resume or cancel any of them.': 'भेजी गई फ़ाइलें यहाँ स्पीड और बचे समय के साथ दिखती हैं। किसी को भी रोकें, फिर शुरू करें या रद्द करें।',
    'Connection lost — reconnecting…': 'कनेक्शन टूटा — फिर जोड़ रहे हैं…', 'Saved · verified': 'सेव हुआ · जाँचा गया', 'Sent · verified': 'भेजा · जाँचा गया',
    'Saved': 'सेव हुआ', 'Download all': 'सब डाउनलोड करें', 'Download': 'डाउनलोड', 'Save': 'सेव करें', 'Open with…': 'इसमें खोलें…',
    'Save all': 'सब सेव करें', 'Save all as one ZIP': 'सब एक ZIP में सेव करें', 'Where do saved files go on iPhone?': 'iPhone पर सेव फ़ाइलें कहाँ जाती हैं?',
    'Getting it ready…': 'तैयार कर रहे हैं…', 'Ready to save': 'सेव के लिए तैयार', 'Save or share': 'सेव या शेयर करें', 'Got it': 'समझ गया',
    'Show me how': 'कैसे करें, दिखाएँ', 'Saving on iPhone': 'iPhone पर सेव करना', 'Where your files go on iPhone': 'iPhone पर आपकी फ़ाइलें कहाँ जाती हैं',
    'This file is no longer on the PC. Ask for it again.': 'यह फ़ाइल अब PC पर नहीं है। फिर से माँगें।', 'This file is no longer on the PC': 'यह फ़ाइल अब PC पर नहीं है',
    'Couldn’t get the file': 'फ़ाइल नहीं मिली', 'Cancelled on the PC': 'PC पर रद्द किया गया', 'Connection lost': 'कनेक्शन टूट गया',
    'The connection did not come back': 'कनेक्शन वापस नहीं आया', 'Transfer failed': 'ट्रांसफ़र नहीं हुआ', 'Upload failed': 'अपलोड नहीं हुआ',
    'Speed': 'स्पीड', 'Subtitles': 'सबटाइटल', 'Load subtitles…': 'सबटाइटल लोड करें…', 'Off': 'बंद', 'Picture in picture': 'पिक्चर इन पिक्चर',
    'Fullscreen': 'फ़ुल स्क्रीन', 'Zoom in': 'ज़ूम इन', 'Zoom out': 'ज़ूम आउट', 'Fit width': 'चौड़ाई में फ़िट', 'Page': 'पेज', 'of': 'में से',
    'Wrap lines': 'लाइनें लपेटें', 'Copied': 'कॉपी हुआ', 'Too big to preview': 'झलक के लिए बहुत बड़ी',
    'Can\'t show this image here.': 'यह फ़ोटो यहाँ नहीं दिख सकती।', 'Can\'t play this file here.': 'यह फ़ाइल यहाँ नहीं चल सकती।', 'Can\'t open this file here.': 'यह फ़ाइल यहाँ नहीं खुल सकती।',
    // Settings, app updates, Home dashboard
    'App': 'ऐप', 'App updates': 'ऐप अपडेट', 'Privacy & sharing': 'प्राइवेसी और शेयरिंग',
    'What the PC can see': 'PC क्या देख सकता है', 'Notifications, photos, calls and more': 'नोटिफ़िकेशन, फ़ोटो, कॉल और भी', 'Sharing is paused': 'शेयरिंग रुकी है',
    'This browser shares only what you send': 'यह ब्राउज़र सिर्फ़ वही शेयर करता है जो आप भेजें', 'Look & language': 'लुक और भाषा', 'Follows the phone': 'फ़ोन के हिसाब से',
    'Connection & files': 'कनेक्शन और फ़ाइलें', 'Connected PC': 'जुड़ा हुआ PC', 'Download/DropWave on this phone': 'इस फ़ोन पर Download/DropWave',
    'Files the PC sent to this browser': 'PC ने इस ब्राउज़र को जो फ़ाइलें भेजीं', 'About': 'जानकारी', 'About DropWave Hub': 'DropWave Hub के बारे में',
    'Version, build and links': 'वर्ज़न, बिल्ड और लिंक', 'DropWave Hub · files, phone and PC on your own Wi-Fi': 'DropWave Hub · फ़ाइलें, फ़ोन और PC आपके अपने Wi-Fi पर', 'Checking for updates…': 'अपडेट देख रहे हैं…',
    'Asking Google Play.': 'Google Play से पूछ रहे हैं।', 'Looking at the latest release on GitHub.': 'GitHub पर नया रिलीज़ देख रहे हैं।', 'Google Play downloads it in the background. You can keep using DropWave.': 'Google Play इसे बैकग्राउंड में डाउनलोड करता है। आप DropWave चलाते रहें।',
    'Saving to Download/DropWave. It’s checked before Android installs it.': 'Download/DropWave में सेव हो रहा है। Android के इंस्टॉल करने से पहले इसे जाँचा जाता है।', 'Installing…': 'इंस्टॉल हो रहा है…', 'DropWave restarts when it’s done.': 'पूरा होने पर DropWave फिर से चालू होगा।',
    'Ready to install': 'इंस्टॉल के लिए तैयार', 'Restart DropWave to finish the update.': 'अपडेट पूरा करने के लिए DropWave फिर से चालू करें।', 'Restart and update': 'फिर चालू करें और अपडेट करें',
    'Install': 'इंस्टॉल करें', 'Update now': 'अभी अपडेट करें', 'Couldn’t check': 'जाँच नहीं हो सकी',
    'Updates come from Google Play': 'अपडेट Google Play से आते हैं', 'This copy wasn’t installed from Google Play, so Play can’t update it. Install DropWave Hub from Google Play to get updates here.': 'यह कॉपी Google Play से इंस्टॉल नहीं हुई, इसलिए Play इसे अपडेट नहीं कर सकता। यहाँ अपडेट पाने के लिए DropWave Hub को Google Play से इंस्टॉल करें।', 'You’re up to date': 'आपके पास नया वर्ज़न है',
    'Check again': 'फिर से जाँचें', 'Cancel download': 'डाउनलोड रद्द करें', 'Starting…': 'शुरू हो रहा है…',
    'Through Google Play': 'Google Play के ज़रिए', 'From GitHub Releases': 'GitHub Releases से', 'Check automatically': 'अपने-आप जाँचें',
    'Looks for a new version twice a day and shows it on Home. Nothing installs without you.': 'दिन में दो बार नया वर्ज़न देखता है और Home पर दिखाता है। आपके बिना कुछ इंस्टॉल नहीं होता।', 'Version': 'वर्ज़न', 'Build': 'बिल्ड',
    'Edition': 'एडिशन', 'Google Play': 'Google Play', 'GitHub (full)': 'GitHub (पूरा)',
    'Browser page': 'ब्राउज़र पेज', 'Encryption': 'एन्क्रिप्शन', 'TLS with the PC’s own certificate': 'PC के अपने सर्टिफ़िकेट के साथ TLS',
    'Links': 'लिंक', 'Releases and source': 'रिलीज़ और सोर्स', 'Everything stays between this phone and your PC.': 'सब कुछ इस फ़ोन और आपके PC के बीच ही रहता है।',
    'Changes the words on this phone only. The PC keeps its own language.': 'सिर्फ़ इस फ़ोन के शब्द बदलता है। PC अपनी भाषा रखता है।', 'The page comes from the PC: always current': 'पेज PC से आता है: हमेशा नया', 'Checking…': 'जाँच रहे हैं…',
    'Downloading…': 'डाउनलोड हो रहा है…', 'Downloaded · restart to finish': 'डाउनलोड हुआ · पूरा करने के लिए फिर चालू करें', 'Downloaded · tap to install': 'डाउनलोड हुआ · इंस्टॉल के लिए टैप करें',
    'Installed outside Google Play': 'Google Play के बाहर से इंस्टॉल', 'Up to date': 'नया वर्ज़न', 'You have the latest version': 'आपके पास सबसे नया वर्ज़न है',
    'Google Play couldn’t check this copy': 'Google Play इस कॉपी को जाँच नहीं सका', 'No answer from the update server. Check the internet.': 'अपडेट सर्वर से जवाब नहीं आया। इंटरनेट देखें।', 'Couldn’t check for updates': 'अपडेट नहीं जाँच सके',
    'Google Play couldn’t start the update': 'Google Play अपडेट शुरू नहीं कर सका', 'The update didn’t download. Try again.': 'अपडेट डाउनलोड नहीं हुआ। फिर से कोशिश करें।', 'Update downloaded. Restart to finish.': 'अपडेट डाउनलोड हुआ। पूरा करने के लिए फिर चालू करें।',
    'Update downloaded. Tap Install.': 'अपडेट डाउनलोड हुआ। इंस्टॉल दबाएँ।', 'Download failed': 'डाउनलोड नहीं हुआ', 'Tap to pause or cancel': 'रोकने या रद्द करने के लिए टैप करें',
    'Transfers done': 'पूरे ट्रांसफ़र', 'Ready': 'तैयार', 'Tap to install': 'इंस्टॉल के लिए टैप करें',
    'PC sees nothing now': 'PC अभी कुछ नहीं देखता', 'Shared with the PC': 'PC के साथ शेयर', 'Notes and links with the PC': 'PC के साथ नोट और लिंक',
    'Look, language, privacy': 'लुक, भाषा, प्राइवेसी',
    // ---- ghar: intercom and family board (PC, phone, TV) ----
    'Ghar': 'घर', 'Intercom': 'इंटरकॉम', 'Family board': 'घर का बोर्ड', 'Announce': 'सबको बोलें', 'Voice': 'आवाज़',
    'Your own words': 'अपने शब्दों में', 'Just said': 'अभी कहा गया', 'Shopping': 'सामान', 'To-do': 'काम', 'Notes': 'नोट्स',
    'Tell everyone at home': 'घर में सबको बताएँ', 'To every screen at home': 'घर की हर स्क्रीन पर', 'Only on your home Wi-Fi': 'सिर्फ़ आपके घर के Wi-Fi पर',
    'Call everyone at home in one tap, and keep one shopping list for the whole family.': 'एक टैप में घर में सबको बुलाएँ, और पूरे परिवार की एक ही सामान की लिस्ट रखें।',
    'Everyone at home can add and tick from their phone. The TV shows it big.': 'घर में हर कोई अपने फ़ोन से जोड़ और टिक कर सकता है। TV पर बड़ा दिखता है।',
    'Copy shopping list': 'सामान की लिस्ट कॉपी करें', 'Share list': 'लिस्ट शेयर करें', 'Shopping list is empty': 'सामान की लिस्ट खाली है',
    'Nothing to buy. Add what’s running low and whoever goes out sees it.': 'कुछ नहीं लाना। जो ख़त्म हो रहा है जोड़ें, बाहर जाने वाला देख लेगा।',
    'Nothing to buy. Add what’s running low and anyone going out sees it.': 'कुछ नहीं लाना। जो ख़त्म हो रहा है जोड़ें, बाहर जाने वाला देख लेगा।',
    'No chores yet.': 'अभी कोई काम नहीं।', 'Notes for the whole family.': 'पूरे परिवार के लिए नोट्स।', 'Nothing said yet': 'अभी कुछ नहीं कहा',
    'Tap “Food is ready” and every screen at home hears it.': '“खाना तैयार है” दबाएँ, घर की हर स्क्रीन पर सुनाई देगा।',
    'Family': 'घर', 'OK': 'ठीक है', 'Dinner in 10 minutes…': '10 मिनट में खाना…', 'Family: intercom and family board': 'घर: इंटरकॉम और घर का बोर्ड',
    '“Food is ready” on every screen; one shopping list for the family': '“खाना तैयार है” हर स्क्रीन पर; पूरे परिवार की एक सामान की लिस्ट',
    'Voice message': 'आवाज़ संदेश', 'Play again': 'फिर से सुनें', 'Theek hai · OK': 'ठीक है', 'Looking for devices…': 'डिवाइस ढूँढ रहे हैं…',
    'Goes to': 'जाएगा', 'Open': 'खोलें', 'Qty': 'मात्रा', 'Shopping list copied': 'सामान की लिस्ट कॉपी हो गई',
    'Only this PC for now. Open DropWave on the phones and the TV to hear it there.': 'अभी सिर्फ़ यह PC। फ़ोन और TV पर सुनने के लिए वहाँ DropWave खोलें।',
    'Said, but no other screen is on right now': 'कह दिया, पर अभी कोई और स्क्रीन चालू नहीं है',
    'Voice clips need the DropWave app. This browser blocks the microphone on a home network address.': 'आवाज़ के लिए DropWave ऐप चाहिए। यह ब्राउज़र घर के नेटवर्क पते पर माइक्रोफ़ोन रोकता है।',
    'Allow the microphone for DropWave to record a voice message': 'आवाज़ रिकॉर्ड करने के लिए DropWave को माइक्रोफ़ोन की अनुमति दें',
    'Hold on a little longer to record': 'थोड़ा और देर तक रिकॉर्ड करें', 'That voice clip is no longer kept': 'वह आवाज़ अब नहीं रखी है',
    // ---- daily register (roz ka hisab): PC and phone ----
    'Daily register': 'रोज़ का हिसाब', 'Daily register: milk, maid, newspaper': 'रोज़ का हिसाब: दूध, कामवाली, अख़बार',
    'Mark the days from the phone, print the month’s bill here': 'फ़ोन से दिन लिखें, महीने का बिल यहाँ प्रिंट करें',
    'Milk, maid, newspaper and water: mark the days from any phone, print the month’s bill here.': 'दूध, कामवाली, अख़बार और पानी: किसी भी फ़ोन से दिन लिखें, महीने का बिल यहाँ प्रिंट करें।',
    'Kept on this PC, no account': 'इसी PC पर रहता है, कोई अकाउंट नहीं', 'Start your register': 'अपना हिसाब शुरू करें',
    'Pick what comes to your door. You can change the rate and days later.': 'जो घर आता है वह चुनें। रेट और दिन बाद में बदल सकते हैं।',
    'Something else': 'कुछ और', 'Add milk, maid, paper…': 'दूध, कामवाली, अख़बार जोड़ें…', 'Add to the register': 'हिसाब में जोड़ें',
    'Click a day to change it': 'बदलने के लिए दिन पर क्लिक करें', 'Click a day to mark a leave': 'छुट्टी लिखने के लिए दिन पर क्लिक करें',
    'Didn’t come': 'नहीं आया', 'More than usual': 'रोज़ से ज़्यादा', 'Leave': 'छुट्टी', 'Came': 'आई', 'Usual': 'रोज़ जितना',
    'To pay': 'देना है', 'Paid': 'दे दिए', 'Print': 'प्रिंट', 'PDF': 'PDF', 'Monthly': 'महीने का', 'Earlier months due': 'पिछले महीनों का बाकी',
    'Paid extra before': 'पहले ज़्यादा दिए', 'Bill copied. Paste it in WhatsApp.': 'बिल कॉपी हो गया। WhatsApp में पेस्ट करें।', 'Bill saved as PDF': 'बिल PDF में सेव हो गया',
    'Stopped coming (hide)': 'आना बंद (छिपाएँ)', 'Remove with its history': 'पूरे हिसाब के साथ हटाएँ', 'Edit': 'बदलें', 'Add': 'जोड़ें', 'Save': 'सेव करें',
    'Name': 'नाम', 'Who brings it (optional)': 'कौन लाता है (ज़रूरी नहीं)', 'Paid by quantity': 'मात्रा के हिसाब से', 'Fixed every month': 'हर महीने तय',
    'Milk, paper, water cans': 'दूध, अख़बार, पानी की कैन', 'Maid, cook, tuition': 'कामवाली, खाना बनाने वाली, ट्यूशन', 'Unit': 'इकाई',
    'Usually a day': 'रोज़ कितना', 'Amount a month (₹)': 'महीने के (₹)', 'Free leaves a month': 'महीने में माफ़ छुट्टियाँ', 'Never cut': 'कभी नहीं कटती',
    'New rate counts from': 'नया रेट कब से', 'Comes on': 'किन दिनों आता है', 'Works on': 'किन दिनों आती है', 'Counting from': 'कब से गिनें',
    'Today': 'आज', 'Month': 'महीना', 'Share': 'शेयर', 'Didn’t come today': 'आज नहीं आया', 'Came today': 'आज आई', 'On leave today': 'आज छुट्टी पर',
    'Doesn’t come today': 'आज नहीं आता', 'Mark paid': 'दे दिए लिखें', 'Amount (₹)': 'रकम (₹)', 'Note': 'नोट', 'Free leaves': 'माफ़ छुट्टियाँ',
    'Tap what comes to your door. The PC keeps the register and prints the bill.': 'जो घर आता है उस पर टैप करें। हिसाब PC रखता है और बिल प्रिंट करता है।',
    'The rate and days can be changed later on the PC.': 'रेट और दिन बाद में PC पर बदल सकते हैं।', 'All paid': 'सब दे दिया', 'so far': 'अब तक',
    'Milk, maid, paper: start the register': 'दूध, कामवाली, अख़बार: हिसाब शुरू करें', 'Previous month': 'पिछला महीना', 'Next month': 'अगला महीना',
    // ---- bills and recharges: PC and phone ----
    'Bills and recharges': 'बिल और रिचार्ज', 'Bills and recharges: reminders': 'बिल और रिचार्ज: याद दिलाना',
    'Electricity, recharges, rent, EMIs: reminded before the date': 'बिजली, रिचार्ज, किराया, EMI: तारीख़ से पहले याद',
    'Electricity, recharges, rent, EMIs: every phone at home reminds before the date.': 'बिजली, रिचार्ज, किराया, EMI: घर का हर फ़ोन तारीख़ से पहले याद दिलाता है।',
    'Never reads your SMS': 'आपके SMS कभी नहीं पढ़ता', 'Add a bill': 'बिल जोड़ें', 'Add bill': 'बिल जोड़ें', 'Late': 'देर हो गई',
    'Nothing late': 'कुछ बाकी नहीं', 'All on time': 'सब समय पर', 'Next 7 days': 'अगले 7 दिन', 'Nothing due': 'कुछ नहीं भरना',
    'A quiet week': 'आराम का हफ़्ता', '1 bill': '1 बिल', '1 payment': '1 भुगतान', 'Due today': 'आज भरना है', 'Coming up': 'आने वाले',
    'Later': 'बाद में', 'No bills waiting. Add one to get reminders.': 'कोई बिल बाकी नहीं। याद के लिए एक जोड़ें।',
    'Add electricity, recharge, rent…': 'बिजली, रिचार्ज, किराया जोड़ें…',
    'Reminders come at 9 in the morning on this PC and on every phone with DropWave, even away from home Wi-Fi. They stop once someone marks the bill paid.': 'सुबह 9 बजे इस PC पर और DropWave वाले हर फ़ोन पर याद आती है, घर के Wi-Fi से बाहर भी। कोई भी बिल भरा लिख दे तो याद बंद।',
    'Recharge': 'रिचार्ज', 'Recharged': 'रिचार्ज हो गया', 'Amount paid': 'कितने दिए', 'Mark recharged': 'रिचार्ज हो गया लिखें',
    'A one-time bill: it moves to Paid recently': 'एक बार का बिल: यह “हाल में भरे” में चला जाएगा', 'Paid recently': 'हाल में भरे',
    'Never miss a bill or a recharge': 'कोई बिल या रिचार्ज न छूटे',
    'Add a bill once with its date. A few days before, this PC and every phone at home remind you, and the reminder stops when anyone marks it paid. DropWave never reads your SMS.': 'बिल एक बार तारीख़ के साथ जोड़ें। कुछ दिन पहले यह PC और घर का हर फ़ोन याद दिलाएगा, और कोई भी भरा लिख दे तो याद बंद। DropWave आपके SMS कभी नहीं पढ़ता।',
    'Amount (optional)': 'रकम (ज़रूरी नहीं)', 'Changes each time': 'हर बार बदलती है', 'Type': 'किस्म', 'Plan ends on': 'प्लान ख़त्म होगा',
    'Next due date': 'अगली तारीख़', 'Repeats': 'कब-कब', 'Every few days': 'कुछ दिनों में', 'Yearly': 'हर साल', 'Just once': 'बस एक बार',
    'Remind': 'याद दिलाएँ', 'On the day': 'उसी दिन', '1 day before': '1 दिन पहले', 'Prepaid recharge': 'प्रीपेड रिचार्ज',
    '(the reminder says “ends” instead of “due”)': '(याद में “भरना है” की जगह “ख़त्म” आएगा)',
    'Number or account (optional)': 'नंबर या खाता (ज़रूरी नहीं)', 'Who pays (optional)': 'कौन भरता है (ज़रूरी नहीं)', 'Yes, remove it': 'हाँ, हटाएँ',
    '1 needs paying soon': '1 जल्द भरना है', 'Nothing due this week': 'इस हफ़्ते कुछ नहीं भरना',
    'Add electricity, recharges, rent: get reminded': 'बिजली, रिचार्ज, किराया जोड़ें: याद मिलेगी',
    'Electricity': 'बिजली', 'Mobile': 'मोबाइल', 'Internet': 'इंटरनेट', 'Gas': 'गैस', 'Water': 'पानी', 'Rent': 'किराया', 'Credit card': 'क्रेडिट कार्ड',
    'Loan': 'लोन', 'Insurance': 'बीमा', 'School': 'स्कूल', 'Other': 'दूसरा', 'Next up': 'अगला', 'None': 'कोई नहीं', 'Nothing': 'कुछ नहीं',
    'Reminders come on this phone at 9 in the morning, even away from home. DropWave never reads your SMS.': 'इस फ़ोन पर सुबह 9 बजे याद आती है, घर से बाहर भी। DropWave आपके SMS कभी नहीं पढ़ता।',
    'DropWave never reads your SMS. Bills come only from what your family adds here.': 'DropWave आपके SMS कभी नहीं पढ़ता। बिल सिर्फ़ वही जो आपका परिवार यहाँ जोड़ता है।',
    'Add it once with its date. This phone reminds you a few days before, even away from home, until someone marks it paid.': 'एक बार तारीख़ के साथ जोड़ें। यह फ़ोन कुछ दिन पहले याद दिलाएगा, घर से बाहर भी, जब तक कोई भरा न लिख दे।',
    'Changes reach every phone at home.': 'बदलाव घर के हर फ़ोन पर पहुँचते हैं।', 'Pick one or write your own.': 'एक चुनें या अपना लिखें।',
    'Amount (₹, optional)': 'रकम (₹, ज़रूरी नहीं)', 'Changes': 'बदलती है', 'Every how many days': 'कितने दिन में', 'Every how many months': 'कितने महीने में',
    'Tap again to remove': 'हटाने के लिए फिर टैप करें', 'Undone: it’s due again': 'वापस: फिर से भरना है',
  };
  // Patterns: [regex, (match) => text]
  const HI_RX = [
    [/^Version (.+) is ready$/, (m) => `वर्ज़न ${m[1]} तैयार है`],
    [/^Version (.+) is out$/, (m) => `वर्ज़न ${m[1]} आ गया`],
    [/^Version (.+) · Up to date$/, (m) => `वर्ज़न ${m[1]} · नया वर्ज़न`],
    [/^Version (.+) · (Google Play|GitHub build)$/, (m) => `वर्ज़न ${m[1]} · ${m[2] === 'Google Play' ? 'Google Play' : 'GitHub बिल्ड'}`],
    [/^Downloading · (\d+)%$/, (m) => `डाउनलोड हो रहा है · ${m[1]}%`],
    [/^Downloading (.+)$/, (m) => `${m[1]} डाउनलोड हो रहा है`],
    [/^(\d+) of (\d+) features on$/, (m) => `${m[2]} में से ${m[1]} फ़ीचर चालू`],
    [/^Last: (.+)$/, (m) => `आख़िरी: ${m[1]}`],
    [/^(\d+) running$/, (m) => `${m[1]} चल रहे`],
    [/^Connected to (.+)$/, (m) => `${m[1]} से जुड़ा`],
    [/^(.+) · tap to switch$/, (m) => `${m[1]} · बदलने के लिए टैप करें`],
    [/^What’s new in (.+)$/, (m) => `${m[1]} में नया क्या है`],
    [/^You have (.+?)\.( Download size (.+)\.)?$/, (m) => `आपके पास ${m[1]} है।${m[3] ? ` डाउनलोड साइज़ ${m[3]}।` : ''}`],
    [/^Version (.+) is downloaded( and checked)?\. Android asks you to confirm the install\.$/, (m) => `वर्ज़न ${m[1]} डाउनलोड हुआ${m[2] ? ' और जाँचा गया' : ''}। Android इंस्टॉल की पुष्टि माँगेगा।`],
    [/^DropWave Hub (.+) is the latest version\.$/, (m) => `DropWave Hub ${m[1]} सबसे नया वर्ज़न है।`],
    [/^Last checked (.+)$/, (m) => `आख़िरी जाँच ${m[1] === 'just now' ? 'अभी' : m[1].replace(/^(\d+) min ago$/, '$1 मिनट पहले').replace(/^(\d+) h ago$/, '$1 घंटे पहले')}`],
    [/^(.+) of (.+) (KB|MB|GB)$/, (m) => `${m[2]} ${m[3]} में से ${m[1]}`],
    [/^Received files · (\d+)$/, (m) => `आई हुई फ़ाइलें · ${m[1]}`],
    [/^In progress · (\d+)$/, (m) => `चल रहे · ${m[1]}`],
    [/^Show more · (\d+) left$/, (m) => `और दिखाएँ · ${m[1]} बाकी`],
    [/^Paused · (\d+)% (received|sent)$/, (m) => `रुका हुआ · ${m[1]}% ${m[2] === 'sent' ? 'भेजा' : 'मिला'}`],
    [/^Paused by (.+) · (\d+)% (received|sent)$/, (m) => `${m[1]} ने रोका · ${m[2]}% ${m[3] === 'sent' ? 'भेजा' : 'मिला'}`],
    [/^Reconnecting · (\d+)% saved, it carries on from there$/, (m) => `फिर जोड़ रहे हैं · ${m[1]}% सेव, वहीं से आगे चलेगा`],
    [/^From (.+) · (.+) · (.+)$/, (m) => `${m[1]} से · ${m[2]} · ${m[3]}`],
    [/^Saved to Download\/DropWave( · verified)?$/, (m) => `Download/DropWave में सेव हुआ${m[1] ? ' · जाँचा गया' : ''}`],
    [/^Sent to (.+?)( · verified)?$/, (m) => `${m[1]} को भेजा${m[2] ? ' · जाँचा गया' : ''}`],
    [/^(\d+) devices? on this Wi-Fi$/, (m) => `इस Wi-Fi पर ${m[1]} डिवाइस`],
    [/^(\d+) found$/, (m) => `${m[1]} मिले`],
    [/^(\d+) files? waiting to print$/, (m) => `${m[1]} फ़ाइलें प्रिंट के लिए रुकी हैं`],
    [/^On your phone: DropWave › (.+)$/, (m) => `अपने फ़ोन पर: DropWave › ${m[1]}`],
    [/^(\d+) switched off on the phone$/, (m) => `${m[1]} फ़ोन पर बंद`],
    [/^(\d+) apps$/, (m) => `${m[1]} ऐप्स`],
    [/^Search (\d+) contacts$/, (m) => `${m[1]} संपर्क खोजें`],
    [/^(\d+) min ago$/, (m) => `${m[1]} मिनट पहले`],
    [/^(\d+) h ago$/, (m) => `${m[1]} घंटे पहले`],
    [/^just now$/, () => 'अभी'],
    [/^Clear (\d+) done$/, (m) => `${m[1]} पूरे हुए हटाएँ`],
    [/^(\d+) to buy$/, (m) => `${m[1]} चीज़ें लानी हैं`],
    [/^Removed “(.+)”$/, (m) => `“${m[1]}” हटा दिया`],
    [/^(₹[\d,.]+) due$/, (m) => `${m[1]} बाकी`],
    [/^(₹[\d,.]+) to pay$/, (m) => `${m[1]} देना है`],
    [/^(₹[\d,.]+) left from before$/, (m) => `${m[1]} पहले का बाकी`],
    [/^(₹[\d,.]+) left to pay from before$/, (m) => `${m[1]} पहले का देना बाकी`],
    [/^All paid up · (₹[\d,.]+) this month so far$/, (m) => `सब चुकता · इस महीने अब तक ${m[1]}`],
    [/^(\d+) leaves? · (₹[\d,.]+)$/, (m) => `${m[1]} छुट्टी · ${m[2]}`],
    [/^Didn’t come (\d+) days?$/, (m) => `${m[1]} दिन नहीं आया`],
    [/^Didn’t come: (\d+) days?$/, (m) => `${m[1]} दिन नहीं आया`],
    [/^(\d+) leaves?(, (\d+) cut)?$/, (m) => `${m[1]} छुट्टी${m[3] ? `, ${m[3]} कटीं` : ''}`],
    [/^Leaves: (\d+)( \((\d+) cut\))?$/, (m) => `छुट्टी: ${m[1]}${m[3] ? ` (${m[3]} कटीं)` : ''}`],
    [/^Paid (\d+ \w+)( · (.+))?$/, (m) => `दिए ${m[1]}${m[3] ? ` · ${m[3]}` : ''}`],
    [/^Usual \((.+)\)$/, (m) => `रोज़ जितना (${m[1]})`],
    [/^Edit (.+)$/, (m) => `${m[1]} बदलें`],
    [/^Bill · (.+)$/, (m) => `बिल · ${m[1]}`],
    [/^(.+) · all$/, (m) => `${m[1]} · सब`],
    [/^(₹[\d,.]+) per (litre|can|paper|unit|kg)$/, (m) => `${m[1]} प्रति ${({ litre: 'लीटर', can: 'कैन', paper: 'अख़बार', unit: 'नग', kg: 'किलो' })[m[2]]}`],
    [/^(₹[\d,.]+) a month$/, (m) => `${m[1]} महीना`],
    [/^([\d.]+ .+) today, more than usual$/, (m) => `आज ${m[1]}, रोज़ से ज़्यादा`],
    [/^([\d.]+ .+) today$/, (m) => `आज ${m[1]}`],
    [/^usually (.+) a day$/, (m) => `रोज़ ${m[1]}`],
    [/^usually (.+) on (\d+) days a week$/, (m) => `हफ़्ते में ${m[2]} दिन, ${m[1]}`],
    [/^(\d+) free leaves?, then (₹[\d,.]+) a day$/, (m) => `${m[1]} छुट्टी माफ़, फिर ${m[2]} रोज़ कटेंगे`],
    [/^leaves aren’t cut$/, () => 'छुट्टी के पैसे नहीं कटते'],
    [/^(₹[\d,.]+) marked paid$/, (m) => `${m[1]} दे दिए लिखा`],
    [/^(\d+) bills$/, (m) => `${m[1]} बिल`],
    [/^(\d+) payments$/, (m) => `${m[1]} भुगतान`],
    [/^Paid in (.+)$/, (m) => `${m[1]} में भरे`],
    [/^(.+) done\?$/, (m) => `${m[1]} हो गया?`],
    [/^Paid ([^\d].*)\?$/, (m) => `${m[1]} भर दिया?`],
    [/^Due (.+) · (.+)$/, (m) => `तारीख़ ${m[1]} · ${m[2]}`],
    [/^Last time: (.+) on (.+)$/, (m) => `पिछली बार: ${m[1].replace('no amount', 'रकम नहीं लिखी')}, ${m[2]} को`],
    [/^Next recharge by (.+)$/, (m) => `अगला रिचार्ज ${m[1]} तक`],
    [/^Next one due (.+)$/, (m) => `अगली बार ${m[1]} को`],
    [/^(.+) paid · next on (.+)$/, (m) => `${m[1]} भर दिया · अगली बार ${m[2]} को`],
    [/^(.+) · next after that: (.+)$/, (m) => `${m[1]} · उसके बाद ${m[2]}`],
    [/^(\d+) days before$/, (m) => `${m[1]} दिन पहले`],
    [/^(\d+) need paying soon$/, (m) => `${m[1]} जल्द भरने हैं`],
    [/^Added “(.+)”\. Reminders are on\.$/, (m) => `“${m[1]}” जुड़ गया। याद दिलाना चालू है।`],
    [/^(\d+)% · charging$/, (m) => `${m[1]}% · चार्ज हो रहा`],
    [/^Show (\d+) system$/, (m) => `${m[1]} सिस्टम ऐप दिखाएँ`],
    [/^Hide (\d+) system$/, (m) => `${m[1]} सिस्टम ऐप छिपाएँ`],
    [/^(.+) camera$/, (m) => `${m[1]} कैमरा`],
    [/^One more step for (.+)$/, (m) => `${m[1]} के लिए एक और कदम`],
    [/^Fits (.+ KB)$/, (m) => `${m[1]} में फ़िट`],
    [/^Spot marked on page (\d+)$/, (m) => `पेज ${m[1]} पर जगह चुनी`],
    [/^Signature from (.+)$/, (m) => `${m[1]} से हस्ताक्षर`],
    [/^Sign for (.+)$/, (m) => `${m[1]} के लिए साइन करें`],
    [/^Signature sent to (.+)$/, (m) => `हस्ताक्षर ${m[1]} पर भेजा`],
    [/^Saved to (.+)$/, (m) => `${m[1]} में सेव हुआ`],
    [/^Saved “(.+)” in My documents$/, (m) => `“${m[1]}” मेरे दस्तावेज़ में सेव हुआ`],
  ];
  const DICTS = { hi: [HI, HI_RX] };

  let lang = 'en';
  const orig = new WeakMap(); // node -> English text (to switch back)
  const origAttr = new WeakMap();
  const ATTRS = ['placeholder', 'title', 'aria-label'];

  function tr(s) {
    const d = DICTS[lang];
    if (!d || !s) return null;
    const t = s.trim();
    if (!t || t.length > 200) return null;
    const hit = d[0][t];
    if (hit) return s.replace(t, hit);
    for (const [rx, f] of d[1]) { const m = t.match(rx); if (m) return s.replace(t, f(m)); }
    return null;
  }

  function doText(n) {
    const cur = n.nodeValue;
    const known = orig.get(n);
    // React (or the page) changed the text since: start from the new English.
    const en = known && known.out === cur ? known.en : cur;
    if (lang === 'en') { if (known && known.out === cur) n.nodeValue = known.en; orig.delete(n); return; }
    const out = tr(en);
    if (out != null && out !== cur) { orig.set(n, { en, out }); n.nodeValue = out; }
  }
  function doAttrs(el) {
    for (const a of ATTRS) {
      if (!el.hasAttribute || !el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a);
      let map = origAttr.get(el); if (!map) { map = {}; origAttr.set(el, map); }
      const k = map[a];
      const en = k && k.out === cur ? k.en : cur;
      if (lang === 'en') { if (k && k.out === cur) el.setAttribute(a, k.en); delete map[a]; continue; }
      const out = tr(en);
      if (out != null && out !== cur) { map[a] = { en, out }; el.setAttribute(a, out); }
    }
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    if (root.closest && root.closest('input, textarea, [contenteditable], [data-no-translate]')) return;
    doAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) => (n.nodeType === 1 && /^(SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(n.nodeName)) || (n.nodeType === 1 && n.hasAttribute('data-no-translate')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    let n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
  }

  let obs = null;
  let busy = false;
  function start() {
    if (obs || !document.body) return;
    obs = new MutationObserver((list) => {
      if (busy) return;
      busy = true;
      try {
        for (const m of list) {
          if (m.type === 'characterData') doText(m.target);
          else if (m.type === 'attributes') doAttrs(m.target);
          else m.addedNodes.forEach(walk);
        }
      } finally { busy = false; }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  window.DWTranslate = {
    get: () => lang,
    set(l) {
      lang = DICTS[l] ? l : 'en';
      document.documentElement.lang = lang;
      const go = () => { start(); busy = true; try { walk(document.body); } finally { busy = false; } };
      if (document.body) go(); else document.addEventListener('DOMContentLoaded', go, { once: true });
    },
  };
})();
