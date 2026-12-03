// Small helpers shared by the QR tools (Print shop, Wedding photos): QR pictures, HTML escaping, a
// Wi-Fi password, and turning an HTML page into a PNG (posters) off screen.
const { BrowserWindow } = require('electron');
const crypto = require('node:crypto');
const QRCode = require('qrcode');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const qrOf = (text, width = 720) => QRCode.toDataURL(text, { margin: 2, width, errorCorrectionLevel: 'M', color: { dark: '#0b0d14', light: '#ffffff' } });
const ALNUM = 'abcdefghjkmnpqrstuvwxyz23456789';
const newPass = () => Array.from({ length: 10 }, () => ALNUM[crypto.randomInt(ALNUM.length)]).join('');

/** A Wi-Fi name made from a title: printable ASCII only, at most 32 bytes with the suffix. */
function ssidFrom(title, suffix, fallback) {
  let nm = String(title || fallback).replace(/[^\x20-\x7e]/g, '').trim() || fallback;
  while (Buffer.byteLength(`${nm} ${suffix}`) > 32) nm = nm.slice(0, -1);
  return `${nm.trim()} ${suffix}`;
}

/** Render a fixed-size HTML page to a PNG buffer (sandboxed, never shown). */
async function renderPng(html, width, height) {
  const w = new BrowserWindow({ show: false, width, height, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((r) => setTimeout(r, 300));
    let img = await w.webContents.capturePage();
    if (img.getSize().width !== width) img = img.resize({ width, quality: 'best' });
    return img.toPNG();
  } finally { try { w.destroy(); } catch {} }
}

module.exports = { esc, qrOf, newPass, ssidFrom, renderPng };
