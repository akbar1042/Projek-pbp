# IMTF Pedia — Platform Top Up Game Online

**Live Demo:** https://imtfpedia.vercel.app/

## 1. Deskripsi Singkat Proyek

**IMTF Pedia** adalah aplikasi web top up item dan mata uang digital untuk berbagai permainan online (seperti *Mobile Legends: Bang Bang* dan *Free Fire*). Pengguna dapat memeriksa *nickname* akun game secara otomatis, memilih nominal produk, menerapkan kode promo, dan melakukan pembayaran melalui berbagai metode Midtrans (Sandbox) baik sebagai *guest* maupun pengguna terdaftar.

Proyek ini dibangun menggunakan arsitektur REST API dengan pemisahan frontend, backend, dan database:
- **Frontend:** HTML, CSS, Vanilla JavaScript (`public/`)
- **Backend:** Node.js, Express 5 (`backend/`, dengan adapter serverless `api/index.js`)
- **Database:** MySQL / TiDB Cloud (`mysql2/promise`)
- **Payment Gateway:** Midtrans Core API (Mode Sandbox + Webhook)
- **Deployment:** Vercel (Frontend & Backend Serverless) + TiDB Cloud (Database)

---

## 2. Fitur-Fitur Utama

### A. Pengguna & Alur Top Up
- **Katalog & Pencarian Game:** Menampilkan daftar game aktif, banner promo/game dinamis di halaman utama, serta fitur pencarian game secara *real-time*.
- **Cek Nickname Akun Game Otomatis:** Validasi User ID (dan Zone ID bila diperlukan) sebelum melakukan pembayaran untuk meminimalkan kesalahan tujuan top up.
- **Guest & Member Checkout:** Pembeli dapat langsung bertransaksi tanpa wajib login, atau masuk ke akun untuk menyimpan riwayat pesanan.
- **Kode Promo Dinamis:** Mendukung potongan persentase maupun nominal tetap, batas minimal pembelian, batas maksimal diskon, periode aktif, serta kuota pemakaian.
- **Dashboard Akun:** Melihat riwayat transaksi lengkap, memeriksa status pembayaran, memperbarui profil (username & nomor HP), serta mengganti password.

### B. Integrasi Pembayaran (Midtrans Core API — Sandbox)
- **Multi-Metode Pembayaran:** Mendukung **QRIS**, **E-Wallet** (GoPay, ShopeePay), **Virtual Account** (BCA, BRI, Mandiri), dan **Gerai Retail** (Alfamart, Indomaret) dengan kalkulasi biaya admin serta batas minimum/maksimum nominal otomatis.
- **Modal Instruksi Pembayaran:** Menampilkan nomor Virtual Account, kode pembayaran gerai, QR Code, dan tautan *deeplink* secara langsung di halaman checkout.
- **Webhook Notifikasi Otomatis (`POST /api/midtrans/notification`):** Memperbarui status transaksi dan pembayaran di database secara otomatis ketika pembayaran berhasil, kedaluwarsa, gagal, atau di-*refund*, termasuk pengembalian kuota promo jika transaksi gagal/kedaluwarsa.

### C. Panel Admin
- **Statistik Sistem:** Ringkasan total transaksi, transaksi terbayar, total pendapatan, jumlah pengguna terdaftar, dan katalog aktif.
- **Kelola Transaksi:** Pencarian dan filter status transaksi serta pembaruan status pesanan.
- **Kelola Katalog (CRUD):** Tambah, edit, aktif/nonaktifkan, dan hapus game, kategori produk, serta produk top up.
- **Kelola Promo:** Membuat, mengubah diskon/kuota/status, dan menghapus kode promo.
- **Kelola Pengguna:** Melihat daftar akun terdaftar, mengubah role (`customer` ↔ `admin`), dan menghapus akun.

### D. Keamanan Data & Aplikasi
- **Autentikasi & Sesi:** Password di-hash menggunakan `bcrypt` (cost 12); JWT (`accessToken` & `refreshToken`) disimpan di cookie **`HttpOnly`**, `Secure`, `SameSite=Lax` dengan *Refresh Token Rotation*, *Reuse Detection*, dan verifikasi role langsung ke database.
- **Proteksi Serangan Web:** Query database terparameterisasi (*anti SQL Injection*), sanitasi DOM (*anti XSS*), validasi protokol URL, validasi `CORS`/`Origin`/`Referer`, *Rate Limiter* pada endpoint sensitif, serta header keamanan (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `HSTS`).
- **Validasi Server-Side:** Seluruh perhitungan harga produk, diskon promo, biaya admin, nomor invoice acak kriptografis, hak akses status invoice, dan tanda tangan digital **SHA-512** webhook Midtrans divalidasi di sisi backend.

