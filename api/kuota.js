// api/kuota.js - Pembatas pemakaian harian per pengguna.
//
// Dipakai oleh chat.js, edit.js, gambar.js:  const k = await cekKuota(req, 'gambar');  ->  { ok, pesan }
// Sekaligus melayani endpoint /api/kuota (untuk aplikasi versi lama):  POST { "jenis": "gambar" }  ->  { ok, pesan }
//
// Cara kerja:
//  - Pengguna yang sudah login dikenali dari token Firebase (header Authorization: Bearer ...), diverifikasi tanpa library tambahan.
//  - Pengguna yang belum login (tamu) dihitung per alamat IP dengan batas lebih kecil.
//  - Penghitung disimpan di Upstash Redis bila variabel UPSTASH_REDIS_REST_URL dan UPSTASH_REDIS_REST_TOKEN terpasang
//    (akurat dan tahan restart). Tanpa itu, penghitung disimpan di memori fungsi: tetap berjalan, tetapi bisa
//    kembali ke nol saat fungsi Vercel restart, jadi batasnya kurang ketat.
//  - Batas TOTAL semua pengguna melindungi jatah gratis Cloudflare Workers AI (10.000 Neuron per hari).
import crypto from 'node:crypto';

const PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || 'fahri-assistant').trim();

// ====== ATUR BATAS DI SINI (jumlah permintaan per hari, 0 = tanpa batas) ======
const BATAS = {
  masuk: { chat: 150, edit: 5, gambar: 10 },  // pengguna yang sudah login (reset tengah malam WIB)
  tamu:  { chat: 30,  edit: 1, gambar: 2 }    // belum login, dihitung per IP
};
// Batas gabungan semua pengguna (reset 00:00 UTC, sama dengan jatah harian Cloudflare)
const BATAS_TOTAL = { chat: 0, edit: 60, gambar: 120 };
// ===========================================================================

const NAMA = { chat: 'percakapan', edit: 'edit foto', gambar: 'pembuatan gambar' };

const hariWIB = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const hariUTC = () => new Date(Date.now()).toISOString().slice(0, 10);

// ---------- Penghitung ----------
const mem = globalThis.__kuotaMem || (globalThis.__kuotaMem = new Map());

async function tambah(kunci) {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const tok = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (url && tok) {
    try {
      const r = await fetch(url + '/pipeline', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify([['INCR', kunci], ['EXPIRE', kunci, 172800]])
      });
      const j = await r.json();
      const n = Array.isArray(j) && j[0] && j[0].result;
      if (typeof n === 'number') return n;
      void 0;
    } catch (e) {
      void 0;
    }
  }
  const n = (mem.get(kunci) || 0) + 1;
  mem.set(kunci, n);
  if (mem.size > 5000) {
    const a = hariWIB(), b = hariUTC();
    for (const k of mem.keys()) { if (!k.endsWith(a) && !k.endsWith(b)) mem.delete(k); }
  }
  return n;
}

// ---------- Verifikasi token login Firebase ----------
let cacheCert = { t: 0, certs: null };
async function ambilCert() {
  if (cacheCert.certs && Date.now() - cacheCert.t < 3600 * 1000) return cacheCert.certs;
  const r = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!r.ok) throw new Error('sertifikat Google: ' + r.status);
  cacheCert = { t: Date.now(), certs: await r.json() };
  return cacheCert.certs;
}
const b64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

async function uidDariToken(req) {
  const h = String((req.headers && (req.headers.authorization || req.headers.Authorization)) || '');
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const p = m[1].trim().split('.');
  if (p.length !== 3) return null;
  try {
    const head = JSON.parse(b64u(p[0]).toString('utf8'));
    const pay = JSON.parse(b64u(p[1]).toString('utf8'));
    if (head.alg !== 'RS256' || !head.kid) return null;
    const now = Math.floor(Date.now() / 1000);
    if (pay.aud !== PROJECT_ID || pay.iss !== 'https://securetoken.google.com/' + PROJECT_ID) return null;
    if (!pay.sub || typeof pay.exp !== 'number' || pay.exp < now || (pay.iat && pay.iat > now + 300)) return null;
    const pem = (await ambilCert())[head.kid];
    if (!pem) return null;
    const sah = crypto.createVerify('RSA-SHA256').update(p[0] + '.' + p[1]).verify(pem, b64u(p[2]));
    return sah ? String(pay.sub) : null;
  } catch (e) {
    void 0;
    return null;
  }
}

function ipDari(req) {
  const xf = req.headers && req.headers['x-forwarded-for'];
  return String(xf || (req.socket && req.socket.remoteAddress) || '?').split(',')[0].trim();
}

// ---------- Fungsi utama ----------
export async function cekKuota(req, jenis) {
  jenis = String(jenis || 'chat').toLowerCase().replace(/[^a-z]/g, '') || 'chat';
  const uid = await uidDariToken(req);
  const tabel = uid ? BATAS.masuk : BATAS.tamu;
  const maks = jenis in tabel ? tabel[jenis] : tabel.chat;
  const id = uid ? 'u' + uid : 'ip' + ipDari(req).replace(/[^0-9a-fA-F:.]/g, '');
  const nama = NAMA[jenis] || jenis;

  if (maks > 0) {
    const n = await tambah('k:' + jenis + ':' + id + ':' + hariWIB());
    if (n > maks) {
      return {
        ok: false,
        pesan: 'Batas ' + nama + ' hari ini sudah tercapai (' + maks + ' per hari). ' +
          (uid ? 'Silakan coba lagi besok.' : 'Masuk ke akun Anda untuk mendapat batas yang lebih besar, atau coba lagi besok.')
      };
    }
  }

  const total = BATAS_TOTAL[jenis] || 0;
  if (total > 0) {
    const t = await tambah('k:' + jenis + ':semua:' + hariUTC());
    if (t > total) {
      return { ok: false, pesan: 'Layanan ' + nama + ' sedang ramai dan batas harian layanan sudah tercapai. Silakan coba lagi besok.' };
    }
  }
  return { ok: true };
}

// Pengenal pengguna untuk fitur lain (misalnya memori agent): 'u<uid>' bila login, 'ip<alamat>' bila tamu.
export async function idPengguna(req) {
  const uid = await uidDariToken(req);
  return uid ? 'u' + uid : 'ip' + ipDari(req).replace(/[^0-9a-fA-F:.]/g, '');
}

// ---------- Endpoint /api/kuota (kompatibel dengan aplikasi versi lama) ----------
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, pesan: 'Metode permintaan tidak valid.' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const k = await cekKuota(req, (body && body.jenis) || 'chat');
  return res.status(200).json({ ok: !!k.ok, pesan: k.pesan || '' });
}
