// api/stt.js - suara ke teks untuk Percakapan Suara dan tombol mikrofon.
// Urutan: Groq Whisper (GROQ_API_KEY), cadangan Cloudflare Workers AI Whisper (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN).
// Kirim: { "audio": "data:audio/webm;codecs=opus;base64,...." }   Balasan: { "teks": "..." }
export const config = { maxDuration: 30 };

const _hits = globalThis.__rlStt || (globalThis.__rlStt = new Map());
function terlaluBanyak(req, maks, jendelaMs) {
  const xf = req.headers && req.headers['x-forwarded-for'];
  const ip = String(xf || (req.socket && req.socket.remoteAddress) || '?').split(',')[0].trim();
  const now = Date.now();
  const arr = (_hits.get(ip) || []).filter(t => now - t < jendelaMs);
  if (arr.length >= maks) { _hits.set(ip, arr); return true; }
  arr.push(now); _hits.set(ip, arr);
  if (_hits.size > 2000) { for (const [k, v] of _hits) { if (!v.length || now - v[v.length - 1] > jendelaMs) _hits.delete(k); } }
  return false;
}

function ekstensi(mime) {
  if (/webm/i.test(mime)) return 'webm';
  if (/ogg/i.test(mime)) return 'ogg';
  if (/mp4|m4a|aac/i.test(mime)) return 'm4a';
  if (/wav/i.test(mime)) return 'wav';
  if (/mpeg|mp3/i.test(mime)) return 'mp3';
  return 'webm';
}

// Whisper sering "berhalusinasi" pada rekaman hening; buang keluaran yang jelas bukan ucapan
const RE_HALU = /^(?:[\s.,!?-]*|terima kasih(?: telah| sudah)? (?:menonton|mendengarkan)[\s.!]*|subtitle(?:s)? by.*|amara\.org.*|www\..*|thanks for watching[\s.!]*|sampai jumpa(?: di video berikutnya)?[\s.!]*)$/i;

async function groq(buf, mime, key) {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime }), 'suara.' + ekstensi(mime));
  form.append('model', 'whisper-large-v3-turbo');
  form.append('language', 'id');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: form, signal: c.signal });
    if (!r.ok) return { ok: false, err: 'groq ' + r.status };
    const j = await r.json();
    return { ok: true, teks: String((j && j.text) || '').trim() };
  } catch (e) { return { ok: false, err: 'groq ' + ((e && e.name === 'AbortError') ? 'timeout' : (e && e.message) || 'error') }; }
  finally { clearTimeout(t); }
}

async function cloudflare(buf, akun, token) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(akun) + '/ai/run/@cf/openai/whisper-large-v3-turbo', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio: buf.toString('base64'), language: 'id' }),
      signal: c.signal
    });
    if (!r.ok) return { ok: false, err: 'cloudflare ' + r.status };
    const j = await r.json();
    return { ok: true, teks: String((j && j.result && j.result.text) || '').trim() };
  } catch (e) { return { ok: false, err: 'cloudflare ' + ((e && e.name === 'AbortError') ? 'timeout' : (e && e.message) || 'error') }; }
  finally { clearTimeout(t); }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode permintaan tidak valid.' });
  if (terlaluBanyak(req, 40, 10 * 60 * 1000)) { res.setHeader('Retry-After', '120'); return res.status(429).json({ error: 'Terlalu banyak permintaan suara. Mohon tunggu sebentar.' }); }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const m = String(body.audio || '').match(/^data:(audio\/[\w.+-]+)((?:;[^;,]+)*);base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return res.status(400).json({ error: 'Rekaman suara tidak valid.' });
  const mime = m[1].toLowerCase();
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length < 800) return res.status(200).json({ teks: '' });
  if (buf.length > 3.5 * 1024 * 1024) return res.status(413).json({ error: 'Rekaman terlalu panjang. Coba bicara lebih singkat.' });

  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const cfAkun = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const cfToken = ((process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_API_KEY || '').trim());
  if (!groqKey && !(cfAkun && cfToken)) { console.error('STT: kunci belum terpasang'); return res.status(500).json({ error: 'Fitur suara sedang tidak tersedia.' }); }

  let hasil = { ok: false, err: '' };
  if (groqKey) hasil = await groq(buf, mime, groqKey);
  if (!hasil.ok && cfAkun && cfToken) { const g = hasil.err; hasil = await cloudflare(buf, cfAkun, cfToken); if (!hasil.ok) hasil.err = g + ' | ' + hasil.err; }
  if (!hasil.ok) { console.error('STT gagal:', hasil.err); return res.status(502).json({ error: 'Suara belum dapat diproses. Silakan coba lagi.' }); }
  const teks = RE_HALU.test(hasil.teks) ? '' : hasil.teks;
  return res.status(200).json({ teks });
}
