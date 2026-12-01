# Instruksi untuk sesi Codex baru: buat APK Fern Tunnel

Salin seluruh bagian **Prompt siap tempel** di bawah ke sesi Codex pada komputer tempat APK akan dikerjakan. Ini instruksi implementasi, bukan perintah shell tunggal. Sesi tujuan harus memeriksa alat dan sistem operasinya sendiri sebelum memberi/menjalankan command build.

Dokumen ini tidak berisi token atau kredensial. Source Android dan APK belum dibuat pada laptop asal. Tidak ada pemasangan SDK atau build Android di sesi asal.

## Prompt siap tempel

```text
Fern, buat aplikasi Android native bernama Fern Tunnel sampai menghasilkan APK yang dapat dipasang. Kerjakan implementasi, pemeriksaan, dan packaging; jangan berhenti pada rencana atau UI dummy. Gunakan bahasa Indonesia untuk penjelasan.

KEBUTUHAN YANG SUDAH DIKONFIRMASI

1. Saya ingin APK dengan tombol Connect dan Disconnect.
2. HP terhubung ke Wi-Fi kantor yang diharapkan bisa menjangkau HTTP proxy YOUR-PROXY-HOST:3128. Ini konfigurasi target dari saya, bukan hasil uji HP.
3. Tidak perlu WatchGuard Mobile VPN with SSL/Mobile SSL. Semua koneksi keluar tunnel harus memakai proxy di atas pada jaringan Wi-Fi itu.
4. Cakupan: semua aplikasi yang bisa didukung, bukan browser saja. Jangan sekadar mengatur proxy WebView atau proxy Wi-Fi yang bisa diabaikan aplikasi.
5. Gunakan Android VpnService untuk menangkap trafik aplikasi tanpa root. Izin VPN Android tetap diperlukan; jelaskan bahwa izin ini berbeda dari koneksi Mobile SSL.
6. Pertahankan relay Cloudflare Worker dengan protokol di bawah. Tidak perlu menjalankan Node.js/Termux, laptop, atau server lokal di laptop ketika APK digunakan.
7. Konfigurasi host/port proxy dapat diedit, default YOUR-PROXY-HOST:3128. Sediakan URL Worker dan token privat yang dapat diisi pada perangkat. Jangan meminta token lewat chat.

KONTEKS PROYEK ASAL

Proyek asal: D:\Practice\TestSkill, aplikasi Node.js + Cloudflare Workers.
Jika folder/source tersedia di komputer ini, baca AGENTS.md, seluruh handover.md dan README.md sebelum bekerja; patuhi workflow dokumentasinya. Jangan menganggap path D: tersedia di komputer ini. Jika tidak tersedia, buat proyek Android terpisah di workspace saat ini dan gunakan kontrak protokol di dokumen ini. Jangan mengaku sudah membaca source yang tidak tersedia.

File referensi bila tersedia:
- src/local-proxy.mjs: koneksi WebSocket melalui HTTP proxy dan fallback CONNECT.
- src/access-policy.mjs: kebijakan domain/IP/port publik.
- src/worker-handler.mjs: autentikasi dan relay biner.
- src/worker.mjs: binding cloudflare:sockets.
- tests/*.test.mjs: tes perilaku Node/Worker.

Jangan mengubah .env, Worker secrets, profil/login browser, atau source Windows hanya untuk membuat Android. Jangan deploy Worker, membuat akun, mengganti token, mengubah pengaturan proxy/VPN Windows, atau membuat commit tanpa kebutuhan/otorisasi tersendiri. Token yang ada di source asal tetap privat.

ALUR DATA YANG DIINGINKAN

Aplikasi Android
  -> antarmuka TUN dari VpnService
  -> mesin tun2socks yang terawat
  -> adapter SOCKS5 lokal khusus APK, hanya bind loopback
  -> HTTP CONNECT melalui YOUR-PROXY-HOST:3128
  -> TLS terverifikasi + WebSocket ke Worker
  -> TCP ke situs publik port 80 atau 443

Pilih komponen terawat yang benar-benar cocok, misalnya hev-socks5-tunnel. Periksa dokumentasi, lisensi, rilis, binding JNI, ABI dan API sebenarnya sebelum integrasi. Jangan menulis sendiri TCP stack/TUN stack eksperimental untuk menggantikan komponen yang matang. Jangan menganggap library tun2socks dapat langsung memakai endpoint HTTP proxy tanpa adapter.

Referensi kandidat:
https://github.com/heiher/hev-socks5-tunnel

README upstream yang dibaca sesi asal menyebut dukungan Android, API C/JNI, serta prebuilt AAR pada rilis tertentu. Ini kandidat, bukan dependency yang sudah diunduh, diverifikasi, atau diuji. Verifikasi ulang ketersediaan rilis dan kontrak JNI di sesi ini. Pin versi/hash; sertakan lisensi. Jika AAR resmi memadai, tidak perlu memasang NDK untuk membangun library yang sama. Hindari binary dari sumber tidak jelas.

KONTRAK WORKER SAAT INI

Default endpoint:
wss://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/connect

URL di atas berasal dari konfigurasi proyek asal, bukan jaminan server masih aktif atau jaringan komputer/HP ini bisa mencapainya.

Untuk setiap koneksi TCP tujuan:
- Buka WebSocket GET ke /connect?target=<URL-encoded host:port>.
- IPv6 target menggunakan format [alamat]:port sebelum URL encoding.
- Header Authorization: Bearer <TUNNEL_TOKEN>.
- Token tidak boleh dimasukkan ke URL/query string, log, screenshot atau source.
- Worker mengharapkan Upgrade: websocket dan mengembalikan 101 bila TCP tujuan berhasil dibuka.
- Kirim byte TCP mentah dalam frame WebSocket BINARY. Bukan teks, JSON, base64, HTTP-over-JSON, atau protokol UDP-over-TCP.
- Teruskan byte biner balasan ke koneksi aplikasi secara berurutan.
- Satu WebSocket melayani satu aliran TCP.
- Tidak ada kompresi permessage-deflate pada klien asal.
- Worker asal membatasi antrean tulis sekitar 4 MiB; klien asal membatasi payload frame masuk 1 MiB. Gunakan chunk kecil dan backpressure, bukan antrean tak terbatas.
- Penutupan/error di satu sisi harus membersihkan sisi lain, timer, socket dan antrean.

Kode penting:
- 401: token salah/tidak ada; tampilkan masalah autentikasi, tanpa fallback.
- 403: dapat berupa penolakan tujuan atau tantangan verifikasi Cloudflare; jangan anggap selalu token salah, jangan fallback otomatis.
- 404: path salah.
- 426: handshake bukan WebSocket.
- 502 sebelum WebSocket terbentuk: Worker gagal membuka TCP tujuan.

Fallback yang harus dipertahankan:
Hanya jika handshake Worker ditolak dengan HTTP 502, boleh coba HTTP CONNECT langsung melalui proxy kantor yang sama menuju tujuan publik yang sama. Tidak mengirim token Worker ke koneksi fallback. Jangan fallback pada 401, 403, timeout umum, sertifikat salah, atau koneksi yang sudah berjalan. Jangan melakukan direct internet bypass jika proxy/Worker gagal.

TLS ke Worker dan TLS situs tujuan harus tetap diverifikasi. Byte HTTPS situs diteruskan end-to-end; tidak perlu MITM, CA lokal, trust-all, atau mematikan hostname verification. Jika proxy meminta autentikasi 407, tampilkan status yang jelas; jangan mencampur kredensial proxy dengan token Worker atau menebak kredensial. Dukungan autentikasi proxy belum dikonfirmasi pengguna.

BATAS CAKUPAN DAN DNS

- Relay saat ini hanya TCP ke tujuan publik port 80/443, termasuk browsing HTTP/HTTPS dan WebSocket yang menumpang TCP tersebut.
- Jangan menjanjikan semua aplikasi/protokol pasti bekerja. UDP/QUIC, panggilan, game, SSH, ICMP dan port lain belum didukung relay ini.
- Blokir/tolak trafik yang belum didukung dengan perilaku yang jelas; jangan diam-diam membocorkannya ke koneksi langsung. Aplikasi yang mendukung fallback QUIC ke TCP mungkin tetap bekerja, tetapi harus diuji.
- Terapkan kebijakan tujuan publik setara source asal: tolak loopback, privat, link-local, metadata, multicast, reserved dan nama lokal. Perlakukan IPv4-mapped IPv6, IDN dan bentuk alamat ambigu dengan benar. Jangan melonggarkan validasi Worker.
- Proxy privat YOUR-PROXY-HOST adalah transport keluar yang dikonfigurasi khusus, bukan tujuan publik yang direlay Worker. Jangan salah menolaknya karena kebijakan tujuan aplikasi.
- DNS harus dirancang dan benar-benar bekerja melalui arsitektur ini. Jangan sekadar menetapkan 8.8.8.8:53 karena Worker menolak port 53 dan tidak meneruskan UDP.
- Pilihan yang bisa diteliti: mapdns/fake-IP dari tun2socks yang memulihkan hostname saat SOCKS CONNECT, atau DNS-over-HTTPS melalui jalur proxy/tunnel yang sama. Pastikan bootstrap hostname Worker tidak bergantung pada tunnel yang belum aktif.
- Jika memakai fake-IP, rentang sintetis hanya boleh menjadi mapping internal. Pulihkan nama domain sebelum validasi tujuan publik; jangan mengizinkan rentang nonpublik secara umum ke Worker.
- Tentukan penanganan IPv6 secara eksplisit: tangkap dan dukung dengan benar atau blokir dalam VPN; jangan membiarkannya bypass diam-diam. Tangani Private DNS Android dan aplikasi dengan DNS sendiri secara jujur dalam batasan/pengujian.

IMPLEMENTASI ANDROID

1. Periksa workspace, sistem operasi, JDK, Gradle, Android SDK, build-tools, platform dan perangkat/emulator yang benar-benar tersedia. Jangan memakai hasil pemeriksaan laptop asal sebagai fakta komputer ini.
2. Gunakan Kotlin atau Java native, Gradle wrapper dengan versi kompatibel dan dependency terkunci. Tetapkan minSdk/targetSdk berdasarkan dukungan library dan SDK aktual; dokumentasikan pilihan. Prioritaskan arm64-v8a dan sertakan ABI tambahan bila layak. Periksa kompatibilitas native library dengan perangkat Android modern, termasuk page size bila relevan.
3. UI sederhana: status Disconnected/Connecting/Connected/Error, tombol Connect/Disconnect, host proxy, port, endpoint Worker, token dengan tampilan tersamarkan dan pesan error yang aman. Jangan menampilkan detail teknis yang tidak membantu pengguna.
4. Simpan token secara privat dengan Android Keystore/enkripsi yang sesuai; kecualikan rahasia dari backup. Jangan hardcode token ke APK. Bila perlu import konfigurasi, lakukan melalui file picker Android secara eksplisit, tanpa akses luas penyimpanan atau upload ke layanan lain.
5. Gunakan VpnService.prepare() untuk persetujuan sistem. Jalankan service foreground dan notifikasi dengan aksi Disconnect sesuai persyaratan versi Android/target SDK. Tangani penolakan izin, onRevoke, Android mematikan service, activity recreation dan tombol yang ditekan berulang.
6. Cegah routing loop pada seluruh socket keluar milik tunnel dengan VpnService.protect() dan/atau pemisahan jaringan/aplikasi yang benar. Dokumentasikan pengecualian aplikasi tunnel sendiri. Ikat koneksi upstream ke jaringan Wi-Fi yang dipilih agar tidak diam-diam pindah ke seluler ketika Wi-Fi hilang.
7. Saat Wi-Fi/proxy hilang, tunjukkan status nyata dan hentikan/reconnect secara terkendali. Jangan mengklaim ada kill switch permanen ketika VPN sudah ditutup; jelaskan bahwa trafik kembali ke routing biasa setelah Disconnect. Jangan mengaktifkan Always-on/Block connections without VPN tanpa keputusan pengguna.
8. Connect harus melakukan pemeriksaan berjenjang: konfigurasi valid, jaringan Wi-Fi tersedia, proxy dapat dijangkau, CONNECT ke Worker berhasil, TLS dan autentikasi/relay berhasil. Jangan menampilkan Connected hanya karena TUN berhasil dibuat. Satu kegagalan situs tujuan tidak otomatis membuktikan seluruh proxy rusak.
9. Batasi jumlah koneksi, ukuran buffer, antrean, timeout dan retry/backoff. Jangan memblokir main thread. Disconnect harus idempotent dan menutup TUN, native engine, socket lokal/upstream, task, thread dan notifikasi yang dimiliki aplikasi. Connect ulang harus bekerja tanpa proses sisa.
10. Tidak butuh izin root, Accessibility atau pemasangan CA untuk fungsi ini.

IZIN DAN ALAT BUILD

Pengguna memindahkan pengerjaan dari laptop asal ke sesi ini. Di sesi asal belum ada persetujuan pemasangan JDK/Gradle/SDK/NDK; pertanyaan izin saat itu tidak dijawab. Jangan menganggap dokumen ini sebagai persetujuan instalasi sistem atau penerimaan lisensi Android.

Kerjakan source dan pemeriksaan yang tidak membutuhkan instalasi terlebih dahulu. Jika alat kurang, jelaskan komponen, versi, sumber resmi, lokasi lokal proyek, perkiraan ukuran jika diketahui dan command tepatnya; minta izin sekali untuk pemasangan/penerimaan lisensi yang memang diperlukan. Utamakan alat yang sudah tersedia dan pemasangan lokal, tanpa mengubah PATH/JAVA_HOME/proxy global secara permanen. Jangan mengunduh NDK jika memakai AAR resmi yang tidak memerlukannya.

Ikuti batas persetujuan build yang berlaku di workspace/sesi ini. Jika build memerlukan izin, siapkan source dan command konkret dahulu sehingga persetujuan menjadi langkah terakhir sebelum build. Jangan meminta persetujuan berulang untuk tindakan yang sudah disetujui di sesi ini.

Jangan menginstal atau menjalankan Psiphon/WARP, menonaktifkan keamanan endpoint, atau mematikan verifikasi TLS untuk memperbaiki unduhan. Jika koneksi dependency diblokir, laporkan bukti dan gunakan sumber resmi yang bisa dijangkau dengan verifikasi integritas. Jangan membawa konfigurasi proxy laptop lama ke komputer baru tanpa pemeriksaan.

PENGUJIAN YANG HARUS DILAKUKAN

- Tes adapter/transport dengan mock proxy dan mock WebSocket: autentikasi, SOCKS CONNECT domain/IPv4/IPv6, payload biner bolak-balik, urutan data, header/token tidak bocor, timeout, penutupan, pembatasan antrean dan concurrency.
- Tes kebijakan tujuan dan fake-IP mapping bila dipakai; private/loopback/metadata/port terlarang ditolak.
- Tes fallback hanya pada handshake 502, tidak pada 401/403/error TLS/timeout atau setelah stream berjalan. Uji 407 proxy secara terpisah.
- Tes state service: Connect gagal, Disconnect saat Connecting, klik berulang, Connect lagi, izin ditolak/dicabut dan Wi-Fi hilang. Verifikasi cleanup sesuai kemampuan lingkungan.
- Jalankan unit test, lint Android dan build debug yang sesuai. Contoh setelah struktur Gradle tersedia:
  Windows: .\gradlew.bat :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
  Linux/macOS: ./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
  Ini contoh command target, sesuaikan module/task yang benar dan laporkan command aktual.
- Jika source Node/Worker ikut berubah dengan otorisasi, jalankan pemeriksaan terkait; jangan menjalankan npm ci pada node_modules Windows bersama dari WSL.
- Verifikasi isi APK, manifest, ABI native, signature (apksigner verify) dan SHA-256.
- Uji HP bila perangkat tersedia dan pengguna mengizinkan pemasangan: Wi-Fi kantor, proxy yang benar, tanpa Mobile SSL, Connect, DNS, browsing HTTPS, HTTP, unggah/unduh, beberapa aplikasi, layar mati, Wi-Fi putus, Disconnect dan reconnect. Pakai adb install -r hanya setelah perangkat dipilih dan pemasangan diotorisasi. Jangan menghapus data aplikasi untuk mengatasi error tanpa izin.
- Tidak perlu mengklaim uji HP kalau hanya emulator atau build. Lingkungan pengembangan yang bisa mengakses proxy bukan bukti HP bisa mengaksesnya. HTTP 200 halaman YouTube bukan bukti video diputar.

HASIL AKHIR YANG HARUS DISERAHKAN

- Source proyek Android lengkap dan dapat dibangun ulang.
- APK debug yang ditandatangani untuk uji sideload, misalnya dist/fern-tunnel-debug.apk, tanpa token tertanam. Jangan menyebut APK debug sebagai release produksi.
- SHA-256 APK, lokasi artifact, versi SDK/JDK/Gradle/library yang dipakai dan command build aktual.
- README bahasa Indonesia: cara build, memasang APK, mengisi token secara privat, Connect/Disconnect, izin VPN, kondisi Wi-Fi/proxy, batas TCP 80/443, DNS, UDP/IPv6 serta troubleshooting 401/403/407/502.
- Catatan lisensi dependency/native library.
- Handover yang membedakan source selesai, tes lokal, build, deployment, uji jaringan, uji perangkat dan konfirmasi pengguna. Bila perangkat atau token belum tersedia, tulis batasan itu secara eksplisit dan berikan langkah uji berikutnya.

Mulai dengan memeriksa workspace dan alat yang tersedia, lalu implementasikan. Jangan mengganti hasil yang diminta menjadi tutorial Termux, aplikasi browser-only, pengaturan proxy global Android saja, atau APK dengan tombol Connect yang tidak meneruskan trafik.
```

## Yang dipindahkan ke komputer lain

- File ini cukup sebagai spesifikasi awal bila proyek Android dibuat terpisah.
- Jika ingin referensi implementasi persis, pindahkan hanya `src/`, `tests/`, `package.json`, `package-lock.json`, `README.md`, `AGENTS.md`, dan `handover.md` melalui jalur privat yang sesuai.
- Jangan menyalin seluruh folder asal: `.local/` berisi profil browser dan data privat; `.env` serta Worker secrets berisi rahasia. Token diperlukan saat pengujian koneksi, tetapi masukkan lewat mekanisme lokal yang privat, bukan ke prompt/chat.
- Tidak ada kebutuhan membawa installer, `node_modules/`, log, kredensial Wrangler atau profil browser ke proyek Android baru.
