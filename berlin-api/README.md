# Berlin Pool & Bistro — Backend PHP
## Panduan Deploy ke Hostinger

---

## Struktur File

```
berlin-api/
├── index.php                  ← Router utama
├── .htaccess                  ← URL routing Apache
├── .env                       ← Konfigurasi (BUAT dari .env.example)
├── .env.example               ← Contoh konfigurasi
├── migration_extras.sql       ← SQL tabel tambahan
│
├── config/
│   ├── bootstrap.php          ← Load env, helpers, CORS
│   └── database.php           ← Koneksi MySQL
│
├── middleware/
│   └── auth.php               ← JWT auth
│
├── services/
│   └── fonnte.php             ← WhatsApp notifications
│
└── api/
    ├── auth/index.php         ← Login, Logout, Me
    ├── tables/index.php       ← Manajemen meja
    ├── users/index.php        ← Manajemen akun
    └── reservations/index.php ← Booking & availability
```

---

## Langkah Deploy ke Hostinger

### 1. Upload File
- Login ke **hPanel Hostinger**
- Buka **File Manager → public_html**
- Upload seluruh folder `berlin-api/` (atau ekstrak ZIP)

### 2. Buat File .env
Di File Manager, buat file `.env` berdasarkan `.env.example`:
```
DB_HOST=localhost
DB_PORT=3306
DB_NAME=nama_database_kamu
DB_USER=nama_user_db
DB_PASSWORD=password_db
JWT_SECRET=buat_string_random_panjang_minimal_32_karakter
FRONTEND_URL=https://berlinpool.com
FONNTE_TOKEN=token_fonnte_kamu
FONNTE_KASIR_GROUP=6281234567890
APP_ENV=production
```

### 3. Setup Database
- Buka **hPanel → Database → MySQL Databases**
- Buat database baru
- Import SQL schema lama kamu
- Jalankan juga `migration_extras.sql` di phpMyAdmin

### 4. Update Frontend
Di file `reservasi.js` (frontend), ubah semua URL API:
```javascript
// Lama (Node.js):
const API = 'https://api.berlinpool.com'

// Baru (PHP di Hostinger):
const API = 'https://berlinpool.com/berlin-api/api'
```

### 5. Verifikasi
Buka browser dan test:
```
https://berlinpool.com/berlin-api/api/health
```
Harus muncul: `{"success":true,"status":"OK"}`

---

## Endpoint API (sama persis seperti Node.js sebelumnya)

| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/health | - | Health check |
| POST | /api/auth/login | - | Login |
| POST | /api/auth/logout | ✓ | Logout |
| GET | /api/auth/me | ✓ | Cek sesi |
| GET | /api/tables | - | Status meja |
| PATCH | /api/tables/:id | ✓ | Ubah status meja |
| GET | /api/reservations/availability | - | Ketersediaan meja |
| GET | /api/reservations | ✓ | Daftar booking |
| POST | /api/reservations | - | Booking baru |
| POST | /api/reservations/manual | ✓ | Booking kasir |
| PATCH | /api/reservations/:id | ✓ | Update status booking |
| GET | /api/reservations/history | ✓ | History hari ini |
| GET | /api/users | ✓ Admin | Daftar user |
| POST | /api/users | ✓ Admin | Tambah user |
| PATCH | /api/users/:id | ✓ Admin | Edit user |
| DELETE | /api/users/:id | ✓ Admin | Nonaktifkan user |

---

## Catatan Penting
- **PHP minimal versi 8.1** (Hostinger sudah support)
- **cURL** harus aktif (default aktif di Hostinger) — untuk Fonnte WA
- **PDO MySQL** harus aktif (default aktif di Hostinger)
- File `.env` JANGAN di-commit ke GitHub / dipublikasikan
