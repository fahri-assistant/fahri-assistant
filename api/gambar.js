import { cekKuota } from './kuota.js';
// api/gambar.js - Buat gambar dari teks: Cloudflare Workers AI (FLUX), jatah gratis harian.
// Kirim:   { "prompt": "kucing oren memakai topi koki, gaya kartun" }
// Sukses:  { "image": "data:image/jpeg;base64,...", "model": "..." }
// Gagal:   { "error": "pesan untuk pengguna" }  (400 = deskripsi ditolak, 429 = batas pemakaian, 5xx = layanan bermasalah)
//
// Variabel di Vercel (sama dengan edit.js):  CLOUDFLARE_ACCOUNT_ID dan CLOUDFLARE_API_TOKEN (atau CLOUDFLARE_API_KEY)
// Opsional:
//   CLOUDFLARE_T2I_MODEL  default @cf/black-forest-labs/flux-1-schnell (paling hemat jatah harian).
//                         Boleh diganti ke @cf/black-forest-labs/flux-2-klein-4b atau flux-2-klein-9b (lebih bagus, lebih boros).
//   GROQ_API_KEY          dipakai untuk menerjemahkan prompt ke bahasa Inggris (hasil gambar jauh lebih baik). Tanpa ini prompt dikirim apa adanya.
export const config = { maxDuration: 60 };

const MODEL_DEFAULT = '@cf/black-forest-labs/flux-1-schnell';

// Pembatas pemakaian sederhana per alamat IP (tersimpan di memori fungsi)
const _hits = globalThis.__rl || (globalThis.__rl = new Map());
function terlaluBanyak(req, nama, maks, jendelaMs) {
  const xf = req.headers && req.headers['x-forwarded-for'];
  const ip = String(xf || (req.socket && req.socket.remoteAddress) || '?').split(',')[0].trim();
  const k = nama + ':' + ip, now = Date.now();
  const arr = (_hits.get(k) || []).filter(t => now - t < jendelaMs);
  if (arr.length >= maks) { _hits.set(k, arr); return true; }
  arr.push(now); _hits.set(k, arr);
  if (_hits.size > 2000) { for (const [kk, v] of _hits) { if (!v.length || now - v[v.length - 1] > jendelaMs) _hits.delete(kk); } }
  return false;
}

function guessMime(b64) {
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('iVBOR')) return 'image/png';
  if (b64.startsWith('UklG')) return 'image/webp';
  return 'image/jpeg';
}

// Terjemahkan + perkaya deskripsi ke bahasa Inggris. Gagal / tanpa kunci = pakai deskripsi asli.
async function siapkanPrompt(asli, timeoutMs) {
  const kunci = (process.env.GROQ_API_KEY || '').trim();
  if (!kunci) return asli;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Authorization': 'Bearer ' + kunci, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant', temperature: 0.4, max_tokens: 160,
        messages: [
          { role: 'system', content: 'You convert an image description (often in Indonesian) into ONE English prompt for an image generator. Keep every detail the user gave (subjects, colors, style, text to appear in the image). Add only a little helpful visual detail (lighting, composition) when the description is very short. Max 60 words. Reply with the prompt only, no quotes, no explanation.' },
          { role: 'user', content: asli }
        ]
      })
    });
    clearTimeout(t);
    if (!r.ok) return asli;
    const j = await r.json();
    let out = String((j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '').trim().replace(/^["']+|["']+$/g, '');
    if (out.length < 3 || out.length > 700 || /^(i can'?t|i cannot|sorry|maaf)/i.test(out)) return asli;
    return out;
  } catch {
    clearTimeout(t);
    return asli;
  }
}

// Panggil Cloudflare. FLUX.1 memakai JSON; FLUX.2 memakai multipart (sama seperti edit.js).
async function buatCloudflare(akun, token, model, prompt, timeoutMs) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let init;
    if (/flux-2/.test(model)) {
      const form = new FormData();
      form.append('prompt', prompt);
      form.append('width', '768');
      form.append('height', '768');
      init = { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form };
    } else {
      init = { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, steps: 4 }) };
    }
    const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(akun) + '/ai/run/' + model, { ...init, signal: ctrl.signal });
    const tipe = String(r.headers && r.headers.get ? (r.headers.get('content-type') || '') : '');
    // Sebagian model membalas gambar mentah
    if (r.ok && /^image\//i.test(tipe)) {
      clearTimeout(t);
      const b64 = Buffer.from(await r.arrayBuffer()).toString('base64');
      return { ok: true, image: 'data:' + tipe.split(';')[0] + ';base64,' + b64 };
    }
    const txt = await r.text();
    clearTimeout(t);
    if (!r.ok) {
      const ditolak = (r.status === 400 || r.status === 403 || r.status === 422) && /nsfw|flagged|safety|not allowed|prohibited|inappropriate/i.test(txt);
      return { ok: false, ditolak, err: 'cloudflare ' + r.status + ': ' + txt.slice(0, 200).replace(/\s+/g, ' ') };
    }
    let j; try { j = JSON.parse(txt); } catch { return { ok: false, err: 'cloudflare: balasan bukan JSON' }; }
    const b64 = j && j.result && j.result.image;
    if (!b64) return { ok: false, err: 'cloudflare: tidak ada gambar di balasan' };
    if (b64.length > 4.2 * 1024 * 1024) return { ok: false, err: 'cloudflare: hasil terlalu besar' };
    return { ok: true, image: 'data:' + guessMime(b64) + ';base64,' + b64 };
  } catch (e) {
    clearTimeout(t);
    return { ok: false, err: 'cloudflare: ' + (e && e.name === 'AbortError' ? 'timeout' : (e && e.message) || 'error') };
  }
}

