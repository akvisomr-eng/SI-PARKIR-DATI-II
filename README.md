# SI-PARKIR DATI II
### Sistem Parkir Token Hybrid Terpadu untuk Transparansi PAD & Pemberantasan Pungli

**SI-PARKIR DATI II** adalah ekosistem parkir digital untuk Pemerintah Daerah Tingkat II (Kabupaten/Kota) yang terdiri dari **4 aplikasi terpisah** namun terintegrasi secara real-time melalui satu database **Supabase** (`jchezcgblexrjnsxjxhr`).

---

## Struktur Repositori
```text
SI-PARKIR-DATI-II/
├── apps/
│   ├── index.html                  # Portal Launcher 4 Aplikasi
│   ├── supabase-client.js          # Klien REST Supabase Terpadu
│   ├── user-app/index.html         # 1. Aplikasi Pemilik Kendaraan (User)
│   ├── jukir-scanner/index.html    # 2. Aplikasi Scanner Juru Parkir
│   ├── admin-lahan/index.html      # 3. Dashboard Admin Lahan Parkir
│   └── superadmin-pemda/index.html # 4. Dashboard Super Admin Pemda (Dishub/Bapenda)
├── supabase/
│   └── migrations/
│       └── 001_create_siparkir_schema.sql
└── docs/
    ├── BLUEPRINT_SISTEM_PARKIR_DATI2.md
    ├── Proposal_SI_PARKIR_DATI2.docx
    └── Presentasi_SI_PARKIR_DATI2.pptx
```

## Cara Menjalankan Secara Lokal
```bash
cd apps
python3 -m http.server 8080
```
Lalu buka `http://localhost:8080` di browser Anda.

## Database Supabase
Seluruh tabel (`siparkir_tariffs`, `siparkir_users`, `siparkir_attendants`, `siparkir_sessions`, `siparkir_reports`, `siparkir_audit_logs`) telah di-deploy ke project Supabase:
`https://supabase.com/dashboard/project/jchezcgblexrjnsxjxhr`
