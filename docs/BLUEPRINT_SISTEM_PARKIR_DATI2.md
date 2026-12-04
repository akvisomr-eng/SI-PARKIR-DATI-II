# BLUEPRINT & PROPOSAL TEKNIS: SI-PARKIR DATI II
## Sistem Parkir Token Terpadu untuk Transparansi PAD & Pemberantasan Pungli

---

## 1. Ringkasan Eksekutif

**SI-PARKIR DATI II** adalah ekosistem parkir digital berbasis **Token Hybrid (QR Dinamis di Aplikasi + Kartu/Stiker Fisik)** yang dirancang khusus untuk kerja sama dengan **Pemerintah Daerah Tingkat II (Kabupaten/Kota)** melalui Dinas Perhubungan (Dishub) dan Badan Pendapatan Daerah (Bapenda).

Tujuan utama sistem ini:
1. **Menghapus Pungutan Liar (Pungli):** Menghilangkan transaksi tunai langsung antara pemilik kendaraan dan juru parkir (jukir).
2. **Meningkatkan & Menjaga Transparansi PAD:** Setiap transaksi tercatat real-time, masuk ke kas daerah/rekening penampung dengan pembagian hasil otomatis.
3. **Kenyamanan & Keamanan Masyarakat:** Seperti konsep e-Toll, warga cukup melakukan *scan* token untuk kendaraan Roda 2, Roda 3, maupun Roda 4, dilengkapi fitur pelacakan lokasi kendaraan terparkir.
4. **Formalisasi & Kesejahteraan Jukir:** Mengubah jukir informal menjadi mitra resmi Pemda dengan insentif transparan dan perlindungan kerja.

---

## 2. Konsep Mekanisme Token Hybrid

Agar inklusif bagi seluruh lapisan masyarakat (termasuk lansia atau warga tanpa smartphone), sistem menggunakan **pendekatan Hybrid**:

| Jenis Token | Media | Cara Kerja | Target Pengguna |
| :--- | :--- | :--- | :--- |
| **Token Digital** | Aplikasi Pemilik Kendaraan | Menghasilkan **QR Code Dinamis (TOTP)** yang berganti setiap 30 detik (anti-screenshot/anti-duplikasi). | Masyarakat umum pengguna smartphone. |
| **Token Fisik Hybrid** | Kartu / Stiker QR Resmi Pemda | Berisi ID unik terenkripsi. Saat di-scan oleh Jukir, Jukir wajib memverifikasi/input plat nomor atau foto singkat kendaraan. | Warga tanpa smartphone, lansia, pengendara ojek/becak motor (Roda 3). |

### Skema Penerbitan & Tarif Token
- **Nilai Token:** 1 Token dapat disetarakan dengan satuan nilai tertentu (misal Rp 1.000 atau Rp 2.000), sehingga:
  - **Roda 2 (Motor):** 1 Token / sesi (atau progresif per jam).
  - **Roda 3 (Bajaj/Bentor/Motor Niaga):** 1–2 Token / sesi.
  - **Roda 4 (Mobil):** 2–3 Token / sesi.
- **Subsidi Pemerintah (DAK):** Warga ber-KTP daerah setempat (atau kelompok tertentu seperti pelajar/UMKM) dapat menerima **kuota token subsidi bulanan** langsung ke akun/kartu mereka.

---

## 3. Arsitektur Sistem & Slot Integrasi (Open API)