export default async function handler(req, res) {
  const T0 = Date.now();
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode permintaan tidak valid.' });

  if (terlaluBanyak(req, 'gambar', 8, 10 * 60 * 1000)) {
    res.setHeader('Retry-After', '180');
    return res.status(429).json({ error: 'Terlalu banyak permintaan gambar. Mohon tunggu beberapa menit, lalu coba kembali.' });
  }

  // Kuota per pengguna (kuota.js). Jenis 'gambar' sama dengan yang sudah dipakai /api/kuota dari aplikasi.
  // Bila kuota.js bermasalah, pakai batas darurat per IP supaya jatah Cloudflare tidak terkuras.
  let kuota = null;
  try { kuota = await cekKuota(req, 'gambar'); } catch (e) { console.error('GAMBAR: cekKuota error:', e && e.message ? e.message : e); }
  if (kuota && kuota.ok === false) return res.status(429).json({ error: kuota.pesan || 'Batas pembuatan gambar hari ini sudah tercapai. Silakan coba lagi besok.' });
  if (!kuota && terlaluBanyak(req, 'gambar-darurat', 10, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Batas pembuatan gambar sementara tercapai. Silakan coba lagi nanti.' });
  }

  const akun = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const token = ((process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_API_KEY || '').trim());
  if (!akun || !token) {
    console.error('GAMBAR: CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN belum terpasang');
    return res.status(503).json({ error: 'Fitur pembuat gambar sedang tidak tersedia. Silakan coba kembali nanti.' });
  }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  const asli = String(body.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (asli.length < 3) return res.status(400).json({ error: 'Deskripsi gambar belum diisi.' });

  const prompt = await siapkanPrompt(asli, 6000);
  const model = (process.env.CLOUDFLARE_T2I_MODEL || '').trim() || MODEL_DEFAULT;
  const sisa = T0 + 55000 - Date.now();
  const hasil = await buatCloudflare(akun, token, model, prompt, Math.max(8000, Math.min(sisa - 1000, 45000)));

  if (hasil.ok) return res.status(200).json({ image: hasil.image, model });
  console.error('GAMBAR gagal: ' + hasil.err);
  if (hasil.ditolak) return res.status(400).json({ error: 'Deskripsi gambar tidak dapat diproses. Silakan ubah deskripsinya, lalu coba kembali.' });
  return res.status(502).json({ error: 'Mohon maaf, gambar belum dapat dibuat saat ini. Silakan coba kembali beberapa saat lagi.' });
}
