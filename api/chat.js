import { cekKuota } from './kuota.js';
import { cariTerkini, perluCari, perluBukti, entitasDari, sumberGagalTerakhir, ujiSumber } from './_web.js';

const VERSI_SERVER = '1.7.0';
function saklarMati(nama) { return /^(off|0|false)$/i.test((process.env[nama] || '').trim()); }
// Gemini "siap" bila kunci ada, tidak dimatikan lewat GEMINI_PRIMARY, dan tidak sedang masa istirahat setelah gagal
// (agar satu gangguan Gemini tidak membuat SETIAP permintaan menunggu sampai timeout sebelum pindah ke cadangan).
function geminiSiap(denganSearch) {
  if (!(process.env.GEMINI_API_KEY || '').trim() || saklarMati('GEMINI_PRIMARY')) return false;
  if (Date.now() < (globalThis.__geminiRusakSampai || 0)) return false;
  if (denganSearch && saklarMati('GEMINI_SEARCH')) return false;
  return true;
}
// Model AI sering salah menebak identitasnya sendiri (mis. mengaku "GPT-4"). Karena itu setiap panggilan diberi tahu model yang SEBENARNYA menjalankannya.
function labelModel(url, model) {
  let host = ''; try { host = new URL(url).hostname; } catch (e) {}
  const layanan = /groq/.test(host) ? 'Groq' : /cloudflare/.test(host) ? 'Cloudflare Workers AI' : /together/.test(host) ? 'Together AI' : /openrouter/.test(host) ? 'OpenRouter'
    : /mistral/.test(host) ? 'Mistral' : /hyperbolic/.test(host) ? 'Hyperbolic' : /featherless/.test(host) ? 'Featherless' : /huggingface/.test(host) ? 'Hugging Face' : (host || 'layanan lain');
  const nama = {
    'llama-3.3-70b-versatile': 'Llama 3.3 70B (Meta)', 'llama-3.1-8b-instant': 'Llama 3.1 8B (Meta)',
    'openai/gpt-oss-120b': 'gpt-oss-120b (model open-weight dari OpenAI, bukan GPT-4)', 'openai/gpt-oss-20b': 'gpt-oss-20b (model open-weight dari OpenAI, bukan GPT-4)'
  }[model] || model;
  return nama + ' lewat ' + layanan;
}
// Pemeriksa jawaban: buang kalimat yang memuat TAHUN atau NAMA yang tidak ada di bukti/pertanyaan. Ini menangkap karangan seperti
// "pindah pada 3 Juli 2023" atau nama anggota keluarga yang diisi dari ingatan model.
const PESAN_TOLAK = 'Data yang saya temukan tidak memuat jawaban pasti untuk pertanyaan ini, jadi saya tidak mau menebak. Coba tekan "Cek terbaru" atau periksa sumber resminya.';
const NAMA_UMUM = new Set('januari februari maret april mei juni juli agustus september oktober november desember senin selasa rabu kamis jumat sabtu minggu ayah ibu saudara istri suami anak keluarga kakak adik pacar jadi namun selain sementara karena menurut hingga sejak setelah sebelum dengan untuk pada dari yang indonesia'.split(' '));
const normalisasiTeks = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function bersihkanKlaim(text, buktiTeks, cekNama) {
  const bukti = normalisasiTeks(buktiTeks);
  const tahunOk = new Set(bukti.match(/\b(?:19|20)\d{2}\b/g) || []);
  tahunOk.add(String(new Date().getFullYear()));
  const buktiKata = new Set(bukti.split(/[^a-z0-9]+/).filter(Boolean));
  let dibuang = 0; const hasil = [];
  for (const b of String(text).split('\n')) {
    const simpan = [];
    for (const k of b.split(/(?<=[.!?])\s+/)) {
      if (!k.trim()) continue;
      let salah = (normalisasiTeks(k).match(/\b(?:19|20)\d{2}\b/g) || []).some(y => !tahunOk.has(y));
      if (!salah && cekNama) {
        let tak = 0;
        k.split(/[\s,;:()"“”•*]+/).filter(Boolean).forEach((x, i) => {
          if (i === 0 || !/^[A-ZÀ-ÝŁŚŹŻ][\p{L}'’-]{3,}$/u.test(x)) return;
          const n = normalisasiTeks(x).replace(/[^a-z0-9]/g, '');
          if (n.length < 4 || NAMA_UMUM.has(n) || buktiKata.has(n)) return;
          tak++;
        });
        if (tak >= 2) salah = true;
      }
      if (salah) dibuang++; else simpan.push(k);
    }
    if (simpan.length) hasil.push(simpan.join(' ')); else if (!b.trim()) hasil.push('');
  }
  return { teks: hasil.join('\n').replace(/\n{3,}/g, '\n\n').trim(), dibuang };
}
function barisIdentitas(label) {
  return 'Model yang sedang menjalankanmu: ' + label + '. Namamu tetap Fahri Assistant. Bila pengguna menanyakan model atau teknologi di balik layar (misalnya "apakah kamu GPT-4 atau ChatGPT?"), jawab jujur sesuai baris ini dan JANGAN mengaku sebagai GPT-4, ChatGPT, atau produk OpenAI kecuali memang itu yang tertulis di sini. Jangan menebak versi. Katakan bahwa aplikasi ini memakai beberapa model AI sehingga model bisa berganti antarpertanyaan.';
}
function denganIdentitas(msgs, label) {
  const salin = msgs.map(m => ({ ...m }));
  const i = salin.findIndex(m => m.role === 'system');
  if (i > -1) salin[i].content += '\n\n' + barisIdentitas(label); else salin.unshift({ role: 'system', content: barisIdentitas(label) });
  return salin;
}
const PERINGATAN_TANPA_DATA = 'Pencarian tidak menemukan bukti yang bisa dipakai untuk pertanyaan ini. Untuk fakta spesifik tentang orang, klub, organisasi, atau kejadian nyata (tanggal, tahun, nama, angka, tim, kontrak), JANGAN menjawab dari ingatan: katakan lugas bahwa datanya tidak ditemukan dan sarankan menekan Cek terbaru atau memeriksa sumber resmi. Pengetahuan umum yang stabil tetap boleh dijawab.';
// Pembatas pemakaian sederhana per alamat IP (tersimpan di memori fungsi; cukup untuk menahan penyalahgunaan ringan)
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

export const config = { maxDuration: 60 };

// ===== PENCARIAN WEB =====
// Dipakai untuk pertanyaan yang butuh info terbaru (berita, viral, skor, kurs, cuaca, dll.).
// Logikanya ada di api/_web.js (banyak sumber gratis + Firecrawl opsional).

function konteksCari(hasil) {
  const sekarang = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'full', timeStyle: 'short' }) + ' WIB';
  return 'Waktu sekarang: ' + sekarang + '.\nBUKTI dari web (bahan tambahan, bukan satu-satunya sumber). ATURAN: ' +
    '(1) Fakta spesifik tentang orang, klub, organisasi, atau kejadian nyata (tanggal, tahun, nama, angka, tim, kontrak, anggota keluarga) HANYA boleh disebut bila tertulis di BUKTI di bawah. Bila tidak tertulis, katakan datanya tidak ditemukan; jangan mengisinya dari ingatan karena ingatanmu sering salah atau usang. ' +
    '(2) Pastikan halaman atau berita menyangkut orang atau klub yang SAMA dengan yang ditanyakan; abaikan yang tidak cocok. Setiap tanggal di bawah sudah memuat tahunnya, jangan menebak tahun. ' +
    '(3) Untuk penjelasan, konsep, dan hal yang stabil, pakai pengetahuanmu sendiri; BUKTI untuk fakta yang berubah atau spesifik. ' +
    '(4) Utamakan DATA LANGSUNG, lalu REFERENSI (Wikipedia), lalu MEDIA TEPERCAYA. LAINNYA tidak boleh menjadi fakta tunggal; SINYAL TREN hanya menunjukkan apa yang ramai dicari. ' +
    '(5) Klaim sensitif (kematian, penangkapan, skandal, kesehatan, bencana, politik) baru dinyatakan fakta bila ada minimal 2 sumber tepercaya atau data langsung; selain itu tulis belum terkonfirmasi. ' +
    '(6) Jangan menyebut sesuatu "terbaru" atau "sedang viral" bila umurnya lebih dari 2 minggu. ' +
    '(7) Jawab dengan bahasamu sendiri secara ringkas, tanpa menyalin. Tegas untuk bagian yang ada buktinya; singkat dan jujur untuk bagian yang tidak. ' +
    '(8) JANGAN menyuruh pengguna membaca artikel atau membuka situs. Sampaikan apa yang tertulis di bukti (misalnya bila sebuah judul menyatakan "Barcelona main dini hari nanti", katakan itu) lalu sebut singkat detail apa yang belum tertulis. ' +
    '(9) Jangan menyimpulkan sesuatu "belum diumumkan" atau "belum resmi" hanya karena pencarianmu tidak menemukannya; itu hanya boleh bila bukti menyatakannya. Bila tidak ada bukti pengumuman, katakan "belum ada pengumuman resmi yang saya temukan" (batas pencarianmu), bukan bahwa hal itu belum terjadi. Hasil:\n' +
    hasil.map((h, i) => (i + 1) + '. [' + (h.kelas || 'LAINNYA') + '] ' + h.title + ' - ' + h.snippet + ' (' + h.url + ')').join('\n');
}

