# CATETIN 💸

Aplikasi catatan keuangan bulanan: catat pemasukan (gaji pokok, freelance, upah jasa…), pengeluaran harian yang otomatis mengurangi kas, grafik saving per bulan (hemat / aman / mepet / boros), dan penggolongan otomatis kebutuhan / keinginan / gaya hidup.

- Login pakai akun Google (Gmail)
- Data tiap pengguna tersimpan di Google Sheets miliknya sendiri ("CATETIN - Data Keuangan")
- Bisa di-install di HP (Progressive Web App)
- Ada mode demo tanpa login

## Isi folder

| File | Fungsi |
|---|---|
| `index.html` | Tampilan aplikasi |
| `css/style.css` | Warna & gaya |
| `js/app.js` | Semua logika (login, Sheets, grafik) |
| `js/config.js` | **Satu-satunya file yang perlu kamu ubah** — tempel Google Client ID |
| `manifest.webmanifest`, `sw.js`, `icons/` | Supaya bisa di-install di HP |

## Cara pasang singkat

1. Upload semua file ini ke repository GitHub (public).
2. Aktifkan GitHub Pages (Settings → Pages → branch `main`, folder `/root`).
3. Buat OAuth Client ID di Google Cloud Console, aktifkan Google Sheets API & Google Drive API, tambahkan `https://USERNAME.github.io` sebagai Authorized JavaScript origin.
4. Tempel Client ID di `js/config.js`.
5. Buka `https://USERNAME.github.io/NAMA-REPO/`.

Panduan lengkap langkah demi langkah ada di dokumen panduan CATETIN.

## Menambah kata kunci kategori otomatis

Buka `js/app.js`, cari `const KATA = {` lalu tambahkan kata di daftar `gaya`, `keinginan`, atau `kebutuhan`.
