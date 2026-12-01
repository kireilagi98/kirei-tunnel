# Handover ? Kirei Tunnel

- **Terakhir diakses:** 2026-12-01, sesi publikasi source.
- **Terakhir diperbarui:** 2026-12-01.
- **Zona waktu:** Asia/Bangkok, UTC+07:00.
- **Repo:** https://github.com/kireilagi98/kirei-tunnel
- **Lingkup:** source publik; konfigurasi privat mesin/akun tidak disertakan.

## Status

Implementasi Node.js + Cloudflare Workers tersedia untuk proxy HTTP/HTTPS
dan WebSocket ke tujuan publik port 80/443, termasuk POST/biner, redirect dan
HEAD. Klien mendengarkan 127.0.0.1:8788 secara default. URL Worker, token dan
upstream diisi secara privat melalui .env; contoh aman ada di .env.example.

Pada sesi publikasi ini source runtime tidak diubah; alamat privat pada fixture tes
diganti contoh RFC1918 generik dengan ekspektasi penolakan yang sama. Tidak ada deployment,
restart klien, perubahan Windows proxy/VPN atau credential Windows/company.
Pemeriksaan sintaks dan 16 tes root dijalankan ulang dan lulus. Repo tujuan
diakses melalui tunnel yang sudah aktif; klien milik pengguna tetap berjalan.

Belum ada clean-install atau uji runtime pada laptop personal baru. Hasil
jaringan/deployment lama bukan jaminan perangkat/jaringan baru.

## Peta source

- src/local-proxy.mjs: HTTP CONNECT/forwarding/WebSocket, timeout dan fallback.
- src/access-policy.mjs: port 80/443, domain/IP publik dan pemeriksaan token.
- src/worker-handler.mjs: autentikasi Worker, TCP dan relay WebSocket biner.
- src/worker.mjs: binding cloudflare:sockets.
- scripts/tunnel.ps1: PID/client lifecycle dan profil Firefox khusus Windows.
- tests/*.test.mjs: 16 tes Node untuk kebijakan, token, protokol dan fallback.
- package.json/package-lock.json: perintah dan dependensi.
- wrangler.jsonc: nama Worker, entry point dan compatibility date.

## Menjalankan dan memindahkan

Ikuti README.md: clone, npm ci, lint/test, salin .env.example, isi konfigurasi
privat, lalu npm start atau launcher Windows. Source tidak membawa Worker/token
bersama dan tidak membawa login browser. Gunakan akun/endpoint yang dimiliki
pengguna, serta proxy yang benar-benar tersedia pada perangkat tujuan.

Jangan mempublikasikan .env, .dev.vars, OAuth Wrangler, worker-secrets.json,
profil browser, .local, .wrangler, node_modules, installer atau arsip workspace.
CUI/ dan CUI.7z adalah salinan/arsip lokal dan tidak dibutuhkan oleh runtime.
android-apk-prompt.md hanya spesifikasi porting, bukan APK yang sudah dibuat.

## Batasan dan keamanan implementasi

- Tujuan privat/reserved/loopback dan port non-web ditolak; pertahankan kebijakan.
- Worker memiliki pembatasan koneksi TCP. Fallback melalui upstream hanya
  untuk penolakan handshake 502, bukan untuk menyembunyikan 401/403.
- HTTPS tujuan tetap diverifikasi browser; jangan mematikan TLS checks.
- Perubahan shared access-policy memerlukan deploy Worker dan restart klien
  pada pekerjaan terpisah yang benar-benar diotorisasi.
- Launcher PowerShell khusus Windows; macOS/Android belum diuji end-to-end.
- Kuota/billing/akses semua situs dan kecepatan tidak dijamin.

## Catatan privat historis

Riwayat jaringan/perangkat/deployment lama dan README asli dipertahankan sebagai
backup lokal terabaikan Git di .local/private-docs/2026-12-01-github-transfer/.
Backup tersebut tidak dipublikasikan karena memuat detail jaringan dan akun
mesin asal. Tidak ada penghapusan token, profil/login atau konfigurasi privat.

## Akses/perubahan sesi publikasi

| Tanggal | Pekerjaan | Verifikasi dan batasan |
| --- | --- | --- |
| 2026-12-01 | Persiapan publikasi source ke repo personal | Baca instruksi/handover lengkap; backup dokumentasi privat; README/handover dibuat portabel; env contoh dan spesifikasi memakai placeholder; syntax + 16 tes root lulus. Source runtime/deployment tidak diubah. Commit/push dilakukan hanya atas permintaan pengguna dan diverifikasi terhadap remote. |

Agen berikutnya wajib membaca AGENTS.md dan dokumen ini, memperbarui tanggal
akses/perubahan serta membedakan tes baru, hasil historis, deployment dan bukti
pengguna. Simpan rincian rahasia/historis mesin dalam lokasi privat, bukan
menambahkan kembali token atau jaringan/akun lokal ke dokumentasi publik.
