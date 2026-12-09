// api/maksud.js - Penentu maksud pengguna (berbasis makna, bukan kata kunci)
// Kirim: { pesan, riwayat:[{r:'user'|'assistant', t:'...'}], adaFoto:bool, dokumen:{nama,jenis}|null, coding:bool }
// Balas: { maksud:{ aksi, cari, coding, format, prompt_gambar, prompt_edit } | null }
// aksi: chat | gambar | edit_foto | file_buat | file_perbaiki | file_tanya
// Kalau penentu gagal atau terlalu lama, balasannya { maksud:null } dan aplikasi memakai cara lama (cadangan).
export const config = { maxDuration: 15 };

const AKSI = ['chat', 'gambar', 'edit_foto', 'file_buat', 'file_perbaiki', 'file_tanya'];
const FORMAT_OK = ['docx', 'pdf', 'xlsx', 'csv', 'txt', 'md', 'html', 'json', 'kode'];

const PROMPT = [
  'Kamu adalah PENENTU MAKSUD untuk sebuah asisten AI. Baca pesan terakhir pengguna beserta konteksnya, lalu putuskan tindakan yang paling tepat.',
  'Jangan menjawab pertanyaan pengguna. Keluarkan HANYA satu objek JSON, tanpa teks lain.',
  '',
  'PILIHAN "aksi":',
  '- "chat": percakapan, tanya-jawab, penjelasan, saran, pendapat, terjemahan, menulis teks yang cukup ditampilkan di layar (puisi, caption, pesan singkat, email singkat), pertanyaan tentang foto yang dikirim, dan semua yang bukan pilihan lain.',
  '- "gambar": pengguna ingin dibuatkan gambar/ilustrasi/foto/logo/poster BARU dari deskripsi. Berlaku walau tidak memakai kata "gambar" (misalnya "aku butuh logo untuk warung kopiku", "kayak apa ya kucing persia di salju? visualkan").',
  '- "edit_foto": HANYA bila ada foto terlampir dan pengguna ingin foto itu DIUBAH (warna, objek, gaya, latar, kualitas). Bila hanya bertanya tentang isi foto, itu "chat".',
  '- "file_buat": pengguna menginginkan hasil berupa FILE yang bisa diunduh atau dicetak/dikirim (surat, laporan, CV, proposal, tabel/Excel, PDF, Word, data, kode sebagai file), baik diminta langsung maupun tersirat (misalnya "aku mau print", "buat versi yang bisa kukirim ke atasan", "jadikan file", "simpan jadi dokumen").',
  '- Permintaan membuat aplikasi, website, editor, atau program lengkap dengan banyak berkas (misalnya "buatkan semua file untuk aplikasi edit foto") adalah "file_buat" dengan format "kode", walaupun mengandung kata kode atau pemrograman.',
  '- "file_perbaiki": HANYA bila ada dokumen terlampir dan pengguna ingin file itu diperiksa, diperbaiki, dirapikan, diubah, dilengkapi, diterjemahkan, atau dibuatkan versi baru.',
  '- "file_tanya": HANYA bila ada dokumen terlampir dan pengguna hanya bertanya, meminta ringkasan, penjelasan, atau analisis isinya tanpa meminta file hasil.',
  '',
  'FIELD LAIN:',
  '- "cari": true bila jawabannya butuh informasi terkini dari internet (berita, skor, harga, kurs, jadwal, cuaca, hasil terbaru, tokoh atau jabatan saat ini, versi terbaru). false untuk pengetahuan umum, kreativitas, kode, dan percakapan biasa.',
  '- "coding": true bila topiknya pemrograman, kode, error/bug, konfigurasi teknis, atau file kode (juga bila dokumen terlampir adalah kode). false selain itu.',
  '- "format": hanya untuk file_buat; salah satu dari docx, pdf, xlsx, csv, txt, md, html, json, kode. Dokumen teks biasa = docx, data bertabel = xlsx, kode = kode. Bila pengguna menyebut format, ikuti. Selain file_buat isi "".',
  '- "prompt_gambar": hanya untuk gambar; deskripsi gambar dalam bahasa Inggris yang jelas dan kaya detail (subjek, suasana, gaya, pencahayaan). Jangan menyuruh ada tulisan di gambar kecuali diminta. Selain gambar isi "".',
  '- "prompt_edit": hanya untuk edit_foto; instruksi edit singkat dan tegas dalam bahasa Inggris. Selain edit_foto isi "".',
  '- "kueri": hanya bila cari=true; kueri pencarian web singkat dan spesifik (maksimal 12 kata) dalam bahasa yang paling cocok. Ubah penanda waktu relatif (kemarin, semalam, minggu ini) menjadi tanggal nyata berdasarkan "Tanggal hari ini", dan ganti kata ganti (dia, klubnya) dengan nama sebenarnya dari riwayat. Selain itu isi "".',
  '- "baru": true HANYA bila pesan terakhir adalah permintaan atau proyek BARU yang berdiri sendiri dan konsepnya berbeda dari berkas atau topik sebelumnya. false bila pengguna melanjutkan, mengubah, memperbaiki, atau merujuk hasil sebelumnya, atau topiknya sama.',
  '- Semua field wajib ada: aksi, cari, coding, format, prompt_gambar, prompt_edit, kueri, baru.',
  '',
  'PEDOMAN:',
  '1. Putuskan dari MAKSUD dan makna kalimat, bukan dari kemunculan kata tertentu. Kata "gambar" atau "file" belum tentu berarti pengguna menginginkannya (misalnya "gambaran umum", "file ini isinya apa?").',
  '2. Perhatikan riwayat: "lanjutkan", "yang tadi", "jadikan itu file", "ubah jadi lebih singkat" merujuk ke percakapan sebelumnya.',
  '3. Bila ragu, pilih "chat". Jangan membuat gambar atau file kecuali maksudnya cukup jelas.',
  '4. Bila tidak ada foto terlampir, jangan pilih edit_foto. Bila tidak ada dokumen terlampir, jangan pilih file_perbaiki atau file_tanya.',
  '5. Bila AI baru menanyakan gambar apa yang diinginkan dan pesan pengguna adalah jawabannya: aksi "gambar".',
  '6. Keluhan atas hasil AI sebelumnya: berkas yang ada -> file_perbaiki; kode atau program -> chat dengan cari=false dan coding=true; gambar buatan AI -> gambar bila diminta ulang; selain itu chat.',
  '',
  'CONTOH (pesan -> JSON):',
  '"gimana cara bikin nasi goreng yang enak?" -> {"aksi":"chat","cari":false,"coding":false,"format":"","prompt_gambar":"","prompt_edit":""}',
  '"bikinin gambar kucing oren tidur di sofa" -> {"aksi":"gambar","cari":false,"coding":false,"format":"","prompt_gambar":"a sleepy orange tabby cat curled up on a cozy sofa, warm afternoon light, soft focus, photorealistic","prompt_edit":""}',
  '"aku butuh logo buat warung kopi, gayanya minimalis" -> {"aksi":"gambar","cari":false,"coding":false,"format":"","prompt_gambar":"minimalist logo for a small coffee shop, simple coffee cup mark, clean lines, flat design, white background","prompt_edit":""}',
  '"buatin surat izin sakit buat anakku, mau aku print" -> {"aksi":"file_buat","cari":false,"coding":false,"format":"docx","prompt_gambar":"","prompt_edit":""}',
  '"bikin daftar belanja bulanan dalam bentuk tabel yang bisa kuedit" -> {"aksi":"file_buat","cari":false,"coding":false,"format":"xlsx","prompt_gambar":"","prompt_edit":""}',
  '"tuliskan puisi pendek tentang hujan" -> {"aksi":"chat","cari":false,"coding":false,"format":"","prompt_gambar":"","prompt_edit":""}',
  '(foto terlampir) "jadiin rambutnya merah" -> {"aksi":"edit_foto","cari":false,"coding":false,"format":"","prompt_gambar":"","prompt_edit":"change the hair color to red, keep everything else the same"}',
  '(foto terlampir) "ini foto apa ya?" -> {"aksi":"chat","cari":false,"coding":false,"format":"","prompt_gambar":"","prompt_edit":""}',
  '(dokumen app.py) "tolong cek semua yang error di file ini dan perbaiki" -> {"aksi":"file_perbaiki","cari":false,"coding":true,"format":"","prompt_gambar":"","prompt_edit":""}',
  '(dokumen laporan.docx) "rangkum isinya dong" -> {"aksi":"file_tanya","cari":false,"coding":false,"format":"","prompt_gambar":"","prompt_edit":""}',
  '(dokumen data.xlsx) "rapikan dan buang baris yang dobel" -> {"aksi":"file_perbaiki","cari":false,"coding":false,"format":"","prompt_gambar":"","prompt_edit":""}',
  '"siapa juara liga inggris semalam?" -> {"aksi":"chat","cari":true,"coding":false,"format":"","prompt_gambar":"","prompt_edit":""}',
  '"kenapa muncul TypeError: x is not a function?" -> {"aksi":"chat","cari":false,"coding":true,"format":"","prompt_gambar":"","prompt_edit":""}',
  '(riwayat: asisten baru menulis surat lamaran) "oke, jadiin file word ya" -> {"aksi":"file_buat","cari":false,"coding":false,"format":"docx","prompt_gambar":"","prompt_edit":""}',
  '"buatkan semua file untuk aplikasi edit foto lengkap dengan fiturnya" -> {"aksi":"file_buat","cari":false,"coding":true,"format":"kode","prompt_gambar":"","prompt_edit":""}',
  '"makasih ya!" -> {"aksi":"chat","cari":false,"coding":false,"format":"","prompt_gambar":"","prompt_edit":""}'
].join('\n');

