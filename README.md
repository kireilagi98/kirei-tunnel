# Kirei Tunnel

Klien proxy HTTP/HTTPS lokal berbasis Node.js dan relay Cloudflare Workers.
Mendukung CONNECT, forwarding HTTP, WebSocket, POST/biner, redirect dan HEAD
untuk tujuan publik port 80/443. Ini bukan VPN seluruh perangkat atau relay UDP.

Baca [handover.md](handover.md) untuk status/panduan agen. Source tidak membawa
konfigurasi privat, token, profil browser, akun Cloudflare atau server publik bersama.

## Instalasi di laptop personal

Prasyarat: Git, Node.js 24.x yang diuji (manifest minimum 22), dan npm. Firefox
diperlukan hanya untuk launcher Windows yang membuka profil browser terpisah.

```powershell
git clone https://github.com/kireilagi98/kirei-tunnel.git
cd kirei-tunnel
npm.cmd ci
npm.cmd run lint
npm.cmd test
Copy-Item .env.example .env
```

Isi .env secara privat:

- TUNNEL_URL: endpoint Worker milik sendiri, berbentuk wss://.../connect.
- TUNNEL_TOKEN: rahasia minimal 32 karakter, sama dengan secret Worker.
- UPSTREAM_PROXY: opsional. Kosongkan jika jaringan dapat langsung mencapai Worker,
  atau isi proxy HTTP/HTTPS yang memang tersedia pada perangkat/jaringan itu.
- LOCAL_PORT: default 8788; bind klien tetap loopback 127.0.0.1.

Jangan menyalin credential Windows, .gitconfig/.npmrc company, profil browser
atau seluruh arsip workspace dari komputer asal. Worker yang sudah dimiliki
dapat dipakai bila endpoint/token dipindahkan secara privat, bukan melalui GitHub
atau chat. Clone ini tidak otomatis membawa sesi login browser.

## Worker pada akun sendiri

Jika Worker belum tersedia, login dan deploy melalui akun sendiri. Tahapan ini
adalah petunjuk setup, bukan deployment yang dijalankan saat publikasi repo.
Periksa kuota/ketentuan Workers pada dokumentasi Cloudflare; tidak ada jaminan
layanan atau kapasitas tanpa batas.

```powershell
npx.cmd wrangler login --scopes account:read user:read workers_scripts:write
npx.cmd wrangler secret put TUNNEL_TOKEN
npm.cmd run deploy
```

Masukkan rahasia acak yang kuat pada prompt Wrangler dan gunakan nilai yang sama
di .env. Jangan commit token atau credential login Wrangler. URL deployment
yang dicetak Wrangler menjadi TUNNEL_URL dengan skema wss dan path /connect.
wrangler.jsonc hanya berisi nama/entry point/compatibility date; pengenal akun
dan rahasia tidak diperlukan dalam source publik.

Jika akses npm/Wrangler memerlukan proxy, gunakan pengaturan per proses/perintah
untuk jaringan yang benar-benar dipakai. Jangan mematikan verifikasi TLS atau
mengubah proxy/VPN Windows sebagai bagian instalasi biasa.

## Menjalankan klien

```powershell
npm.cmd start
```

Hentikan foreground dengan Ctrl+C. Untuk Windows/Firefox:

```powershell
.\scripts\tunnel.ps1
.\scripts\tunnel.ps1 -NoBrowser
.\scripts\tunnel.ps1 -Stop
```

Jangan menjalankan foreground dan background sekaligus pada port yang sama.
Launcher menyimpan PID/log dan profil Firefox khusus di .local/. Tutup seluruh
jendela profil tunnel sebelum membukanya lagi; profil dan login tetap lokal.
Launcher memeriksa identitas proses sebelum Stop dan tidak membuat layanan
Windows, autostart, atau mengubah proxy Windows global.

Untuk browser manual, gunakan profil terpisah dengan HTTP/HTTPS proxy
127.0.0.1:8788. Verifikasi satu situs yang diizinkan pada jaringan tersebut:

```powershell
curl.exe --proxy http://127.0.0.1:8788 --max-time 20 -I https://www.python.org/
```

HTTP 200 membuktikan permintaan itu berhasil, bukan semua aset, login, video,
atau semua situs pasti bekerja. Selesaikan login/verifikasi situs langsung
di browser sendiri; jangan menyalin cookie/password ke repo.

## Jalur dan batasan

Browser/aplikasi yang mendukung proxy -> proxy Node loopback -> WSS Worker
(opsional melalui upstream proxy) -> TCP tujuan publik port 80/443.

Tujuan privat, loopback, metadata, multicast, nama lokal dan port lain ditolak.
TLS tujuan tetap diverifikasi browser. Header autentikasi proxy tidak diteruskan
ke situs HTTP, dan token Worker dikirim sebagai Bearer header, bukan URL.

Bila Worker menolak pembentukan koneksi dengan 502 dan upstream tersedia,
klien dapat mencoba CONNECT melalui upstream yang sama. Token salah/401 dan
halaman verifikasi/403 tidak memicu fallback. Situs yang tidak terjangkau dari
kedua jalur tetap dapat gagal; tidak ada janji semua situs kompatibel.

## WSL, macOS dan platform lain

Klien Node dapat disiapkan di filesystem/platform tujuan dengan dependensi
lokalnya sendiri; launcher .ps1 khusus Windows. Dukungan end-to-end pada laptop
personal/Mac/Android belum diverifikasi. Untuk WSL, jangan menjalankan npm ci
pada node_modules Windows yang juga dipakai klien aktif; gunakan checkout Linux
terpisah. Gateway dan upstream harus diperiksa pada perangkat tujuan, bukan
menyalin alamat jaringan historis komputer lain.

## Pengembangan

src/ berisi klien, kebijakan tujuan dan Worker; scripts/ berisi launcher;
tests/ memakai node:test. npm run lint memeriksa sintaks. Bila kebijakan bersama
berubah, Worker dan klien harus sama-sama diperbarui melalui pekerjaan deployment
yang diotorisasi. Publikasi repo ini sendiri tidak melakukan restart/deployment.

Pemeriksaan publikasi 2026-12-01: sintaks lulus dan 16 tes root lulus.
Arsip CUI, installer tools, .env, .dev.vars, .wrangler, .local dan node_modules
tidak diperlukan dalam source repo. Lihat .gitignore.
