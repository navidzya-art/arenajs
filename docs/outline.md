# Arena for the Gods — Web Game Outline

## Tujuan
Bikin versi online browser-based dari board game **Arena for the Gods** untuk 4 pemain, menggunakan JavaScript/Node.js.

---

## Step 1 — Riset & Dokumentasi Rules
- Tulis semua rules detail ke dokumen (kartu aksi, stats tiap kartu, cara giliran, kondisi menang)
- Foto/scan semua komponen fisik (kartu, token, board)
- Ini fondasi paling penting sebelum nulis kode apapun

## Step 2 — Pilih Tech Stack
- **Frontend:** HTML + CSS + JavaScript (vanilla, tanpa framework)
- **Backend/Multiplayer:** Node.js + Socket.io (buat real-time multiplayer)
- **Hosting:** Render.com atau Railway (gratis, mudah deploy)

## Step 3 — Prototype Lokal (Hotseat)
- Buat board arena di HTML grid atau canvas
- Implementasi 1 kartu aksi dulu (gerak, serang)
- 2 pemain main di 1 browser (hotseat) — pastiin game logic bener sebelum multiplayer
- Tujuan: validasi rules sudah terimplementasi dengan benar

## Step 4 — Asset & UI
- Pakai asset dari ArtStation yang ditemukan (minta izin ke artist kalau perlu)
- Atau pakai placeholder dulu, ganti nanti
- Bikin tampilan kartu, board, HP bar, dll

## Step 5 — Multiplayer Online
- Tambah Socket.io buat sinkronisasi state antar pemain
- Room system: buat room → share link → teman join
- Handle giliran (turn-based sync)

## Step 6 — Polish & Deploy
- Tambah support 4 pemain
- UI/UX: animasi sederhana, sound effect
- Deploy ke internet biar bisa main bareng teman

---

## Prioritas
**Step 1 & 3 dulu** — kalau game logic sudah jalan lokal, sisanya lebih mudah.

## Referensi
- Asset fan-made: https://www.artstation.com/artwork/olWAq
