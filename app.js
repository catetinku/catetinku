/* =========================================================
   CATETIN — logika aplikasi
   - Login Google (Google Identity Services)
   - Data disimpan di Google Sheets milik pengguna sendiri
   - Mode demo: data di browser (localStorage)
   ========================================================= */
(() => {
  'use strict';

  const CFG = window.CATETIN_CONFIG || {};
  const SHEET_NAME = CFG.SHEET_NAME || 'CATETIN - Data Keuangan';
  const SCOPES = 'https://www.googleapis.com/auth/drive.file openid email profile';
  const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
  const HAS_CLIENT_ID = typeof CFG.GOOGLE_CLIENT_ID === 'string' && CFG.GOOGLE_CLIENT_ID.endsWith('.apps.googleusercontent.com');

  /* ---------------- util ---------------- */
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rp = (n) => (n < 0 ? '-' : '') + 'Rp' + Math.round(Math.abs(n)).toLocaleString('id-ID');
  const short = (n) => {
    const a = Math.abs(n), s = n < 0 ? '-' : '';
    if (a >= 1e9) return s + (a / 1e9).toFixed(1).replace(/\.0$/, '') + 'M';
    if (a >= 1e6) return s + (a / 1e6).toFixed(1).replace(/\.0$/, '') + 'jt';
    if (a >= 1e3) return s + Math.round(a / 1e3) + 'rb';
    return s + Math.round(a);
  };
  const digits = (s) => parseInt(String(s).replace(/\D/g, ''), 10) || 0;
  const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const monthKey = (iso) => String(iso).slice(0, 7);
  const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const mLabel = (k) => { const [y, m] = k.split('-'); return BULAN[+m - 1] + ' ' + y; };
  const mLabelLong = (k) => { const [y, m] = k.split('-'); return BULAN_PANJANG[+m - 1] + ' ' + y; };
  const shiftMonth = (k, d) => { const [y, m] = k.split('-').map(Number); const t = new Date(y, m - 1 + d, 1); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0'); };
  const dayLabel = (iso) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(y, m - 1, d); return HARI[t.getDay()] + ', ' + d + ' ' + BULAN[m - 1]; };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* abaikan */ } }
  };
  const ss = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* abaikan */ } },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) { /* abaikan */ } }
  };
  // tanggal dari Sheets bisa berupa angka seri kalau diketik manual
  const normDate = (v) => {
    if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10); }
    const s = String(v || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/); // 31/12/2026
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return todayISO();
  };
  const normNum = (v) => (typeof v === 'number' ? v : digits(v));

  /* ---------------- kategori ---------------- */
  const JENIS = {
    kebutuhan: { label: 'Kebutuhan', emoji: '🧺', color: '#5ce1e6', desc: 'wajib, ga bisa skip', target: 0.5 },
    keinginan: { label: 'Keinginan', emoji: '🛍️', color: '#ffd23f', desc: 'pengen, tapi bisa nunggu', target: 0.2 },
    gaya: { label: 'Gaya Hidup', emoji: '💅', color: '#ff7ac6', desc: 'kurang perlu, rawan boncos', target: 0.1 }
  };
  const jenisFromLabel = (s) => {
    const t = String(s || '').toLowerCase();
    if (t.startsWith('gaya')) return 'gaya';
    if (t.startsWith('kein')) return 'keinginan';
    return 'kebutuhan';
  };
  // kata kunci untuk tebakan otomatis (bisa kamu tambah sendiri)
  const KATA = {
    gaya: ['netflix', 'spotify', 'youtube premium', 'disney', 'langganan', 'subscription', 'nongkrong', 'cafe', 'kafe', 'starbucks', 'mall', 'shopping', 'liburan', 'staycation', 'hotel', 'healing', 'konser', 'rokok', 'vape', 'gofood', 'grabfood', 'shopeefood', 'checkout', 'co shopee', 'paylater', 'salon', 'nail', 'parfum', 'karaoke', 'clubbing', 'top up game', 'topup game', 'skin game', 'gacha', 'diamond', 'tiket pesawat liburan', 'branded'],
    keinginan: ['jajan', 'snack', 'cemilan', 'camilan', 'kopi', 'coffee', 'boba', 'es teh', 'es krim', 'eskrim', 'martabak', 'seblak', 'cilok', 'baju', 'kaos', 'celana', 'sepatu', 'sendal', 'tas', 'aksesoris', 'jam tangan', 'gadget', 'headset', 'earphone', 'game', 'bioskop', 'nonton', 'novel', 'komik', 'mainan', 'hadiah', 'kado', 'dekorasi', 'skincare', 'makeup', 'make up', 'pizza', 'burger', 'kfc', 'mcd', 'dessert', 'minuman'],
    kebutuhan: ['makan', 'nasi', 'beras', 'sayur', 'lauk', 'telur', 'minyak', 'gula', 'garam', 'galon', 'air minum', 'dapur', 'belanja bulanan', 'pasar', 'listrik', 'token', 'pdam', 'air', 'gas', 'elpiji', 'lpg', 'bensin', 'bbm', 'pertalite', 'pertamax', 'solar', 'parkir', 'tol', 'ongkos', 'transport', 'angkot', 'bus', 'kereta', 'krl', 'ojek', 'gojek', 'grab', 'kos', 'kost', 'sewa', 'kontrakan', 'cicilan', 'kredit rumah', 'obat', 'dokter', 'klinik', 'rumah sakit', 'apotek', 'vitamin', 'bpjs', 'asuransi', 'sekolah', 'spp', 'kuliah', 'ukt', 'buku pelajaran', 'fotokopi', 'print', 'pulsa', 'kuota', 'internet', 'wifi', 'sabun', 'shampo', 'sampo', 'odol', 'pasta gigi', 'deterjen', 'popok', 'pampers', 'susu anak', 'susu bayi', 'zakat', 'infaq', 'infak', 'sedekah', 'servis motor', 'servis mobil', 'oli', 'ban', 'laundry', 'iuran', 'arisan']
  };
  function classify(text) {
    const t = ' ' + String(text || '').toLowerCase() + ' ';
    if (t.trim().length < 2) return null;
    for (const j of ['gaya', 'keinginan', 'kebutuhan']) {
      if (KATA[j].some((k) => t.includes(k))) return j;
    }
    return null;
  }
  function itemEmoji(item, jenis) {
    const t = String(item || '').toLowerCase();
    const map = [['makan', '🍚'], ['nasi', '🍚'], ['kopi', '☕'], ['coffee', '☕'], ['boba', '🧋'], ['bensin', '⛽'], ['bbm', '⛽'], ['pertalite', '⛽'], ['listrik', '⚡'], ['token', '⚡'], ['pulsa', '📱'], ['kuota', '📶'], ['internet', '📶'], ['wifi', '📶'], ['obat', '💊'], ['dokter', '🩺'], ['baju', '👕'], ['sepatu', '👟'], ['netflix', '🍿'], ['nonton', '🍿'], ['bioskop', '🍿'], ['spotify', '🎧'], ['game', '🎮'], ['jajan', '🍭'], ['snack', '🍪'], ['belanja', '🛒'], ['pasar', '🛒'], ['parkir', '🅿️'], ['ojek', '🛵'], ['gojek', '🛵'], ['grab', '🛵'], ['sedekah', '🤲'], ['infaq', '🤲'], ['zakat', '🤲'], ['sekolah', '🎒'], ['spp', '🎒'], ['kos', '🏠'], ['sewa', '🏠'], ['skincare', '🧴'], ['nongkrong', '🥳'], ['liburan', '🏖️'], ['rokok', '🚬'], ['air', '💧'], ['galon', '💧'], ['gas', '🔥']];
    for (const [k, e] of map) if (t.includes(k)) return e;
    return JENIS[jenis]?.emoji || '💸';
  }
  const SOURCES = [
    { key: 'Gaji Pokok', emoji: '💼' },
    { key: 'Freelance', emoji: '💻' },
    { key: 'Upah Jasa', emoji: '🛠️' },
    { key: 'Bonus / THR', emoji: '🎁' },
    { key: 'Lainnya', emoji: '✨' }
  ];
  const sourceEmoji = (s) => (SOURCES.find((x) => x.key === s) || { emoji: '💰' }).emoji;

  function statusOf(inc, out) {
    if (inc <= 0 && out <= 0) return { key: 'kosong', label: 'Belum ada data', emoji: '😶', color: '#e9e5dc', msg: 'Yuk mulai catet pemasukan & pengeluaranmu bulan ini!' };
    if (inc <= 0) return { key: 'boros', label: 'Boros 🔥', emoji: '😵‍💫', color: '#ff4d6d', msg: 'Ada pengeluaran tapi belum ada pemasukan yang dicatet. Kas lagi kegerus nih.' };
    const r = (inc - out) / inc;
    const pct = Math.round(r * 100);
    if (r >= 0.3) return { key: 'hemat', label: 'Hemat banget', emoji: '🤑', color: '#7ed957', rate: r, msg: `Kamu nabung ${pct}% dari pemasukan. Pertahankan, sultan! 👑` };
    if (r >= 0.1) return { key: 'aman', label: 'Aman', emoji: '😎', color: '#5ce1e6', rate: r, msg: `Nabung ${pct}% — udah oke. Dikit lagi tembus 30% biar makin cuan.` };
    if (r >= 0) return { key: 'mepet', label: 'Mepet', emoji: '😬', color: '#ffd23f', rate: r, msg: `Cuma nyisa ${pct}%. Coba cek Mode Pangkas di bawah ✂️` };
    return { key: 'boros', label: 'Boros', emoji: '🔥', color: '#ff4d6d', rate: r, msg: `Pengeluaran lebih gede dari pemasukan (${pct}%). Rem dulu, bestie!` };
  }

  /* ---------------- AUTH GOOGLE ---------------- */
  const Auth = {
    client: null, token: null, exp: 0, user: null, _res: null, _rej: null,
    gisReady() { return !!(window.google && google.accounts && google.accounts.oauth2); },
    waitGis(ms = 8000) {
      return new Promise((resolve, reject) => {
        const t0 = Date.now();
        (function tick() {
          if (Auth.gisReady()) return resolve();
          if (Date.now() - t0 > ms) return reject(new Error('Gagal memuat layanan login Google. Cek koneksi internet.'));
          setTimeout(tick, 150);
        })();
      });
    },
    init() {
      if (this.client) return;
      this.client = google.accounts.oauth2.initTokenClient({
        client_id: CFG.GOOGLE_CLIENT_ID,
        scope: SCOPES,
        callback: (resp) => {
          if (resp.error) { this._rej && this._rej(new Error(resp.error_description || resp.error)); return; }
          this.token = resp.access_token;
          this.exp = Date.now() + (Number(resp.expires_in || 3600) - 60) * 1000;
          ss.set('catetin_tok', JSON.stringify({ t: this.token, e: this.exp }));
          this._res && this._res(this.token);
        },
        error_callback: (err) => {
          const msg = err && err.type === 'popup_closed' ? 'Login dibatalin.' : (err && err.type === 'popup_failed_to_open' ? 'Pop-up login diblokir browser. Izinkan pop-up lalu coba lagi.' : 'Login gagal.');
          this._rej && this._rej(new Error(msg));
        }
      });
    },
    request(prompt) {
      return new Promise((resolve, reject) => {
        this.init();
        this._res = resolve; this._rej = reject;
        const opts = { prompt };
        if (this.user && this.user.email) opts.login_hint = this.user.email;
        this.client.requestAccessToken(opts);
      });
    },
    restore() {
      try {
        const o = JSON.parse(ss.get('catetin_tok'));
        if (o && o.t && o.e > Date.now()) { this.token = o.t; this.exp = o.e; return true; }
      } catch (e) { /* abaikan */ }
      return false;
    },
    async getToken() {
      if (this.token && Date.now() < this.exp) return this.token;
      await this.waitGis();
      return this.request('');
    },
    async fetchUser() {
      const r = await gfetch('https://www.googleapis.com/oauth2/v3/userinfo');
      this.user = { email: r.email, name: r.name || r.email, picture: r.picture || '' };
      ls.set('catetin_user', JSON.stringify(this.user));
      return this.user;
    },
    logout() {
      try { if (this.token && this.gisReady()) google.accounts.oauth2.revoke(this.token, () => {}); } catch (e) { /* abaikan */ }
      this.token = null; this.exp = 0; this.user = null;
      ss.del('catetin_tok'); ls.del('catetin_user');
    }
  };

  async function gfetch(url, opts = {}, retry = true) {
    const token = await Auth.getToken();
    const res = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    if (res.status === 401 && retry) { Auth.token = null; Auth.exp = 0; ss.del('catetin_tok'); return gfetch(url, opts, false); }
    if (!res.ok) {
      let msg = 'Error ' + res.status;
      try { const j = await res.json(); msg = (j.error && j.error.message) || msg; } catch (e) { /* abaikan */ }
      if (res.status === 403 && /has not been used|is disabled/i.test(msg)) msg = 'Google Sheets API / Drive API belum diaktifkan di Google Cloud (lihat Panduan Langkah 4).';
      throw new Error(msg);
    }
    return res.status === 204 ? null : res.json();
  }

  /* ---------------- PENYIMPANAN: GOOGLE SHEETS ---------------- */
  const TAB = { income: 'Pemasukan', expense: 'Pengeluaran' };
  const HEAD = {
    income: ['ID', 'Tanggal', 'Sumber', 'Nominal', 'Catatan', 'Dicatat'],
    expense: ['ID', 'Tanggal', 'Item', 'Nominal', 'Jenis', 'Dicatat']
  };
  const enc = encodeURIComponent;

  const SheetStore = {
    kind: 'google', id: null, sheetIds: {},
    url() { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; },
    async init(email) {
      const key = 'catetin_sheet_' + email;
      let id = ls.get(key);
      if (id) { try { await this.loadMeta(id); } catch (e) { id = null; } }
      if (!id) {
        id = await this.find();
        if (id) { try { await this.loadMeta(id); } catch (e) { id = null; } }
      }
      if (!id) id = await this.create();
      this.id = id;
      ls.set(key, id);
    },
    async find() {
      const q = `name='${SHEET_NAME.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`;
      const r = await gfetch('https://www.googleapis.com/drive/v3/files?spaces=drive&orderBy=createdTime&fields=files(id,name)&q=' + enc(q));
      return r.files && r.files.length ? r.files[0].id : null;
    },
    async loadMeta(id) {
      const r = await gfetch(`${SHEETS_API}/${id}?fields=sheets.properties(sheetId,title)`);
      this.sheetIds = {};
      (r.sheets || []).forEach((s) => { this.sheetIds[s.properties.title] = s.properties.sheetId; });
      const missing = Object.keys(TAB).filter((t) => this.sheetIds[TAB[t]] === undefined);
      if (missing.length) {
        // tab terhapus? buat lagi
        const reqs = missing.map((t) => ({ addSheet: { properties: { title: TAB[t], gridProperties: { frozenRowCount: 1 } } } }));
        const res = await gfetch(`${SHEETS_API}/${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: reqs }) });
        res.replies.forEach((rep) => { const p = rep.addSheet.properties; this.sheetIds[p.title] = p.sheetId; });
        for (const t of missing) {
          await gfetch(`${SHEETS_API}/${id}/values/${enc(TAB[t] + '!A1')}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [HEAD[t]] }) });
        }
      }
    },
    async create() {
      const headerRow = (cols, color) => [{ startRow: 0, startColumn: 0, rowData: [{ values: cols.map((h) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true }, backgroundColor: color } })) }] }];
      const body = {
        properties: { title: SHEET_NAME, locale: 'id_ID', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta' },
        sheets: [
          { properties: { sheetId: 1, title: TAB.income, gridProperties: { frozenRowCount: 1 } }, data: headerRow(HEAD.income, { red: 0.78, green: 0.96, blue: 0.2 }) },
          { properties: { sheetId: 2, title: TAB.expense, gridProperties: { frozenRowCount: 1 } }, data: headerRow(HEAD.expense, { red: 1, green: 0.48, blue: 0.78 }) }
        ]
      };
      const r = await gfetch(SHEETS_API, { method: 'POST', body: JSON.stringify(body) });
      this.sheetIds = { [TAB.income]: 1, [TAB.expense]: 2 };
      return r.spreadsheetId;
    },
    async loadAll() {
      const url = `${SHEETS_API}/${this.id}/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&ranges=${enc(TAB.income + '!A2:F')}&ranges=${enc(TAB.expense + '!A2:F')}`;
      const r = await gfetch(url);
      const [inc, exp] = r.valueRanges.map((v) => v.values || []);
      const income = [], expense = [];
      inc.forEach((row, i) => {
        if (!row || row.length < 4 || row[3] === '' || row[3] === undefined) return;
        income.push({ id: row[0] ? String(row[0]) : 'row-' + i, tanggal: normDate(row[1]), sumber: row[2] || 'Lainnya', nominal: normNum(row[3]), catatan: row[4] || '' });
      });
      exp.forEach((row, i) => {
        if (!row || row.length < 4 || row[3] === '' || row[3] === undefined) return;
        expense.push({ id: row[0] ? String(row[0]) : 'row-' + i, tanggal: normDate(row[1]), item: row[2] || '-', nominal: normNum(row[3]), jenis: jenisFromLabel(row[4]) });
      });
      return { income, expense };
    },
    async add(type, r) {
      const now = new Date().toLocaleString('id-ID');
      const row = type === 'income'
        ? [r.id, r.tanggal, r.sumber, r.nominal, r.catatan || '', now]
        : [r.id, r.tanggal, r.item, r.nominal, JENIS[r.jenis].label, now];
      await gfetch(`${SHEETS_API}/${this.id}/values/${enc(TAB[type] + '!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: JSON.stringify({ values: [row] }) });
    },
    async remove(type, id) {
      const tab = TAB[type];
      const r = await gfetch(`${SHEETS_API}/${this.id}/values/${enc(tab + '!A2:A')}`);
      const ids = (r.values || []).map((v) => (v && v[0] !== undefined ? String(v[0]) : ''));
      let idx = ids.indexOf(id);
      if (idx < 0 && id.startsWith('row-')) idx = Number(id.slice(4));
      if (idx < 0) throw new Error('Datanya ga ketemu di Sheets (mungkin udah dihapus).');
      await gfetch(`${SHEETS_API}/${this.id}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({ requests: [{ deleteDimension: { range: { sheetId: this.sheetIds[tab], dimension: 'ROWS', startIndex: idx + 1, endIndex: idx + 2 } } }] })
      });
    }
  };

  /* ---------------- PENYIMPANAN: DEMO (browser) ---------------- */
  const LocalStore = {
    kind: 'demo', key: 'catetin_demo_v1', mem: null,
    read() {
      if (this.mem) return this.mem;
      try { this.mem = JSON.parse(ls.get(this.key)); } catch (e) { this.mem = null; }
      if (!this.mem) { this.mem = seedDemo(); this.write(); }
      return this.mem;
    },
    write() { ls.set(this.key, JSON.stringify(this.mem)); },
    async init() { this.read(); },
    async loadAll() { const d = this.read(); return { income: [...d.income], expense: [...d.expense] }; },
    async add(type, row) { this.read()[type].push(row); this.write(); },
    async remove(type, id) { const d = this.read(); d[type] = d[type].filter((r) => r.id !== id); this.write(); },
    reset() { this.mem = { income: [], expense: [] }; this.write(); }
  };

  function seedDemo() {
    const income = [], expense = [];
    const cur = monthKey(todayISO());
    const today = Number(todayISO().slice(8, 10));
    const plan = [
      { m: -4, gaji: 5500000, fl: 1200000, items: [['Belanja dapur', 850000, 'kebutuhan'], ['Token listrik', 300000, 'kebutuhan'], ['Bensin', 250000, 'kebutuhan'], ['Kopi susu', 180000, 'keinginan'], ['Netflix', 186000, 'gaya'], ['Nongkrong cafe', 420000, 'gaya'], ['Sepatu baru', 650000, 'keinginan'], ['Sedekah', 200000, 'kebutuhan']] },
      { m: -3, gaji: 5500000, fl: 0, items: [['Belanja dapur', 900000, 'kebutuhan'], ['Kos', 1200000, 'kebutuhan'], ['Bensin', 260000, 'kebutuhan'], ['Checkout Shopee', 1350000, 'gaya'], ['Boba', 150000, 'keinginan'], ['Staycation', 1800000, 'gaya'], ['Pulsa & kuota', 120000, 'kebutuhan']] },
      { m: -2, gaji: 5500000, fl: 2500000, items: [['Belanja dapur', 820000, 'kebutuhan'], ['Kos', 1200000, 'kebutuhan'], ['Bensin', 240000, 'kebutuhan'], ['Makan siang', 450000, 'kebutuhan'], ['Spotify', 55000, 'gaya'], ['Jajan', 210000, 'keinginan'], ['Infaq', 300000, 'kebutuhan']] },
      { m: -1, gaji: 5500000, fl: 800000, items: [['Belanja dapur', 870000, 'kebutuhan'], ['Kos', 1200000, 'kebutuhan'], ['Bensin', 250000, 'kebutuhan'], ['Kopi susu', 240000, 'keinginan'], ['Nonton bioskop', 150000, 'keinginan'], ['Nongkrong cafe', 380000, 'gaya'], ['Netflix', 186000, 'gaya'], ['Obat', 95000, 'kebutuhan']] },
      { m: 0, gaji: 5500000, fl: 0, items: [['Kos', 1200000, 'kebutuhan'], ['Belanja dapur', 420000, 'kebutuhan'], ['Bensin', 120000, 'kebutuhan'], ['Kopi susu', 96000, 'keinginan'], ['Nongkrong cafe', 175000, 'gaya'], ['Makan siang', 135000, 'kebutuhan']] }
    ];
    plan.forEach((p) => {
      const mk = shiftMonth(cur, p.m);
      const maxDay = p.m === 0 ? Math.max(1, today) : 28;
      const day = (n) => mk + '-' + String(Math.min(maxDay, n)).padStart(2, '0');
      income.push({ id: uid(), tanggal: day(1), sumber: 'Gaji Pokok', nominal: p.gaji, catatan: 'Gaji bulanan' });
      if (p.fl) income.push({ id: uid(), tanggal: day(15), sumber: 'Freelance', nominal: p.fl, catatan: 'Project desain' });
      if (p.m === -2) income.push({ id: uid(), tanggal: day(20), sumber: 'Upah Jasa', nominal: 400000, catatan: 'Servis laptop teman' });
      p.items.forEach(([item, n, j], i) => expense.push({ id: uid(), tanggal: day(2 + i * 3), item, nominal: n, jenis: j }));
    });
    return { income, expense };
  }

  /* ---------------- STATE ---------------- */
  const S = {
    store: null,
    data: { income: [], expense: [] },
    month: monthKey(todayISO()),
    view: 'home',
    histFilter: 'all',
    exJenis: 'kebutuhan',
    exManual: false,
    inSource: 'Gaji Pokok',
    charts: {},
    installEvt: null
  };

  /* ---------------- UI helper ---------------- */
  let toastTimer;
  function toast(msg, ms = 2600) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }
  function loading(on, text) {
    $('#loading').classList.toggle('hidden', !on);
    if (text) $('#loadingText').textContent = text;
  }
  function confirmBox(title, text) {
    return new Promise((resolve) => {
      $('#confirmTitle').textContent = title;
      $('#confirmText').textContent = text;
      const m = $('#sheetConfirm'); m.classList.remove('hidden');
      const done = (v) => { m.classList.add('hidden'); $('#confirmYes').onclick = $('#confirmNo').onclick = null; resolve(v); };
      $('#confirmYes').onclick = () => done(true);
      $('#confirmNo').onclick = () => done(false);
    });
  }
  const sum = (a) => a.reduce((s, r) => s + (Number(r.nominal) || 0), 0);
  const ofMonth = (a, k) => a.filter((r) => monthKey(r.tanggal) === k);

  /* ---------------- RENDER ---------------- */
  function renderAll() {
    $('#monthLabel').textContent = mLabel(S.month);
    const isNow = S.month === monthKey(todayISO());
    $$('.mLabel').forEach((e) => { e.textContent = isNow ? 'ini' : mLabelLong(S.month); });
    renderHome();
    renderHistory();
    if (S.view === 'chart') renderCharts();
  }

  function txHTML(r, type, withDel) {
    const isIn = type === 'income';
    const ico = isIn ? sourceEmoji(r.sumber) : itemEmoji(r.item, r.jenis);
    const bg = isIn ? '#e4ffb8' : (JENIS[r.jenis] || JENIS.kebutuhan).color;
    const title = isIn ? r.sumber : r.item;
    const sub = isIn ? (r.catatan || 'Pemasukan') + ' · ' + dayLabel(r.tanggal) : (JENIS[r.jenis] || JENIS.kebutuhan).label + ' · ' + dayLabel(r.tanggal);
    return `<div class="tx">
      <div class="tx-ico" style="background:${bg}">${ico}</div>
      <div class="tx-main"><div class="tx-title">${esc(title)}</div><div class="tx-sub">${esc(sub)}</div></div>
      <div class="tx-amt ${isIn ? 'in' : 'out'}">${isIn ? '+' : '-'}${short(r.nominal)}</div>
      ${withDel ? `<button class="tx-del" data-del="${esc(r.id)}" data-type="${type}" aria-label="Hapus">🗑️</button>` : '<span></span>'}
    </div>`;
  }

  function renderHome() {
    const { income, expense } = S.data;
    const kas = sum(income) - sum(expense);
    const kv = $('#kasValue');
    kv.textContent = rp(kas); kv.classList.toggle('neg', kas < 0);
    const mi = ofMonth(income, S.month), me = ofMonth(expense, S.month);
    const tin = sum(mi), tout = sum(me);
    $('#homeIn').textContent = rp(tin);
    $('#homeOut').textContent = rp(tout);

    const st = statusOf(tin, tout);
    const sc = $('#statusCard');
    sc.className = 'card card-status st-' + st.key;
    $('#statusEmoji').textContent = st.emoji;
    $('#statusLabel').textContent = st.label;
    $('#statusMsg').textContent = st.msg + (tin > 0 ? ` Saving: ${rp(tin - tout)}.` : '');

    // komposisi jenis
    const tot = { kebutuhan: 0, keinginan: 0, gaya: 0 };
    me.forEach((r) => { tot[r.jenis in tot ? r.jenis : 'kebutuhan'] += Number(r.nominal) || 0; });
    const all = tot.kebutuhan + tot.keinginan + tot.gaya;
    $('#jenisBar').innerHTML = all ? Object.keys(tot).filter((k) => tot[k] > 0).map((k) => `<div style="width:${(tot[k] / all) * 100}%;background:${JENIS[k].color}"></div>`).join('') : '';
    $('#jenisList').innerHTML = Object.keys(JENIS).map((k) => {
      const pctOut = all ? Math.round((tot[k] / all) * 100) : 0;
      const pctIn = tin ? tot[k] / tin : 0;
      const over = tin && pctIn > JENIS[k].target;
      return `<div class="jenis-row">
        <div class="jenis-ico" style="background:${JENIS[k].color}">${JENIS[k].emoji}</div>
        <div><div class="jenis-name">${JENIS[k].label}</div><div class="jenis-sub">${tin ? `${Math.round(pctIn * 100)}% dari pemasukan ${over ? '<span class="warn">· lewat batas!</span>' : '· aman ✅'}` : JENIS[k].desc}</div></div>
        <div class="jenis-amt">${rp(tot[k])}<small>${pctOut}% pengeluaran</small></div>
      </div>`;
    }).join('');

    // mode pangkas
    const cut = me.filter((r) => r.jenis === 'gaya' || r.jenis === 'keinginan');
    const pb = $('#pangkasBody');
    if (!cut.length) {
      pb.innerHTML = `<div class="empty"><b>🧘</b>Belum ada pengeluaran keinginan / gaya hidup bulan ini. Mantap!</div>`;
    } else {
      const grp = {};
      cut.forEach((r) => { const k = r.item.trim().toLowerCase(); grp[k] = grp[k] || { item: r.item, jenis: r.jenis, total: 0, n: 0 }; grp[k].total += Number(r.nominal) || 0; grp[k].n++; });
      const top = Object.values(grp).sort((a, b) => b.total - a.total).slice(0, 4);
      const gaya = tot.gaya, kein = tot.keinginan;
      const hemat = gaya + kein * 0.5;
      pb.innerHTML = `<div>Kalau <b>gaya hidup dihapus</b> &amp; <b>keinginan dipotong setengah</b>, kamu bisa hemat:</div>
        <div class="pangkas-big">${rp(hemat)} / bulan 🐷</div>
        <div style="margin-top:8px">${top.map((g) => `<div class="pangkas-item"><span>${JENIS[g.jenis].emoji} ${esc(g.item)} <small style="color:var(--muted)">×${g.n}</small></span><b>${rp(g.total)}</b></div>`).join('')}</div>
        <p class="hint">Tips: yang 💅 gaya hidup paling gampang dieliminasi duluan.</p>`;
    }

    // terakhir
    const recent = [...income.map((r) => ({ r, t: 'income' })), ...expense.map((r) => ({ r, t: 'expense' }))]
      .sort((a, b) => (b.r.tanggal + b.r.id).localeCompare(a.r.tanggal + a.r.id)).slice(0, 5);
    $('#recentList').innerHTML = recent.length ? recent.map((x) => txHTML(x.r, x.t, false)).join('') : `<div class="empty"><b>📝</b>Belum ada catetan. Tap tombol <b style="display:inline;font-size:1em">＋ Catet</b> di bawah!</div>`;
  }

  function renderHistory() {
    const f = S.histFilter;
    let rows = [];
    if (f === 'all' || f === 'income') rows.push(...ofMonth(S.data.income, S.month).map((r) => ({ r, t: 'income' })));
    if (f === 'all' || f === 'expense' || f === 'gaya') rows.push(...ofMonth(S.data.expense, S.month).filter((r) => f !== 'gaya' || r.jenis === 'gaya').map((r) => ({ r, t: 'expense' })));
    rows.sort((a, b) => (b.r.tanggal + b.r.id).localeCompare(a.r.tanggal + a.r.id));
    if (!rows.length) { $('#historyList').innerHTML = `<div class="card empty"><b>🫥</b>Belum ada catetan di ${mLabelLong(S.month)}.</div>`; return; }
    const groups = {};
    rows.forEach((x) => { (groups[x.r.tanggal] = groups[x.r.tanggal] || []).push(x); });
    $('#historyList').innerHTML = Object.keys(groups).sort().reverse().map((d) => {
      const net = groups[d].reduce((s, x) => s + (x.t === 'income' ? 1 : -1) * x.r.nominal, 0);
      return `<div class="date-group"><span>${dayLabel(d)}</span><span>${net >= 0 ? '+' : ''}${rp(net)}</span></div>
        <div class="tx-list">${groups[d].map((x) => txHTML(x.r, x.t, true)).join('')}</div>`;
    }).join('');
  }

  function renderCharts() {
    if (!window.Chart) { $('#raporList').innerHTML = '<div class="empty">Grafik butuh koneksi internet untuk dimuat.</div>'; return; }
    Chart.defaults.font.family = '"Plus Jakarta Sans", system-ui, sans-serif';
    Chart.defaults.font.weight = '600';
    Chart.defaults.color = '#16131f';
    const months = [];
    for (let i = 5; i >= 0; i--) months.push(shiftMonth(S.month, -i));
    const ins = months.map((m) => sum(ofMonth(S.data.income, m)));
    const outs = months.map((m) => sum(ofMonth(S.data.expense, m)));
    const sav = months.map((m, i) => ins[i] - outs[i]);
    const stats = months.map((m, i) => statusOf(ins[i], outs[i]));

    const ink = '#16131f';
    const mk = (id, cfg) => { if (S.charts[id]) S.charts[id].destroy(); S.charts[id] = new Chart(document.getElementById(id), cfg); };
    const tip = { backgroundColor: ink, titleFont: { weight: '800' }, padding: 10, cornerRadius: 10, callbacks: { label: (c) => ` ${c.dataset.label}: ${rp(c.parsed.y ?? c.parsed)}` } };

    mk('chartMonthly', {
      data: {
        labels: months.map((m) => BULAN[+m.slice(5) - 1]),
        datasets: [
          { type: 'bar', label: 'Masuk', data: ins, backgroundColor: '#c6f432', borderColor: ink, borderWidth: 2, borderRadius: 8, order: 2 },
          { type: 'bar', label: 'Keluar', data: outs, backgroundColor: '#ff7ac6', borderColor: ink, borderWidth: 2, borderRadius: 8, order: 2 },
          { type: 'line', label: 'Saving', data: sav, borderColor: '#8b5cf6', backgroundColor: stats.map((s) => s.color), pointBorderColor: ink, pointBorderWidth: 2, pointRadius: 7, pointHoverRadius: 9, borderWidth: 3, tension: 0.35, order: 1 }
        ]
      },
      options: {
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { usePointStyle: true, boxWidth: 10 } }, tooltip: tip },
        scales: { y: { ticks: { callback: (v) => short(v) }, grid: { color: 'rgba(22,19,31,.08)' } }, x: { grid: { display: false } } }
      }
    });

    $('#raporList').innerHTML = months.slice().reverse().map((m) => {
      const i = months.indexOf(m), st = stats[i];
      const rate = ins[i] > 0 ? Math.max(0, Math.min(1, sav[i] / ins[i])) : 0;
      return `<div class="rapor">
        <div class="rapor-m">${mLabel(m)}</div>
        <div><div class="rapor-bar"><div style="width:${rate * 100}%;background:${st.color}"></div></div>
          <div class="rapor-sub">${ins[i] || outs[i] ? `saving ${rp(sav[i])}${ins[i] ? ' · ' + Math.round((sav[i] / ins[i]) * 100) + '%' : ''}` : 'belum ada data'}</div></div>
        <span class="badge" style="background:${st.color}">${st.emoji} ${st.label.replace(/ 🔥$/, '')}</span>
      </div>`;
    }).join('');

    const me = ofMonth(S.data.expense, S.month);
    const jt = Object.keys(JENIS).map((k) => sum(me.filter((r) => r.jenis === k)));
    mk('chartJenis', {
      type: 'doughnut',
      data: { labels: Object.values(JENIS).map((j) => j.emoji + ' ' + j.label), datasets: [{ data: jt.some((v) => v) ? jt : [1, 0, 0], backgroundColor: jt.some((v) => v) ? Object.values(JENIS).map((j) => j.color) : ['#e9e5dc'], borderColor: ink, borderWidth: 2.5, hoverOffset: 10 }] },
      options: {
        maintainAspectRatio: false, cutout: '58%',
        plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 14 } }, tooltip: { ...tip, callbacks: { label: (c) => { const t = jt.reduce((a, b) => a + b, 0); return jt.some((v) => v) ? ` ${rp(c.parsed)} (${Math.round((c.parsed / t) * 100)}%)` : ' belum ada data'; } } } }
      }
    });

    const [y, mo] = S.month.split('-').map(Number);
    const nDays = new Date(y, mo, 0).getDate();
    const days = Array.from({ length: nDays }, (_, i) => i + 1);
    const perDay = days.map((d) => sum(me.filter((r) => Number(r.tanggal.slice(8, 10)) === d)));
    const avg = perDay.reduce((a, b) => a + b, 0) / (S.month === monthKey(todayISO()) ? Math.max(1, Number(todayISO().slice(8, 10))) : nDays);
    mk('chartDaily', {
      type: 'bar',
      data: { labels: days, datasets: [{ label: 'Keluar', data: perDay, backgroundColor: perDay.map((v) => (v > avg * 1.5 ? '#ff4d6d' : '#ffd23f')), borderColor: ink, borderWidth: 1.5, borderRadius: 5 }] },
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { ...tip, callbacks: { title: (c) => 'Tanggal ' + c[0].label, label: (c) => ' ' + rp(c.parsed.y) } } },
        scales: { y: { ticks: { callback: (v) => short(v) }, grid: { color: 'rgba(22,19,31,.08)' } }, x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } } }
      }
    });
  }

  /* ---------------- FORM ---------------- */
  function setupForms() {
    $('#exDate').value = todayISO();
    $('#inDate').value = todayISO();

    // format ribuan otomatis
    ['#exNominal', '#inNominal'].forEach((sel) => {
      $(sel).addEventListener('input', (e) => { const n = digits(e.target.value); e.target.value = n ? n.toLocaleString('id-ID') : ''; });
    });

    // item cepat
    const qi = [['🍚', 'Makan'], ['⛽', 'Bensin'], ['☕', 'Kopi'], ['🛒', 'Belanja dapur'], ['📱', 'Pulsa'], ['🍭', 'Jajan'], ['🛵', 'Ojek'], ['🤲', 'Sedekah']];
    $('#quickItems').innerHTML = qi.map(([e, t]) => `<button type="button" class="chip" data-item="${t}">${e} ${t}</button>`).join('');
    $('#quickItems').addEventListener('click', (e) => {
      const b = e.target.closest('[data-item]'); if (!b) return;
      $('#exItem').value = b.dataset.item; S.exManual = false; autoClassify(); $('#exNominal').focus();
    });

    // nominal cepat
    const qn = [5000, 10000, 20000, 50000, 100000];
    $('#quickNominal').innerHTML = qn.map((n) => `<button type="button" class="chip" data-add="${n}">+${short(n)}</button>`).join('') + '<button type="button" class="chip" data-add="0">reset</button>';
    $('#quickNominal').addEventListener('click', (e) => {
      const b = e.target.closest('[data-add]'); if (!b) return;
      const add = Number(b.dataset.add);
      const v = add ? digits($('#exNominal').value) + add : 0;
      $('#exNominal').value = v ? v.toLocaleString('id-ID') : '';
    });

    // pilih jenis
    $('#jenisPick').innerHTML = Object.keys(JENIS).map((k) => `<button type="button" class="jenis-opt" data-j="${k}" style="--c:${JENIS[k].color}"><span class="e">${JENIS[k].emoji}</span>${JENIS[k].label}<small>${JENIS[k].desc}</small></button>`).join('');
    $('#jenisPick').addEventListener('click', (e) => {
      const b = e.target.closest('[data-j]'); if (!b) return;
      S.exManual = true; setJenis(b.dataset.j); $('#autoHint').textContent = '';
    });
    setJenis('kebutuhan');
    $('#exItem').addEventListener('input', () => { if (!S.exManual) autoClassify(); });

    // sumber pemasukan
    $('#sourcePick').innerHTML = SOURCES.map((s) => `<button type="button" class="chip" data-src="${s.key}">${s.emoji} ${s.key}</button>`).join('');
    $('#sourcePick').addEventListener('click', (e) => {
      const b = e.target.closest('[data-src]'); if (!b) return; setSource(b.dataset.src);
    });
    setSource('Gaji Pokok');

    // ganti form
    $$('.seg').forEach((b) => b.addEventListener('click', () => switchForm(b.dataset.form)));

    $('#formExpense').addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = $('#exItem').value.trim();
      const nominal = digits($('#exNominal').value);
      const tanggal = $('#exDate').value || todayISO();
      if (!item) return toast('Tulis dulu beli apa 🙏');
      if (!nominal) return toast('Nominalnya berapa? 🤔');
      const row = { id: uid(), tanggal, item, nominal, jenis: S.exJenis };
      if (!(await saveRow('expense', row, e.submitter || $('#formExpense button[type=submit]')))) return;
      const kas = sum(S.data.income) - sum(S.data.expense);
      toast(`Tercatet! Kas berkurang ${rp(nominal)} 💸` + (kas < 0 ? ' — kas minus!' : ''));
      $('#exItem').value = ''; $('#exNominal').value = ''; S.exManual = false; setJenis('kebutuhan'); $('#autoHint').textContent = '';
    });

    $('#formIncome').addEventListener('submit', async (e) => {
      e.preventDefault();
      const nominal = digits($('#inNominal').value);
      const tanggal = $('#inDate').value || todayISO();
      let sumber = S.inSource;
      if (sumber === 'Lainnya') sumber = $('#inSourceOther').value.trim() || 'Lainnya';
      if (!nominal) return toast('Nominalnya berapa? 🤔');
      const row = { id: uid(), tanggal, sumber, nominal, catatan: $('#inNote').value.trim() };
      if (!(await saveRow('income', row, e.submitter || $('#formIncome button[type=submit]')))) return;
      toast(`Cuan masuk ${rp(nominal)}! 🤑`);
      $('#inNominal').value = ''; $('#inNote').value = ''; $('#inSourceOther').value = '';
    });
  }
  function autoClassify() {
    const j = classify($('#exItem').value);
    if (j) { setJenis(j); $('#autoHint').textContent = '🤖 auto: ' + JENIS[j].label + ' (bisa diganti)'; }
    else { $('#autoHint').textContent = $('#exItem').value.trim() ? '🤔 ga yakin, pilih sendiri ya' : ''; }
  }
  function setJenis(j) {
    S.exJenis = j;
    $$('.jenis-opt').forEach((b) => { const on = b.dataset.j === j; b.classList.toggle('active', on); b.style.background = on ? JENIS[b.dataset.j].color : '#fff'; });
  }
  function setSource(s) {
    S.inSource = s;
    $$('#sourcePick .chip').forEach((b) => b.classList.toggle('active', b.dataset.src === s));
    $('#sourceOtherWrap').classList.toggle('hidden', s !== 'Lainnya');
  }
  function switchForm(f) {
    $$('.seg').forEach((b) => b.classList.toggle('active', b.dataset.form === f));
    $('#formExpense').classList.toggle('hidden', f !== 'expense');
    $('#formIncome').classList.toggle('hidden', f !== 'income');
  }
  async function saveRow(type, row, btn) {
    if (btn) btn.disabled = true;
    try {
      await S.store.add(type, row);
      S.data[type].push(row);
      if (monthKey(row.tanggal) !== S.month) S.month = monthKey(row.tanggal);
      renderAll();
      return true;
    } catch (err) {
      toast('Gagal nyimpen: ' + err.message, 4500);
      return false;
    } finally { if (btn) btn.disabled = false; }
  }

  /* ---------------- NAVIGASI ---------------- */
  function go(view) {
    S.view = view;
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    $$('.nav').forEach((n) => n.classList.toggle('active', n.dataset.view === view));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (view === 'chart') setTimeout(renderCharts, 30);
  }

  function setupNav() {
    $$('.nav').forEach((n) => n.addEventListener('click', () => go(n.dataset.view)));
    $$('[data-goto]').forEach((b) => b.addEventListener('click', () => go(b.dataset.goto)));
    $('#prevMonth').addEventListener('click', () => { S.month = shiftMonth(S.month, -1); renderAll(); });
    $('#nextMonth').addEventListener('click', () => { S.month = shiftMonth(S.month, 1); renderAll(); });
    $('#histFilter').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]'); if (!b) return;
      S.histFilter = b.dataset.f;
      $$('#histFilter .chip').forEach((c) => c.classList.toggle('active', c === b));
      renderHistory();
    });
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      const type = b.dataset.type, id = b.dataset.del;
      const row = S.data[type].find((r) => r.id === id);
      if (!row) return;
      const ok = await confirmBox('Hapus catetan ini? 🗑️', `${type === 'income' ? row.sumber : row.item} — ${rp(row.nominal)}`);
      if (!ok) return;
      loading(true, 'Menghapus…');
      try {
        await S.store.remove(type, id);
        S.data[type] = S.data[type].filter((r) => r.id !== id);
        renderAll(); toast('Udah dihapus ✅');
      } catch (err) { toast('Gagal hapus: ' + err.message, 4500); }
      finally { loading(false); }
    });
    $('#btnSync').addEventListener('click', () => reload(true));
    $('#btnAccount').addEventListener('click', openAccount);
    $$('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('.modal').classList.add('hidden')));
    $$('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m && m.id !== 'sheetConfirm') m.classList.add('hidden'); }));
    $('#btnLogout').addEventListener('click', logout);
    $('#btnResetDemo').addEventListener('click', async () => {
      if (!(await confirmBox('Hapus semua data demo?', 'Semua catetan di mode demo bakal hilang.'))) return;
      LocalStore.reset(); await reload(); $('#sheetAccount').classList.add('hidden'); toast('Data demo dikosongin 🧹');
    });
  }

  function openAccount() {
    const u = Auth.user;
    const isG = S.store && S.store.kind === 'google';
    $('#accInfo').innerHTML = isG && u
      ? `${u.picture ? `<img src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : '<div class="avatar">🙂</div>'}<div><b>${esc(u.name)}</b><small>${esc(u.email)}</small></div>`
      : `<div class="avatar">🧪</div><div><b>Mode demo</b><small>Data cuma ada di browser ini</small></div>`;
    const link = $('#accSheetLink');
    link.classList.toggle('hidden', !isG);
    if (isG) link.href = SheetStore.url();
    $('#btnResetDemo').classList.toggle('hidden', isG);
    $('#btnInstall').classList.toggle('hidden', !canInstall());
    $('#btnLogout').textContent = isG ? '🚪 Keluar dari akun' : '🚪 Keluar dari demo';
    $('#sheetAccount').classList.remove('hidden');
  }

  /* ---------------- INSTALL (PWA) ---------------- */
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const canInstall = () => !isStandalone() && (!!S.installEvt || isIOS);
  async function doInstall() {
    if (S.installEvt) {
      S.installEvt.prompt();
      const r = await S.installEvt.userChoice;
      if (r.outcome === 'accepted') toast('Yay, CATETIN terpasang! 🎉');
      S.installEvt = null; updateInstallUI();
    } else if (isIOS) {
      toast('Di iPhone: tap tombol Share ⬆️ di Safari, lalu "Add to Home Screen" ➕', 6000);
    }
  }
  function updateInstallUI() {
    $('#installBanner').classList.toggle('hidden', !canInstall() || ls.get('catetin_hide_install') === '1');
  }
  function setupInstall() {
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; updateInstallUI(); });
    window.addEventListener('appinstalled', () => { S.installEvt = null; updateInstallUI(); });
    $('#btnInstallBanner').addEventListener('click', doInstall);
    $('#btnInstall').addEventListener('click', doInstall);
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(() => { /* abaikan */ });
    }
  }

  /* ---------------- ALUR MASUK ---------------- */
  async function reload(showToast) {
    loading(true, 'Ambil data…');
    try {
      S.data = await S.store.loadAll();
      renderAll();
      if (showToast) toast('Data udah paling baru ✨');
    } catch (err) {
      toast('Gagal ambil data: ' + err.message, 5000);
    } finally { loading(false); }
  }

  function showApp() {
    $('#splash').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#demoBanner').classList.toggle('hidden', S.store.kind !== 'demo');
    const u = Auth.user;
    $('#avatarText').innerHTML = S.store.kind === 'google' && u
      ? (u.picture ? `<img src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : esc((u.name || '?')[0].toUpperCase()))
      : '🧪';
    updateInstallUI();
  }

  async function startDemo() {
    S.store = LocalStore;
    await LocalStore.init();
    ls.set('catetin_mode', 'demo');
    showApp();
    await reload();
  }

  async function startGoogle() {
    if (!HAS_CLIENT_ID) {
      toast('Client ID Google belum diisi di js/config.js. Ikuti Panduan Langkah 4–5 dulu ya 🙏', 6000);
      return;
    }
    loading(true, 'Menghubungkan ke Google…');
    try {
      await Auth.waitGis();
      if (!Auth.token || Date.now() >= Auth.exp) await Auth.request(Auth.user ? '' : 'select_account');
      await Auth.fetchUser();
      loading(true, 'Nyiapin Google Sheets-mu…');
      await SheetStore.init(Auth.user.email);
      S.store = SheetStore;
      ls.set('catetin_mode', 'google');
      showApp();
      S.data = await SheetStore.loadAll();
      renderAll();
      toast('Halo, ' + (Auth.user.name || '').split(' ')[0] + '! 👋');
    } catch (err) {
      toast(err.message, 5500);
    } finally { loading(false); }
  }

  function logout() {
    if (S.store && S.store.kind === 'google') Auth.logout();
    ls.del('catetin_mode');
    S.store = null; S.data = { income: [], expense: [] };
    Object.values(S.charts).forEach((c) => c.destroy()); S.charts = {};
    $('#sheetAccount').classList.add('hidden');
    $('#app').classList.add('hidden');
    $('#splash').classList.remove('hidden');
    $('#btnLoginText').textContent = 'Masuk pakai Google';
    go('home');
  }

  function boot() {
    setupForms();
    setupNav();
    setupInstall();
    $('#btnLogin').addEventListener('click', () => startGoogle());
    $('#btnDemo').addEventListener('click', startDemo);

    const mode = ls.get('catetin_mode');
    try { Auth.user = JSON.parse(ls.get('catetin_user')); } catch (e) { Auth.user = null; }
    if (mode === 'demo') { startDemo(); return; }
    if (mode === 'google' && Auth.user) {
      if (Auth.restore()) { startGoogle(); return; }
      $('#btnLoginText').textContent = 'Lanjut sebagai ' + (Auth.user.name || Auth.user.email).split(' ')[0];
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