Sistem dibangun dengan **Arsitektur Modular (Microservices-ready)** agar stabil, mudah diaudit, dan siap dikembangkan di masa depan.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         LAYER APLIKASI (4 PERAN)                        │
├─────────────────┬─────────────────┬──────────────────┬──────────────────┤
│  1. User App    │ 2. Scanner App  │ 3. Admin Panel   │ 4. Super Admin   │
│ (Pemilik Kend.) │ (Juru Parkir)   │ (Pengelola Lahan)│ (Pemda/Dishub)   │
└────────┬────────┴────────┬────────┴────────┬─────────┴────────┬─────────┘
         │                 │                 │                  │
         └─────────────────┴────────┬────────┴──────────────────┘
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    API GATEWAY & SECURITY LAYER                         │
│        (OAuth2/JWT, Rate Limiting, TLS 1.3, Geo-Fence Validator)        │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                          CORE BACKEND SERVICES                          │
├──────────────────┬──────────────────┬──────────────────┬────────────────┤
│ Token & Ledger   │ Parking Session  │ Geo-Tracking &   │ Anti-Pungli &  │
│ Service (ACID)   │ & Check-in/out   │ Vehicle Locator  │ Audit Engine   │
└────────┬─────────┴────────┬─────────┴────────┬─────────┴────────┬───────┘
         │                  │                  │                  │
         ▼                  ▼                  ▼                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│             SLOT PENGEMBANGAN / INTEGRATION HUB (OPEN API)              │
