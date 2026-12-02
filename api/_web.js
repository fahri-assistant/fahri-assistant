// api/_web.js - layanan web tambahan agar AI bisa menjawab hal terbaru, viral, olahraga, dan data langsung.
// Berawalan "_" sehingga Vercel TIDAK menjadikannya endpoint; hanya diimpor oleh chat.js.
// Semua sumber GRATIS dan TANPA kunci, kecuali Firecrawl (opsional, bila FIRECRAWL_API_KEY ada).
//
// Sumber:
//  - Google News RSS ........ berita terbaru (selalu dipakai)
//  - Google Trends (ID) ..... topik yang sedang ramai dicari / viral
//  - Wikipedia (ID) ......... artikel paling banyak dibaca (sinyal topik ramai)
//  - ESPN (publik) .......... skor, jadwal, dan klasemen: liga top Eropa, Liga 1, Liga Champions, NBA, F1, dll.
//  - open.er-api.com ........ kurs mata uang ke rupiah
//  - CoinGecko .............. harga kripto
//  - Open-Meteo ............. cuaca (tanpa kunci)
//  - BMKG ................... gempa terkini Indonesia
//  - Hacker News ............ berita teknologi yang sedang naik
//  - Firecrawl .............. pencarian web umum (cadangan, bila kunci tersedia)
//  - Yahoo Finance .......... saham IDX, IHSG, emas dunia, minyak, indeks AS
//  - Aladhan ................ jadwal sholat (metode Kemenag RI)
//  - Nager.Date ............. hari libur nasional
//  - Open-Meteo Air Quality . kualitas udara
//  - Wikipedia ringkasan .... pertanyaan "siapa / apa itu"
//  - RSS Antara + CNN ID .... berita dengan ringkasan isi

const UA = 'FahriAssistant/1.0';
const WIB = 'Asia/Jakarta';

// ===== Pemicu: kapan pertanyaan butuh info terbaru =====
export const RE_CARI = /\b(berita|news|terbaru|terkini|hari ini|sekarang|barusan|kemarin|besok|skor|hasil (?:pertandingan|laga|liga)|jadwal|klasemen|harga|kurs|rilis|update|live|2026|2027|pemenang|menang|kalah|bola|liga|timnas|saham|cuaca|viral|trending|tren|populer|heboh|ramai|netizen|fyp|gosip|selebriti|artis|pertandingan|laga|juara|transfer|motogp|f1|formula 1|nba|bwf|bulutangkis|tenis|piala|ucl|premier league|la liga|serie a|bundesliga|dolar|usd|euro|bitcoin|btc|ethereum|kripto|crypto|gempa|peringkat|standings|ihsg|bursa|emas|antam|nasdaq|wall street|dow jones|s&p|minyak|brent|sholat|salat|shalat|imsak|adzan|azan|subuh|maghrib|isya|libur|tanggal merah|cuti bersama|polusi|kualitas udara|aqi|nfl|mlb|nhl|ufc|mma|piala fa|eredivisie|liga belanda|liga portugal|liga saudi|conference league|kualifikasi piala dunia)\b/i;
// Pertanyaan tentang peristiwa/jabatan/kondisi terkini sering TIDAK memuat kata "berita" atau "hari ini",
// padahal jawabannya cepat basi. Pemicu tambahan ini mencegah AI menjawab dari ingatan lama.
const RE_PERISTIWA = /\b(pensiun|meninggal|wafat|cerai|menikah|hamil|ditangkap|tersangka|dipecat|mundur|dilantik|terpilih|cedera|hengkang|dikontrak|bergabung|resmi|kontrak baru|comeback|diumumkan|dirilis|tayang|konser|skandal|dugaan|kecelakaan|tewas|korban|demo|unjuk rasa|pemilu|pilkada|pilpres)\b/i;
const RE_JABATAN = /\b(presiden|wakil presiden|gubernur|bupati|wali kota|walikota|menteri|pelatih|kapolri|panglima|ceo|direktur utama|ketua umum|juara bertahan|top skor|topskor)\b/i;
const RE_TANYA = /\?|\b(apakah|benarkah|betulkah|kapan|siapa|berapa|sudah|belum|masih|sedang|akan|jadi)\b/i;
const RE_TANPA_CARI = /\b(kode|coding|program|pemrograman|fungsi|error|bug|python|javascript|html|css|sql|rumus|persamaan|integral|turunan|matematika|hitung|resep|puisi|pantun|cerpen|cerita|esai|essay|surat|terjemah(?:kan)?|artinya|sinonim|antonim|kalimat|grammar|rangkum|ringkas|parafrase|buatkan|tuliskan|soal latihan|flashcard)\b/i;
// Pemicu pencarian BERTINGKAT. Web hanya dipakai bila jawabannya memang berubah seiring waktu; selebihnya AI menjawab dari pengetahuannya sendiri.
//  1) selalu mencari: topik yang dari sifatnya real-time (skor, kurs, cuaca, berita, viral, harga, ...)
//  2) mencari bila ada petunjuk waktu ("sekarang", "terbaru", "kapan", ...) DAN topiknya sering berubah
//  3) mencari untuk klaim peristiwa tentang tokoh ("apakah X pensiun?") karena rawan kabar lama/hoaks
const RE_REALTIME = /\b(berita|news|skor|klasemen|kurs|cuaca|gempa|viral|trending|heboh|ramai|netizen|fyp|gosip|ihsg|saham|bitcoin|btc|ethereum|kripto|crypto|emas|antam|minyak|brent|nasdaq|wall street|dow jones|bbm|bensin|harga(?! diri)|sholat|salat|shalat|imsak|adzan|azan|libur nasional|tanggal merah|cuti bersama|polusi|kualitas udara|aqi|terkini|barusan|baru saja|baru-baru ini)\b/i;
const RE_RECENCY = /\b(hari ini|sekarang|saat ini|kini|terbaru|kemarin|besok|lusa|minggu ini|bulan ini|tahun ini|malam ini|live|update|akhir-akhir ini|belakangan ini|terakhir|kapan|dini hari|nanti malam|tadi malam|semalam|pagi ini|siang ini|sore ini|jam berapa|tonight|2026|2027)\b/i;
const RE_TOPIK = /\b(jadwal|hasil|pertandingan|laga|liga|timnas|bola|transfer|juara|piala|motogp|f1|formula 1|nba|nfl|bwf|bulutangkis|tenis|ufc|mma|rilis|konser|film|artis|selebriti|pemilu|pilkada|pilpres|demo|bencana|banjir|kecelakaan|dolar|usd|euro|peringkat|standings)\b/i;
const RE_PERISTIWA_KUAT = /\b(pensiun|meninggal|wafat|cerai|menikah|hamil|ditangkap|tersangka|dipecat|mundur|dilantik|hengkang|dikontrak|bergabung|cedera|tewas)\b/i;
const RE_KLAIM = /\b(apakah|benarkah|betulkah|kabarnya|katanya|isu|hoaks|hoax)\b/i;
const NAMA_DIRI = /\s[A-Z][a-zà-ÿ]{2,}/;
export function perluCari(teks) {
  const t = String(teks || '');
  if (RE_REALTIME.test(t)) return true;
  if (RE_TANPA_CARI.test(t)) return false;
  const recency = RE_RECENCY.test(t);
  const tim = timOlahraga(t).length > 0;
  if (recency && (RE_TOPIK.test(t) || RE_PERISTIWA.test(t) || RE_JABATAN.test(t) || tim)) return true;
  if (tim && /\b(skor|jadwal|main|bermain|kalah|menang|hasil|pertandingan|laga|lawan|vs)\b/i.test(t)) return true;
  if (RE_PERISTIWA_KUAT.test(t) && (RE_KLAIM.test(t) || NAMA_DIRI.test(t))) return true;
  if (/\b(masih|sudah|sedang)\b/i.test(t) && NAMA_DIRI.test(t) && /\b(main|bermain|membela|klub|tim|pelatih|melatih|jabatan|menjabat)\b/i.test(t)) return true;
  return false;
}

const RE_SEGAR = /\b(terbaru|terkini|hari ini|sekarang|barusan|kemarin|viral|trending|heboh|ramai|live|minggu ini)\b/i;
const RE_VIRAL = /\b(viral|trending|tren|heboh|ramai|netizen|fyp|populer|gosip)\b/i;
const RE_TEKNO = /\b(teknologi|tech|startup|gadget|programmer|coding|kecerdasan buatan|ai|chatgpt|openai|software)\b/i;
const RE_KURS = /\b(kurs|dolar|usd|euro|eur|yen|ringgit|rupiah|mata uang)\b/i;
const RE_KRIPTO = /\b(bitcoin|btc|ethereum|eth|kripto|crypto|solana|dogecoin|xrp|bnb)\b/i;
const RE_CUACA = /\b(cuaca|prakiraan)\b/i;
const RE_GEMPA = /\bgempa\b/i;
const RE_KLASEMEN = /\b(klasemen|standings?|peringkat|posisi)\b/i;
const RE_SHOLAT = /\b(sholat|salat|shalat|imsak|adzan|azan|subuh|maghrib|isya|dzuhur|zuhur|ashar)\b/i;
const RE_LIBUR = /\b(libur|tanggal merah|cuti bersama)\b/i;
const RE_UDARA = /\b(polusi|kualitas udara|aqi|pm2\.?5)\b/i;
const RE_PROFIL = /\b(siapa|apa itu|apa yang dimaksud|profil|biodata|sejarah|tentang)\b/i;

