/* ==========================================================================
   Konfigurasi Aplikasi & Data Dummy Terintegrasi (Siap Migrasi ke Supabase)
   ========================================================================== */

(function (global) {
  "use strict";

  const STORAGE_KEY = "pk_kelulusan_dummy_db_v1";

  // SVG Data URI bawaan (ringan < 2KB, tajam saat dicetak vektor)
  const SVG_LOGO_SEKOLAH =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="54" fill="#102a4c" stroke="#d49a1a" stroke-width="6"/>
        <polygon points="60,22 96,42 60,62 24,42" fill="#eab32e"/>
        <path d="M36 52 v22 c0 8 11 14 24 14 s24-6 24-14 V52 l-24 13 z" fill="#ffffff"/>
        <rect x="92" y="42" width="4" height="30" fill="#eab32e"/>
        <circle cx="94" cy="74" r="5" fill="#eab32e"/>
      </svg>`
    );

  const SVG_LOGO_DAERAH =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
        <path d="M60 10 L104 28 V62 C104 88 84 106 60 112 C36 106 16 88 16 62 V28 Z" fill="#1a3f6f" stroke="#d49a1a" stroke-width="5"/>
        <polygon points="60,26 67,46 88,46 71,58 77,78 60,66 43,78 49,58 32,46 53,46" fill="#eab32e"/>
      </svg>`
    );

  const SVG_STEMPEL =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 140">
        <circle cx="70" cy="70" r="62" fill="none" stroke="#1e3a8a" stroke-width="4" stroke-dasharray="4 2"/>
        <circle cx="70" cy="70" r="52" fill="none" stroke="#1e3a8a" stroke-width="2"/>
        <text x="70" y="54" text-anchor="middle" font-size="11" font-family="serif" font-weight="bold" fill="#1e3a8a">DINAS PENDIDIKAN</text>
        <line x1="26" y1="64" x2="114" y2="64" stroke="#1e3a8a" stroke-width="1.5"/>
        <text x="70" y="79" text-anchor="middle" font-size="11" font-family="serif" font-weight="bold" fill="#1e3a8a">STEMPEL RESMI</text>
        <line x1="26" y1="86" x2="114" y2="86" stroke="#1e3a8a" stroke-width="1.5"/>
        <text x="70" y="102" text-anchor="middle" font-size="9" font-family="serif" fill="#1e3a8a">TERVERIFIKASI</text>
      </svg>`
    );

  const SVG_TTD =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 100">
        <path d="M22 72 C40 20, 62 18, 56 64 C52 84, 78 30, 96 42 C110 52, 95 78, 122 52 C142 32, 152 68, 174 48 C188 36, 200 58, 222 44" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M36 82 Q120 72 204 80" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round"/>
      </svg>`
    );

  function buildDefaultDB() {
    const now = Date.now();
    const pastOpen = new Date(now - 24 * 3600 * 1000).toISOString();
    const futureClose = new Date(now + 30 * 24 * 3600 * 1000).toISOString();
    // SMPN02: countdown 18 detik dari saat inisialisasi agar mudah langsung dites!
    const soonOpen = new Date(now + 18 * 1000).toISOString();
    // SMKN03: countdown 2 hari 5 jam
    const laterOpen = new Date(now + (2 * 24 + 5) * 3600 * 1000).toISOString();

    return {
      mode: "dummy",
      supabase: {
        url: "https://PROJECT-ID.supabase.co",
        anonKey: "SUPABASE_ANON_KEY_PLACEHOLDER",
      },
      devAccount: {
        username: "dev",
        password: "dev123",
        nama: "Developer Sistem Kelulusan",
      },
      tahun_ajaran: [
        { id: "ta-2025", nama: "2025/2026", is_active: true, created_at: "2025-07-01T00:00:00Z" },
        { id: "ta-2024", nama: "2024/2025", is_active: false, created_at: "2024-07-01T00:00:00Z" },
      ],
      sekolah: [
        {
          id: "sch-sman01",
          npsn: "20101234",
          nama_sekolah: "SMAN 1 Nusantara",
          jenjang: "SMA",
          kode_akses: "SMAN01",
          alamat: "Jl. Pendidikan No. 10, Jakarta Pusat",
          admin_username: "admin_sman01",
          admin_password: "admin123",
          is_active: true,
        },
        {
          id: "sch-smpn02",
          npsn: "20205678",
          nama_sekolah: "SMPN 2 Harapan Bangsa",
          jenjang: "SMP",
          kode_akses: "SMPN02",
          alamat: "Jl. Merdeka Raya No. 25, Bandung",
          admin_username: "admin_smpn02",
          admin_password: "admin123",
          is_active: true,
        },
        {
          id: "sch-smkn03",
          npsn: "20309012",
          nama_sekolah: "SMKN 3 Teknologi Maju",
          jenjang: "SMK",
          kode_akses: "SMKN03",
          alamat: "Jl. Inovasi Industri No. 88, Surabaya",
          admin_username: "admin_smkn03",
          admin_password: "admin123",
          is_active: true,
        },
        {
          id: "sch-sdn004",
          npsn: "20403456",
          nama_sekolah: "SDN 04 Pelita Ceria",
          jenjang: "SD",
          kode_akses: "SDN004",
          alamat: "Jl. Tunas Bangsa No. 4, Yogyakarta",
          admin_username: "admin_sdn004",
          admin_password: "admin123",
          is_active: true,
        },
      ],
      pengaturan_pengumuman: {
        "sch-sman01::ta-2025": {
          waktu_buka: pastOpen,
          waktu_tutup: futureClose,
          zona_waktu: "WIB",
          tampilkan_nilai: true,
          mode_download: "keduanya",
          link_download_umum: "https://drive.google.com/",
          aset_grafis: {
            kop: "",
            logo_sekolah: SVG_LOGO_SEKOLAH,
            logo_daerah: SVG_LOGO_DAERAH,
            stempel: SVG_STEMPEL,
            ttd_ks: SVG_TTD,
          },
          template_redaksi: {
            header_instansi: "PEMERINTAH PROVINSI DKI JAKARTA\nDINAS PENDIDIKAN",
            judul: "SURAT KETERANGAN KELULUSAN",
            nomor_surat: "421.3 / 108 / SMAN01 / 2026",
            paragraf_pembuka:
              "Yang bertanda tangan di bawah ini, Kepala {{nama_sekolah}}, menerangkan dengan sesungguhnya bahwa peserta didik Tahun Ajaran {{tahun_ajaran}} berikut ini:",
            paragraf_isi:
              "Berdasarkan hasil rapat pleno Dewan Guru dan kriteria kelulusan satuan pendidikan, peserta didik tersebut dinyatakan {{status_lulus}} dari {{nama_sekolah}}.",
            paragraf_penutup:
              "Surat keterangan ini bersifat resmi sementara hingga ijazah asli diterbitkan. Demikian surat keterangan ini dibuat untuk dipergunakan sebagaimana mestinya.",
            pesan_lulus:
              "Selamat atas kelulusan Anda! Teruslah melangkah dengan integritas, semangat belajar, dan prestasi membanggakan.",
            pesan_tidak_lulus:
              "Tetap semangat. Silakan menghubungi Wali Kelas atau Bagian Kurikulum sekolah untuk informasi tindak lanjut dan pendampingan.",
            nama_ks: "Dr. Hendra Wijaya, M.Pd.",
            nip_ks: "19720514 199802 1 003",
            jabatan_ks: "Kepala Sekolah",
            kota_surat: "Jakarta",
            tanggal_surat: "5 Mei 2026",
          },
          config_cetak: {
            ukuran_kertas: "A4",
            margin_mm: 16,
            ukuran_font: 12,
            tampilkan_stempel: true,
          },
        },
        "sch-smpn02::ta-2025": {
          waktu_buka: soonOpen,
          waktu_tutup: futureClose,
          zona_waktu: "WIB",
          tampilkan_nilai: true,
          mode_download: "print_client",
          link_download_umum: "",
          aset_grafis: {
            kop: "",
            logo_sekolah: SVG_LOGO_SEKOLAH,
            logo_daerah: SVG_LOGO_DAERAH,
            stempel: SVG_STEMPEL,
            ttd_ks: SVG_TTD,
          },
          template_redaksi: {
            header_instansi: "PEMERINTAH KOTA BANDUNG\nDINAS PENDIDIKAN",
            judul: "SURAT KETERANGAN KELULUSAN",
            nomor_surat: "421.2 / 072 / SMPN02 / 2026",
            paragraf_pembuka:
              "Kepala {{nama_sekolah}} menerangkan bahwa peserta didik kelas IX Tahun Ajaran {{tahun_ajaran}} di bawah ini:",
            paragraf_isi:
              "Berdasarkan ketuntasan belajar dan rapat dewan guru, peserta didik tersebut dinyatakan {{status_lulus}}.",
            paragraf_penutup:
              "Demikian surat keterangan kelulusan ini diterbitkan untuk keperluan pendaftaran jenjang pendidikan selanjutnya.",
            pesan_lulus: "Selamat! Semoga sukses melanjutkan pendidikan ke jenjang SMA/SMK impian.",
            pesan_tidak_lulus: "Mohon segera menghubungi wali kelas di ruang guru untuk koordinasi lanjutan.",
            nama_ks: "Dra. Siti Aminah, M.M.",
            nip_ks: "19750920 200003 2 004",
            jabatan_ks: "Kepala Sekolah",
            kota_surat: "Bandung",
            tanggal_surat: "2 Juni 2026",
          },
          config_cetak: {
            ukuran_kertas: "A4",
            margin_mm: 16,
            ukuran_font: 12,
            tampilkan_stempel: true,
          },
        },
        "sch-smkn03::ta-2025": {
          waktu_buka: laterOpen,
          waktu_tutup: futureClose,
          zona_waktu: "WIB",
          tampilkan_nilai: true,
          mode_download: "keduanya",
          link_download_umum: "https://drive.google.com/",
          aset_grafis: {
            kop: "",
            logo_sekolah: SVG_LOGO_SEKOLAH,
            logo_daerah: SVG_LOGO_DAERAH,
            stempel: SVG_STEMPEL,
            ttd_ks: SVG_TTD,
          },
          template_redaksi: {
            header_instansi: "PEMERINTAH PROVINSI JAWA TIMUR\nDINAS PENDIDIKAN",
            judul: "SURAT KETERANGAN KELULUSAN",
            nomor_surat: "421.5 / 214 / SMKN03 / 2026",
            paragraf_pembuka:
              "Kepala {{nama_sekolah}} dengan ini menerangkan bahwa peserta didik Program Keahlian {{jurusan}} Tahun Ajaran {{tahun_ajaran}}:",
            paragraf_isi:
              "Telah menyelesaikan seluruh program pembelajaran dan Uji Kompetensi Keahlian sehingga dinyatakan {{status_lulus}}.",
            paragraf_penutup:
              "Surat keterangan ini dapat dipergunakan sebagai bukti kelulusan sementara untuk melamar pekerjaan maupun melanjutkan studi.",
            pesan_lulus: "Selamat atas kelulusan Anda! Siap berkarya, bekerja, atau berwirausaha.",
            pesan_tidak_lulus: "Silakan menghubungi Ketua Kompetensi Keahlian untuk jadwal perbaikan.",
            nama_ks: "Ir. Bambang Sutrisno, M.T.",
            nip_ks: "19691108 199512 1 001",
            jabatan_ks: "Kepala Sekolah",
            kota_surat: "Surabaya",
            tanggal_surat: "5 Mei 2026",
          },
          config_cetak: {
            ukuran_kertas: "F4",
            margin_mm: 16,
            ukuran_font: 12,
            tampilkan_stempel: true,
          },
        },
        "sch-sdn004::ta-2025": {
          waktu_buka: pastOpen,
          waktu_tutup: futureClose,
          zona_waktu: "WIB",
          tampilkan_nilai: true,
          mode_download: "print_client",
          link_download_umum: "",
          aset_grafis: {
            kop: "",
            logo_sekolah: SVG_LOGO_SEKOLAH,
            logo_daerah: SVG_LOGO_DAERAH,
            stempel: SVG_STEMPEL,
            ttd_ks: SVG_TTD,
          },
          template_redaksi: {
            header_instansi: "PEMERINTAH KOTA YOGYAKARTA\nDINAS PENDIDIKAN PEMUDA DAN OLAHRAGA",
            judul: "SURAT KETERANGAN KELULUSAN",
            nomor_surat: "421.1 / 045 / SDN04 / 2026",
            paragraf_pembuka:
              "Kepala {{nama_sekolah}} menerangkan bahwa peserta didik kelas VI Tahun Ajaran {{tahun_ajaran}} berikut ini:",
            paragraf_isi:
              "Telah mengikuti seluruh rangkaian asesmen akhir sekolah dan dinyatakan {{status_lulus}}.",
            paragraf_penutup:
              "Surat keterangan ini dibuat sebagai persyaratan pendaftaran masuk SMP/MTs. Semoga senantiasa menjadi anak yang berprestasi.",
            pesan_lulus: "Selamat nak! Hebat sekali, semangat belajar di jenjang SMP!",
            pesan_tidak_lulus: "Mohon orang tua/wali hadir menemui Wali Kelas VI di sekolah.",
            nama_ks: "Ratna Dewi, S.Pd.SD.",
            nip_ks: "19780312 200501 2 009",
            jabatan_ks: "Kepala Sekolah",
            kota_surat: "Yogyakarta",
            tanggal_surat: "8 Juni 2026",
          },
          config_cetak: {
            ukuran_kertas: "A4",
            margin_mm: 16,
            ukuran_font: 12,
            tampilkan_stempel: true,
          },
        },
      },
      rombel: [
        { id: "rmb-1", sekolah_id: "sch-sman01", tahun_ajaran_id: "ta-2025", nama_rombel: "XII MIPA 1", jurusan: "MIPA" },
        { id: "rmb-2", sekolah_id: "sch-sman01", tahun_ajaran_id: "ta-2025", nama_rombel: "XII IPS 1", jurusan: "IPS" },
        { id: "rmb-3", sekolah_id: "sch-smpn02", tahun_ajaran_id: "ta-2025", nama_rombel: "IX A", jurusan: "Reguler" },
        { id: "rmb-4", sekolah_id: "sch-smpn02", tahun_ajaran_id: "ta-2025", nama_rombel: "IX B", jurusan: "Reguler" },
        { id: "rmb-5", sekolah_id: "sch-smkn03", tahun_ajaran_id: "ta-2025", nama_rombel: "XII TKJ 1", jurusan: "Teknik Komputer & Jaringan" },
        { id: "rmb-6", sekolah_id: "sch-smkn03", tahun_ajaran_id: "ta-2025", nama_rombel: "XII RPL 1", jurusan: "Rekayasa Perangkat Lunak" },
        { id: "rmb-7", sekolah_id: "sch-sdn004", tahun_ajaran_id: "ta-2025", nama_rombel: "VI A", jurusan: "Sekolah Dasar" },
      ],
      siswa_kelulusan: [
        {
          id: "sis-1",
          sekolah_id: "sch-sman01",
          tahun_ajaran_id: "ta-2025",
          rombel_id: "rmb-1",
          nis: "23001",
          nisn: "0081234561",
          token_akses: "LULUS1",
          nama_siswa: "Alya Putri Pratama",
          status_lulus: "LULUS",
          keterangan: "Peringkat 1 Paralel MIPA — Lulus dengan Predikat Sangat Memuaskan",
          link_file_pribadi: "https://drive.google.com/",
          data_nilai: [
            { mapel: "Pendidikan Agama & Budi Pekerti", nilai: 93 },
            { mapel: "Pendidikan Pancasila", nilai: 91 },
            { mapel: "Bahasa Indonesia", nilai: 92 },
            { mapel: "Matematika", nilai: 95 },
            { mapel: "Bahasa Inggris", nilai: 94 },
            { mapel: "Fisika", nilai: 90 },
            { mapel: "Kimia", nilai: 89 },
            { mapel: "Biologi", nilai: 93 },
          ],
        },
        {
          id: "sis-2",
          sekolah_id: "sch-sman01",
          tahun_ajaran_id: "ta-2025",
          rombel_id: "rmb-2",
          nis: "23002",
          nisn: "0081234562",
          token_akses: "LULUS2",
          nama_siswa: "Bagas Ramadhan",
          status_lulus: "TIDAK LULUS",
          keterangan: "Harap menghubungi Wali Kelas XII IPS 1 untuk informasi tindak lanjut.",
          link_file_pribadi: "",
          data_nilai: [
            { mapel: "Pendidikan Agama & Budi Pekerti", nilai: 78 },
            { mapel: "Pendidikan Pancasila", nilai: 76 },
            { mapel: "Bahasa Indonesia", nilai: 74 },
            { mapel: "Matematika", nilai: 61 },
            { mapel: "Bahasa Inggris", nilai: 68 },
            { mapel: "Ekonomi", nilai: 65 },
          ],
        },
        {
          id: "sis-3",
          sekolah_id: "sch-sman01",
          tahun_ajaran_id: "ta-2025",
          rombel_id: "rmb-1",
          nis: "23003",
          nisn: "0081234563",
          token_akses: "LULUS3",
          nama_siswa: "Citra Dewi Lestari",
          status_lulus: "LULUS",
          keterangan: "Lulus dengan Predikat Baik",
          link_file_pribadi: "",
          data_nilai: [
            { mapel: "Pendidikan Agama & Budi Pekerti", nilai: 89 },
            { mapel: "Bahasa Indonesia", nilai: 88 },
            { mapel: "Matematika", nilai: 86 },
            { mapel: "Bahasa Inggris", nilai: 90 },
            { mapel: "Fisika", nilai: 84 },
            { mapel: "Biologi", nilai: 88 },
          ],
        },
        {
          id: "sis-4",
          sekolah_id: "sch-smpn02",
          tahun_ajaran_id: "ta-2025",
          rombel_id: "rmb-3",
          nis: "24001",
          nisn: "0112233441",
          token_akses: "SMP001",
          nama_siswa: "Dimas Adi Nugroho",
          status_lulus: "LULUS",
          keterangan: "Lulus dengan Predikat Sangat Baik",
          link_file_pribadi: "",
          data_nilai: [
            { mapel: "Pendidikan Agama", nilai: 90 },
            { mapel: "Bahasa Indonesia", nilai: 89 },
            { mapel: "Matematika", nilai: 92 },
            { mapel: "IPA Terpadu", nilai: 91 },
            { mapel: "IPS Terpadu", nilai: 87 },
            { mapel: "Bahasa Inggris", nilai: 88 },
          ],
        },
        {
          id: "sis-5",
          sekolah_id: "sch-smpn02",
          tahun_ajaran_id: "ta-2025",
          rombel_id: "rmb-4",
          nis: "24002",
          nisn: "0112233442",
          token_akses: "SMP002",
          nama_siswa: "Eka Sari Wulandari",
          status_lulus: "LULUS",
          keterangan: "Lulus dengan Predikat Baik",
          link_file_pribadi: "",
          data_nilai: [
            { mapel: "Pendidikan Agama", nilai: 88 },
            { mapel: "Bahasa Indonesia", nilai: 90 },
            { mapel: "Matematika", nilai: 84 },
            { mapel: "IPA Terpadu", nilai: 85 },
            { mapel: "Bahasa Inggris", nilai: 89 },
          ],
        },
        {
          id: "sis-6",
          sekolah_id: "sch-smkn03",
          tahun_ajaran_id: "ta-2025",
          rombel_id: "rmb-5",
          nis: "22001",
          nisn: "0079988771",
          token_akses: "SMK001",
          nama_siswa: "Fajar Hidayat",
          status_lulus: "LULUS",
          keterangan: "Kompeten Uji Kompetensi Keahlian TKJ (Skor 94)",
          link_file_pribadi: "",
          data_nilai: [
            { mapel: "Bahasa Indonesia", nilai: 88 },
            { mapel: "Matematika", nilai: 87 },
            { mapel: "Bahasa Inggris", nilai: 89 },
            { mapel: "Administrasi Sistem Jaringan", nilai: 94 },
            { mapel: "Teknologi Layanan Jaringan", nilai: 93 },
          ],
        },
        {
          id: "sis-7",
          sekolah_id: "sch-sdn004",
          tahun_ajaran_id: "ta-2025",
          rombel_id: "rmb-7",
          nis: "25001",
          nisn: "0145566771",
          token_akses: "SD0001",
          nama_siswa: "Gita Maharani",
          status_lulus: "LULUS",
          keterangan: "Lulus dengan Prestasi Akademik Terbaik",
          link_file_pribadi: "",
          data_nilai: [
            { mapel: "Pendidikan Agama", nilai: 94 },
            { mapel: "PPKn", nilai: 92 },
            { mapel: "Bahasa Indonesia", nilai: 93 },
            { mapel: "Matematika", nilai: 91 },
            { mapel: "IPAS", nilai: 92 },
          ],
        },
      ],
    };
  }

  function loadDB() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw);
      }
    } catch (e) {
      // Fallback jika storage tidak tersedia
    }
    const fresh = buildDefaultDB();
    saveDB(fresh);
    return fresh;
  }

  function saveDB(db) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (e) {
      // Abaikan quota error pada mode private ekstrem
    }
  }

  function resetDB() {
    const fresh = buildDefaultDB();
    saveDB(fresh);
    return fresh;
  }

  function getActiveTahunAjaran(db) {
    return db.tahun_ajaran.find((t) => t.is_active) || db.tahun_ajaran[0];
  }

  function getPengaturan(db, sekolahId, tahunAjaranId) {
    const key = `${sekolahId}::${tahunAjaranId}`;
    if (db.pengaturan_pengumuman[key]) {
      return db.pengaturan_pengumuman[key];
    }
    const base = buildDefaultDB().pengaturan_pengumuman["sch-sman01::ta-2025"];
    const cloned = JSON.parse(JSON.stringify(base));
    db.pengaturan_pengumuman[key] = cloned;
    saveDB(db);
    return cloned;
  }

  function showToast(message) {
    let el = document.getElementById("app-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "app-toast";
      el.className = "toast";
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function escapeHTML(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDateID(isoString, tz) {
    const date = new Date(isoString);
    const tzMap = { WIB: "Asia/Jakarta", WITA: "Asia/Makassar", WIT: "Asia/Jayapura" };
    const timeZone = tzMap[tz] || "Asia/Jakarta";
    const formatter = new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone,
    });
    return `${formatter.format(date)} ${tz || "WIB"}`;
  }

  global.AppConfig = {
    STORAGE_KEY,
    SVG_LOGO_SEKOLAH,
    SVG_LOGO_DAERAH,
    SVG_STEMPEL,
    SVG_TTD,
    loadDB,
    saveDB,
    resetDB,
    getActiveTahunAjaran,
    getPengaturan,
    showToast,
    escapeHTML,
    formatDateID,
  };
})(window);
