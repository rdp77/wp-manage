# WP Manage

Dashboard lokal untuk mengatur situs WordPress: update WordPress dan plugin, serta mengubah isi situs lewat prompt AI.

## Menjalankan

Butuh Node 24, pnpm, dan [Claude Code](https://code.claude.com/docs) 2.1.327 atau lebih baru yang sudah login di komputer yang sama.

```sh
pnpm install
pnpm dev               # buka alamat yang ditampilkan Vite
```

Pemakaian harian tanpa mode dev: `pnpm build && pnpm start`, lalu buka http://localhost:8787.

## Menghubungkan situs

1. Unduh connector dari halaman Tambah situs, lalu pasang di WordPress (6.9 atau lebih baru).
2. Untuk Prompt, aktifkan Elementor MCP di wp-admin (Elementor > Elementor MCP), atau pasang [MCP Adapter](https://github.com/WordPress/mcp-adapter). Keduanya memakai alamat MCP yang sama.
3. Buat Application Password di Users > Profile, lalu isi form.

[EMCP Tools](https://github.com/msrbuilds/elementor-mcp) juga bisa dipakai lewat kolom "MCP tambahan".

## Cara kerja Prompt

Server menjalankan `claude` yang terpasang di komputer ini, dengan login dan model dari `~/.claude/settings.json`. Hook, plugin, aturan izin, dan tool bawaan Claude Code tidak ikut dipakai. Claude berjalan dengan izin dilewati (setara `--dangerously-skip-permissions`), jadi perubahan di situs langsung dijalankan tanpa konfirmasi. Tool yang tersedia hanya tool situs, bukan file atau terminal komputer ini.

Model bisa diganti khusus untuk aplikasi ini lewat `.env`, lihat `.env.example`.

## Keamanan

- Aplikasi tidak punya login dan hanya menerima koneksi dari komputer ini. Jangan dibuka ke internet.
- Application Password disimpan tanpa enkripsi di `data/wp-manage.db`, yang hanya bisa dibaca akun komputermu.
- Prompt dan isi situs yang dibaca AI dikirim ke layanan yang dipakai Claude Code-mu.
- Prompt bisa langsung mengubah, menerbitkan, atau menghapus isi situs. Siapkan backup, dan coba di staging dulu.
- Aplikasi tidak membuat backup sebelum update.

## Database

Skema ada di `server/schema.ts`. Setelah mengubahnya, jalankan `pnpm db:generate`. Migrasi diterapkan otomatis saat server mulai.