// ===== Alat bantu =====
function bersih(t) {
  return String(t || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

// Mengambil JSON/teks dengan batas waktu; mengembalikan null bila gagal (tidak pernah melempar error)
// Catatan kegagalan terakhir per sumber. Dulu semua kegagalan ditelan diam-diam sehingga tidak ada yang tahu bila ESPN dll. diblokir.
const GAGAL = globalThis.__webGagal || (globalThis.__webGagal = []);
function catatGagal(url, info) {
  try { GAGAL.push({ jam: new Date().toISOString().slice(11, 19), host: new URL(url).hostname, info: String(info).slice(0, 80) }); if (GAGAL.length > 30) GAGAL.shift(); } catch (e) {}
}
export function sumberGagalTerakhir() { return GAGAL.slice(-12); }
async function ambil(url, ms, opt = {}, jenis = 'json') {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, 'Accept': '*/*', ...(opt.headers || {}) }, signal: c.signal });
    if (!r.ok) { catatGagal(url, 'HTTP ' + r.status); return null; }
    return jenis === 'json' ? await r.json() : await r.text();
  } catch (e) { catatGagal(url, (e && e.name === 'AbortError') ? 'timeout' : ((e && e.message) || 'error')); return null; }
  finally { clearTimeout(t); }
}

// Tanggal (zona WIB) digeser sekian hari. pisah = '' -> 20261129, '/' -> 2026/11/29
function ymd(offsetHari, pisah = '') {
  const d = new Date(Date.now() + 7 * 3600 * 1000 + offsetHari * 86400000);
  return [d.getUTCFullYear(), String(d.getUTCMonth() + 1).padStart(2, '0'), String(d.getUTCDate()).padStart(2, '0')].join(pisah);
}

function wib(iso) {
  try {
    const d = new Date(iso);
    const tahunIni = new Date(Date.now() + 7 * 3600 * 1000).getUTCFullYear();
    const tahunD = new Date(d.getTime() + 7 * 3600 * 1000).getUTCFullYear();
    const opsi = { timeZone: WIB, weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false };
    opsi.year = 'numeric';   // tahun SELALU ditulis agar model tidak menebak tahun dari ingatannya sendiri
    return d.toLocaleString('id-ID', opsi).replace(/(\d)\.(\d)/, '$1:$2') + ' WIB';
  } catch (e) { return ''; }
}
// Umur berita dalam bahasa manusia, supaya AI tidak menyebut berita 3 tahun lalu sebagai "sedang viral"
function umurLabel(ms) {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 3600) return 'baru saja';
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' hari lalu';
  if (s < 86400 * 365) return Math.floor(s / (86400 * 30)) + ' bulan lalu';
  return Math.floor(s / (86400 * 365)) + ' tahun lalu';
}

const rp = n => 'Rp' + Number(n).toLocaleString('id-ID', { maximumFractionDigits: 0 });
const angka = (n, d = 2) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: d });

// Cache ringan di memori fungsi (hanya hasil tak kosong) supaya sumber gratis tidak kebanjiran permintaan
const _cache = globalThis.__webCache || (globalThis.__webCache = new Map());
async function cache(kunci, ttlMs, fn) {
  const now = Date.now(); const c = _cache.get(kunci);
  if (c && now - c.t < ttlMs) return c.v;
  const v = await fn();
  if (v && v.length) {
    _cache.set(kunci, { t: now, v });
    if (_cache.size > 300) _cache.delete(_cache.keys().next().value);
  }
  return v;
}