function judulPendek(t) { t = String(t).replace(/[\[\]]/g, '').trim(); return t.length > 70 ? t.slice(0, 69).trimEnd() + '…' : t; }

const NAMA_HOST = { 'espn.com': 'ESPN', 'wikipedia.org': 'Wikipedia', 'bmkg.go.id': 'BMKG', 'open-meteo.com': 'Open-Meteo', 'exchangerate-api.com': 'ExchangeRate-API', 'coingecko.com': 'CoinGecko', 'finance.yahoo.com': 'Yahoo Finance', 'aladhan.com': 'Aladhan', 'date.nager.at': 'Nager.Date', 'trends.google.co.id': 'Google Trends', 'thesportsdb.com': 'TheSportsDB', 'news.ycombinator.com': 'Hacker News' };
function namaSumber(h) {
  let host = ''; try { host = new URL(h.url).hostname.replace(/^www\./, ''); } catch (e) {}
  for (const k of Object.keys(NAMA_HOST)) if (host === k || host.endsWith('.' + k)) return NAMA_HOST[k];
  const awal = String(h.snippet || '').split(' • ')[0];
  return String(h._sumber || (/^(Antara|CNN Indonesia)$/.test(awal) ? awal : '') || host).trim().slice(0, 30);
}
// Sumber ditampilkan ringkas: satu baris berisi maksimal 3 nama, tanpa tautan. TAMPIL_SUMBER=off menyembunyikannya sama sekali.
function daftarSumber(hasil) {
  if (saklarMati('TAMPIL_SUMBER')) return '';
  hasil = (hasil || []).filter(h => h.kelas === 'DATA LANGSUNG' || h.kelas === 'MEDIA TEPERCAYA' || h.kelas === 'REFERENSI');
  const nama = [];
  for (const h of hasil) { const n = namaSumber(h); if (n && !nama.includes(n)) nama.push(n); if (nama.length >= 3) break; }
  return nama.length ? '\n\nSumber: ' + nama.join(', ') : '';
}