function tanggalIndo(tz) {
  try { return new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: String(tz || 'Asia/Jakarta') }); } catch (e) { return new Date().toISOString().slice(0, 10); }
}

function ringkas(t, n) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, n); }

// Memastikan hasil penentu masuk akal dan aman. Kalau tidak masuk akal, turunkan ke "chat".
export function bersihkanMaksud(m, konteks) {
  if (!m || typeof m !== 'object') return null;
  const k = konteks || {};
  let aksi = AKSI.includes(m.aksi) ? m.aksi : 'chat';
  if (aksi === 'edit_foto' && !k.adaFoto) aksi = 'chat';
  if ((aksi === 'file_perbaiki' || aksi === 'file_tanya') && !k.adaDokumen) aksi = 'chat';
  let format = ringkas(m.format, 10).toLowerCase();
  if (!FORMAT_OK.includes(format)) format = '';
  if (aksi !== 'file_buat') format = '';
  let promptGambar = aksi === 'gambar' ? ringkas(m.prompt_gambar, 800) : '';
  let promptEdit = aksi === 'edit_foto' ? ringkas(m.prompt_edit, 500) : '';
  if (promptGambar.length < 3) promptGambar = '';
  if (promptEdit.length < 3) promptEdit = '';
  const cari = (aksi === 'gambar' || aksi === 'edit_foto') ? false : m.cari === true;
  const kueri = cari ? ringkas(m.kueri, 200) : '';
  return { aksi, cari, coding: m.coding === true, format, prompt_gambar: promptGambar, prompt_edit: promptEdit, kueri, baru: m.baru === true };
}