// Buang kata pengisi supaya kata kunci pencarian berita lebih tajam
function kueriBersih(t) {
  return String(t || '')
    .replace(/[?!.,"]/g, ' ')
    .replace(/\b(tolong|coba|dong|deh|ya|kak|min|apa|apakah|siapa|bagaimana|gimana|kenapa|mengapa|yang|sedang|lagi|ceritakan|jelaskan|berikan|kasih|tahu|tau|info|informasi|mengenai|tentang|soal|terkini|terbaru|hari ini|sekarang|saat ini|kamu|anda|saya|aku|seseorang|bernama|bahwa|belakangan|akhir-akhir|akhir|ini|itu|sih|nih|tuh|adalah|dengan|untuk|pada|atau|dan|dari|dalam|di|ke|bisa|mau|ingin|benarkah|betulkah|apakah)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 120);
}

// ===== 1) Berita: Google News RSS =====
const BLOK_SUMBER = /facebook|instagram|tiktok|twitter|x\.com|pinterest|quora|blogspot|wordpress|medium\.com|youtube|kaskus|reddit|pejabatpublik|telegram|whatsapp/i;
const SUMBER_TERPERCAYA = /antara|kompas|detik|cnn|cnbc|tempo|liputan6|kumparan|tribun|bola\.com|bola\.net|goal|sindonews|okezone|republika|media indonesia|metro ?tv|merdeka|suara\.com|viva|jawa ?pos|bbc|reuters|associated press|espn|sky sports|guardian|marca|mundo deportivo|fifa|uefa|motogp|kontan|bisnis\.com|jpnn|inews|idn ?times|tvone|berita ?satu|rri|pikiran rakyat|bolasport|transfermarkt|tirto|katadata|jakarta post|jakarta globe/i;
const hostDari = u => { try { return new URL(u).hostname; } catch (e) { return ''; } };

function rapikanBerita(items, urutBaru) {
  let h = items.filter(x => !BLOK_SUMBER.test(x._sumber || '') && !BLOK_SUMBER.test(hostDari(x.url)));
  const baik = h.filter(x => SUMBER_TERPERCAYA.test(x._sumber || ''));
  if (baik.length >= 3) h = baik;
  if (urutBaru) h = h.slice().sort((a, b) => (b._ms || 0) - (a._ms || 0));
  return h;
}

async function beritaGoogle(q, segar, hari = 7) {
  const ambilRSS = async (kueri) => {
    const xml = await ambil('https://news.google.com/rss/search?q=' + encodeURIComponent(kueri) + '&hl=id&gl=ID&ceid=ID:id', 6000, {}, 'text');
    if (!xml) return [];
    const out = [];
    for (const b of (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 12)) {
      const judul = bersih((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
      const link = bersih((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
      const sumber = bersih((b.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]);
      const tgl = bersih((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]);
      if (judul && link) out.push({ title: judul, url: link, snippet: [sumber, tgl ? wib(tgl) + ' (' + umurLabel(Date.parse(tgl)) + ')' : ''].filter(Boolean).join(' • '), _sumber: sumber, _ms: Date.parse(tgl) || 0 });
    }
    return rapikanBerita(out, segar).slice(0, 8);
  };
  const jendela = segar ? [...new Set([hari, 30, 365, 0])] : [0];
  const semua = await Promise.all(jendela.map(w => ambilRSS(w ? q + ' when:' + w + 'd' : q)));
  return semua.find(x => x.length) || [];
}

// ===== 2) Viral: Google Trends Indonesia =====
async function trenGoogle() {
  const xml = await ambil('https://trends.google.com/trending/rss?geo=ID', 6000, {}, 'text');
  if (!xml) return [];
  const baris = [];
  for (const b of (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 10)) {
    const judul = bersih((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
    const lalu = bersih((b.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/) || [])[1]);
    const berita = bersih((b.match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/) || [])[1]);
    if (judul) baris.push((baris.length + 1) + '. ' + judul + (lalu ? ' (' + lalu + ' pencarian)' : '') + (berita ? ' - terkait: ' + berita.slice(0, 110) : ''));
  }
  if (!baris.length) return [];
  return [{ title: 'Google Trends Indonesia (topik sedang naik)', url: 'https://trends.google.co.id/trending?geo=ID', snippet: 'Topik yang paling banyak dicari di Indonesia saat ini:\n' + baris.join('\n') }];
}

// ===== 3) Viral: artikel Wikipedia Indonesia paling banyak dibaca =====
async function wikiPopuler() {
  for (const mundur of [2, 3]) {
    const j = await ambil('https://wikimedia.org/api/rest_v1/metrics/pageviews/top/id.wikipedia/all-access/' + ymd(-mundur, '/'), 6000);
    const arts = j && j.items && j.items[0] && j.items[0].articles;
    if (!arts || !arts.length) continue;
    const daftar = arts
      .filter(a => a.article && !/^(Halaman_Utama|Istimewa:|Spesial:|Khusus:|Wikipedia:|Portal:|Berkas:|Kategori:|Bantuan:|Special:|Main_Page|-)/i.test(a.article))
      .slice(0, 10)
      .map((a, i) => (i + 1) + '. ' + String(a.article).replace(/_/g, ' ') + ' (' + angka(a.views, 0) + ' kali dibaca)');
    if (!daftar.length) continue;
    return [{ title: 'Wikipedia Indonesia (artikel paling banyak dibaca)', url: 'https://id.wikipedia.org', snippet: 'Artikel yang ramai dibaca pada ' + ymd(-mundur, '-') + ' (sinyal topik ramai, bukan berita):\n' + daftar.join('\n') }];
  }
  return [];
}

// ===== 4) Olahraga: ESPN (API publik tidak resmi) =====
const SOC = s => 'https://www.espn.com/soccer/scoreboard/_/league/' + s;
const OLAHRAGA = [
  { re: /\b(liga inggris|premier league|epl)\b/i, jalur: 'soccer/eng.1', nama: 'Liga Inggris', web: SOC('eng.1') },
  { re: /\b(la ?liga|liga spanyol)\b/i, jalur: 'soccer/esp.1', nama: 'Liga Spanyol (La Liga)', web: SOC('esp.1') },
  { re: /\b(serie a|liga italia)\b/i, jalur: 'soccer/ita.1', nama: 'Liga Italia (Serie A)', web: SOC('ita.1') },
  { re: /\b(bundesliga|liga jerman)\b/i, jalur: 'soccer/ger.1', nama: 'Bundesliga', web: SOC('ger.1') },
  { re: /\b(ligue 1|liga prancis)\b/i, jalur: 'soccer/fra.1', nama: 'Ligue 1', web: SOC('fra.1') },
  { re: /\b(liga champions|champions league|ucl)\b/i, jalur: 'soccer/uefa.champions', nama: 'Liga Champions', web: SOC('uefa.champions') },
  { re: /\b(liga europa|europa league)\b/i, jalur: 'soccer/uefa.europa', nama: 'Liga Europa', web: SOC('uefa.europa') },
  { re: /\b(piala dunia|world cup)\b/i, jalur: 'soccer/fifa.world', nama: 'Piala Dunia', web: SOC('fifa.world') },
  { re: /\b(bri liga 1|liga 1|super league)\b/i, jalur: 'soccer/idn.1', nama: 'Liga 1 Indonesia', web: SOC('idn.1') },
  { re: /\bmls\b/i, jalur: 'soccer/usa.1', nama: 'MLS', web: SOC('usa.1') },
  { re: /\bnba\b/i, jalur: 'basketball/nba', nama: 'NBA', web: 'https://www.espn.com/nba/scoreboard' },
  { re: /\b(f1|formula 1|formula satu)\b/i, jalur: 'racing/f1', nama: 'Formula 1', web: 'https://www.espn.com/f1/schedule' },
  { re: /\b(liga belanda|eredivisie)\b/i, jalur: 'soccer/ned.1', nama: 'Liga Belanda (Eredivisie)', web: SOC('ned.1') },
  { re: /\b(liga portugal|primeira liga)\b/i, jalur: 'soccer/por.1', nama: 'Liga Portugal', web: SOC('por.1') },
  { re: /\b(liga saudi|saudi pro league)\b/i, jalur: 'soccer/ksa.1', nama: 'Liga Saudi', web: SOC('ksa.1') },
  { re: /\b(piala fa|fa cup)\b/i, jalur: 'soccer/eng.fa', nama: 'Piala FA', web: SOC('eng.fa') },
  { re: /\b(carabao|efl cup|piala liga inggris)\b/i, jalur: 'soccer/eng.league_cup', nama: 'Piala Liga Inggris (Carabao)', web: SOC('eng.league_cup') },
  { re: /\b(conference league|liga konferensi)\b/i, jalur: 'soccer/uefa.europa.conf', nama: 'Liga Konferensi Eropa', web: SOC('uefa.europa.conf') },
  { re: /\btimnas\b/i, jalur: 'soccer/fifa.worldq.afc', nama: 'Timnas Indonesia - kualifikasi Piala Dunia AFC', web: SOC('fifa.worldq.afc'), saring: /indonesia/i, hari: 30 },
  { re: /\btimnas\b/i, jalur: 'soccer/fifa.friendly', nama: 'Timnas Indonesia - laga uji coba', web: SOC('fifa.friendly'), saring: /indonesia/i, hari: 30 },
  { re: /\bkualifikasi piala dunia\b/i, jalur: 'soccer/fifa.worldq.afc', nama: 'Kualifikasi Piala Dunia AFC', web: SOC('fifa.worldq.afc') },
  { re: /\bnfl\b/i, jalur: 'football/nfl', nama: 'NFL', web: 'https://www.espn.com/nfl/scoreboard' },
  { re: /\bmlb\b/i, jalur: 'baseball/mlb', nama: 'MLB', web: 'https://www.espn.com/mlb/scoreboard' },
  { re: /\bnhl\b/i, jalur: 'hockey/nhl', nama: 'NHL', web: 'https://www.espn.com/nhl/scoreboard' },
  { re: /\b(ufc|mma)\b/i, jalur: 'mma/ufc', nama: 'UFC', web: 'https://www.espn.com/mma/schedule' }
];

// Nama tim -> liga tempat bermain, supaya "Barcelona sedang main?" langsung menampilkan skor dan jadwal tim itu
const LIGA_NAMA = { 'esp.1': 'La Liga', 'eng.1': 'Liga Inggris', 'ita.1': 'Serie A', 'ger.1': 'Bundesliga', 'fra.1': 'Ligue 1', 'ned.1': 'Eredivisie', 'por.1': 'Liga Portugal', 'ksa.1': 'Liga Saudi', 'usa.1': 'MLS', 'idn.1': 'Liga 1 Indonesia', 'uefa.champions': 'Liga Champions', 'uefa.europa': 'Liga Europa' };
const TIM = [
  ['barcelona|barca|fc barcelona', 'esp.1', 'Barcelona'], ['real madrid', 'esp.1', 'Real Madrid'], ['atletico madrid|atletico', 'esp.1', 'Atletico'],
  ['sevilla', 'esp.1', 'Sevilla'], ['valencia', 'esp.1', 'Valencia'], ['villarreal', 'esp.1', 'Villarreal'], ['athletic bilbao|athletic club', 'esp.1', 'Athletic'],
  ['real sociedad', 'esp.1', 'Real Sociedad'], ['real betis|betis', 'esp.1', 'Betis'],
  ['manchester united|man united|man utd', 'eng.1', 'Manchester United'], ['manchester city|man city', 'eng.1', 'Manchester City'], ['liverpool', 'eng.1', 'Liverpool'],
  ['arsenal', 'eng.1', 'Arsenal'], ['chelsea', 'eng.1', 'Chelsea'], ['tottenham|tottenham hotspur', 'eng.1', 'Tottenham'], ['newcastle', 'eng.1', 'Newcastle'],
  ['aston villa', 'eng.1', 'Aston Villa'], ['west ham', 'eng.1', 'West Ham'],
  ['juventus|juve', 'ita.1', 'Juventus'], ['inter milan|internazionale', 'ita.1', 'Inter'], ['ac milan', 'ita.1', 'Milan'], ['napoli', 'ita.1', 'Napoli'],
  ['as roma', 'ita.1', 'Roma'], ['lazio', 'ita.1', 'Lazio'], ['atalanta', 'ita.1', 'Atalanta'],
  ['bayern munich|bayern munchen|bayern', 'ger.1', 'Bayern'], ['borussia dortmund|dortmund', 'ger.1', 'Dortmund'], ['leverkusen', 'ger.1', 'Leverkusen'], ['rb leipzig|leipzig', 'ger.1', 'Leipzig'],
  ['psg|paris saint-germain|paris saint germain', 'fra.1', 'Paris Saint-Germain'], ['marseille', 'fra.1', 'Marseille'],
  ['ajax', 'ned.1', 'Ajax'], ['benfica', 'por.1', 'Benfica'], ['fc porto', 'por.1', 'Porto'], ['sporting cp|sporting lisbon', 'por.1', 'Sporting'],
  ['al nassr', 'ksa.1', 'Nassr'], ['al hilal', 'ksa.1', 'Hilal'], ['inter miami', 'usa.1', 'Inter Miami'],
  ['persib', 'idn.1', 'Persib'], ['persija', 'idn.1', 'Persija'], ['persebaya', 'idn.1', 'Persebaya'], ['arema', 'idn.1', 'Arema'], ['psm makassar|psm', 'idn.1', 'PSM'],
  ['bali united', 'idn.1', 'Bali United'], ['persis solo|persis', 'idn.1', 'Persis'], ['madura united', 'idn.1', 'Madura'], ['borneo fc|borneo', 'idn.1', 'Borneo'],
  ['dewa united', 'idn.1', 'Dewa United'], ['psis semarang|psis', 'idn.1', 'PSIS'], ['persik kediri|persik', 'idn.1', 'Persik'], ['semen padang', 'idn.1', 'Semen Padang'],
  ['malut united', 'idn.1', 'Malut'], ['persita', 'idn.1', 'Persita']
];
const TIM_NBA = [['lakers', 'Lakers'], ['warriors', 'Warriors'], ['celtics', 'Celtics'], ['bulls', 'Bulls'], ['knicks', 'Knicks'], ['mavericks', 'Mavericks'], ['bucks', 'Bucks'], ['nuggets', 'Nuggets'], ['thunder', 'Thunder']];
function timOlahraga(t) {
  const peta = new Map();
  const tambahTim = (jalur, nama, web, ligaNama) => {
    const e = peta.get(jalur) || { jalur, namas: [], web, ligaNama };
    if (!e.namas.includes(nama)) e.namas.push(nama);
    peta.set(jalur, e);
  };
  for (const [pola, slug, nama] of TIM) {
    if (!new RegExp('\\b(?:' + pola + ')\\b', 'i').test(t)) continue;
    const daftar = slug === 'idn.1' ? [slug] : [slug, 'uefa.champions', 'uefa.europa'];
    for (const sl of daftar) tambahTim('soccer/' + sl, nama, SOC(sl), LIGA_NAMA[sl]);
  }
  for (const [pola, nama] of TIM_NBA) {
    if (new RegExp('\\b' + pola + '\\b', 'i').test(t) && /\b(nba|basket|skor|jadwal|main|pertandingan|hasil)\b/i.test(t)) tambahTim('basketball/nba', nama, 'https://www.espn.com/nba/scoreboard', 'NBA');
  }
  return [...peta.values()].map(e => ({
    jalur: e.jalur, nama: e.namas.join(' / ') + ' (' + e.ligaNama + ')', web: e.web, hari: 14, tim: e.namas,
    saring: new RegExp(e.namas.map(n => n.replace(/ /g, '\\s')).join('|'), 'i')
  }));
}
const normHuruf = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function ringkasEvent(e) {
  const k = (e.competitions && e.competitions[0]) || {};
  const tim = (k.competitors || []).slice().sort((a, b) => (a.homeAway === 'home' ? 0 : 1) - (b.homeAway === 'home' ? 0 : 1));
  const st = (e.status && e.status.type) || {};
  const w = wib(e.date);
  const nm = c => (c.team && (c.team.displayName || c.team.name)) || (c.athlete && c.athlete.displayName) || '?';
  if (tim.length === 2) {
    const [a, b] = tim;
    if (st.state === 'pre') return nm(a) + ' vs ' + nm(b) + ' - ' + w;
    const skor = nm(a) + ' ' + (a.score != null ? a.score : '?') + ' - ' + (b.score != null ? b.score : '?') + ' ' + nm(b);
    return st.state === 'in' ? skor + ' (sedang berlangsung' + (st.detail ? ', ' + st.detail : '') + ')' : skor + ' (selesai, ' + w + ')';
  }
  return (e.name || e.shortName || 'Acara') + ' - ' + (st.description || '') + ' - ' + w;
}

async function skorOlahraga(o) {
  const hari = o.hari || 3;
  const saringEv = (e => !o.saring || o.saring.test(normHuruf((e.name || '') + ' ' + (e.shortName || '') + ' ' + (((e.competitions && e.competitions[0] && e.competitions[0].competitors) || []).map(c => (c.team && c.team.displayName) || '').join(' ')))));
  const urls = [
    'https://site.api.espn.com/apis/site/v2/sports/' + o.jalur + '/scoreboard?limit=100&dates=' + ymd(-hari) + '-' + ymd(hari),
    'https://site.api.espn.com/apis/site/v2/sports/' + o.jalur + '/scoreboard?dates=' + ymd(-1) + '-' + ymd(2),
    'https://site.api.espn.com/apis/site/v2/sports/' + o.jalur + '/scoreboard'
  ];
  let ev = [];
  for (const u of urls) {   // bila bentuk pertama gagal atau kosong, coba yang lebih sederhana
    const j = await ambil(u, 6500);
    ev = ((j && j.events) || []).filter(saringEv);
    if (ev.length) break;
  }
  if (!ev.length) return [];
  const st = e => (e.status && e.status.type && e.status.type.state) || '';
  const urut = ev.slice().sort((a, b) => new Date(a.date) - new Date(b.date));
  const bagian = [];
  const live = urut.filter(e => st(e) === 'in');
  const selesai = urut.filter(e => st(e) === 'post').slice(-6).reverse();
  const nanti = urut.filter(e => st(e) === 'pre').slice(0, 6);
  if (live.length) bagian.push('Sedang berlangsung:\n' + live.map(e => '- ' + ringkasEvent(e)).join('\n'));
  if (selesai.length) bagian.push('Hasil terbaru:\n' + selesai.map(e => '- ' + ringkasEvent(e)).join('\n'));
  if (nanti.length) bagian.push('Jadwal berikutnya:\n' + nanti.map(e => '- ' + ringkasEvent(e)).join('\n'));
  if (!bagian.length) return [];
  return [{ title: o.nama + ' - skor dan jadwal (ESPN)', url: o.web, snippet: bagian.join('\n') }];
}

async function klasemen(o) {
  const j = await ambil('https://site.api.espn.com/apis/v2/sports/' + o.jalur + '/standings', 6500);
  const ent = j && j.children && j.children[0] && j.children[0].standings && j.children[0].standings.entries;
  if (!ent || !ent.length) return [];
  const nilai = (e, n) => { const s = (e.stats || []).find(x => x.name === n); return s ? s.value : undefined; };
  const urut = ent.slice().sort((a, b) => (nilai(a, 'rank') ?? 99) - (nilai(b, 'rank') ?? 99));
  const baris = urut.slice(0, 20).map((e, i) =>
    (nilai(e, 'rank') ?? i + 1) + '. ' + ((e.team && e.team.displayName) || '?') + ' - ' + (nilai(e, 'points') ?? '?') + ' poin (' + (nilai(e, 'gamesPlayed') ?? '?') + ' laga)');
  return [{ title: 'Klasemen ' + o.nama + ' (ESPN)', url: o.web.replace('/scoreboard/', '/standings/'), snippet: baris.join('\n') }];
}

// ===== 5) Kurs: open.er-api.com =====
async function kurs(teks = '') {
  const j = await ambil('https://open.er-api.com/v6/latest/USD', 6000);
  const r = j && j.rates;
  if (!r || !r.IDR) return [];
  const per = k => { const v = k === 'USD' ? 1 : r[k]; return v ? rp(r.IDR / v) : null; };
  const baris = ['USD', 'EUR', 'SGD', 'MYR', 'JPY', 'SAR', 'AUD', 'GBP'].map(k => per(k) && '1 ' + k + ' = ' + per(k)).filter(Boolean);
  let konv = '';
  const kv = cariKonversi(teks);
  if (kv) { const v = kv.kode === 'USD' ? 1 : r[kv.kode]; if (v) konv = 'Hasil konversi: ' + angka(kv.n) + ' ' + kv.kode + ' = ' + rp(kv.n * r.IDR / v) + '\n'; }
  return [{ title: 'Kurs mata uang terhadap rupiah', url: 'https://www.exchangerate-api.com', snippet: konv + 'Pembaruan terakhir: ' + (j.time_last_update_utc || '-') + '\n' + baris.join('\n') }];
}

// ===== 6) Kripto: CoinGecko =====
const KOIN = [
  { re: /\b(bitcoin|btc)\b/i, id: 'bitcoin', nama: 'Bitcoin' },
  { re: /\b(ethereum|eth)\b/i, id: 'ethereum', nama: 'Ethereum' },
  { re: /\bsolana\b/i, id: 'solana', nama: 'Solana' },
  { re: /\bdogecoin\b/i, id: 'dogecoin', nama: 'Dogecoin' },
  { re: /\bxrp\b/i, id: 'ripple', nama: 'XRP' },
  { re: /\bbnb\b/i, id: 'binancecoin', nama: 'BNB' }
];
async function kripto(teks) {
  let pilih = KOIN.filter(k => k.re.test(teks));
  if (!pilih.length) pilih = KOIN.slice(0, 3);
  const j = await ambil('https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd,idr&include_24hr_change=true&ids=' + pilih.map(k => k.id).join(','), 6000);
  if (!j) return [];
  const baris = pilih.filter(k => j[k.id] && j[k.id].usd != null).map(k => {
    const d = j[k.id]; const ch = d.usd_24h_change;
    return k.nama + ': US$' + angka(d.usd) + (d.idr != null ? ' (' + rp(d.idr) + ')' : '') + (ch != null ? ', 24 jam: ' + (ch >= 0 ? '+' : '') + angka(ch, 1) + '%' : '');
  });
  if (!baris.length) return [];
  return [{ title: 'Harga kripto (CoinGecko)', url: 'https://www.coingecko.com', snippet: 'Harga saat ini:\n' + baris.join('\n') }];
}

// ===== 7) Cuaca: Open-Meteo =====
const WMO = { 0: 'cerah', 1: 'cerah berawan', 2: 'berawan sebagian', 3: 'berawan tebal', 45: 'berkabut', 48: 'berkabut', 51: 'gerimis ringan', 53: 'gerimis', 55: 'gerimis lebat', 61: 'hujan ringan', 63: 'hujan sedang', 65: 'hujan lebat', 80: 'hujan lokal ringan', 81: 'hujan lokal sedang', 82: 'hujan lokal deras', 95: 'badai petir', 96: 'badai petir dan hujan es', 99: 'badai petir dan hujan es lebat' };
const kodeCuaca = c => WMO[c] || 'cuaca bervariasi';

function kotaDariTeks(t) {
  const bunuhWaktu = s => s.replace(/\b(hari ini|besok|lusa|sekarang|saat ini|minggu ini|nanti|malam|pagi|siang|sore|gimana|bagaimana|apakah|akan|ya|dong|kak)\b.*$/i, '').replace(/[?.!,]+$/, '').trim();
  const m = String(t).match(/\b(?:cuaca|prakiraan)\s+(?:cuaca\s+)?(?:di\s+|kota\s+|kab(?:upaten)?\.?\s+)?([a-z][a-z .'-]{2,30})/i);
  let k = m ? bunuhWaktu(m[1]) : '';
  if (!k) { const m2 = String(t).match(/\bdi\s+([a-z][a-z ]{2,25})\s*[?.!]*$/i); if (m2) k = bunuhWaktu(m2[1]); }
  return k;
}

async function cuaca(kota) {
  if (!kota) return [];
  let p;
  if (typeof kota === 'object') p = { name: kota.nama || 'lokasi Anda', latitude: kota.lat, longitude: kota.lon };
  else { const g = await ambil('https://geocoding-api.open-meteo.com/v1/search?count=1&language=id&format=json&name=' + encodeURIComponent(kota), 5000); p = g && g.results && g.results[0]; }
  if (!p) return [];
  const j = await ambil('https://api.open-meteo.com/v1/forecast?latitude=' + p.latitude + '&longitude=' + p.longitude +
    '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3', 6000);
  if (!j || !j.current || !j.daily) return [];
  const c = j.current, d = j.daily;
  const label = ['Hari ini', 'Besok', 'Lusa'];
  const hari = (d.time || []).map((_, i) => label[i] + ': ' + Math.round(d.temperature_2m_min[i]) + '-' + Math.round(d.temperature_2m_max[i]) + '°C, ' + kodeCuaca(d.weather_code[i]) +
    (d.precipitation_probability_max && d.precipitation_probability_max[i] != null ? ', peluang hujan ' + d.precipitation_probability_max[i] + '%' : ''));
  const lokasi = [p.name, p.admin1].filter(Boolean).join(', ');
  return [{ title: 'Cuaca ' + lokasi + ' (Open-Meteo)', url: 'https://open-meteo.com', snippet: 'Sekarang: ' + Math.round(c.temperature_2m) + '°C, ' + kodeCuaca(c.weather_code) + ', kelembapan ' + c.relative_humidity_2m + '%, angin ' + Math.round(c.wind_speed_10m) + ' km/jam.\n' + hari.join('\n') }];
}

// ===== 8) Gempa: BMKG =====
async function gempa() {
  const [a, b] = await Promise.all([
    ambil('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', 6000),
    ambil('https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json', 6000)
  ]);
  const baris = [];
  const g = a && a.Infogempa && a.Infogempa.gempa;
  if (g) baris.push('Gempa terbaru: M' + g.Magnitude + ', ' + g.Tanggal + ' ' + g.Jam + ', kedalaman ' + g.Kedalaman + ', ' + g.Wilayah + '. ' + (g.Potensi || '') + (g.Dirasakan ? ' Dirasakan: ' + g.Dirasakan : ''));
  const list = b && b.Infogempa && b.Infogempa.gempa;
  if (Array.isArray(list) && list.length) {
    baris.push('Gempa dirasakan baru-baru ini:');
    list.slice(0, 5).forEach(x => baris.push('- M' + x.Magnitude + ', ' + x.Tanggal + ' ' + x.Jam + ', ' + x.Wilayah + (x.Dirasakan ? ' (dirasakan: ' + x.Dirasakan + ')' : '')));
  }
  if (!baris.length) return [];
  return [{ title: 'Gempa terkini (BMKG)', url: 'https://www.bmkg.go.id/gempabumi/gempabumi-terkini', snippet: baris.join('\n') }];
}

// ===== 9) Teknologi: Hacker News =====
async function hackerNews() {
  const j = await ambil('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=8', 6000);
  const hits = (j && j.hits) || [];
  if (!hits.length) return [];
  const baris = hits.filter(h => h.title).map((h, i) => (i + 1) + '. ' + h.title + ' (' + (h.points || 0) + ' poin)');
  return [{ title: 'Hacker News (teknologi yang sedang naik)', url: 'https://news.ycombinator.com', snippet: 'Judul berbahasa Inggris:\n' + baris.join('\n') }];
}

// ===== 10) Pencarian umum: Firecrawl (opsional) =====
async function firecrawl(q, key) {
  const j = await ambil('https://api.firecrawl.dev/v2/search', 8000, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: String(q).slice(0, 300), limit: 5 })
  });
  const web = (j && j.data && j.data.web) || [];
  return web.slice(0, 5).map(w => ({
    title: String(w.title || w.url || '').slice(0, 160),
    url: String(w.url || ''),
    baca: true,
    snippet: String(w.description || w.snippet || w.markdown || '').replace(/\s+/g, ' ').slice(0, 350)
  })).filter(w => w.url && !BLOK_SUMBER.test(hostDari(w.url)));
}

// ===== 11) Saham, indeks, emas, minyak: Yahoo Finance (API tidak resmi) =====
const SAHAM_UMUM = ['BBCA', 'BBRI', 'BMRI', 'BBNI', 'TLKM', 'ASII', 'GOTO', 'BREN', 'ADRO', 'UNVR', 'ANTM', 'ICBP', 'INDF', 'AMMN', 'MDKA', 'PGAS', 'PTBA', 'ITMG', 'CPIN', 'KLBF', 'SMGR', 'BUMI', 'MEDC', 'ARTO', 'EMTK'];
const BUKAN_KODE = ['naik', 'turun', 'hari', 'yang', 'paling', 'terbaik', 'murah', 'bagus', 'mana', 'dulu', 'lagi', 'apa', 'saat', 'besok', 'tren', 'baik', 'layak'];
const PASAR = [
  { re: /\bihsg\b|\bindeks harga saham\b/i, s: '^JKSE', nama: 'IHSG (indeks saham Indonesia)' },
  { re: /\b(emas|gold|antam)\b/i, s: 'GC=F', nama: 'Emas dunia (futures, USD per ons troi)', emas: true },
  { re: /\b(minyak|brent)\b/i, s: 'BZ=F', nama: 'Minyak Brent (USD per barel)' },
  { re: /\b(s&p|wall street)\b/i, s: '^GSPC', nama: 'S&P 500' },
  { re: /\bnasdaq\b/i, s: '^IXIC', nama: 'Nasdaq Composite' },
  { re: /\bdow jones\b/i, s: '^DJI', nama: 'Dow Jones' }
];
const UA_BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function simbolSaham(t) {
  const out = new Set();
  const m = String(t).match(/\bsaham\s+([a-z]{4})\b/i);
  if (m && !BUKAN_KODE.includes(m[1].toLowerCase())) out.add(m[1].toUpperCase());
  for (const k of SAHAM_UMUM) if (new RegExp('\\b' + k + '\\b', 'i').test(t)) out.add(k);
  return [...out].slice(0, 3);
}

function daftarPasar(t) {
  return [
    ...simbolSaham(t).map(k => ({ s: k + '.JK', nama: 'Saham ' + k, saham: true })),
    ...PASAR.filter(p => p.re.test(t))
  ];
}
const PASAR_DEFAULT = PASAR.filter(p => p.s === '^JKSE' || p.s === 'GC=F');

async function yahoo(simbol) {
  const j = await ambil('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(simbol) + '?interval=1d&range=5d', 6000, { headers: { 'User-Agent': UA_BROWSER } });
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r || !r.meta || r.meta.regularMarketPrice == null) return null;
  const tutup = ((r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || []).filter(x => x != null);
  return {
    harga: r.meta.regularMarketPrice,
    prev: tutup.length >= 2 ? tutup[tutup.length - 2] : null,
    mata: r.meta.currency || '',
    nama: r.meta.shortName || r.meta.longName || '',
    waktu: r.meta.regularMarketTime ? wib(r.meta.regularMarketTime * 1000) : ''
  };
}

async function pasar(daftar) {
  const data = await Promise.all(daftar.map(d => yahoo(d.s)));
  let idr = null;
  if (daftar.some(d => d.emas)) { const k = await ambil('https://open.er-api.com/v6/latest/USD', 5000); idr = k && k.rates && k.rates.IDR; }
  const baris = [];
  data.forEach((x, i) => {
    if (!x) return;
    const d = daftar[i];
    const ubah = x.prev ? (x.harga - x.prev) / x.prev * 100 : null;
    let b = d.nama + (d.saham && x.nama ? ' (' + x.nama + ')' : '') + ': ' + angka(x.harga) + (x.mata ? ' ' + x.mata : '') +
      (ubah != null ? ', ' + (ubah >= 0 ? '+' : '') + angka(ubah, 2) + '% dibanding penutupan sebelumnya' : '') + (x.waktu ? ' (data ' + x.waktu + ')' : '');
    if (d.emas && x.mata === 'USD' && idr) b += '; perkiraan ' + rp(x.harga * idr / 31.1035) + ' per gram (konversi harga dunia, BUKAN harga resmi Antam atau toko emas)';
    baris.push(b);
  });
  if (!baris.length) return [];
  return [{ title: 'Pasar dan komoditas (Yahoo Finance)', url: 'https://finance.yahoo.com', snippet: 'Data pasar (bisa tertunda, bukan saran investasi):\n' + baris.join('\n') }];
}

// ===== 12) Konversi mata uang di dalam pertanyaan ("100 dolar berapa rupiah") =====
const MATA = { usd: 'USD', dolar: 'USD', euro: 'EUR', eur: 'EUR', sgd: 'SGD', myr: 'MYR', ringgit: 'MYR', yen: 'JPY', jpy: 'JPY', sar: 'SAR', riyal: 'SAR', aud: 'AUD', gbp: 'GBP' };
function angkaId(s) {
  s = String(s);
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(',', '.');
  const n = parseFloat(s); return isFinite(n) ? n : null;
}
function cariKonversi(t) {
  const m = String(t).match(/(\d[\d.,]*)\s*(usd|dolar|euro|eur|sgd|myr|ringgit|yen|jpy|sar|riyal|aud|gbp)\b/i);
  if (!m) return null;
  const n = angkaId(m[1]); if (n == null) return null;
  return { n, kode: MATA[m[2].toLowerCase()] };
}

// ===== 13) Helper kota (dipakai sholat, udara) =====
function kotaSetelah(t, kata) {
  const bunuh = s => s.replace(/\b(hari ini|besok|lusa|sekarang|saat ini|minggu ini|nanti|malam|pagi|siang|sore|gimana|bagaimana|apakah|akan|ya|dong|kak|jam berapa|subuh|maghrib|isya|dzuhur|zuhur|ashar|imsak|adzan|azan|sholat|salat|shalat|udara|polusi)\b.*$/i, '').replace(/[?.!,]+$/, '').trim();
  const m = new RegExp('\\b(?:' + kata + ')\\s+(?:di\\s+|kota\\s+|kab(?:upaten)?\\.?\\s+)?([a-z][a-z .\'-]{2,30})', 'i').exec(String(t));
  let k = m ? bunuh(m[1]) : '';
  if (!k) { const m2 = String(t).match(/\bdi\s+([a-z][a-z ]{2,25})\s*[?.!]*$/i); if (m2) k = bunuh(m2[1]); }
  return k;
}
async function geo(kota) {
  const g = await ambil('https://geocoding-api.open-meteo.com/v1/search?count=1&language=id&format=json&name=' + encodeURIComponent(kota), 5000);
  return (g && g.results && g.results[0]) || null;
}

// ===== 14) Jadwal sholat: Aladhan (metode Kemenag RI) =====
async function sholat(kota) {
  if (!kota) return [];
  const nm = typeof kota === 'object' ? (kota.nama || 'lokasi Anda') : kota;
  const dalamIndo = typeof kota === 'object' && kota.lat > -11.5 && kota.lat < 6.5 && kota.lon > 94.5 && kota.lon < 141.5;
  const j = await ambil(typeof kota === 'object'
    ? 'https://api.aladhan.com/v1/timings?latitude=' + kota.lat + '&longitude=' + kota.lon + (dalamIndo ? '&method=20' : '')
    : 'https://api.aladhan.com/v1/timingsByCity?method=20&country=Indonesia&city=' + encodeURIComponent(kota), 6000);
  const tm = j && j.data && j.data.timings;
  if (!tm) return [];
  const f = k => String(tm[k] || '').slice(0, 5);
  return [{ title: 'Jadwal sholat ' + nm + ' (Aladhan' + (typeof kota === 'object' && !dalamIndo ? '' : ', metode Kemenag RI') + ')', url: 'https://aladhan.com',
    snippet: 'Tanggal ' + ((j.data.date && j.data.date.readable) || 'hari ini') + ' (waktu setempat):\nImsak ' + f('Imsak') + ', Subuh ' + f('Fajr') + ', Terbit ' + f('Sunrise') + ', Dzuhur ' + f('Dhuhr') + ', Ashar ' + f('Asr') + ', Maghrib ' + f('Maghrib') + ', Isya ' + f('Isha') }];
}

// ===== 15) Hari libur nasional: Nager.Date =====
async function libur() {
  const th = Number(ymd(0).slice(0, 4));
  const [a, b] = await Promise.all([
    ambil('https://date.nager.at/api/v3/PublicHolidays/' + th + '/ID', 6000),
    ambil('https://date.nager.at/api/v3/PublicHolidays/' + (th + 1) + '/ID', 6000)
  ]);
  const semua = [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])];
  const hari = ymd(0, '-');
  const depan = semua.filter(x => x && x.date >= hari).sort((x, y) => (x.date < y.date ? -1 : 1)).slice(0, 6);
  if (!depan.length) return [];
  const tgl = d => { try { return new Date(d + 'T00:00:00Z').toLocaleDateString('id-ID', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return d; } };
  return [{ title: 'Hari libur nasional berikutnya (Nager.Date)', url: 'https://date.nager.at',
    snippet: 'Daftar libur nasional (belum tentu termasuk cuti bersama; rujuk SKB 3 Menteri):\n' + depan.map(x => tgl(x.date) + ': ' + (x.localName || x.name)).join('\n') }];
}

// ===== 16) Kualitas udara: Open-Meteo =====
function kategoriAQI(n) {
  if (n <= 50) return 'baik'; if (n <= 100) return 'sedang'; if (n <= 150) return 'tidak sehat bagi kelompok sensitif';
  if (n <= 200) return 'tidak sehat'; if (n <= 300) return 'sangat tidak sehat'; return 'berbahaya';
}
async function udara(kota) {
  if (!kota) return [];
  const p = typeof kota === 'object' ? { name: kota.nama || 'lokasi Anda', latitude: kota.lat, longitude: kota.lon } : await geo(kota);
  if (!p) return [];
  const j = await ambil('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + p.latitude + '&longitude=' + p.longitude + '&current=us_aqi,pm2_5,pm10&timezone=auto', 6000);
  const c = j && j.current;
  if (!c || c.us_aqi == null) return [];
  return [{ title: 'Kualitas udara ' + [p.name, p.admin1].filter(Boolean).join(', ') + ' (Open-Meteo)', url: 'https://open-meteo.com/en/docs/air-quality-api',
    snippet: 'Indeks AQI (standar AS): ' + Math.round(c.us_aqi) + ' - ' + kategoriAQI(c.us_aqi) + '. PM2.5: ' + angka(c.pm2_5, 1) + ' µg/m³, PM10: ' + angka(c.pm10, 1) + ' µg/m³.' }];
}

// ===== 17) Ringkasan Wikipedia untuk pertanyaan "siapa / apa itu" =====
async function wikiRingkas(q) {
  if (!q) return [];
  const s = await ambil('https://id.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&origin=*&srsearch=' + encodeURIComponent(q), 5000);
  const judul = s && s.query && s.query.search && s.query.search[0] && s.query.search[0].title;
  if (!judul) return [];
  const r = await ambil('https://id.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(String(judul).replace(/ /g, '_')), 5000);
  if (!r || !r.extract) return [];
  const url = (r.content_urls && r.content_urls.desktop && r.content_urls.desktop.page) || 'https://id.wikipedia.org/wiki/' + encodeURIComponent(String(judul).replace(/ /g, '_'));
  return [{ title: 'Wikipedia: ' + judul, url, snippet: bersih(r.extract).slice(0, 600) }];
}

// ===== 18) RSS media Indonesia: Antara dan CNN Indonesia (ada ringkasan isi, bukan hanya judul) =====
const RSS_TOPIK = [
  { re: /\b(bola|liga|skor|olahraga|pertandingan|laga|juara|motogp|f1|nba|bulutangkis|bwf|tenis|piala|timnas|transfer)\b/i, antara: 'olahraga', cnn: 'olahraga' },
  { re: /\b(harga|saham|ihsg|rupiah|ekonomi|bisnis|inflasi|bbm|emas|kurs|dolar)\b/i, antara: 'ekonomi', cnn: 'ekonomi' },
  { re: /\b(artis|selebriti|seleb|film|konser|gosip|musik|hiburan|drakor)\b/i, antara: 'hiburan', cnn: 'hiburan' },
  { re: /\b(teknologi|tech|gadget|aplikasi|smartphone|startup)\b/i, antara: 'tekno', cnn: 'teknologi' },
  { re: /\b(presiden|dpr|menteri|politik|pilkada|pemilu|partai|pemerintah)\b/i, antara: 'politik', cnn: 'nasional' },
  { re: /\b(gempa|banjir|bencana|kecelakaan|kebakaran|polisi|kriminal)\b/i, antara: 'terkini', cnn: 'nasional' }
];
async function rssMedia(url, nama, q, maks) {
  const xml = await ambil(url, 6000, {}, 'text');
  if (!xml) return [];
  const item = (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 30).map(b => ({
    title: bersih((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1]),
    url: bersih((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1]),
    desk: bersih((b.match(/<description>([\s\S]*?)<\/description>/) || [])[1]).slice(0, 180),
    tgl: bersih((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1])
  })).filter(x => x.title && x.url);
  const kata = String(q || '').toLowerCase().split(/\s+/).filter(w => w.length >= 4);
  const skor = x => kata.reduce((n, w) => n + ((x.title + ' ' + x.desk).toLowerCase().includes(w) ? 1 : 0), 0);
  let pilih = kata.length ? item.filter(x => skor(x) > 0).sort((a, b) => skor(b) - skor(a)) : [];
  if (!pilih.length) pilih = item;
  return pilih.slice(0, maks).map(x => ({ title: x.title, url: x.url, baca: true, _ms: Date.parse(x.tgl) || 0, snippet: [nama, x.tgl ? wib(x.tgl) + ' (' + umurLabel(Date.parse(x.tgl)) + ')' : '', x.desk].filter(Boolean).join(' • ') }));
}
async function rssGabung(t) {
  const q = kueriBersih(t) || String(t || '').slice(0, 120);
  const tp = RSS_TOPIK.find(x => x.re.test(t)) || { antara: 'terkini', cnn: 'nasional' };
  const [a, c] = await Promise.all([
    rssMedia('https://www.antaranews.com/rss/' + tp.antara + '.xml', 'Antara', q, 4),
    rssMedia('https://www.cnnindonesia.com/' + tp.cnn + '/rss', 'CNN Indonesia', q, 4)
  ]);
  return [...a, ...c];
}

// Judul saja sering membuat AI menebak. Untuk beberapa hasil dengan tautan langsung ke situs media,
// ambil beberapa paragraf awal artikel agar jawaban berdasar isi, bukan sekadar judul.
async function isiArtikel(url) {
  let html = await ambil(url, 4500, { headers: { 'User-Agent': UA_BROWSER, 'Accept-Language': 'id,en;q=0.8' } }, 'text');
  if (!html) return '';
  html = html.slice(0, 400000).replace(/<(script|style|noscript|svg|header|footer|nav|aside|form)[\s\S]*?<\/\1>/gi, ' ');
  const paragraf = (html.match(/<p[^>]*>[\s\S]*?<\/p>/gi) || []).map(bersih)
    .filter(p => p.length > 70 && !/cookie|langganan|baca juga|iklan|hak cipta|copyright|ikuti kami/i.test(p));
  return paragraf.slice(0, 4).join(' ').slice(0, 900);
}
async function perkayaIsi(daftar) {
  const calon = daftar.filter(h => h.baca && h.url && !h.diperkaya).slice(0, 3);
  await Promise.all(calon.map(async h => {
    h.diperkaya = true;
    const isi = await isiArtikel(h.url);
    if (isi) h.snippet = (h.snippet ? h.snippet + ' | ' : '') + 'Isi artikel: ' + isi;
  }));
}

// ===== Bukti untuk pertanyaan fakta tentang orang, klub, atau organisasi nyata =====
// Model sering mengarang detail spesifik (tanggal transfer, nama keluarga, tim). Untuk pertanyaan seperti itu kita ambil
// BUKTI dari Wikipedia (Inggris dan Indonesia) lebih dulu, lalu AI hanya boleh menyebut apa yang tertulis di bukti.
const IGNORE_NAMA = new Set(('apakah apa siapa kapan dimana mana kenapa mengapa bagaimana berapa tentang jelaskan ceritakan tolong dan yang atau dia ia nya itu ini saya kamu anda aku kita mereka pada dari ke dengan untuk dalam ' +
  'sudah belum masih telah akan sedang tahun bulan hari tim klub pindah kembali keluarga benar-benar benarkah betulkah katanya kabarnya isu di berikan buatkan carikan cari tulis tuliskan ringkas rangkum terjemahkan hitung ' +
  'halo hai terima kasih maaf ya oke lalu terus kalau jadi lagi juga karena oleh bisa mau ingin gimana kok sih dong deh nih tuh ' +
  'jam jadwal hasil skor klasemen harga berita kabar info update daftar ada adakah bisakah boleh haruskah kah pukul waktu tanggal ' +
  'senin selasa rabu kamis jumat sabtu minggu januari februari maret april mei juni juli agustus september oktober november desember ' +
  'hari-ini sekarang besok kemarin lusa nanti malam pagi siang sore dini pengganti penerus depan lawan melawan versus vs sebelum sesudah setelah ketika saat').split(' '));
const PARTIKEL_NAMA = new Set(['ter', 'van', 'de', 'den', 'der', 'dos', 'da', 'bin', 'al', 'el', 'la', 'le', 'von', 'del', 'du']);   // "di" sengaja tidak ada: huruf kecil berarti kata depan
export function entitasDari(teks) {
  const kata = String(teks || '').split(/[\s,?!.;:()"“”]+/).filter(Boolean);
  const kapital = x => /^[A-ZÀ-ÝŁŚŹŻ]/.test(x);
  const out = [];
  for (let i = 0; i < kata.length; i++) {
    const x = kata[i];
    if (!kapital(x) || IGNORE_NAMA.has(x.toLowerCase())) continue;
    let mulai = i;
    if (i > 0) {   // sertakan partikel atau nama depan huruf kecil tepat sebelumnya ("ter Stegen", "marc Marquez")
      const p = kata[i - 1], pl = p.toLowerCase();
      if (PARTIKEL_NAMA.has(pl) || (!kapital(p) && /^[a-zà-ÿ]{3,}$/.test(p) && !IGNORE_NAMA.has(pl))) mulai = i - 1;
    }
    let j = i;
    while (j + 1 < kata.length && kapital(kata[j + 1]) && !IGNORE_NAMA.has(kata[j + 1].toLowerCase())) j++;
    out.push(kata.slice(mulai, j + 1).join(' '));
    i = j;
  }
  return [...new Set(out)];
}
const RE_ATRIBUT = /\b(keluarga|saudara|kakak|adik|orang ?tua|ayah|ibu|istri|suami|menikah|pacar|anak|putra|putri|lahir|umur|usia|klub|tim|pindah|transfer|gabung|bergabung|kontrak|gaji|kembali|dipinjamkan|pinjam|hengkang|pensiun|cedera|karier|karir|debut|prestasi|gelar|juara|trofi|rekor|penghargaan)\b/i;
export function perluBukti(teks) {
  const t = String(teks || '');
  if (RE_TANPA_CARI.test(t)) return false;
  return entitasDari(t).length > 0 && RE_ATRIBUT.test(t);
}
const PETA_ATRIBUT = [
  [/keluarga|saudara|kakak|adik|orang ?tua|ayah|ibu|istri|suami|menikah|pacar|anak|putra|putri/i, 'family brother sister father mother parents married wife husband partner girlfriend son daughter child personal life keluarga saudara ayah ibu istri suami menikah anak pribadi'],
  [/lahir|umur|usia/i, 'born birth nationality lahir kelahiran kebangsaan'],
  [/pindah|transfer|gabung|bergabung|kontrak|klub|tim|kembali|pinjam|dipinjamkan|hengkang|gaji/i, 'joined signed transfer moved contract loan left returned club team season bergabung pindah kontrak dipinjamkan kembali meninggalkan klub musim'],
  [/juara|gelar|prestasi|penghargaan|rekor|trofi/i, 'champion title won award record trophy juara gelar penghargaan rekor'],
  [/pensiun|cedera/i, 'retire retirement injury injured surgery pensiun cedera operasi'],
  [/karier|karir|debut/i, 'career debut karier']
];
function kataKunciBukti(teks, entitas) {
  const k = new Set();
  for (const [re, daftar] of PETA_ATRIBUT) if (re.test(teks)) daftar.split(' ').forEach(x => k.add(x));
  const namaLower = new Set(entitas.join(' ').toLowerCase().split(/\s+/));
  String(teks).toLowerCase().split(/[^a-zà-ÿ0-9]+/).filter(x => x.length >= 4 && !IGNORE_NAMA.has(x) && !namaLower.has(x)).forEach(x => k.add(x));
  return k;
}
function pilihKalimat(isi, kunci, maks) {
  const kalimat = [];
  for (const p of isi.split(/\n+/)) {
    if (/^=+\s.*\s=+$/.test(p.trim()) || p.length < 40) continue;
    for (const k of p.split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)) if (k.length > 30) kalimat.push(k.trim());
  }
  const skor = kalimat.map((k, i) => { const l = k.toLowerCase(); let n = 0; kunci.forEach(x => { if (l.includes(x)) n++; }); return { k, i, n }; });
  const terpilih = skor.filter(x => x.n >= 1).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 8).sort((a, b) => a.i - b.i);
  let out = '';
  for (const x of terpilih) { if ((out + x.k).length > maks) break; out += (out ? ' ' : '') + x.k; }
  return out;
}
async function wikiBukti(entitas, teks) {
  const kunci = kataKunciBukti(teks, entitas);
  const tugas = [];
  for (const ent of entitas.slice(0, 2)) for (const lang of ['en', 'id']) tugas.push((async () => {
    const s = await ambil('https://' + lang + '.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&origin=*&srsearch=' + encodeURIComponent(ent), 5000);
    const judul = s && s.query && s.query.search && s.query.search[0] && s.query.search[0].title;
    if (!judul) return null;
    const j = await ambil('https://' + lang + '.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&origin=*&titles=' + encodeURIComponent(judul), 6500);
    const hal = j && j.query && j.query.pages && Object.values(j.query.pages)[0];
    const isi = hal && hal.extract;
    return isi ? { lang, judul, isi: String(isi).slice(0, 150000) } : null;
  })());
  const halaman = (await Promise.all(tugas)).filter(Boolean);
  const lihat = new Set(); const out = [];
  for (const h of halaman) {
    const id = h.lang + ':' + h.judul; if (lihat.has(id)) continue; lihat.add(id);
    const lead = (h.isi.split(/\n+/).find(p => p.trim().length > 40) || '').slice(0, 420);
    const relevan = pilihKalimat(h.isi, kunci, 1300);
    out.push({
      title: 'Wikipedia (' + h.lang + '): ' + h.judul,
      url: 'https://' + h.lang + '.wikipedia.org/wiki/' + encodeURIComponent(h.judul.replace(/ /g, '_')),
      snippet: lead + (relevan && !lead.includes(relevan.slice(0, 40)) ? ' | Bagian relevan: ' + relevan : '')
    });
  }
  return out.slice(0, 4);
}

// ===== Jadwal dan hasil tim: TheSportsDB (kunci publik gratis), pelengkap ESPN =====
async function jadwalTimDb(nama) {
  const s = await ambil('https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=' + encodeURIComponent(nama), 5000);
  const daftar = (s && s.teams) || [];
  const tim = daftar.find(x => /soccer|football/i.test(x.strSport || '')) || daftar[0];
  if (!tim || !tim.idTeam) return [];
  const [n, l] = await Promise.all([
    ambil('https://www.thesportsdb.com/api/v1/json/3/eventsnext.php?id=' + tim.idTeam, 5000),
    ambil('https://www.thesportsdb.com/api/v1/json/3/eventslast.php?id=' + tim.idTeam, 5000)
  ]);
  const adaJam = e => e.strTime && e.strTime !== '00:00:00';
  const waktuEv = e => !e.dateEvent ? '' : (adaJam(e) ? wib(e.dateEvent + 'T' + e.strTime + 'Z') : e.dateEvent + ' (jam belum tercatat)');
  const baris = [];
  const depan = ((n && n.events) || []).slice(0, 3).map(e => '- ' + (e.strEvent || (e.strHomeTeam + ' vs ' + e.strAwayTeam)) + ' (' + (e.strLeague || '') + ') - ' + waktuEv(e));
  const lalu = ((l && l.results) || []).slice(0, 3).map(e => '- ' + e.strHomeTeam + ' ' + (e.intHomeScore ?? '?') + ' - ' + (e.intAwayScore ?? '?') + ' ' + e.strAwayTeam + ' (' + (e.strLeague || '') + ', ' + (e.dateEvent || '') + ')');
  if (depan.length) baris.push('Jadwal berikutnya:\n' + depan.join('\n'));
  if (lalu.length) baris.push('Hasil terakhir:\n' + lalu.join('\n'));
  if (!baris.length) return [];
  return [{ title: (tim.strTeam || nama) + ' - jadwal dan hasil (TheSportsDB)', url: 'https://www.thesportsdb.com/team/' + tim.idTeam, snippet: baris.join('\n') }];
}

// ===== Berita: Bing News RSS. Berbeda dari Google News, tiap berita membawa RINGKASAN ISI dan tautan langsung ke penerbit =====
const tagXml = (b, n) => bersih((b.match(new RegExp('<' + n + '[^>]*>([\\s\\S]*?)<\\/' + n + '>')) || [])[1]);
async function beritaBing(q) {
  const xml = await ambil('https://www.bing.com/news/search?q=' + encodeURIComponent(q) + '&format=rss&setmkt=id-ID&setlang=id-ID', 6000, { headers: { 'User-Agent': UA_BROWSER } }, 'text');
  if (!xml) return [];
  const out = [];
  for (const b of (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 12)) {
    const judul = tagXml(b, 'title'), link = tagXml(b, 'link'), desk = tagXml(b, 'description').slice(0, 260), sumber = tagXml(b, 'News:Source'), tgl = tagXml(b, 'pubDate');
    let url = link;
    try { const asli = new URL(link).searchParams.get('url'); if (asli) url = asli; } catch (e) {}
    if (judul && url) out.push({ title: judul, url, baca: true, _sumber: sumber, _ms: Date.parse(tgl) || 0,
      snippet: [sumber, tgl ? wib(tgl) + ' (' + umurLabel(Date.parse(tgl)) + ')' : '', desk].filter(Boolean).join(' • ') });
  }
  return rapikanBerita(out, true).slice(0, 8);
}

// Uji langsung dari server: apakah tiap sumber data benar-benar bisa dijangkau? (dipakai GET /api/chat?uji=1)
export async function ujiSumber() {
  const uji = async (nama, url, hitung) => {
    const t0 = Date.now();
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA_BROWSER }, signal: AbortSignal.timeout(7000) });
      const teks = await r.text();
      let hasil = ''; try { hasil = hitung(teks); } catch (e) { hasil = 'format tidak dikenali'; }
      return { nama, ok: r.ok, status: r.status, ms: Date.now() - t0, hasil };
    } catch (e) { return { nama, ok: false, status: 0, ms: Date.now() - t0, hasil: (e && e.name === 'TimeoutError') ? 'timeout' : ((e && e.message) || 'error') }; }
  };
  const item = t => (t.match(/<item>/g) || []).length + ' berita';
  return Promise.all([
    uji('ESPN', 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard?dates=' + ymd(-1) + '-' + ymd(2), t => (JSON.parse(t).events || []).length + ' pertandingan'),
    uji('Google News', 'https://news.google.com/rss/search?q=barcelona&hl=id&gl=ID&ceid=ID:id', item),
    uji('Bing News', 'https://www.bing.com/news/search?q=barcelona&format=rss&setmkt=id-ID', item),
    uji('Wikipedia', 'https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&srsearch=Marc%20Marquez', t => JSON.parse(t).query.search[0].title),
    uji('TheSportsDB', 'https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=Barcelona', t => ((JSON.parse(t).teams || [])[0] || {}).strTeam || 'kosong'),
    uji('Yahoo Finance', 'https://query1.finance.yahoo.com/v8/finance/chart/%5EJKSE?interval=1d&range=5d', t => 'harga ' + JSON.parse(t).chart.result[0].meta.regularMarketPrice),
    uji('Antara RSS', 'https://www.antaranews.com/rss/terkini.xml', item)
  ]);
}

// Label keandalan tiap hasil. Dipakai untuk menyaring sumber lemah dan diteruskan ke AI agar ia tahu mana yang boleh dijadikan fakta.
const HOST_RESMI = /(\.go\.id|\.gov|\.ac\.id|\.edu|bmkg|who\.int|un\.org|worldbank|imf\.org)$/i;
function kelasDari(p, h) {
  if (p === 1) return 'DATA LANGSUNG';
  if (p === 2) return 'SINYAL TREN';
  if (p === 3) return 'REFERENSI';
  const nama = (h._sumber || '') + ' ' + String(h.snippet || '').split(' • ')[0];
  const host = hostDari(h.url);
  if (BLOK_SUMBER.test(nama) || BLOK_SUMBER.test(host)) return 'LAINNYA';
  if (HOST_RESMI.test(host) || SUMBER_TERPERCAYA.test(nama) || SUMBER_TERPERCAYA.test(host)) return 'MEDIA TEPERCAYA';
  return 'LAINNYA';
}

// ===== Pengatur: pilih sumber sesuai isi pertanyaan, jalankan paralel =====
// Mengembalikan daftar { title, url, snippet } (bentuk sama dengan hasil lama, jadi konteksCari/daftarSumber tetap jalan).
export async function cariTerkini(teks, opsi = {}) {
  const t = String(teks || '');
  const q = kueriBersih(t) || t.slice(0, 120);
  const segar = RE_SEGAR.test(t);
  const tugas = [];
  const tambah = (p, fn, bukti) => tugas.push({ p, fn, bukti: !!bukti });

  // Prioritas 1: data langsung yang spesifik
  const liga = [...OLAHRAGA.filter(o => o.re.test(t)).slice(0, 2), ...timOlahraga(t)].slice(0, 5);
  for (const o of liga) {
    tambah(1, () => cache('skor:' + o.jalur + ':' + String(o.saring || ''), 60000, () => skorOlahraga(o)));
    if (RE_KLASEMEN.test(t) && o.jalur.startsWith('soccer/')) tambah(1, () => cache('klas:' + o.jalur, 300000, () => klasemen(o)));
  }
  if (RE_KURS.test(t)) tambah(1, () => cache('kurs:' + JSON.stringify(cariKonversi(t) || ''), 300000, () => kurs(t)));
  if (RE_KRIPTO.test(t)) tambah(1, () => cache('kripto:' + KOIN.filter(k => k.re.test(t)).map(k => k.id).join(','), 60000, () => kripto(t)));
  const lokasiOk = opsi.lokasi && Number.isFinite(opsi.lokasi.lat) && Number.isFinite(opsi.lokasi.lon) ? opsi.lokasi : null;
  const kotaCadangan = () => lokasiOk || String(opsi.kota || '').trim();
  const kunciKota = x => (typeof x === 'object' ? x.lat.toFixed(2) + ',' + x.lon.toFixed(2) : String(x).toLowerCase());
  if (RE_CUACA.test(t)) {
    const kota = kotaDariTeks(t) || kotaCadangan();
    if (kota) tambah(1, () => cache('cuaca:' + kunciKota(kota), 600000, () => cuaca(kota)));
  }
  if (RE_GEMPA.test(t)) tambah(1, () => cache('gempa', 120000, gempa));

  // Prioritas 2-3: viral / sedang ramai
  if (RE_VIRAL.test(t)) {
    tambah(2, () => cache('tren', 300000, trenGoogle));
    // (wikiPopuler tidak dipanggil lagi: sinyalnya berisik dan sering tidak berkaitan dengan pertanyaan)
  }

  // ----- Tambahan: pasar, sholat, libur, udara, ringkasan Wikipedia, RSS media -----
  const dPasar = daftarPasar(t);
  if (dPasar.length) tambah(1, () => cache('pasar:' + dPasar.map(d => d.s).join(','), 120000, () => pasar(dPasar)));
  if (RE_SHOLAT.test(t)) {
    const kotaS = kotaSetelah(t, 'sholat|salat|shalat|imsak|adzan|azan|subuh|maghrib|isya|dzuhur|zuhur|ashar') || kotaCadangan();
    if (kotaS) tambah(1, () => cache('sholat:' + kunciKota(kotaS), 3600000, () => sholat(kotaS)));
  }
  if (RE_LIBUR.test(t)) tambah(1, () => cache('libur', 3600000, libur));
  if (RE_UDARA.test(t)) {
    const kotaU = kotaSetelah(t, 'polusi|kualitas udara|aqi|udara') || kotaCadangan();
    if (kotaU) tambah(1, () => cache('udara:' + kunciKota(kotaU), 600000, () => udara(kotaU)));
  }
  const entitas = entitasDari(t);
  if (entitas.length && perluBukti(t)) tambah(3, () => cache('wikibukti:' + t.slice(0, 160), 1800000, () => wikiBukti(entitas, t)), true);
  else if (RE_PROFIL.test(t) && !RE_VIRAL.test(t)) tambah(3, () => cache('wikiringkas:' + q, 3600000, () => wikiRingkas(q)));
  const adaData = tugas.some(x => x.p === 1);
  if (!adaData || RE_VIRAL.test(t) || /\b(berita|news)\b/i.test(t)) tambah(4, () => cache('rss:' + t.slice(0, 80), 180000, () => rssGabung(t)));

  // Prioritas 4: berita (selalu)
  const faktaTerkini = segar || RE_PERISTIWA.test(t) || RE_JABATAN.test(t);
  tambah(4, () => cache('berita:' + q + ':' + faktaTerkini, 120000, () => beritaGoogle(q, faktaTerkini, segar ? 7 : 30)));
  // Kueri kedua hanya berisi NAMA (orang/klub) agar kabar terbaru tentang mereka tidak terlewat karena kata kerja pada pertanyaan
  if (entitas.length) tambah(4, () => cache('berita-ent:' + entitas.slice(0, 2).join('|'), 120000, () => beritaGoogle(entitas.slice(0, 2).join(' '), true, 7)));
  tambah(4, () => cache('bing:' + q, 120000, () => beritaBing(q)));
  // Jadwal/hasil tim dari sumber kedua, sebagai pelengkap ESPN
  [...new Set(liga.flatMap(o => o.tim || []))].slice(0, 2).forEach(n => tambah(1, () => cache('tsdb:' + n, 600000, () => jadwalTimDb(n))));

  // Prioritas 5-6: pencarian umum dan teknologi
  if (opsi.firecrawlKey) tambah(5, () => firecrawl(t, opsi.firecrawlKey));
  if (RE_TEKNO.test(t)) tambah(6, () => cache('hn', 300000, hackerNews));

  const selesai = [];
  let timer;
  const jalan = (opsi.hanyaBukti ? tugas.filter(x => x.bukti) : opsi.cepat ? tugas.filter(x => x.p === 1 || x.bukti) : tugas).map(x => x.fn().then(h => { if (h && h.length) selesai.push({ p: x.p, h }); }).catch(() => {}));
  await Promise.race([Promise.all(jalan), new Promise(r => { timer = setTimeout(r, opsi.cepat ? 3500 : 8500); })]);
  clearTimeout(timer);

  selesai.sort((a, b) => a.p - b.p);
  const lihat = new Set();
  let akhir = selesai.flatMap(s => s.h.map(h => { if (!h.kelas) h.kelas = kelasDari(s.p, h); return h; }))
    .filter(h => { const k = h.url + '|' + h.title; return h.url && !lihat.has(k) && lihat.add(k); });
  // Pertanyaan terkini: berita yang lebih tua dari 45 hari bukan "kabar terbaru"
  if (faktaTerkini) akhir = akhir.filter(h => !h._ms || (Date.now() - h._ms) < 45 * 86400000);
  // Bila ada sumber kuat (data langsung / media tepercaya / referensi), sumber lemah dibuang; bila tidak ada, sisakan paling banyak 2 dan beri label
  const kuat = akhir.filter(h => h.kelas !== 'LAINNYA');
  akhir = (kuat.some(h => h.kelas !== 'SINYAL TREN') ? kuat : kuat.concat(akhir.filter(h => h.kelas === 'LAINNYA').slice(0, 2))).slice(0, 12);
  if (!opsi.cepat && (!adaData || RE_VIRAL.test(t))) await perkayaIsi(akhir);
  return akhir;
}

// ===== Dipakai menu "Cari Info" (api/cari.js): panggil satu sumber langsung =====
export async function cariSumber(nama, q, opsi = {}) {
  q = String(q || '').trim();
  const kota = q || String(opsi.kota || '').trim();
  switch (nama) {
    case 'tren': {
      const [a, b] = await Promise.all([cache('tren', 300000, trenGoogle), q ? beritaGoogle(q, true) : Promise.resolve([])]);
      return [...(a || []), ...b];
    }
    case 'olahraga': {
      const ls = [...OLAHRAGA.filter(o => o.re.test(q)).slice(0, 2), ...timOlahraga(q)].slice(0, 5);
      if (!ls.length) return beritaGoogle(q || 'olahraga', true);
      const bag = await Promise.all(ls.flatMap(o => [skorOlahraga(o)].concat(RE_KLASEMEN.test(q) && o.jalur.startsWith('soccer/') ? [klasemen(o)] : [])));
      return bag.flat();
    }
    case 'pasar': { const d = daftarPasar(q); return pasar(d.length ? d : PASAR_DEFAULT); }
    case 'kurs': return kurs(q);
    case 'kripto': return kripto(q || 'bitcoin ethereum solana');
    case 'cuaca': return cuaca(kota);
    case 'gempa': return gempa();
    case 'sholat': return sholat(kota);
    case 'libur': return libur();
    case 'udara': return udara(kota);
    case 'media': return rssGabung(q);
    case 'tekno': return hackerNews();
    default: return [];
  }
}