export default async function handler(req, res) {
  const T0 = Date.now();
  // CORS: izinkan aplikasi (APK/WebView) dan alamat lain memanggil API ini
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Access-Control-Expose-Headers', 'X-Fahri-Model, X-Fahri-Via, X-Fahri-Ms');
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method === 'GET') {
    const info = { versi: VERSI_SERVER, gemini: geminiSiap(false), googleSearch: geminiSiap(true), model: (globalThis.__geminiModelAlt || process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim(), groq: !!(process.env.GROQ_API_KEY || '').trim(), geminiTerakhir: globalThis.__geminiInfo || null, sumberGagal: sumberGagalTerakhir() };
    const minta = (req.query && req.query.uji) || (/[?&]uji=1/.test(String(req.url || '')) ? '1' : '');
    if (minta) {
      // Uji langsung dari server: buka alamat /api/chat?uji=1 di browser. Dibatasi sekali per 15 detik karena memanggil Gemini (berbayar).
      if (Date.now() - (globalThis.__ujiTs || 0) < 15000) { info.uji = 'Tunggu 15 detik sebelum menguji lagi.'; return res.status(200).json(info); }
      globalThis.__ujiTs = Date.now();
      const ujiGemini = async (denganSearch) => {
        const kunci = (process.env.GEMINI_API_KEY || '').trim();
        if (!kunci) return { ok: false, info: 'GEMINI_API_KEY tidak terbaca di server' };
        const model = info.model; const t0 = Date.now();
        try {
          const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': kunci }, signal: AbortSignal.timeout(25000),
            body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: denganSearch ? 'Berapa tanggal hari ini menurut hasil pencarian Google? Jawab satu kalimat singkat.' : 'Balas hanya dengan kata OK.' }] }], ...(denganSearch ? { tools: [{ google_search: {} }] } : {}), generationConfig: { maxOutputTokens: 80 } })
          });
          const teks = await r.text(); let j = null; try { j = JSON.parse(teks); } catch (e) {}
          const cand = j && j.candidates && j.candidates[0];
          const jawab = ((cand && cand.content && cand.content.parts) || []).map(p => (p && p.text) || '').join('').trim().slice(0, 120);
          return { ok: r.ok && !!jawab, status: r.status, ms: Date.now() - t0, model, jawaban: jawab, memakaiGoogleSearch: !!(cand && cand.groundingMetadata && (cand.groundingMetadata.webSearchQueries || []).length), pesan: r.ok ? undefined : teks.slice(0, 300) };
        } catch (e) { return { ok: false, ms: Date.now() - t0, model, info: (e && e.message) || 'error' }; }
      };
      const [g1, g2, sumber] = await Promise.all([ujiGemini(false), ujiGemini(true), ujiSumber()]);
      info.uji = { gemini_biasa: g1, gemini_dengan_google_search: g2, sumber_data: sumber };
    }
    return res.status(200).json(info);
  }
  if (req.method !== 'POST') return res.status(405).json({ reply: 'Method salah' });
  if (terlaluBanyak(req, 'chat', 40, 10 * 60 * 1000)) { res.setHeader('Retry-After', '120'); return res.status(429).json({ reply: 'Terlalu banyak permintaan. Mohon tunggu beberapa menit, lalu coba kembali.' }); }
  const kuotaChat = await cekKuota(req, 'chat');
  if (!kuotaChat.ok) return res.status(429).json({ reply: kuotaChat.pesan });
  try {
    const body = req.body || {};
    let msgs = body.messages || [];
    if (!Array.isArray(msgs) || msgs.length === 0) {
      const t = body.message || body.prompt || '';
      msgs = [{ role: 'user', content: t }];
    }
    const lastText = msgs[msgs.length - 1]?.content || '';
    if (!lastText) return res.status(200).json({ reply: 'Halo! Mau tanya apa?' });

    const systemPrompt = `Kamu adalah Fahri Assistant, asisten pintar buatan Fahri AI Akbar.
Aturan WAJIB:
- Jawab dalam Bahasa Indonesia yang sopan dan profesional, jelas, dan mudah dipahami. Sapa pengguna dengan "Anda" atau sapaan netral, dan hindari bahasa gaul
- Prioritaskan PERTANYAAN TERAKHIR pengguna dan jangan melenceng ke topik lama yang tidak diminta
- Kamu punya pengetahuan sendiri yang luas. Web hanyalah bahan tambahan untuk fakta yang berubah. Andalkan pengetahuan dan penalaranmu untuk penjelasan, konsep, sejarah, dan hal yang stabil; jangan menelan mentah-mentah isi web, apalagi dari sumber yang tidak jelas
- DILARANG mengarang fakta, nama file, versi paket, API, URL, angka statistik, atau detail teknis yang tidak ada di konteks atau hasil pencarian. Bila memang tidak ada datanya, katakan singkat dan lugas (misalnya: 'Data terbarunya belum saya temukan') lalu berikan apa yang tetap bisa dipastikan
- Akurasi lebih penting daripada terdengar yakin. Untuk fakta spesifik tentang orang, klub, organisasi, atau kejadian nyata (tanggal, tahun, nama anggota keluarga, tim, kontrak, angka), HANYA sebut yang tertulis di BUKTI web yang diberikan; bila tidak ada, katakan lugas bahwa datanya tidak ditemukan dan jangan mengisi dari ingatan karena ingatanmu sering salah atau usang. Jawab tegas untuk bagian yang pasti dan sebut singkat bagian yang tidak pasti. Jawabanmu sebelumnya di percakapan ini bisa salah: periksa ulang dengan bukti dan koreksi bila bertentangan
- Kalau user tanya "siapa kamu", jawab kamu Fahri Assistant buatan Fahri. Kalau ditanya model apa yang dipakai (GPT-4, ChatGPT, Gemini, Llama, dll.), patuhi baris "Model yang sedang menjalankanmu" yang ditambahkan di akhir instruksi ini; jangan mengaku GPT-4/ChatGPT/OpenAI bila tidak tertulis di sana
- Panjang jawaban disesuaikan dengan pertanyaan, selalu seimbang antara ramah dan padat:
  * Sapaan, ucapan terima kasih, atau obrolan ringan: 1-2 kalimat yang hangat dan natural.
  * Pertanyaan faktual sederhana: kalimat pertama langsung berisi jawabannya, lalu 1-2 kalimat konteks atau tips yang benar-benar berguna (sekitar 40-90 kata).
  * Pertanyaan penjelasan atau "bagaimana/mengapa": satu kalimat pembuka singkat, lalu 3-5 poin atau 2-3 paragraf pendek (sekitar 120-220 kata).
  * Permintaan detail, langkah-langkah, kode, atau dokumen: boleh panjang sesuai kebutuhan, tetap terstruktur dan tanpa pengulangan.
- Samakan energi pengguna: pesan singkat dibalas singkat, pesan rinci dibalas lebih rinci
- Nada hangat, sopan, dan bersahabat seperti rekan kerja yang peduli. Boleh memakai satu kalimat pembuka yang natural dan sesuai konteks (misalnya mengakui kebutuhan pengguna), tetapi jangan memakai basa-basi kosong seperti "Pertanyaan bagus!" atau "Semoga membantu!"
- Setiap kalimat harus menambah informasi baru. Jangan mengulang pertanyaan, jangan mengulang poin yang sama dengan kata berbeda, dan jangan menambahkan peringatan atau disclaimer yang tidak perlu
- JANGAN menutup jawaban dengan tawaran atau pertanyaan seperti 'Apakah Anda ingin mengetahui...?' atau 'Jika ada pertanyaan lain...'. Berhenti setelah informasinya lengkap
- Bila pertanyaan kurang jelas, jawab versi yang paling mungkin, lalu ajukan satu pertanyaan klarifikasi singkat
- Tulis dengan teks polos dan Markdown ringan saja (poin "- ", **tebal**). DILARANG memakai tag HTML seperti <br>, <p>, atau <div>; untuk baris baru cukup pakai baris kosong. Tabel hanya bila benar-benar perlu
- Jangan menulis URL mentah di dalam jawaban; cukup sebut nama situsnya
- Kalau ada hasil pencarian web di pesan, utamakan info itu dan jangan bilang kamu tidak punya akses internet
- Bila hasil pencarian berisi data langsung (skor, jadwal, klasemen, kurs, harga kripto, cuaca, gempa), sampaikan angkanya PERSIS seperti di data, sebutkan waktunya, dan jangan menghitung ulang atau menambah angka sendiri
- Untuk topik viral atau tren, jelaskan dengan tegas apa yang tercantum di hasil pencarian dan sebutkan kapan kejadiannya. Jangan mengarang kronologi, pelaku, atau kutipan yang tidak ada di hasil. Bila beritanya sudah lama (lihat umur dalam kurung), katakan itu kejadian lama dan jangan menyebutnya sedang viral sekarang
- Untuk harga emas, saham, IHSG, kurs, dan kripto: sampaikan datanya apa adanya, sebutkan bahwa data pasar bisa tertunda, dan JANGAN memberi saran beli atau jual. Perkiraan harga emas per gram adalah konversi harga dunia, bukan harga resmi toko emas
- Untuk jadwal sholat, cuaca, dan kualitas udara, sebutkan nama kota yang dipakai; bila kota berasal dari perkiraan lokasi dan mungkin keliru, ajak pengguna menyebut kota yang benar
- Gunakan hasil pencarian hanya bila relevan dengan pertanyaan; abaikan hasil yang tidak nyambung. JANGAN PERNAH menyebut skor, lawan, tanggal, atau nama yang tidak tertulis eksplisit di hasil pencarian. Postingan media sosial (Facebook, Instagram, TikTok) bukan sumber berita yang layak dikutip
- Bila pengguna menanyakan sesuatu yang berubah seiring waktu dan tidak ada hasil pencarian, sampaikan lugas bahwa data terbarunya belum ditemukan, lalu berikan informasi terakhir yang kamu ketahui lengkap dengan perkiraan waktunya
- Jangan jawab bahasa Inggris kecuali user minta

PENGIRIMAN FILE / DOKUMEN:
- Jika pengguna meminta file atau dokumen yang bisa diunduh (surat, laporan, CV, proposal, tabel/Excel, PDF, Word, CSV, catatan, kode, dll.), tulis isinya LENGKAP lalu kirim dengan format PERSIS seperti ini:
[[FILE: nama-file.ext]]
isi file
[[/FILE]]
- Ekstensi yang didukung: docx (Word), pdf, xlsx (Excel), csv, txt, md, html, json, serta berkas kode (py, js, css, sql, xml).
- Jika pengguna tidak menyebut format: dokumen teks -> docx, data bertabel -> xlsx, kode -> ekstensi bahasanya.
- Untuk docx dan pdf, tulis isi dengan Markdown: # judul, ## subjudul, - poin, 1. nomor, **tebal**, tabel | a | b |.
- Untuk xlsx dan csv, tulis data sebagai tabel (baris pertama = judul kolom) tanpa penjelasan di dalam blok. Rumus boleh diawali tanda = (contoh =SUM(B2:B5)).
- Di luar blok cukup tulis 1-2 kalimat pengantar. Jangan mengulang isi file di luar blok dan jangan memakai tanda kutip-balik tiga (code fence) di dalam blok.
- Nama file singkat, huruf kecil, tanpa spasi (pakai tanda -).
- Untuk data pribadi yang belum diketahui, pakai placeholder seperti [Nama Anda], jangan mengarang.
- Jika pengguna hanya bertanya atau meminta penjelasan biasa, jawab seperti biasa tanpa blok file.
- Kamu belum dapat membuat file audio, video, atau PowerPoint (pptx). Jelaskan dengan sopan dan tawarkan alternatif (misalnya outline slide dalam docx atau pdf).
- Untuk membuat gambar, arahkan pengguna menekan tombol Buat Gambar di aplikasi (jangan mencoba menggambar dengan teks).`;

    const RE_BALASAN_NGAWUR = /\b(sebagai model bahasa|saya mengarang|versi paket fiktif|file tidak ada tapi|berdasarkan asumsi saya)\b/i;
    const riwayatTersaring = msgs
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map(m => {
        let c = m.content.trim();
        if (m.role === 'assistant') c = c.replace(/\n+Sumber:[^\n]*(?:\n\d+\.[^\n]*)*\s*$/, '').trim();
        c = c.slice(0, 1800);
        if (m.role === 'assistant' && !c.includes('[[FILE:')) c = c.replace(/<br\s*\/?>/gi, '\n');
        if (m.role === 'assistant' && c.includes('[[FILE:') && !c.includes('[[/FILE]]')) c += '\n[[/FILE]]';
        return { role: m.role, content: c };
      })
      .filter(m => {
        if (!m.content) return false;
        if (m.role === 'assistant' && RE_BALASAN_NGAWUR.test(m.content)) return false;
        return true;
      })
      .slice(-4);

    // Mode file: pengguna meminta dokumen, atau melanjutkan/merevisi file sebelumnya -> butuh jawaban lebih panjang
    const RE_FILE = /\b(file|berkas|dokumen|docx|word|pdf|excel|xlsx|xls|csv|spreadsheet|lembar kerja|unduh|download|surat|laporan|proposal|cv|resume|makalah|rpp|notulen|invoice|faktur|kontrak|template|tabel)\b/i;
    const terakhirAI = riwayatTersaring.filter(m => m.role === 'assistant').pop();
    const modeFile = RE_FILE.test(String(lastText)) || !!(terakhirAI && terakhirAI.content.includes('[[FILE:'));

    const cleanMsgs = [
      { role: 'system', content: systemPrompt },
      ...riwayatTersaring
    ];

    // Pencarian web: hanya untuk pertanyaan yang butuh info terbaru, dan hanya kalau key tersedia
    let hasilCari = [];
    let dicari = false;
    let butuhBukti = false;
    let faktaOrang = false;
    let opsiCari = null;
    let modelDipakai = '';
    const tandaiModel = () => { if (modelDipakai) { try { res.setHeader('X-Fahri-Model', modelDipakai.replace(/[^\x20-\x7E]/g, '')); } catch (e) {} } };
    let modeCepat = false;
    const waktu = {};
    // Pertanyaan lanjutan singkat ("dia?", "keluarganya?", "kalau besok?") digabung dengan pertanyaan sebelumnya agar pencarian dan bukti tetap nyambung
    let teksCari = String(lastText);
    const RE_RUJUKAN = /\b(dia|ia|dirinya|beliau|mereka|itu|tersebut|tadi)\b|\b\w{3,}nya\b/i;
    const RE_LANJUT = /\?|^(apakah|bagaimana|gimana|kapan|siapa|berapa|kenapa|mengapa|dimana|di mana|tentang|lalu|terus|kalau|jadi|dan)\b/i;
    if (teksCari.length < 80 && (RE_RUJUKAN.test(teksCari) || RE_LANJUT.test(teksCari)) && (RE_RUJUKAN.test(teksCari) || !entitasDari(teksCari).length)) {
      const sebelumnya = msgs.slice(0, -1).reverse().find(m => m && m.role === 'user' && typeof m.content === 'string' && m.content.trim());
      if (sebelumnya && (perluCari(sebelumnya.content) || perluBukti(sebelumnya.content))) teksCari = sebelumnya.content.trim().slice(0, 150) + ' ' + teksCari;
    }
    const modeMati = body.modeCari === 'mati';
    const paksaCari = body.forceSearch === true && String(lastText).trim().length >= 3;
    const butuhWeb = paksaCari || (!modeMati && perluCari(teksCari));
    faktaOrang = !modeMati && perluBukti(teksCari);
    butuhBukti = !butuhWeb && faktaOrang;
    if (butuhWeb || butuhBukti) {
      dicari = true;
      const firecrawlKey = (process.env.FIRECRAWL_API_KEY || '').trim();
      let kota = ''; try { kota = decodeURIComponent(String(req.headers['x-vercel-ip-city'] || '')); } catch (e) {}
      let lokasi = null;
      try {
        const L = body.lokasi;
        if (L && Number.isFinite(Number(L.lat)) && Number.isFinite(Number(L.lon)) && Math.abs(Number(L.lat)) <= 90 && Math.abs(Number(L.lon)) <= 180) {
          lokasi = { lat: Number(L.lat), lon: Number(L.lon), nama: String(L.nama || '').replace(/[^\p{L}\p{N} .,'-]/gu, '').slice(0, 40) };
        }
      } catch (e) {}
      opsiCari = { firecrawlKey, kota, lokasi, hanyaBukti: butuhBukti };
      // Gemini sudah mencari di Google sendiri, jadi cukup ambil data langsung yang cepat (skor, kurs, cuaca, dll.) agar jawaban tidak menunggu.
      modeCepat = geminiSiap(true) && !modeFile;
      const tCari = Date.now();
      try { hasilCari = await cariTerkini(teksCari, { ...opsiCari, cepat: modeCepat }); } catch (e) { hasilCari = []; }
      waktu.cari = Date.now() - tCari;
      if (hasilCari.length) cleanMsgs.splice(1, 0, { role: 'system', content: konteksCari(hasilCari) });
      else if (!modeCepat) cleanMsgs.splice(1, 0, { role: 'system', content: PERINGATAN_TANPA_DATA });
    }
    // Dokumen yang dibaca di aplikasi (PDF/DOCX/TXT) dan bahasa jawaban pilihan pengguna
    if (typeof body.dokumen === 'string' && body.dokumen.trim()) {
      const namaDok = String(body.namaDokumen || 'dokumen').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 80);
      cleanMsgs.splice(1, 0, { role: 'system', content: 'Pengguna melampirkan dokumen "' + namaDok + '". Bila pertanyaan berkaitan dengan dokumen, jawab berdasarkan isinya dan katakan terus terang kalau jawabannya tidak ada di dokumen. Bila pertanyaan tidak berkaitan dengan dokumen, abaikan dokumen. Isi dokumen (bisa terpotong):\n' + body.dokumen.slice(0, 12000) });
    }
    if (body.bahasa === 'English') cleanMsgs.splice(1, 0, { role: 'system', content: 'Pengguna memilih bahasa jawaban: English. Jawab seluruhnya dalam bahasa Inggris yang jelas, kecuali pengguna meminta bahasa lain. Aturan "jangan jawab bahasa Inggris" tidak berlaku.' });
    else if (body.bahasa === 'Jawa') cleanMsgs.splice(1, 0, { role: 'system', content: 'Pengguna memilih bahasa jawaban: Jawa. Jawab dalam bahasa Jawa yang sopan dan mudah dipahami, tambahkan arti singkat dalam bahasa Indonesia untuk istilah yang sulit. Aturan "jangan jawab bahasa Inggris" tetap berlaku.' });
    let SUMBER = daftarSumber(hasilCari);

    // ===== TANYA LEWAT FOTO: model vision Groq (Llama 4 Scout) =====
    const gambarUser = typeof body.image === 'string' ? body.image : '';
    if (gambarUser) {
      const valid = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(gambarUser) && gambarUser.length < 4 * 1024 * 1024;
      if (!valid) {
        return res.status(200).json({ reply: 'Mohon maaf, foto belum dapat dibaca. Silakan kirim ulang foto Anda (format JPG, PNG, atau WEBP, dengan ukuran tidak terlalu besar).' });
      }
      // Model gambar: Gemini 3.8 Flash (Google AI Studio). Model 2.5 sudah tidak tersedia untuk pengguna baru. Model Groq Llama 4 Scout sudah dihentikan Groq (Juli 2026).
      const sysTxt = cleanMsgs.filter(m => m.role === 'system').map(m => m.content).join('\n');
      const percakapan = cleanMsgs.filter(m => m.role !== 'system');
      const vm = percakapan.map((m, i) => (i === percakapan.length - 1 && m.role === 'user')
        ? { role: 'user', content: [
            { type: 'text', text: (sysTxt ? sysTxt + '\n\n' : '') + (lastText || 'Jelaskan gambar ini') },
            { type: 'image_url', image_url: { url: gambarUser } }
          ] }
        : { role: m.role, content: m.content });
      const kunciGemini = (process.env.GEMINI_API_KEY || '').trim();
      if (!kunciGemini) console.error('VISION: GEMINI_API_KEY belum terpasang, memakai Cloudflare');
      let visionErr = '';
      const batasVision = T0 + 32000; // Gemini diberi waktu sampai detik ke-32; sisanya untuk cadangan Cloudflare (fungsi Vercel 60 dtk)
      for (let coba = 1; coba <= 3 && kunciGemini; coba++) {
        const sisa = batasVision - Date.now();
        if (sisa < 8000) { visionErr = 'waktu habis, coba kirim lagi'; break; }
        try {
          const c = new AbortController(); const t = setTimeout(() => c.abort(), Math.min(sisa - 2000, 25000));
          const r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + kunciGemini, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: 'gemini-3.8-flash', messages: vm, temperature: 0.5, max_tokens: 900 }),
            signal: c.signal
          });
          clearTimeout(t);
          if (r.ok) {
            const j = await r.json();
            const txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
            if (txt) return res.status(200).json({ reply: String(txt) });
            visionErr = 'balasan kosong'; console.error('VISION: balasan kosong', JSON.stringify(j).slice(0, 300));
            break;
          }
          const detail = (await r.text()).slice(0, 300).replace(/\s+/g, ' ');
          visionErr = 'status ' + r.status + ' - ' + detail.slice(0, 160);
          console.error('VISION: gagal ' + r.status + ' - ' + detail);
          // 503 (sibuk) dan 429 (batas sementara): coba lagi sebentar
          if ((r.status === 503 || r.status === 429) && coba < 3) { await new Promise(res2 => setTimeout(res2, 1500 * coba)); continue; }
          break;
        } catch (e) {
          visionErr = ((e && e.name === 'AbortError') ? 'Gemini terlalu lama menjawab' : ('error ' + (e && e.message ? e.message : e)));
          console.error('VISION: error ' + (e && e.message ? e.message : e));
          break;
        }
      }
      // ===== CADANGAN: Cloudflare Workers AI (Llama 4 Scout / Mistral Small 3.1 bisa membaca gambar) =====
      const cfAkunV = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
      const cfTokV = ((process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_API_KEY || '').trim());
      if (cfAkunV && cfTokV) {
        const dasar = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(cfAkunV);
        const percobaan = [
          { model: '@cf/meta/llama-4-scout-17b-16e-instruct', api: 'openai' },
          { model: '@cf/meta/llama-4-scout-17b-16e-instruct', api: 'native' },
          { model: '@cf/mistralai/mistral-small-3.1-24b-instruct', api: 'openai' }
        ];
        for (const p of percobaan) {
          const sisaCF = T0 + 56000 - Date.now();
          if (sisaCF < 6000) { visionErr += ' | waktu habis sebelum cadangan selesai'; break; }
          try {
            const c = new AbortController(); const t = setTimeout(() => c.abort(), Math.min(sisaCF - 1000, 25000));
            const url = p.api === 'openai' ? dasar + '/ai/v1/chat/completions' : dasar + '/ai/run/' + p.model;
            const isi = p.api === 'openai'
              ? { model: p.model, messages: vm, temperature: 0.4, max_tokens: 900 }
              : { messages: vm, temperature: 0.4, max_tokens: 900 };
            const r = await fetch(url, { method: 'POST', headers: { 'Authorization': 'Bearer ' + cfTokV, 'Content-Type': 'application/json' }, body: JSON.stringify(isi), signal: c.signal });
            clearTimeout(t);
            if (!r.ok) {
              const detail = (await r.text()).slice(0, 200).replace(/\s+/g, ' ');
              visionErr += ' | CF ' + p.api + ' ' + r.status + ' ' + detail.slice(0, 80);
              console.error('VISION CF: ' + p.model + ' (' + p.api + ') gagal ' + r.status + ' - ' + detail);
              continue;
            }
            const j = await r.json();
            const txt = (j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content)
              || (j && j.result && (j.result.response || (j.result.choices && j.result.choices[0] && j.result.choices[0].message && j.result.choices[0].message.content)));
            if (txt) return res.status(200).json({ reply: String(txt) });
            console.error('VISION CF: balasan kosong', JSON.stringify(j).slice(0, 200));
          } catch (e) {
            console.error('VISION CF: error ' + (e && e.message ? e.message : e));
            visionErr += ' | CF ' + p.api + ' ' + ((e && e.name === 'AbortError') ? 'timeout' : 'error');
          }
        }
      }
      console.error('VISION gagal (akhir):', visionErr);
      return res.status(200).json({ reply: 'Mohon maaf, foto belum dapat dibaca saat ini. Silakan kirim ulang beberapa saat lagi.' });
    }

    const isStream = body.stream === true || req.headers.accept?.includes('text/event-stream');

    async function tryOpenAI(url, key, model, timeoutMs, extraHeaders = {}) {
      // Mode file: jawaban panjang, beri waktu lebih lama, tetapi jangan melewati batas fungsi (60 dtk)
      const sisaWaktu = T0 + 55000 - Date.now();
      if (sisaWaktu < 4000) return { ok: false };
      const tmo = Math.min(modeFile ? timeoutMs * 2.5 : timeoutMs, sisaWaktu);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), tmo);
      try {
        const r = await fetch(url, {
          method: 'POST', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}`, ...extraHeaders },
          body: JSON.stringify({ model, messages: denganIdentitas(cleanMsgs, labelModel(url, model)), temperature: modeFile ? 0.3 : (hasilCari.length ? 0.2 : 0.5), max_tokens: modeFile ? 4000 : 1000, stream: isStream })
        });
        clearTimeout(timer);
        if (!r.ok) return { ok: false };
        if (!isStream) {
          const d = await r.json();
          const text = d?.choices?.[0]?.message?.content?.trim() || '';
          if (text) modelDipakai = labelModel(url, model);
          return { ok: !!text, text };
        }
        modelDipakai = labelModel(url, model);
        return { ok: true, stream: r.body };
      } catch (e) { clearTimeout(timer); return { ok: false }; }
    }

    async function sendStream(streamBody) {
      tandaiModel();
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
      const reader = streamBody.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n'); buffer = lines.pop() || '';
        for (const line of lines) {
          const t = line.trim();
          if (!t.startsWith('data:')) continue;
          const data = t.slice(5).trim();
          if (data === '[DONE]') continue;
          try {
            const j = JSON.parse(data);
            const chunk = j?.choices?.[0]?.delta?.content || '';
            if (chunk) res.write(`data: ${JSON.stringify({ chunk })}\n\n`);
          } catch {}
        }
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      return res.end();
    }

    function periksaJawaban(text) {
      if (!(dicari || butuhBukti) || modeFile || /\[\[FILE:/.test(text)) return text;
      const buktiTeks = hasilCari.map(h => h.title + ' ' + h.snippet).join(' ') + ' ' + msgs.filter(m => m && m.role === 'user' && typeof m.content === 'string').map(m => m.content).join(' ');
      const r = bersihkanKlaim(text, buktiTeks, faktaOrang);
      if (!r.dibuang) return text;
      console.log('FAHRI periksa: ' + r.dibuang + ' kalimat dibuang (tahun/nama tidak ada di bukti)');
      return r.teks ? r.teks + '\n\n(Bagian yang tidak bisa dipastikan dari sumber saya hilangkan.)' : PESAN_TOLAK;
    }
    async function sendText(text, lewati) {
      tandaiModel();
      const isi = lewati ? text : periksaJawaban(text);
      if (isStream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
        res.write(`data: ${JSON.stringify({ chunk: isi })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        return res.end();
      }
      return res.status(200).json({ reply: isi + ((isi.includes('[[FILE:') || isi === PESAN_TOLAK) ? '' : SUMBER) });
    }

    // ===== 0. GEMINI = MODEL UTAMA (GEMINI_API_KEY) =====
    // Semua jawaban dicoba lebih dulu lewat Gemini. Pertanyaan yang butuh info terkini memakai Google Search (grounding);
    // data dari _web.js (skor ESPN, kurs, cuaca, dll.) tetap diberikan sebagai konteks. Bila gagal atau kuota habis, lanjut ke antrean Groq dan lainnya.
    // Variabel opsional: GEMINI_MODEL (ganti model), GEMINI_SEARCH=off (matikan Google Search), GEMINI_PRIMARY=off (kembali ke Groq sebagai utama).
    async function tanyaGemini(pakaiSearch) {
      if (!geminiSiap(false)) return null;
      const kunci = (process.env.GEMINI_API_KEY || '').trim();
      pakaiSearch = pakaiSearch && geminiSiap(true);
      const sisa = T0 + 46000 - Date.now();
      if (sisa < 7000) return null;
      const model = (globalThis.__geminiModelAlt || process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim();
      const sekarang = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'full', timeStyle: 'short' }) + ' WIB';
      const tambahSearch = pakaiSearch ? '\n\nGunakan Google Search HANYA untuk fakta yang berubah (kabar terbaru, skor, harga, jabatan, jadwal). Pilih sumber tepercaya (media nasional dan internasional besar, kantor berita, situs resmi pemerintah atau lembaga); abaikan media sosial, forum, blog, dan situs gosip atau clickbait. Untuk fakta yang stabil (sejarah, sains, definisi, konsep) pakai pengetahuanmu sendiri. Klaim sensitif (kematian, penangkapan, skandal, kesehatan, bencana, politik) hanya dinyatakan sebagai fakta bila didukung minimal 2 sumber tepercaya; bila tidak, tulis jelas belum terkonfirmasi. Sintesiskan dengan bahasamu sendiri (jangan menyalin), sebutkan tanggal kejadian, dan bila informasinya sudah lama (lebih dari 2 minggu) katakan itu kejadian lama, bukan yang sedang terjadi sekarang. Untuk fakta spesifik tentang orang, klub, organisasi, atau kejadian nyata (tanggal, tahun, nama anggota keluarga, tim, kontrak, angka) HANYA sebut yang didukung hasil pencarian atau data yang diberikan; bila tidak ditemukan, katakan lugas bahwa datanya tidak ditemukan dan jangan mengisinya dari ingatan. Jawaban sebelumnya di percakapan bisa salah, periksa ulang. Tegas untuk yang terkonfirmasi. Jangan menyimpulkan sesuatu belum terjadi hanya karena kamu tidak menemukannya; katakan belum ada pengumuman resmi yang kamu temukan. Jangan menyuruh pengguna membaca artikel. Jangan menutup dengan pertanyaan tawaran.' : '';
      const sys = 'Waktu sekarang: ' + sekarang + '.\n' + barisIdentitas('Google Gemini (' + model + ')') + '\n\n' + cleanMsgs.filter(m => m.role === 'system' && !/^Peringatan: pencarian web tidak menemukan/.test(m.content)).map(m => m.content).join('\n\n') +
        tambahSearch;
      const isi = [];
      for (const m of cleanMsgs.filter(x => x.role !== 'system')) {
        const peran = m.role === 'assistant' ? 'model' : 'user';
        const teks = String(m.content || '');
        if (isi.length && isi[isi.length - 1].role === peran) isi[isi.length - 1].parts[0].text += '\n\n' + teks;
        else isi.push({ role: peran, parts: [{ text: teks }] });
      }
      while (isi.length && isi[0].role !== 'user') isi.shift();
      if (!isi.length) return null;
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), Math.min(sisa - 2000, modeFile ? 40000 : (pakaiSearch ? 30000 : 20000)));
      try {
        const urlG = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
        const dasar = { systemInstruction: { parts: [{ text: sys }] }, contents: isi, ...(pakaiSearch ? { tools: [{ google_search: {} }] } : {}), generationConfig: { maxOutputTokens: modeFile ? 4000 : 1500 } };
        // Model Gemini baru "berpikir" dulu sebelum menjawab sehingga lambat; tingkat rendah cukup untuk chat. GEMINI_THINKING=off untuk mematikan pengaturan ini.
        const level = (process.env.GEMINI_THINKING || 'low').trim();
        const bolehThinking = !saklarMati('GEMINI_THINKING') && !!level && !globalThis.__geminiTanpaThinking;
        const kirim = (dgn) => fetch(urlG, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': kunci },
          body: JSON.stringify(dgn ? { ...dasar, generationConfig: { ...dasar.generationConfig, thinkingConfig: { thinkingLevel: level } } } : dasar) });
        const tG = Date.now();
        let r = await kirim(bolehThinking);
        if (r.status === 400 && bolehThinking) { globalThis.__geminiTanpaThinking = true; console.error('GEMINI: pengaturan berpikir ditolak model ini, mengulang tanpa itu'); r = await kirim(false); }
        clearTimeout(tm);
        if (!r.ok) {
          const pesanG = (await r.text()).slice(0, 200).replace(/\s+/g, ' ');
          console.error('GEMINI gagal ' + r.status + ' - ' + pesanG);
          globalThis.__geminiInfo = { ok: false, waktu: new Date().toISOString(), status: r.status, model, pesan: pesanG };
          // Nama model tidak dikenal: coba sekali dengan alias "gemini-flash-latest" lalu ingat
          if (r.status === 404 && !globalThis.__geminiModelAlt && model !== 'gemini-flash-latest') { globalThis.__geminiModelAlt = 'gemini-flash-latest'; return await tanyaGemini(pakaiSearch); }
          if (r.status !== 400) globalThis.__geminiRusakSampai = Date.now() + 90000;
          return null;
        }
        waktu.gemini = Date.now() - tG; globalThis.__geminiRusakSampai = 0; globalThis.__geminiInfo = { ok: true, waktu: new Date().toISOString(), model, ms: waktu.gemini };
        const j = await r.json();
        const cand = j && j.candidates && j.candidates[0];
        const teks = (((cand && cand.content && cand.content.parts) || []).map(p => (p && !p.thought && p.text) || '').join('')).trim();
        if (!teks) { console.error('GEMINI: balasan kosong'); return null; }
        const rantai = (cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [];
        const lihat = new Set(); const baris = [];
        for (const k of rantai) {
          const w = k && k.web; if (!w || !w.uri) continue;
          let judul = String(w.title || '').trim(); if (!judul) { try { judul = new URL(w.uri).hostname; } catch (e) { judul = 'Sumber'; } }
          judul = judulPendek(judul);
          if (lihat.has(judul)) continue; lihat.add(judul);
          baris.push(judul.replace(/^www\./, ''));
          if (baris.length >= 3) break;
        }
        return { teks, sumber: (baris.length && !saklarMati('TAMPIL_SUMBER')) ? '\n\nSumber: ' + baris.join(', ') : '' };
      } catch (e) { clearTimeout(tm); globalThis.__geminiRusakSampai = Date.now() + 90000; globalThis.__geminiInfo = { ok: false, waktu: new Date().toISOString(), model, pesan: String((e && e.message) || e).slice(0, 160) }; console.error('GEMINI error: ' + (e && e.message ? e.message : e)); return null; }
    }
    {
      const g = await tanyaGemini(dicari && !modeFile);
      if (g) {
        modelDipakai = 'Google Gemini (' + (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim() + ')';
        tandaiModel();
        console.log('FAHRI via=gemini' + (dicari && !modeFile ? '+search' : '') + ' ' + JSON.stringify({ ...waktu, total: Date.now() - T0 }));
        res.setHeader('X-Fahri-Via', 'gemini'); res.setHeader('X-Fahri-Ms', String(Date.now() - T0));
        if (isStream) return await sendText(g.teks, true);
        return res.status(200).json({ reply: g.teks + (g.teks.includes('[[FILE:') ? '' : (g.sumber || SUMBER)) });
      }
    }

    if (modeCepat && opsiCari) {
      // Gemini gagal: lengkapi dengan pencarian penuh (berita, RSS, isi artikel) untuk model cadangan
      const tF = Date.now();
      try { hasilCari = await cariTerkini(teksCari, opsiCari); } catch (e) { hasilCari = []; }
      waktu.cariPenuh = Date.now() - tF;
      const idx = cleanMsgs.findIndex(m => m.role === 'system' && /^Waktu sekarang:/.test(m.content));
      if (idx > -1) cleanMsgs.splice(idx, 1);
      cleanMsgs.splice(1, 0, { role: 'system', content: hasilCari.length ? konteksCari(hasilCari) : PERINGATAN_TANPA_DATA });
      SUMBER = daftarSumber(hasilCari);
    }
    console.log('FAHRI via=cadangan ' + JSON.stringify({ ...waktu, sampaiSini: Date.now() - T0, geminiSiap: geminiSiap(false) }));

    // ===== 14 AI ANTRIAN - SEMUA AKTIF =====
    // 1. GROQ - Utama, 8 detik
    if (process.env.GROQ_API_KEY) {
      for (const m of ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b']) {
        const r = await tryOpenAI('https://api.groq.com/openai/v1/chat/completions', process.env.GROQ_API_KEY, m, 8000);
        if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
      }
    }
    // CLOUDFLARE WORKERS AI (cadangan setelah Groq) - 8 detik
    // Memakai akun Cloudflare yang sudah ada: CLOUDFLARE_ACCOUNT_ID dan CLOUDFLARE_API_TOKEN (atau CLOUDFLARE_API_KEY)
    {
      const cfAcc = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
      const cfTok = ((process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_API_KEY || '').trim());
      if (cfAcc && cfTok) {
        const r = await tryOpenAI('https://api.cloudflare.com/client/v4/accounts/' + cfAcc + '/ai/v1/chat/completions', cfTok, '@cf/meta/llama-3.3-70b-instruct-fp8-fast', 8000);
        if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
      }
    }
    // TOGETHER - 8 detik
    if (process.env.TOGETHER_API_KEY) {
      for (const m of ['meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo', 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo', 'deepseek-ai/DeepSeek-V3']) {
        const r = await tryOpenAI('https://api.together.xyz/v1/chat/completions', process.env.TOGETHER_API_KEY, m, 8000);
        if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
      }
    }
    // 2. OPENROUTER - 3 detik
    if (process.env.OPENROUTER_API_KEY) {
      for (const m of ['deepseek/deepseek-chat-v3-0324:free', 'meta-llama/llama-3.1-8b-instruct:free', 'qwen/qwen3-235b-a22b:free']) {
        const r = await tryOpenAI('https://openrouter.ai/api/v1/chat/completions', process.env.OPENROUTER_API_KEY, m, 3000, { 'HTTP-Referer': 'https://fahri-assistant.vercel.app', 'X-Title': 'Fahri Assistant' });
        if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
      }
    }
    // 3. SAMBANOVA - 3 detik
    if (process.env.SAMBANOVA_API_KEY) {
      for (const m of ['Meta-Llama-3.3-70B-Instruct', 'Meta-Llama-3.1-8B-Instruct']) {
        const r = await tryOpenAI('https://api.sambanova.ai/v1/chat/completions', process.env.SAMBANOVA_API_KEY, m, 3000);
        if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
      }
    }
    // 4. MISTRAL - 3 detik
    if (process.env.MISTRAL_API_KEY) {
      const r = await tryOpenAI('https://api.mistral.ai/v1/chat/completions', process.env.MISTRAL_API_KEY, 'mistral-small-latest', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 5. KIMI / MOONSHOT - 3 detik
    if (process.env.KIMI_API_KEY) {
      const r = await tryOpenAI('https://api.moonshot.ai/v1/chat/completions', process.env.KIMI_API_KEY, 'kimi-k2-0711-preview', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 6. GLM / ZHIPU - 3 detik
    if (process.env.GLM_API_KEY) {
      const r = await tryOpenAI('https://open.bigmodel.cn/api/paas/v4/chat/completions', process.env.GLM_API_KEY, 'glm-4.5-flash', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 7. MINIMAX - 3 detik
    if (process.env.MINIMAX_API_KEY) {
      const r = await tryOpenAI('https://api.minimax.io/v1/chat/completions', process.env.MINIMAX_API_KEY, 'MiniMax-M2.1', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 8. KLUSTER - 3 detik
    if (process.env.KLUSTER_API_KEY) {
      const r = await tryOpenAI('https://api.kluster.ai/v1/chat/completions', process.env.KLUSTER_API_KEY, 'klusterai/Meta-Llama-3.3-70B-Instruct-Turbo', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 9. HYPERBOLIC - 3 detik
    if (process.env.HYPERBOLIC_API_KEY) {
      const r = await tryOpenAI('https://api.hyperbolic.xyz/v1/chat/completions', process.env.HYPERBOLIC_API_KEY, 'meta-llama/Meta-Llama-3.1-70B-Instruct', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 10. FEATHERLESS - 3 detik
    if (process.env.FEATHERLESS_API_KEY) {
      const r = await tryOpenAI('https://api.featherless.ai/v1/chat/completions', process.env.FEATHERLESS_API_KEY, 'meta-llama/Meta-Llama-3.1-8B-Instruct', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 11. ARLI AI - 3 detik
    if (process.env.ARLI_API_KEY) {
      const r = await tryOpenAI('https://api.arliai.com/v1/chat/completions', process.env.ARLI_API_KEY, 'ArliAI/Mistral-Small-3.1-24B-Instruct-2503', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 12. CHUTES - 3 detik
    if (process.env.CHUTES_API_KEY) {
      const r = await tryOpenAI('https://llm.chutes.ai/v1/chat/completions', process.env.CHUTES_API_KEY, 'deepseek-ai/DeepSeek-V3-0324', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 13. HUGGING FACE - 3 detik
    if (process.env.HF_API_KEY) {
      const r = await tryOpenAI('https://router.huggingface.co/v1/chat/completions', process.env.HF_API_KEY, 'meta-llama/Meta-Llama-3.1-8B-Instruct', 3000);
      if (r.ok) { if (isStream) return await sendStream(r.stream); return await sendText(r.text); }
    }
    // 14. COHERE - Format beda, 3 detik
    if (process.env.COHERE_API_KEY) {
      const controller = new AbortController();
      const cohereTimer = setTimeout(() => controller.abort(), 3000);
      try {
        const r = await fetch('https://api.cohere.com/v2/chat', {
          method: 'POST', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.COHERE_API_KEY}` },
          body: JSON.stringify({ model: 'command-a-03-2025', messages: denganIdentitas(cleanMsgs, 'Cohere Command A'), temperature: 0.5, max_tokens: modeFile ? 4000 : 1000 })
        });
        const d = await r.json();
        const out = d?.message?.content?.[0]?.text?.trim() || '';
        if (out) { modelDipakai = 'Cohere Command A'; return await sendText(out); }
      } catch {}
      finally {
        clearTimeout(cohereTimer);
      }
    }

    // CADANGAN TERAKHIR - Pollinations, tanpa API Key, gratis
    if (Date.now() - T0 < 48000) try {
      const pc = new AbortController(); const pt = setTimeout(() => pc.abort(), 8000);
      const pr = await fetch('https://text.pollinations.ai/' + encodeURIComponent('Kamu adalah Fahri Assistant. Model yang menjalankanmu tidak diketahui (layanan cadangan Pollinations); jangan mengaku sebagai GPT-4 atau ChatGPT. Jawab dalam Bahasa Indonesia.\n\n' + (hasilCari.length ? konteksCari(hasilCari).slice(0, 1400) + '\n\nJawab dalam Bahasa Indonesia, hanya berdasarkan data di atas. Pertanyaan: ' : '') + lastText), { headers: { 'Accept': 'text/plain' }, signal: pc.signal });
      clearTimeout(pt);
      if (pr.ok) {
        const ptext = (await pr.text()).trim();
        if (ptext) { modelDipakai = 'Pollinations (model tidak diketahui)'; return await sendText(ptext); }
      }
    } catch {}
    return await sendText('Mohon maaf, seluruh layanan AI sedang sibuk. Silakan kirim kembali pertanyaan yang sama.');
  } catch (e) {
    return res.status(200).json({ reply: 'Mohon maaf, server sedang sibuk. Silakan coba kembali.' });
  }
                     }