├────────────────┬────────────────┬────────────────┬──────────────────────┤
│ GPS & Maps API │ Payment / QRIS │ e-Samsat &     │ Smart City IoT &     │
│ (OSM/GMaps)    │ & Bank Daerah  │ E-Tilang       │ CCTV ANPR (Plat No.) │
└────────────────┴────────────────┴────────────────┴──────────────────────┘
```

### Slot Pengembangan Masa Depan (Plugin / Open API)
Aplikasi pemilik kendaraan dan backend dirancang dengan **Integration Slot (Webhook & REST/GraphQL API)** sehingga dapat dihubungkan dengan:
1. **GPS & Navigasi (Google Maps / OpenStreetMap / Waze):** Menampilkan ketersediaan slot parkir terdekat secara real-time dan navigasi balik ke posisi kendaraan.
2. **Bank Pembangunan Daerah (BPD) & QRIS:** Top-up token langsung dari mobile banking daerah, e-wallet, dan pelimpahan otomatis PAD ke Rekening Kas Umum Daerah (RKUD).
3. **Integrasi e-Samsat / Bapenda:** Pengingat pajak kendaraan, validasi STNK, dan insentif token gratis bagi wajib pajak yang taat.
4. **Smart City & CCTV ANPR (Automatic Number Plate Recognition):** Pengenalan plat nomor otomatis untuk lahan parkir modern/tertutup.
5. **IoT Sensor Parkir & GPS Tracker Kendaraan:** Koneksi ke perangkat GPS pihak ketiga milik pengguna untuk keamanan anti-curanmor.

---

## 4. Arsitektur Keamanan (Security by Design)

| Ancaman / Risiko | Solusi Keamanan di SI-PARKIR |
| :--- | :--- |
| **Duplikasi / Screenshot QR Token** | Menggunakan **Dynamic QR (TOTP)** berbasis waktu yang kedaluwarsa setiap 30 detik dan hanya berlaku 1 kali pakai per sesi. |
| **Jukir Meminta Uang Tunai (Pungli)** | 1. Pengguna mendapat **Struk Digital Instan** di aplikasi.<br>2. Tombol **"Lapor Pungli 1-Klik"** dengan otomatis melampirkan koordinat GPS, waktu, dan ID Jukir di zona tersebut.<br>3. Edukasi visual di lokasi: *"Tanpa Scan = Parkir Gratis"*. |
| **Jukir Scan Fiktif / di Luar Zona** | **Geo-Fencing GPS:** Aplikasi Scanner Jukir hanya bisa memindai jika posisi HP jukir berada dalam radius zona tugasnya (misal radius 50m). |
| **Manipulasi Data Pendapatan** | **Immutable Audit Log (Append-Only Ledger):** Setiap transaksi token memiliki hash berantai dan tidak dapat dihapus oleh Admin maupun Super Admin. |
| **Kebocoran Data Pribadi** | Enkripsi data *in-transit* (TLS 1.3) dan *at-rest* (AES-256), kepatuhan UU PDP (Perlindungan Data Pribadi), serta RBAC (*Role-Based Access Control*). |

---

## 5. Skenario Lapangan & Strategi Mitigasi

### A. Skenario 1: Kendala Anggaran Pemerintah (DAK Terbatas / Tertunda)
Jika APBD atau DAK belum mencukupi untuk membiayai pengadaan sistem atau subsidi penuh di awal, gunakan **4 Skema Mitigasi Pembiayaan**:
1. **Skema KPBU / Revenue Sharing (Tanpa Beban APBD Awal):**
   - Pengembang/mitra teknologi membangun sistem dengan biaya Rp 0 di muka bagi Pemda.
   - Pembagian hasil dari setiap transaksi parkir (contoh: **60% PAD Pemda**, **25% Insentif Jukir**, **15% Operasional & Mitra Teknologi**).
2. **CSR Bank Pembangunan Daerah (BPD) & BUMD:**
   - Penerbitan kartu fisik hybrid dan spanduk sosialisasi disponsori oleh Bank Daerah (co-branding kartu parkir + e-money daerah).
3. **Subsidi Bertahap & Tepat Sasaran:**
   - Token subsidi hanya diberikan pada tahap awal (misal 3 bulan masa transisi/adopsi) atau khusus untuk warga ber-KTP lokal/kendaraan Roda 2 & 3, sementara Roda 4 menggunakan skema top-up mandiri.
4. **Monetisasi Non-Tarif (Iklan UMKM Lokal):**
   - Ruang banner kecil di aplikasi User untuk promo UMKM/merchant sekitar area parkir guna menutup biaya server & pemeliharaan.

### B. Skenario 2: Pelacakan Posisi Kendaraan Terparkir
1. Saat Jukir melakukan **Scan Check-In**, sistem otomatis merekam koordinat GPS (latitude/longitude), nama zona, nomor blok/sektor, dan waktu masuk.
2. Di Aplikasi User, muncul kartu **"Sedang Parkir"** lengkap dengan pin lokasi di peta dan timer durasi.
3. Pengguna cukup menekan **"Arahkan ke Kendaraan"** untuk mendapatkan panduan arah menuju lokasi parkir.
4. **Fitur Keamanan Tambahan:** Notifikasi otomatis jika kendaraan di-check-out oleh pihak lain tanpa persetujuan pemilik, plus tombol darurat yang terhubung ke Admin Zona & Dishub/Polisi.

### C. Skenario 3: Jaringan Internet Lemah / Blank Spot
- Aplikasi Scanner Jukir dilengkapi **Offline-First Mode**: transaksi check-in/out disimpan dalam antrean terenkripsi (*local encrypted queue*) di perangkat jukir dengan batas maksimum transaksi offline, lalu otomatis tersinkronisasi ke server begitu sinyal kembali.

### D. Skenario 4: Resistensi Juru Parkir Lama
- Jukir eksisting dirangkul (bukan digusur) menjadi **Mitra Jukir Resmi**:
  - Mendapat rompi, ID Card ber-QR, dan pelatihan singkat.
  - Komisi/insentif masuk otomatis setiap hari ke rekening/e-wallet jukir (transparan, tidak dipotong preman).
  - Jukir dengan rating terbaik dan nol laporan pungli mendapat bonus bulanan & jaminan BPJS Ketenagakerjaan.

---

## 6. Roadmap Implementasi (6 Bulan)

1. **Bulan 1–2 (Pilot Project / Uji Coba):** Implementasi di 3–5 zona parkir strategis (Pasar Utama, Alun-alun, RSUD, Kawasan Perkantoran) dengan 50 jukir terlatih.
2. **Bulan 3–4 (Evaluasi & Integrasi BPD):** Evaluasi kebocoran, integrasi top-up Bank Daerah/QRIS, dan penerbitan Kartu Fisik Hybrid.
3. **Bulan 5–6 (Ekspansi Penuh Dati II):** Rollout ke seluruh zona parkir kabupaten/kota, aktivasi Dashboard Eksekutif Bapenda/Dishub, dan pembukaan API Smart City.