---

## 3. Cara Menjalankan Website (Setup Lokal)

### Prasyarat
- **Node.js** versi 18 atau lebih baru (disarankan v20/v22 LTS)
- **MySQL / MariaDB** lokal (mis. XAMPP/Laragon) atau database cloud **TiDB Cloud**
- Akun **Midtrans Sandbox** untuk mendapatkan Server Key & Client Key

### Langkah Instalasi

1. **Clone repository & masuk ke folder proyek**
   ```bash
   git clone https://github.com/akbar1042/Projek-pbp.git
   cd Projek-pbp
   ```

2. **Install seluruh dependensi**
   ```bash
   npm install
   ```

3. **Setup Database**
   - Buat database dan import struktur beserta data awal dari file `database.sql` ke MySQL lokal (via phpMyAdmin, MySQL Workbench, DBeaver, atau CLI):
     ```bash
     mysql -u root -p < database.sql
     ```

4. **Konfigurasi Environment Variables**
   - Salin file contoh `backend/.env.example` menjadi `backend/.env`:
     ```bash
     cp backend/.env.example backend/.env
     ```
     *(Di Windows PowerShell: `Copy-Item backend/.env.example backend/.env`)*
   - Buka `backend/.env` dan isi nilai sesuai lingkungan lokal kamu:
     ```env
     PORT=3000
     IS_PRODUCTION=false
     PUBLIC_BASE_URL=http://localhost:3000
     CORS_ORIGIN=http://localhost:3000
     TRUST_PROXY=0
     COOKIE_SAMESITE=lax

     # Database MySQL
     DB_HOST=localhost
     DB_PORT=3306
     DB_USER=root
     DB_PASSWORD=
     DB_NAME=imtfpedia
     DB_SSL=false

     # JWT & Signing Secrets (buat 3 string acak berbeda)
     ACCESS_TOKEN=isi_random_string_panjang_1
     REFRESH_TOKEN=isi_random_string_panjang_2
     INVOICE_SIGNING_SECRET=isi_random_string_panjang_3

     # Midtrans Sandbox
     MIDTRANS_SERVER_KEY=SB-Mid-server-...
     MIDTRANS_CLIENT_KEY=SB-Mid-client-...
     MIDTRANS_IS_PRODUCTION=false
     ```
   - *(Tip untuk membuat secret acak di terminal: jalankan `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` sebanyak 3 kali.)*

5. **Jalankan Server**
   - Mode development (auto-reload dengan `nodemon`):
     ```bash
     npm run dev
     ```
   - Mode standar / production:
     ```bash
     npm start
     ```

6. **Akses Aplikasi**
   - Buka browser dan kunjungi: `http://localhost:3000`

7. **Membuat Akun Admin (Opsional)**
   - Daftarkan akun baru melalui halaman `http://localhost:3000/register.html`.
   - Ubah role akun tersebut menjadi `admin` di database:
     ```sql
     USE imtfpedia;
     UPDATE users SET role = 'admin' WHERE email = 'email-anda@contoh.com';
     ```
   - Login kembali untuk mengakses Panel Admin di `/admin.html`.

---

## 4. Screenshot Tampilan Website

### Halaman Utama (`landing.html`)
![Halaman Utama IMTF Pedia](docs/landing.png)
*Menampilkan hero banner promo/game, fitur unggulan, daftar game populer, pencarian game, dan artikel terbaru.*

### Halaman Top Up & Checkout (`games.html`)
![Halaman Checkout IMTF Pedia](docs/checkout.png)
*Form pengisian ID akun game + cek nickname otomatis, pilihan nominal produk, input kode promo, pemilihan metode pembayaran, dan ringkasan pesanan.*

### Modal Instruksi Pembayaran
![Modal Pembayaran Midtrans](docs/payment-modal.png)
*Menampilkan kode Virtual Account / QR Code / kode gerai beserta tombol cek status pembayaran.*

### Login & Register (`login.html` / `register.html`)
| Halaman Login | Halaman Register |
| :---: | :---: |
| ![Halaman Login](docs/login.png) | ![Halaman Register](docs/register.png) |

### Dashboard Pengguna (`dashboard.html`)
![Dashboard Pengguna](docs/dashboard.png)
*Menampilkan riwayat transaksi akun, cek status pesanan, edit profil, dan ganti password.*

### Panel Admin (`admin.html`)
![Panel Admin](docs/admin.png)
*Menampilkan statistik sistem, pengelolaan transaksi, katalog game/kategori/produk, promo, serta manajemen pengguna.*
