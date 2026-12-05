// Every File tool in one list: Home's tiles, the Ctrl+K palette, the "Drop anything" suggestions and
// the File tools page all read it, so a tool added here shows up everywhere.
import {
  Files, Scissors, FileDown, RotateCw, FileImage, ImageDown, Repeat2, Scaling, MapPinOff, FolderArchive, FolderOpen,
  QrCode, Ruler, Type, Send, IdCard, PenLine,
} from 'lucide-react';

export const KIT_GROUPS = [
  { id: 'pdf', name: 'PDF', hue: '#e5484d' },
  { id: 'img', name: 'Pictures', hue: '#0ea5e9' },
  { id: 'day', name: 'Everyday', hue: '#8b5cf6' },
];

/** id, group, name, sub (what it does), Icon, keys (search words). */
export const KIT_TOOLS = [
  { id: 'pdf-merge', group: 'pdf', name: 'Merge PDFs', sub: 'Many PDFs and pictures into one', Icon: Files, keys: 'join combine pdf add together' },
  { id: 'pdf-pages', group: 'pdf', name: 'Pick or split pages', sub: 'Take out pages, or one PDF per page', Icon: Scissors, keys: 'split extract remove pages pdf separate' },
  { id: 'pdf-compress', group: 'pdf', name: 'Compress PDF', sub: 'Smaller PDF for email and portals', Icon: FileDown, keys: 'reduce size kb mb shrink pdf small' },
  { id: 'pdf-rotate', group: 'pdf', name: 'Rotate pages', sub: 'Turn sideways scans upright', Icon: RotateCw, keys: 'turn rotate pdf landscape portrait' },
  { id: 'img-to-pdf', group: 'pdf', name: 'Pictures to PDF', sub: 'Photos and scans, a page each', Icon: FileImage, keys: 'jpg png images photo to pdf convert scan' },
  { id: 'img-compress', group: 'img', name: 'Compress photos', sub: 'See the size and quality live', Icon: ImageDown, keys: 'reduce photo size kb jpg compress image small' },
  { id: 'img-convert', group: 'img', name: 'Convert photos', sub: 'JPG, PNG or WebP', Icon: Repeat2, keys: 'png jpg jpeg webp convert format image' },
  { id: 'img-resize', group: 'img', name: 'Resize photos', sub: 'Many at once, saved as a ZIP', Icon: Scaling, keys: 'resize width height pixels batch photos image' },
  { id: 'img-strip', group: 'img', name: 'Remove location', sub: 'Take GPS and phone details out', Icon: MapPinOff, keys: 'exif gps location privacy metadata remove photo' },
  { id: 'zip', group: 'day', name: 'Make a ZIP', sub: 'Pack files into one', Icon: FolderArchive, keys: 'zip compress archive pack folder' },
  { id: 'unzip', group: 'day', name: 'Open a ZIP', sub: 'See inside, take files out', Icon: FolderOpen, keys: 'unzip extract open archive' },
  { id: 'qr', group: 'day', name: 'QR code', sub: 'Text, Wi-Fi or a UPI link', Icon: QrCode, keys: 'qr code wifi upi payment link generator' },
  { id: 'units', group: 'day', name: 'Unit converter', sub: 'Length, weight, gaj, bigha…', Icon: Ruler, keys: 'convert units km cm feet kg tola gaj bigha acre temperature' },
  { id: 'count', group: 'day', name: 'Word counter', sub: 'Words, characters, reading time', Icon: Type, keys: 'word count characters letters text' },
];
export const kitTool = (id) => KIT_TOOLS.find((t) => t.id === id);

/** Actions on dropped files that aren't File tools pages (they go elsewhere in DropWave). */
export const DROP_ACTIONS = {
  send: { name: 'Send to phone', Icon: Send },
  exam: { name: 'Edit in Photo studio', Icon: IdCard },
  'pdf-sign': { name: 'Sign this PDF', Icon: PenLine },
};
