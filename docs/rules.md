# Arena for the Gods — Rules Reference

Dokumen referensi rules untuk implementasi game.

---

## Komponen Game

| Komponen | Jumlah |
|---|---|
| Hero figurine + stand | 6 |
| Player screen | 6 |
| Arena tiles (segi 5 modular, tiap tile berbentuk segi 6) | 7 |
| Dice (d6 custom) | 7 |
| Token (exhaustion, dll) | 24 |
| Reserve board | 1 |
| Equipment cards | 48 |
| Pillars (3D obstacles) | 7 |
| Rulebook | 1 |

---

## Board

- Board berbentuk **segi 5** (pentagon) tersusun dari tile-tile modular
- Setiap tile berbentuk **segi 6** (hexagon)
- Tile types: **Normal**, **Pillar**, **Trap**, **Fountain of Life**

---

## Heroes

6 hero dari mitologi berbeda. Setiap hero memiliki **30 HP awal**.

| Hero | Mitologi |
|---|---|
| Thor | Norse |
| Osiris | Egyptian |
| Ares | Greek |
| Izanagi | Japanese |
| Quetzalcoatl | Aztec |
| Odin | Norse |

---

## Hit Points (HP)

- HP = **nyawa sekaligus mata uang bidding**
- Tersimpan tersembunyi di balik screen masing-masing pemain
- Dipakai untuk bid equipment → makin banyak bid, makin sedikit nyawa
- Jika HP = 0 → hero mati, keluar dari game

---

## Dice

7 buah d6 custom dengan komposisi sisi:

| Simbol | Jumlah Sisi |
|---|---|
| ⚔️ Sword | 2 |
| 👟 Movement | 2 |
| 🔮 Spell | 1 |
| 🛡️ Shield | 1 |

**Cara pakai dice — Aksi Dasar (tanpa kartu):**

Apabila ada **2 dice dengan simbol yang sama**, bisa melakukan aksi berikut:

| Pasangan | Efek |
|---|---|
| 2 Sword | Serang pemain pada jarak 1 tile (adjacent) |
| 2 Movement | Bergerak 1 tile |
| 2 Spell | Kurangi 1 HP pemain mana saja |
| 2 Shield | *(akan ditentukan kemudian)* |

**Dice + Kartu:**
- Dice juga digunakan untuk mengaktifkan skill pada equipment card yang dimiliki
- Kegunaan dice disesuaikan dengan skill yang tertera pada kartu

**Catatan:**
- Reroll **hanya bisa** dilakukan jika memiliki kartu dengan skill reroll
- Shield sebagai mekanik pertahanan sementara **tidak diimplementasikan dulu**

---

## Setup

1. Susun arena tiles membentuk board segi 5
2. Tempatkan pillars di atas tile sesuai setup
3. Tandai tile Trap dan Fountain of Life
4. Setiap pemain pilih hero, ambil screen, ambil **30 HP** (taruh di balik screen)
5. Tentukan urutan giliran secara **acak** di awal game

---

## Phase 1 — Bidding Phase

Pemain pakai HP sebagai taruhan untuk mendapatkan equipment terbaik.

### Kartu yang Ditawarkan

- Total **8 kartu** ditawarkan per sesi bidding
- Urutan kategori: **Weapon → Movement → Shield → Spell**
- Pemain dapat **mengklik kartu** yang diinginkan, lalu memasukkan jumlah bid HP mereka

### Mekanik Bidding

1. Kartu-kartu ditampilkan di Reserve board (8 kartu sekaligus)
2. Bidding dilakukan **bersamaan** — semua pemain submit bid mereka secara diam-diam
3. Ada **timer** agar bidding tidak terlalu lama; saat timer habis, semua bid langsung di-reveal serentak
4. Pemain dengan bid **tertinggi** menang → mendapatkan kartu
5. Pemain yang **kalah** tetap kehilangan HP yang di-bid (tidak dikembalikan)
6. Lanjut ke kartu berikutnya sampai semua 8 kartu selesai dilelang

### Urutan Giliran Combat

- Urutan giliran combat ditentukan secara **acak** di awal game (sama dengan urutan yang sudah diacak saat setup)

---

