// Builds site/hi/index.html from site/index.html: the same page with its Hindi text already in the
// HTML (so search engines index the Hindi), its own title, description and canonical URL.
// The English stays in data-en, so the EN / हिं switch still works on the Hindi page.
// Run: node scripts/build-hi.cjs   (the website workflow runs it before every deploy)
const fs = require('fs');
const path = require('path');

const site = path.join(__dirname, '..', 'site');
let html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
const SITE = 'https://dropwave.lalitaryan.com';

const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const once = (from, to) => {
  if (!html.includes(from)) throw new Error('Not found in index.html: ' + from.slice(0, 80));
  html = html.replace(from, to);
};

// 1. Every element with data-hi gets its Hindi as its content, and keeps the English in data-en.
//    (data-hi values never contain a double quote, and no such element nests its own tag.)
let n = 0;
html = html.replace(/<([a-z0-9]+)\b([^>]*?)\sdata-hi="([^"]*)"([^>]*)>([\s\S]*?)<\/\1>/g, (all, tag, a, hi, b, en) => {
  n++;
  return `<${tag}${a} data-hi="${hi}" data-en="${attr(en)}"${b}>${hi}</${tag}>`;
});
if (n < 100) throw new Error(`Only ${n} Hindi texts found; the pattern no longer fits index.html`);

// 2. Head: language, title, description, canonical, social tags.
once('<html lang="en">', '<html lang="hi" data-page="hi">');
html = html.replace(/<title>[^<]*<\/title>/, '<title>DropWave Hub: बिना इंटरनेट फ़ोन से PC में फ़ाइल भेजें. मुफ़्त, बिना विज्ञापन</title>');
html = html.replace(/<meta name="description" content="[^"]*" \/>/,
  '<meta name="description" content="DropWave Hub: Windows, Android और TV के लिए मुफ़्त, ओपन-सोर्स ऐप. बिना इंटरनेट, बिना राउटर फ़ोन से PC में पूरी क्वालिटी में फ़ाइलें भेजें. PC पर फ़ोन के नोटिफ़िकेशन, SMS, OTP और कॉल; PC, फ़ोन और TV के बीच फ़ाइलें; बिना इंटरनेट फ़ोन से फ़ोन; और फ़ोन बने TV का रिमोट. सब आपके अपने Wi-Fi पर: न क्लाउड, न अकाउंट, न विज्ञापन." />');
once(`<link rel="canonical" href="${SITE}/" />`, `<link rel="canonical" href="${SITE}/hi/" />`);
once(`<meta property="og:url" content="${SITE}/" />`, `<meta property="og:url" content="${SITE}/hi/" />\n<meta property="og:locale" content="hi_IN" />`);
html = html.replace(/<meta property="og:title" content="[^"]*" \/>/, '<meta property="og:title" content="DropWave Hub: फ़ोन, PC और TV, एक Wi-Fi पर" />');
html = html.replace(/<meta property="og:description" content="[^"]*" \/>/,
  '<meta property="og:description" content="PC पर फ़ोन, किसी भी फ़ोन या TV पर फ़ाइलें, बिना इंटरनेट फ़ोन से फ़ोन, TV का रिमोट. मुफ़्त और ओपन सोर्स. न क्लाउड, न अकाउंट, न विज्ञापन." />');

// 3. The page lives one folder down: point its own files (img/…, favicon.png) up a level.
html = html.replace(/(["'(])img\//g, '$1../img/').replace(/href="favicon\.png"/g, 'href="../favicon.png"');

fs.mkdirSync(path.join(site, 'hi'), { recursive: true });
fs.writeFileSync(path.join(site, 'hi', 'index.html'), html);
console.log(`site/hi/index.html: ${n} texts in Hindi`);
