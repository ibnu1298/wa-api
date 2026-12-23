# WhatsApp API Service

REST API service untuk mengirim pesan WhatsApp (teks & file/dokumen), mengambil QR code untuk ditampilkan di UI, serta reset session menggunakan **Node.js**, **Express**, **Baileys**, dan dokumentasi interaktif **Scalar**.

## Fitur Utama

- **Kirim Pesan Teks** (`POST /send`)
- **Kirim File / Dokumen** (`POST /send-file`) — mendukung upload hingga 10 MB beserta validasi nomor WhatsApp
- **Ambil QR Code untuk UI** (`GET /qr`) — tersedia format JSON (Base64 PNG Data URL + raw string) dan gambar PNG langsung (`?format=image`)
- **Reset Session** (`POST /reset-session`) — logout/tutup koneksi lama, hapus isi folder `session/`, dan generate QR baru otomatis
- **Dokumentasi API Interaktif (Scalar)** (`GET /docs` & `GET /openapi.json`)

## Tech Stack

- [Node.js](https://nodejs.org/) (>= 20)
- [Express 5](https://expressjs.com/)
- [@whiskeysockets/baileys](https://github.com/WhiskeySockets/Baileys)
- [Multer](https://github.com/expressjs/multer)
- [QRCode](https://github.com/soldair/node-qrcode) & [qrcode-terminal](https://github.com/gtanner/qrcode-terminal)
- [Scalar Express API Reference](https://scalar.com/)

## Persyaratan

- Node.js **v20** atau lebih baru
- npm

## Instalasi & Menjalankan Secara Lokal

1. **Clone repository:**
   ```bash
   git clone <url-repository-anda>
   cd wa-api-new
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Buat file `.env`** di root proyek (opsional):
   ```env
   PORT=3000
   # Isi DATABASE_URL agar session tersimpan permanen di PostgreSQL (disarankan untuk Railway/Render/cloud)
   # DATABASE_URL=postgresql://user:password@host:5432/database
   # SESSION_ID=default
   ```
   > Jika `PORT` tidak diatur, server akan berjalan di port `3000`.
   > Jika `DATABASE_URL` tidak diatur, session otomatis disimpan di folder lokal `session/`.

## Deploy di Railway dengan Session Permanen (PostgreSQL)

Agar tidak perlu scan QR ulang saat service dimatikan/dinyalakan atau redeploy di Railway:

1. Di project Railway yang sama, klik **+ New** → **Database** → **Add PostgreSQL**.
2. Buka service **WA API** → tab **Variables** → tambahkan variable:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (reference ke service PostgreSQL Railway).
   - `SESSION_ID` = `default` *(opsional)*.
3. Redeploy service WA API. Tabel `wa_auth_state` akan otomatis dibuat saat server jalan.
4. Scan QR **sekali saja** lewat terminal/logs atau `GET /qr`. Setelah itu server bebas di-off/on tanpa scan ulang.

4. **Jalankan server:**
   ```bash
   npm start
   ```

5. **Scan QR Code:**
   - QR code akan muncul di terminal, atau
   - Ambil melalui endpoint `GET /qr` untuk ditampilkan di UI frontend Anda.

## Menjalankan dengan Docker

```bash
# Build image
docker build -t wa-api-service .

# Jalankan container (mount folder session agar login tersimpan)
docker run -d \
  --name wa-api \
  -p 3005:3005 \
  -e PORT=3005 \
  -v $(pwd)/session:/app/session \
  wa-api-service
```

## Dokumentasi Interaktif (Scalar)

Setelah server berjalan, buka dokumentasi interaktif di browser:

- **Scalar UI:** `http://localhost:3000/docs`
- **OpenAPI JSON Spec:** `http://localhost:3000/openapi.json`

Melalui halaman `/docs`, Anda dapat melihat seluruh detail schema request/response dan langsung mencoba setiap endpoint menggunakan tombol **Test Request**.

## Daftar Endpoint

| Method | Endpoint | Deskripsi |
| :--- | :--- | :--- |
| `POST` | `/send` | Mengirim pesan teks |
| `POST` | `/send-file` | Mengirim file/dokumen (atau teks) dengan validasi nomor |
| `GET` | `/qr` | Mengambil status koneksi & QR code (`json` atau `?format=image`) |
| `POST` | `/reset-session` | Menghapus isi folder `session/` dan memulai ulang QR |
| `GET` | `/docs` | Halaman dokumentasi interaktif Scalar |
| `GET` | `/openapi.json` | File spesifikasi OpenAPI 3.1 (JSON) |

---

### 1. Kirim Pesan Teks — `POST /send`

**Request:**
```bash
curl -X POST http://localhost:3000/send \
  -H "Content-Type: application/json" \
  -d '{
    "to": "6281234567890",
    "message": "Halo dari WhatsApp API!"
  }'
```

**Response (`200 OK`):**
```json
{
  "status": true,
  "message": "Pesan berhasil dikirim"
}
```

---

### 2. Kirim File / Dokumen — `POST /send-file`

Menggunakan `multipart/form-data` (ukuran file maksimal **10 MB**).

**Request:**
```bash
curl -X POST http://localhost:3000/send-file \
  -F "to=6281234567890" \
  -F "message=Berikut terlampir dokumen." \
  -F "file=@/path/to/dokumen.pdf"
```

**Response (`200 OK`):**
```json
{
  "success": true,
  "to": "6281234567890",
  "type": "file"
}
```

---

### 3. Ambil QR Code untuk UI — `GET /qr`

**Format JSON (Default):**
```bash
curl http://localhost:3000/qr
```

**Response saat QR tersedia (`200 OK`):**
```json
{
  "success": true,
  "status": "qr",
  "message": "Silakan scan QR code",
  "qr": "2@...",
  "qrImage": "data:image/png;base64,iVBORw0KGgo..."
}
```

**Response saat sudah terhubung (`200 OK`):**
```json
{
  "success": true,
  "status": "connected",
  "message": "WhatsApp sudah terhubung",
  "qr": null,
  "qrImage": null
}
```

**Format Gambar PNG Langsung:**
```text
GET http://localhost:3000/qr?format=image
```

**Contoh Menampilkan QR di Frontend:**
```js
async function loadQr() {
  const res = await fetch("http://localhost:3000/qr");
  const data = await res.json();

  if (data.status === "qr" && data.qrImage) {
    document.getElementById("qr-img").src = data.qrImage;
  } else if (data.status === "connected") {
    console.log("WhatsApp sudah terhubung!");
  }
}
```

---

### 4. Reset Session — `POST /reset-session`

Memutuskan koneksi WhatsApp saat ini, menghapus semua data di folder `session/`, dan memicu pembuatan QR code baru.

**Request:**
```bash
curl -X POST http://localhost:3000/reset-session
```

**Response (`200 OK`):**
```json
{
  "success": true,
  "message": "Session berhasil direset. Silakan scan QR ulang di terminal."
}
```

## Struktur Proyek

```text
.
├── index.js               # Entry point server Express & client WhatsApp (Baileys)
├── src/
│   ├── auth/
│   │   └── usePostgresAuthState.js # Penyimpanan session Baileys di PostgreSQL
│   └── docs/
│       └── openapi.js     # Spesifikasi OpenAPI 3.1 untuk Scalar
├── session/               # Penyimpanan kredensial sesi WhatsApp (multi-file auth state)
├── uploads/               # Penyimpanan sementara file upload (otomatis dihapus setelah terkirim)
├── Dockerfile             # Konfigurasi container Docker
├── package.json
└── README.md
```

## Catatan Keamanan

- Jangan commit folder `session/` dan file `.env` ke repository publik karena berisi kredensial sesi WhatsApp dan konfigurasi sensitif.
- Disarankan menambahkan autentikasi (seperti API Key) sebelum men-deploy ke server publik.
