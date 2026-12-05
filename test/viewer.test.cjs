// Tests for the pure helpers in electron/web/viewer.js (kindOf, srtToVtt).
const assert = require('node:assert');
const { kindOf, srtToVtt } = require('../electron/web/viewer.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('FAIL  ' + name + '\n      ' + (e && e.message)); }
}

test('kindOf by extension', () => {
  const cases = {
    'a.png': 'image', 'A.JPG': 'image', 'x.jpeg': 'image', 'x.webp': 'image', 'x.svg': 'image', 'x.gif': 'image',
    'a.mp4': 'video', 'a.webm': 'video', 'a.MOV': 'video', 'a.mkv': 'video',
    'a.mp3': 'audio', 'a.wav': 'audio', 'a.m4a': 'audio', 'a.flac': 'audio', 'a.ogg': 'audio',
    'doc.pdf': 'pdf', 'DOC.PDF': 'pdf',
    'a.txt': 'text', 'a.md': 'text', 'a.json': 'text', 'a.csv': 'text', 'a.log': 'text', 'a.xml': 'text', 'a.yml': 'text',
    'a.yaml': 'text', 'a.ini': 'text', 'a.js': 'text', 'a.ts': 'text', 'a.jsx': 'text', 'a.tsx': 'text', 'a.py': 'text',
    'A.java': 'text', 'a.kt': 'text', 'a.c': 'text', 'a.cpp': 'text', 'a.h': 'text', 'a.cs': 'text', 'a.go': 'text',
    'a.rs': 'text', 'a.php': 'text', 'a.rb': 'text', 'a.sh': 'text', 'a.ps1': 'text', 'a.bat': 'text', 'a.css': 'text',
    'a.html': 'text', 'a.sql': 'text', 'a.srt': 'text', 'a.vtt': 'text',
    'a.zip': 'other', 'a.exe': 'other', 'a.apk': 'other', 'noext': 'other', '': 'other', '.png.bak': 'other'
  };
  for (const [n, k] of Object.entries(cases)) assert.strictEqual(kindOf(n), k, n);
});

test('kindOf by mime wins over extension', () => {
  assert.strictEqual(kindOf('file.bin', 'image/png'), 'image');
  assert.strictEqual(kindOf('file', 'video/mp4'), 'video');
  assert.strictEqual(kindOf('file', 'audio/mpeg'), 'audio');
  assert.strictEqual(kindOf('file', 'application/pdf'), 'pdf');
  assert.strictEqual(kindOf('file', 'text/plain; charset=utf-8'), 'text');
  assert.strictEqual(kindOf('file', 'application/json'), 'text');
  assert.strictEqual(kindOf('clip.mp4', 'IMAGE/GIF'), 'image');
});

test('kindOf falls back to extension for generic mimes', () => {
  assert.strictEqual(kindOf('a.pdf', 'application/octet-stream'), 'pdf');
  assert.strictEqual(kindOf('a.png', ''), 'image');
  assert.strictEqual(kindOf('a.png', null), 'image');
  assert.strictEqual(kindOf('a.zip', 'application/zip'), 'other');
  assert.strictEqual(kindOf(undefined, undefined), 'other');
});

test('srtToVtt basic conversion', () => {
  const out = srtToVtt('1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n');
  assert.strictEqual(out, 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello\n\n00:00:03.000 --> 00:00:04.000\nWorld\n');
});

test('srtToVtt handles BOM and CRLF', () => {
  const out = srtToVtt('﻿1\r\n00:00:01,000 --> 00:00:02,000\r\nHi\r\nthere\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\nBye\r\n');
  assert.ok(out.startsWith('WEBVTT\n'));
  assert.ok(!out.includes('\r') && !out.includes('﻿'));
  assert.ok(out.includes('00:00:01.000 --> 00:00:02.000\nHi\nthere'));
});

test('srtToVtt strips cue numbers but keeps numeric text lines', () => {
  const out = srtToVtt('7\n00:00:01,000 --> 00:00:02,000\n42\n');
  assert.strictEqual(out, 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n42\n');
});

test('srtToVtt keeps commas in text, converts only timestamps', () => {
  const out = srtToVtt('1\n00:00:01,200 --> 00:00:02,000\nWell, ok, 1,5 kg\n');
  assert.ok(out.includes('Well, ok, 1,5 kg'));
  assert.ok(out.includes('00:00:01.200 --> 00:00:02.000'));
});

test('srtToVtt leaves WEBVTT input alone and tolerates junk', () => {
  assert.strictEqual(srtToVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nA\n'), 'WEBVTT\n\n00:01.000 --> 00:02.000\nA\n');
  assert.strictEqual(srtToVtt(''), 'WEBVTT\n');
  assert.strictEqual(srtToVtt(null), 'WEBVTT\n');
});

if (failed) { console.log(failed + ' viewer test(s) failed'); process.exit(1); }
console.log('All viewer tests passed');