## Phase 2 — Combat Phase

### Setup Combat

- Penempatan hero di tile tepi board mengikuti **urutan giliran yang sudah ditentukan di awal**
- Pemain pertama dalam urutan giliran memilih posisi duluan, lanjut ke pemain berikutnya

### Struktur Giliran (Turn Structure)

**Setiap giliran:**

1. **Roll Dice**
   - Lempar semua dice yang tersedia: `7 - jumlah exhaustion token`
   - Minimum 1 dice meskipun banyak exhaustion

2. **Gunakan Dice untuk Aksi**
   - Alokasikan simbol ke aksi yang diinginkan
   - Setiap simbol hanya bisa dipakai 1x
   - Bisa lakukan banyak aksi selama dice mencukupi
   - Aksi dasar: lihat tabel pasangan dice di atas
   - Aksi dari kartu: ikuti skill yang tertera pada kartu

3. **End Turn**
   - Buang sisa dice yang tidak dipakai
   - Giliran pindah ke pemain berikutnya sesuai urutan

---

## Aksi Detail

### Gerakan

- Jarak gerak ditentukan oleh **movement card** yang dimiliki
- Aksi dasar: 2 Movement dice = gerak 1 tile
- Gerakan per tile, mengikuti grid hexagon
- **Jika tidak bisa bergerak penuh** (diblokir pillar/hero lain) → tidak bergerak sama sekali dan **kehilangan 1 HP**

### Serangan

- Range dan damage ditentukan oleh **weapon card**
- Aksi dasar: **2 Sword dice = 1 damage ke target adjacent** (bersebelahan, jarak 1 tile)
- Target harus dalam range weapon
- **Line of sight** diperlukan — pillar menghalangi serangan

### Spell

- Aksi dasar: **2 Spell dice = kurangi 1 HP pemain mana saja** (tanpa perlu line of sight)
- Efek kartu spell bervariasi (buff, debuff, teleport, dll) — ikuti skill pada kartu

---

## Tokens

| Token | Efek |
|---|---|
| Exhaustion | Kurangi jumlah dice saat roll (1 token = -1 dice). Minimum 1 dice |

---

## Board Elements

| Elemen | Efek |
|---|---|
| **Pillar** | Menghalangi gerakan dan line of sight. Tidak bisa dilewati atau ditempati |
| **Trap tile** | Hero yang mendarat di tile ini langsung **kehilangan 1 HP** |
| **Fountain of Life** | Punya **5 HP total**. Saat pemain masuk ke tile ini, pemain mendapat **+1 HP** (dan HP fountain berkurang 1). Habis jika HP fountain = 0 |
| **Normal tile** | Tidak ada efek khusus |

---

## Kondisi Akhir Game

- Game berakhir saat **hanya tersisa 1 pemain** (last man standing)
- Pemain dengan HP = 0 langsung gugur dari game
- **Pemenang: pemain terakhir yang masih hidup**

---

## Catatan Implementasi Web

| Hal | Implementasi |
|---|---|
| HP tersembunyi | Client hanya lihat HP diri sendiri; HP lawan hanya tampil sebagai indikator umum |
| Bidding serentak | Server kumpulkan semua bid, reveal semua sekaligus saat timer habis atau semua sudah submit |
| HP Fountain | Simpan sebagai integer per tile (max 5), kurangi 1 setiap ada pemain yang masuk |
| Exhaustion token | Simpan sebagai integer di player state, kurangi dice count saat roll |
| Trap tile | Server cek saat player_move → jika tile=trap, kurangi 1 HP otomatis |
| Urutan giliran | Diacak di awal game, dipakai untuk bidding, penempatan, dan combat |
| Bidding timer | Server-side countdown timer per kartu; saat habis auto-reveal semua bid |
| Aksi dasar dice | Server validasi pasangan dice → apply efek sesuai tabel |
| Reroll | Hanya boleh jika player punya kartu dengan skill reroll |
| Board shape | Hexagonal grid berbentuk segi 5 secara keseluruhan |

---

*Sumber: IELLO "Arena: For the Gods!" — Referensi: [BoardGameGeek](https://boardgamegeek.com/boardgame/207753/arena-for-the-gods)*