function ambilJSON(teks) {
  const s = String(teks || '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
}

async function tanya(url, key, model, pesanUser, tmo, json) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), tmo);
  try {
    const body = { model, messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: pesanUser }], temperature: 0, max_tokens: 320 };
    if (json) body.response_format = { type: 'json_object' };
    const r = await fetch(url, { method: 'POST', signal: c.signal, headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key }, body: JSON.stringify(body) });
    clearTimeout(t);
    if (!r.ok) return '';
    const d = await r.json();
    return d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || '';
  } catch (e) { clearTimeout(t); return ''; }
}

export async function tentukanMaksud(input) {
  const x = input || {};
  const konteks = { adaFoto: x.adaFoto === true, adaDokumen: !!(x.dokumen && x.dokumen.nama), menungguGambar: x.menungguGambar === true };
  const riwayat = (Array.isArray(x.riwayat) ? x.riwayat : []).slice(-3)
    .map(h => (h && h.r === 'assistant' ? 'Asisten: ' : 'Pengguna: ') + ringkas(h && h.t, 220)).join('\n');
  const pesan = [
    'Konteks:',
    '- Foto terlampir: ' + (konteks.adaFoto ? 'ya' : 'tidak'),
    '- Dokumen terlampir: ' + (konteks.adaDokumen ? 'ya (nama: ' + ringkas(x.dokumen.nama, 80) + ', jenis: ' + ringkas(x.dokumen.jenis || 'berkas', 20) + ')' : 'tidak'),
    '- Halaman coding aktif: ' + (x.coding === true ? 'ya' : 'tidak'),
    '- AI baru saja menanyakan gambar apa yang diinginkan: ' + (konteks.menungguGambar ? 'ya' : 'tidak'),
    'Tanggal hari ini: ' + tanggalIndo(x.tz),
    riwayat ? 'Riwayat singkat:\n' + riwayat : 'Riwayat singkat: (kosong)',
    'Pesan terakhir pengguna:',
    '"""' + ringkas(x.pesan, 700) + '"""'
  ].join('\n');

  const daftar = [];
  const groq = (process.env.GROQ_API_KEY || '').trim();
  if (groq) {
    daftar.push(['https://api.groq.com/openai/v1/chat/completions', groq, 'llama-3.1-8b-instant', 2600, true]);
    daftar.push(['https://api.groq.com/openai/v1/chat/completions', groq, 'llama-3.3-70b-versatile', 3200, true]);
  }
  const cfA = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const cfT = (process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_API_KEY || '').trim();
  if (cfA && cfT) daftar.push(['https://api.cloudflare.com/client/v4/accounts/' + cfA + '/ai/v1/chat/completions', cfT, '@cf/meta/llama-3.3-70b-instruct-fp8-fast', 3500, false]);

  for (const [url, key, model, tmo, json] of daftar) {
    const teks = await tanya(url, key, model, pesan, tmo, json);
    const hasil = bersihkanMaksud(ambilJSON(teks), konteks);
    if (hasil) return hasil;
  }
  return null;
}

const _hits = globalThis.__rlMaksud || (globalThis.__rlMaksud = new Map());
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

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ maksud: null });
  if (terlaluBanyak(req, 90, 10 * 60 * 1000)) return res.status(200).json({ maksud: null });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  if (!String(body.pesan || '').trim()) return res.status(200).json({ maksud: null });
  try {
    const maksud = await tentukanMaksud(body);
    return res.status(200).json({ maksud });
  } catch (e) {
    void 0;
    return res.status(200).json({ maksud: null });
  }
}
