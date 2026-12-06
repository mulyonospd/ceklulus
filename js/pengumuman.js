/**
 * js/pengumuman.js
 * Halaman Cek Pengumuman Kelulusan Siswa:
 * 1. Kartu Pengumuman Singkat (Gradasi Biru-Teal, Portrait/Landscape, Simpan JPG/PDF,
 *    Footer Tanggal & Jam Akses di kiri + Nama Sekolah di kanan).
 * 2. Tiga Tombol Unduhan di bawah kartu: Download SKL, Download Transkrip, Download File Custom.
 * 3. Pratinjau & Cetak Dokumen Vektor Tajam (SKL dan Transkrip Nilai dengan pengaturan desimal).
 *
 * Sinkron 100% dengan payload dari js/index.js (`pk_cached_student_result_v1` / `pk_student_result_v1`)
 * serta seluruh konfigurasi dari `admin-dashboard.js`.
 */

(function () {
  "use strict";

  const RESULT_KEYS = [
    "pk_cached_student_result_v1",
    "pk_student_result_v1",
    "kelulusan_result_cache",
    "hasil_kelulusan"
  ];
  const SESSION_KEY = "pk_active_session_v1";
  const PREVIEW_KEY = "pk_admin_preview_v1";
  const LAST_CODE_KEY = "pk_last_kode_sekolah";
  const JSPDF_CDN = "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js";

  const PAPER_PRESETS = {
    A4: { code: "A4", cssSize: "210mm 297mm", cls: "paper-a4", w: 210, h: 297 },
    F4: { code: "F4", cssSize: "215mm 330mm", cls: "paper-f4", w: 215, h: 330 },
    Letter: { code: "Letter", cssSize: "216mm 279mm", cls: "paper-letter", w: 216, h: 279 }
  };

  let appState = null;
  let activeDocTab = "skl";
  let jsPdfPromise = null;

  /* ========================================================================
     UTILITAS DASAR & KEAMANAN
     ======================================================================== */

  function $(id) {
    return document.getElementById(id);
  }

  function escHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    if (!url || typeof url !== "string") return "";
    const trimmed = url.trim();
    return /^(https?:\/\/|data:image\/)/i.test(trimmed) ? trimmed : "";
  }

  function clamp(val, min, max, fallback) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  }

  function sanitizeFilename(str) {
    return String(str || "")
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48);
  }

  function formatAccessTimestamp(dateObj) {
    const d = dateObj || new Date();
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    const dd = String(d.getDate()).padStart(2, "0");
    const mmm = months[d.getMonth()];
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    const offsetMin = -d.getTimezoneOffset();
    const tz = offsetMin === 480 ? "WITA" : offsetMin === 540 ? "WIT" : "WIB";
    return `${dd} ${mmm} ${yyyy}, ${hh}:${min} ${tz}`;
  }

  function formatTtl(tempat, tanggal) {
    const t = String(tempat || "").trim();
    const g = String(tanggal || "").trim();
    if (t && g) return `${t}, ${g}`;
    return t || g || "-";
  }

  function getStatusCategory(statusRaw) {
    const u = String(statusRaw || "").trim().toUpperCase();
    if (!u) return "tunda";
    if (u.includes("TIDAK") || u.includes("BELUM")) return "tidak";
    if (u.includes("TUNDA") || u.includes("PENDING") || u.includes("PROSES")) return "tunda";
    return "lulus";
  }

  /* ========================================================================
     PEMBACAAN DATA DARI INDEX.JS / SESSIONSTORAGE / LOCALSTORAGE
     ======================================================================== */

  function readStoredPayload() {
    const params = new URLSearchParams(window.location.search);
    const isPreview = params.get("preview") === "1" || Boolean(params.get("preview_siswa"));

    if (isPreview) {
      const rawPrev = sessionStorage.getItem(PREVIEW_KEY) || localStorage.getItem(PREVIEW_KEY);
      if (rawPrev) {
        try {
          return { payload: JSON.parse(rawPrev), isPreview: true };
        } catch (_) {}
      }
      return { payload: buildDefaultPreviewPayload(), isPreview: true };
    }

    // 1. Cek NetQueue cache jika tersedia
    if (window.NetQueue && typeof window.NetQueue.getCachedStudentResult === "function") {
      const cached = window.NetQueue.getCachedStudentResult();
      if (cached && (cached.siswa || cached.nama_siswa)) {
        return { payload: cached, isPreview: false };
      }
    }

    // 2. Cek seluruh kunci penyimpanan di sessionStorage dan localStorage
    for (const key of RESULT_KEYS) {
      const raw = sessionStorage.getItem(key) || localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.siswa || parsed.nama_siswa)) {
          return { payload: parsed, isPreview: false };
        }
      } catch (_) {}
    }

    return { payload: null, isPreview: false };
  }

  function normalizeGrades(rawNilai) {
    let val = rawNilai;
    if (typeof val === "string") {
      try {
        val = JSON.parse(val);
      } catch (_) {
        return [];
      }
    }
    if (Array.isArray(val)) {
      return val
        .map((item) => {
          if (!item || typeof item !== "object") return null;
          const mapel = item.mapel || item.nama_mapel || item.mata_pelajaran || item.nama || "";
          if (!mapel) return null;
          return {
            kelompok: item.kelompok || "",
            mapel: String(mapel).trim(),
            nilai: item.nilai ?? item.score ?? item.nilai_akhir ?? "-",
            predikat: item.predikat ? String(item.predikat).trim() : ""
          };
        })
        .filter(Boolean);
    }
    if (val && typeof val === "object") {
      return Object.entries(val).map(([mapel, nilai]) => ({
        kelompok: "",
        mapel: String(mapel).trim(),
        nilai: nilai ?? "-",
        predikat: ""
      }));
    }
    return [];
  }

  function normalizePayload(raw) {
    const sekolah = raw.sekolah || {};
    const ta = raw.tahun_ajaran || {};
    const rombelObj = raw.rombel || {};
    const pengaturan = raw.pengaturan || raw.pengaturan_pengumuman || {};
    const siswa = raw.siswa || raw;

    const aset = pengaturan.aset_grafis || {};
    const redaksi = pengaturan.template_redaksi || {};
    const cetak = pengaturan.config_cetak || {};

    // Sub-konfigurasi baru (dari pemekaran menu Admin) dengan fallback ke konfigurasi lama
    const redAnn = redaksi.redaksi_pengumuman || {};
    const redTr = redaksi.redaksi_transkrip || {};
    const docAnn = cetak.setting_dokumen_pengumuman || {};
    const docTr = cetak.setting_dokumen_transkrip || {};

    const namaSekolah = sekolah.nama_sekolah || raw.nama_sekolah || "Sekolah";
    const jenjang = String(sekolah.jenjang || raw.jenjang || "").toUpperCase();
    const npsn = sekolah.npsn || raw.npsn || "-";
    const kodeAkses = sekolah.kode_akses || raw.kode_akses || "";
    const alamatSekolah = sekolah.alamat || sekolah.alamat_sekolah || aset.kop_alamat || "";
    const namaTa = typeof ta === "string" ? ta : (ta.nama || raw.nama_tahun_ajaran || "2025/2026");

    const namaRombel =
      siswa.rombel_nama ||
      siswa.nama_rombel ||
      rombelObj.nama_rombel ||
      siswa.rombel ||
      "-";
    const jurusan =
      siswa.jurusan ||
      rombelObj.jurusan ||
      "-";

    const statusLulus = String(siswa.status_lulus || "LULUS").trim();
    const statusCat = getStatusCategory(statusLulus);

    const logoSekolahUrl =
      safeUrl(aset.logo_sekolah) ||
      safeUrl(sekolah.logo_sekolah) ||
      (window.AppConfig && window.AppConfig.SVG_LOGO_SEKOLAH) ||
      "";
    const logoDaerahUrl =
      safeUrl(aset.logo_daerah) ||
      safeUrl(aset.logo_kabupaten) ||
      "";
    const kopUrl = safeUrl(aset.kop || aset.kop_sekolah || "");
    const stempelUrl = safeUrl(aset.stempel || aset.stempel_sekolah || "");
    const ttdUrl = safeUrl(aset.ttd_ks || "");

    const paperSklKey = PAPER_PRESETS[cetak.ukuran_kertas] ? cetak.ukuran_kertas : "A4";
    const paperTrKey = PAPER_PRESETS[docTr.ukuran_kertas] ? docTr.ukuran_kertas : paperSklKey;

    const extLinks = Array.isArray(cetak.links_eksternal) ? cetak.links_eksternal : [];
    const customLinkUrl =
      safeUrl(siswa.link_file_pribadi) ||
      safeUrl(redAnn.custom_btn_url) ||
      safeUrl(pengaturan.link_download_umum) ||
      (extLinks[0] && safeUrl(extLinks[0].url)) ||
      "";
    const customLinkLabel =
      redAnn.custom_btn_label ||
      (extLinks[0] && extLinks[0].label) ||
      "Download File";

    const grades = normalizeGrades(siswa.data_nilai ?? siswa.nilai);

    return {
      accessedAt: new Date(),
      sekolah: {
        nama_sekolah: namaSekolah,
        jenjang,
        npsn,
        kode_akses: kodeAkses,
        alamat: alamatSekolah
      },
      tahun_ajaran: namaTa,
      siswa: {
        nama_siswa: siswa.nama_siswa || "Peserta Didik",
        nis: siswa.nis || "-",
        nisn: siswa.nisn || "-",
        tempat_lahir: siswa.tempat_lahir || "",
        tanggal_lahir: siswa.tanggal_lahir || "",
        rombel: namaRombel,
        jurusan,
        nama_ortu: siswa.nama_ortu || "",
        alamat: siswa.alamat || "",
        status_lulus: statusLulus,
        status_cat: statusCat,
        keterangan: siswa.keterangan || "",
        data_nilai: grades
      },
      aset: {
        kop: kopUrl,
        logo_sekolah: logoSekolahUrl,
        logo_daerah: logoDaerahUrl,
        stempel: stempelUrl,
        ttd_ks: ttdUrl
      },
      // 1. Konfigurasi Kartu Pengumuman Singkat
      pengumumanCard: {
        tampil_logo: redAnn.tampil_logo !== false,
        judul: redAnn.judul || "PENGUMUMAN KELULUSAN",
        paragraf_awal:
          redAnn.paragraf_awal ||
          "Berdasarkan hasil rapat pleno dewan guru {{nama_sekolah}} tentang penetapan kelulusan peserta didik Tahun Ajaran {{tahun_ajaran}}, dengan ini menerangkan bahwa:",
        fields_siswa: Array.isArray(redAnn.fields_siswa)
          ? redAnn.fields_siswa
          : ["nama", "nis_nisn", "ttl", "rombel"],
        label_dinyatakan: redAnn.label_dinyatakan || "Dinyatakan:",
        pesan_lulus:
          redAnn.pesan_lulus ||
          redaksi.kata_lulus ||
          redaksi.pesan_lulus ||
          "Selamat! Anda dinyatakan LULUS. Silakan mengunduh Surat Keterangan Kelulusan (SKL) dan Transkrip Nilai melalui tombol di bawah ini.",
        pesan_tidak_lulus:
          redAnn.pesan_tidak_lulus ||
          redaksi.kata_tidak_lulus ||
          redaksi.pesan_tidak_lulus ||
          "Tetap semangat. Silakan menghubungi pihak sekolah / wali kelas untuk informasi tindak lanjut.",
        keterangan_tambahan: redAnn.keterangan_tambahan || "",
        tampil_keterangan: redAnn.tampil_keterangan !== false && Boolean(redAnn.keterangan_tambahan),
        tampil_pengesahan: redAnn.tampil_pengesahan !== false,
        tampil_kota_tgl: redAnn.tampil_kota_tgl !== false,
        tampil_jabatan: redAnn.tampil_jabatan !== false,
        tampil_nama_ks: redAnn.tampil_nama_ks !== false,
        tampil_nip_ks: redAnn.tampil_nip_ks !== false,
        tampil_stempel: redAnn.tampil_stempel !== false,
        tampil_ttd: redAnn.tampil_ttd !== false,
        kota_surat: redAnn.kota_surat || redaksi.kota_surat || "Indonesia",
        tanggal_surat: redAnn.tanggal_surat || redaksi.tanggal_surat || "",
        jabatan_ks: redAnn.jabatan_ks || redaksi.jabatan_ks || "Kepala Sekolah",
        nama_ks: redAnn.nama_ks || redaksi.nama_ks || "Kepala Sekolah",
        nip_ks: redAnn.nip_ks || redaksi.nip_ks || "-",
        // Visibilitas 3 Tombol di bawah kartu
        tampil_btn_skl: redAnn.tampil_btn_skl !== false,
        tampil_btn_transkrip:
          redAnn.tampil_btn_transkrip !== undefined
            ? Boolean(redAnn.tampil_btn_transkrip)
            : grades.length > 0,
        tampil_btn_custom: Boolean(redAnn.tampil_btn_custom && customLinkUrl) || Boolean(customLinkUrl),
        custom_btn_label: customLinkLabel,
        custom_btn_url: customLinkUrl,
        // Setting Dokumen Pengumuman
        orientasi: docAnn.orientasi || "portrait",
        format_unduhan: docAnn.format_unduhan || "jpg",
        tema: docAnn.tema || "blue-teal"
      },
      // 2. Konfigurasi Dokumen SKL
      skl: {
        pakai_kop: redaksi.pakai_kop || (kopUrl ? "kop_gambar" : "kop_teks_logo"),
        kop_teks:
          redaksi.kop_teks ||
          redaksi.header_instansi ||
          "PEMERINTAH PROVINSI / KABUPATEN\nDINAS PENDIDIKAN",
        judul: redaksi.judul || "SURAT KETERANGAN KELULUSAN",
        nomor_surat: redaksi.nomor_surat || "421.3 / SKL / {{tahun_ajaran}}",
        paragraf_1:
          [redaksi.paragraf_1a, redaksi.paragraf_1b].filter(Boolean).join("\n") ||
          redaksi.paragraf_pembuka ||
          "Yang bertanda tangan di bawah ini, {{jabatan_ks}} {{nama_sekolah}}, menerangkan bahwa:",
        paragraf_2:
          [redaksi.paragraf_2a, redaksi.paragraf_2b].filter(Boolean).join("\n") ||
          redaksi.paragraf_isi ||
          "Berdasarkan kriteria kelulusan peserta didik Tahun Ajaran {{tahun_ajaran}} serta hasil rapat dewan guru, peserta didik tersebut di atas dinyatakan lulus dari satuan pendidikan.",
        penutup:
          redaksi.penutup ||
          redaksi.paragraf_penutup ||
          "Demikian surat keterangan kelulusan ini dibuat untuk dapat dipergunakan sebagaimana mestinya.",
        blok_data_siswa: Array.isArray(redaksi.blok_data_siswa)
          ? redaksi.blok_data_siswa
          : ["nama", "nis", "nisn", "ttl", "rombel", "jurusan"],
        tampilkan_nilai: Boolean(pengaturan.tampilkan_nilai) && grades.length > 0,
        kota_surat: redaksi.kota_surat || "Indonesia",
        tanggal_surat: redaksi.tanggal_surat || "",
        jabatan_ks: redaksi.jabatan_ks || "Kepala Sekolah",
        nama_ks: redaksi.nama_ks || "Kepala Sekolah",
        nip_ks: redaksi.nip_ks || "-",
        paper: PAPER_PRESETS[paperSklKey],
        margin_atas: clamp(cetak.margin_atas, 8, 35, 15),
        margin_kanan: clamp(cetak.margin_kanan, 8, 35, 18),
        margin_bawah: clamp(cetak.margin_bawah, 8, 35, 15),
        margin_kiri: clamp(cetak.margin_kiri, 8, 35, 18),
        ukuran_font: clamp(cetak.ukuran_font, 9, 14, 11.5),
        font_kop: cetak.font_kop || '"Times New Roman", Times, Georgia, serif',
        posisi_logo: cetak.posisi_logo || "kiri_kanan",
        posisi_ttd: cetak.posisi_ttd || "kanan",
        tampilkan_kop: cetak.tampilkan_kop !== false,
        tampilkan_stempel: cetak.tampilkan_stempel !== false,
        mode_download: pengaturan.mode_download || "print_client"
      },
      // 3. Konfigurasi Dokumen Transkrip Nilai
      transkrip: {
        judul: redTr.judul || "TRANSKRIP NILAI KELULUSAN",
        nomor_surat: redTr.nomor_surat || "421.3 / TRN / {{tahun_ajaran}}",
        paragraf_pembuka:
          redTr.paragraf_pembuka ||
          "Yang bertanda tangan di bawah ini, {{jabatan_ks}} {{nama_sekolah}}, menerangkan daftar nilai hasil belajar peserta didik Tahun Ajaran {{tahun_ajaran}} sebagai berikut:",
        fields_siswa: Array.isArray(redTr.fields_siswa)
          ? redTr.fields_siswa
          : ["nama", "nis", "nisn", "ttl", "rombel", "jurusan"],
        catatan_kkm: redTr.catatan_kkm || "",
        penutup:
          redTr.penutup ||
          "Demikian transkrip nilai ini diterbitkan sebagai lampiran resmi kelulusan peserta didik.",
        kota_surat: redTr.kota_surat || redaksi.kota_surat || "Indonesia",
        tanggal_surat: redTr.tanggal_surat || redaksi.tanggal_surat || "",
        jabatan_ks: redTr.jabatan_ks || redaksi.jabatan_ks || "Kepala Sekolah",
        nama_ks: redTr.nama_ks || redaksi.nama_ks || "Kepala Sekolah",
        nip_ks: redTr.nip_ks || redaksi.nip_ks || "-",
        paper: PAPER_PRESETS[paperTrKey],
        margin_atas: clamp(docTr.margin_atas, 8, 35, 14),
        margin_kanan: clamp(docTr.margin_kanan, 8, 35, 16),
        margin_bawah: clamp(docTr.margin_bawah, 8, 35, 14),
        margin_kiri: clamp(docTr.margin_kiri, 8, 35, 16),
        ukuran_font: clamp(docTr.ukuran_font, 8.5, 14, 11),
        ukuran_font_tabel: clamp(docTr.ukuran_font_tabel, 8, 12, 9.5),
        desimal: clamp(docTr.desimal, 0, 2, 2),
        tampil_jumlah: docTr.tampil_jumlah !== false,
        tampil_rata: docTr.tampil_rata !== false,
        tampil_predikat: Boolean(docTr.tampil_predikat),
        posisi_logo: docTr.posisi_logo || cetak.posisi_logo || "kiri_kanan",
        posisi_ttd: docTr.posisi_ttd || cetak.posisi_ttd || "kanan",
        tampilkan_kop: docTr.tampilkan_kop !== false,
        tampilkan_stempel: docTr.tampilkan_stempel !== false
      }
    };
  }

  function buildDefaultPreviewPayload() {
    return {
      sekolah: {
        nama_sekolah: "SMA NEGERI 1 NUSANTARA",
        jenjang: "SMA",
        npsn: "20300001",
        kode_akses: "SMAN1DEMO",
        alamat: "Jl. Pendidikan No. 1, Kec. Paguyangan, Kab. Brebes"
      },
      tahun_ajaran: { nama: "2025/2026" },
      siswa: {
        nama_siswa: "AHMAD ZAKI PRATAMA",
        nis: "232410045",
        nisn: "0081234567",
        tempat_lahir: "Brebes",
        tanggal_lahir: "14 Mei 2008",
        rombel_nama: "XII MIPA 1",
        jurusan: "Matematika dan Ilmu Pengetahuan Alam",
        status_lulus: "LULUS",
        keterangan: "Lulus dengan predikat Sangat Baik",
        data_nilai: [
          { mapel: "Pendidikan Agama dan Budi Pekerti", nilai: 91.5, predikat: "A" },
          { mapel: "Pendidikan Pancasila dan Kewarganegaraan", nilai: 89.0, predikat: "A" },
          { mapel: "Bahasa Indonesia", nilai: 92.25, predikat: "A" },
          { mapel: "Matematika", nilai: 88.75, predikat: "B" },
          { mapel: "Bahasa Inggris", nilai: 90.5, predikat: "A" },
          { mapel: "Fisika", nilai: 87.5, predikat: "B" },
          { mapel: "Kimia", nilai: 89.25, predikat: "A" },
          { mapel: "Biologi", nilai: 91.0, predikat: "A" }
        ]
      },
      pengaturan: {
        tampilkan_nilai: true,
        template_redaksi: {
          kota_surat: "Brebes",
          tanggal_surat: "05 Mei 2026",
          nama_ks: "Drs. H. Ahmad Hidayat, M.Pd.",
          nip_ks: "19680512 199403 1 005",
          jabatan_ks: "Kepala Sekolah"
        }
      }
    };
  }

  /* ========================================================================
     SUBSTITUSI VARIABEL DINAMIS
     ======================================================================== */

  function buildVarsMap(state) {
    const s = state.siswa;
    const sk = state.sekolah;
    const r = state.skl;
    return {
      nama_siswa: s.nama_siswa,
      nis: s.nis,
      nisn: s.nisn,
      tempat_lahir: s.tempat_lahir || "-",
      tanggal_lahir: s.tanggal_lahir || "-",
      ttl: formatTtl(s.tempat_lahir, s.tanggal_lahir),
      rombel: s.rombel,
      kelas: s.rombel,
      jurusan: s.jurusan || "-",
      nama_ortu: s.nama_ortu || "-",
      alamat: s.alamat || "-",
      status_lulus: s.status_lulus,
      keterangan: s.keterangan || "-",
      nama_sekolah: sk.nama_sekolah,
      npsn: sk.npsn,
      tahun_ajaran: state.tahun_ajaran,
      nama_ks: r.nama_ks,
      nip_ks: r.nip_ks,
      jabatan_ks: r.jabatan_ks,
      kota_surat: r.kota_surat,
      tanggal_surat: r.tanggal_surat
    };
  }

  function applyVarsPlain(str, dict) {
    return String(str || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => {
      const key = k.toLowerCase();
      return Object.prototype.hasOwnProperty.call(dict, key) ? String(dict[key] ?? "") : "";
    });
  }

  function applyVarsHtml(str, dict) {
    return escHtml(applyVarsPlain(str, dict)).replace(/\n/g, "<br>");
  }

  function formatDecimal(val, decimals) {
    const num = parseFloat(String(val).replace(",", "."));
    if (!Number.isFinite(num)) return String(val ?? "-");
    return num.toFixed(decimals).replace(".", ",");
  }

  /* ========================================================================
     RENDER KARTU PENGUMUMAN SINGKAT & DOKUMEN SKL / TRANSKRIP
     ======================================================================== */

  function renderAll(state, isPreview) {
    const dict = buildVarsMap(state);
    const { sekolah, siswa, aset, pengumumanCard } = state;

    const safeId = sanitizeFilename(siswa.nisn !== "-" ? siswa.nisn : siswa.nis);
    const safeName = sanitizeFilename(siswa.nama_siswa);
    document.title = `Pengumuman_${safeId}_${safeName}`;

    $("topbar").classList.remove("hidden");
    $("mainContent").classList.remove("hidden");
    $("emptyState").classList.add("hidden");

    if (isPreview) {
      $("previewBanner").classList.remove("hidden");
    }

    $("topbarSchool").textContent = sekolah.nama_sekolah;
    $("topbarYear").textContent = `Tahun Ajaran ${state.tahun_ajaran}`;
    if (aset.logo_sekolah) {
      $("topbarLogo").src = aset.logo_sekolah;
      $("topbarLogo").classList.remove("hidden");
    }

    renderAnnouncementCard(state, dict);
    renderActionButtons(state);
    renderSklDocument(state, dict);
    renderTranskripDocument(state, dict);
    switchDocumentTab(activeDocTab);

    if (siswa.status_cat === "lulus" && !isPreview) {
      launchConfetti();
    }
  }

  function renderAnnouncementCard(state, dict) {
    const { sekolah, siswa, aset, pengumumanCard: cfg } = state;
    const shell = $("annCardShell");

    shell.setAttribute("data-ann-theme", cfg.tema || "blue-teal");
    shell.classList.toggle("is-landscape", cfg.orientasi === "landscape");

    // Logo
    const logoWrap = $("annLogoWrap");
    if (cfg.tampil_logo && aset.logo_sekolah) {
      $("annLogoImg").src = aset.logo_sekolah;
      logoWrap.classList.remove("hidden");
    } else {
      logoWrap.classList.add("hidden");
    }

    // Judul, Tahun Ajaran, Nama Sekolah
    $("annJudul").textContent = applyVarsPlain(cfg.judul, dict);
    $("annTahunAjaran").textContent = `TAHUN AJARAN ${state.tahun_ajaran}`;
    $("annNamaSekolah").textContent = sekolah.nama_sekolah.toUpperCase();

    // Paragraf Awal
    $("annParagrafAwal").innerHTML = applyVarsHtml(cfg.paragraf_awal, dict);

    // Biodata Siswa sesuai checklist admin
    const bioMap = {
      nama: ["Nama Lengkap", escHtml(siswa.nama_siswa)],
      nis_nisn: ["NIS / NISN", escHtml(`${siswa.nis} / ${siswa.nisn}`)],
      nis: ["NIS", escHtml(siswa.nis)],
      nisn: ["NISN", escHtml(siswa.nisn)],
      ttl: ["Tempat, Tgl Lahir", escHtml(formatTtl(siswa.tempat_lahir, siswa.tanggal_lahir))],
      rombel: ["Kelas / Rombel", escHtml(siswa.rombel)],
      jurusan: ["Jurusan", escHtml(siswa.jurusan || "-")],
      nama_ortu: ["Orang Tua / Wali", escHtml(siswa.nama_ortu || "-")]
    };

    const rowsHtml = cfg.fields_siswa
      .filter((k) => bioMap[k])
      .map(
        (k) => `
          <tr>
            <td class="ann-bio-label">${bioMap[k][0]}</td>
            <td class="ann-bio-sep">:</td>
            <td class="ann-bio-val">${bioMap[k][1]}</td>
          </tr>
        `
      )
      .join("");
    $("annBioBody").innerHTML = rowsHtml;
    $("annBioBox").classList.toggle("hidden", !rowsHtml);

    // Pernyataan Status
    $("annStatusLabel").textContent = applyVarsPlain(cfg.label_dinyatakan, dict);
    const pill = $("annStatusPill");
    pill.textContent = siswa.status_lulus;
    pill.classList.remove("is-tidak", "is-tunda");
    if (siswa.status_cat === "tidak") {
      pill.classList.add("is-tidak");
      $("annStatusMsg").innerHTML = applyVarsHtml(cfg.pesan_tidak_lulus, dict);
    } else if (siswa.status_cat === "tunda") {
      pill.classList.add("is-tunda");
      $("annStatusMsg").innerHTML = applyVarsHtml(cfg.pesan_tidak_lulus, dict);
    } else {
      $("annStatusMsg").innerHTML = applyVarsHtml(cfg.pesan_lulus, dict);
    }

    // Keterangan Tambahan
    const extraEl = $("annExtraNote");
    if (cfg.tampil_keterangan && cfg.keterangan_tambahan.trim()) {
      extraEl.innerHTML = applyVarsHtml(cfg.keterangan_tambahan, dict);
      extraEl.classList.remove("hidden");
    } else {
      extraEl.classList.add("hidden");
    }

    // Blok Pengesahan
    const signWrap = $("annSignWrap");
    if (!cfg.tampil_pengesahan) {
      signWrap.classList.add("hidden");
    } else {
      signWrap.classList.remove("hidden");

      const kotaTglEl = $("annSignKotaTgl");
      const kotaTglText = [applyVarsPlain(cfg.kota_surat, dict), applyVarsPlain(cfg.tanggal_surat, dict)]
        .filter(Boolean)
        .join(", ");
      kotaTglEl.textContent = kotaTglText;
      kotaTglEl.classList.toggle("hidden", !cfg.tampil_kota_tgl || !kotaTglText);

      const jabEl = $("annSignJabatan");
      const jabText = applyVarsPlain(cfg.jabatan_ks, dict);
      jabEl.textContent = jabText.endsWith(",") ? jabText : `${jabText},`;
      jabEl.classList.toggle("hidden", !cfg.tampil_jabatan);

      const ttdImg = $("annSignTtd");
      const stempelImg = $("annSignStempel");
      const showTtd = cfg.tampil_ttd && Boolean(aset.ttd_ks);
      const showStempel = cfg.tampil_stempel && Boolean(aset.stempel);

      if (showTtd) {
        ttdImg.src = aset.ttd_ks;
        ttdImg.classList.remove("hidden");
      } else {
        ttdImg.classList.add("hidden");
      }

      if (showStempel) {
        stempelImg.src = aset.stempel;
        stempelImg.classList.remove("hidden");
      } else {
        stempelImg.classList.add("hidden");
      }

      $("annSignMedia").classList.toggle("hidden", !showTtd && !showStempel);

      const namaKsEl = $("annSignNamaKs");
      namaKsEl.textContent = applyVarsPlain(cfg.nama_ks, dict);
      namaKsEl.classList.toggle("hidden", !cfg.tampil_nama_ks);

      const nipKsEl = $("annSignNipKs");
      const nipVal = applyVarsPlain(cfg.nip_ks, dict).trim();
      nipKsEl.textContent = nipVal && nipVal !== "-" ? (/^NIP/i.test(nipVal) ? nipVal : `NIP. ${nipVal}`) : "";
      nipKsEl.classList.toggle("hidden", !cfg.tampil_nip_ks || !nipKsEl.textContent);
    }

    // Footer Kartu: Kiri = Tanggal & Jam Akses Siswa | Kanan = Nama Sekolah
    $("annFooterLeft").textContent = formatAccessTimestamp(state.accessedAt);
    $("annFooterRight").textContent = sekolah.nama_sekolah;

    const fmtLabel = (cfg.format_unduhan || "jpg").toUpperCase();
    $("btnSaveAnnouncementLabel").textContent = `Simpan Pengumuman (${fmtLabel})`;
  }

  function renderActionButtons(state) {
    const cfg = state.pengumumanCard;
    const btnSkl = $("btnDownloadSkl");
    const btnTr = $("btnDownloadTranskrip");
    const btnCustom = $("btnDownloadCustom");

    btnSkl.classList.toggle("hidden", !cfg.tampil_btn_skl);
    btnTr.classList.toggle("hidden", !cfg.tampil_btn_transkrip);

    if (cfg.tampil_btn_custom && cfg.custom_btn_url) {
      btnCustom.href = cfg.custom_btn_url;
      $("btnDownloadCustomLabel").textContent = cfg.custom_btn_label || "Download File";
      btnCustom.classList.remove("hidden");
    } else {
      btnCustom.classList.add("hidden");
    }

    if (!cfg.tampil_btn_skl && cfg.tampil_btn_transkrip) {
      activeDocTab = "transkrip";
    }
  }

  /* ========================================================================
     RENDER DOKUMEN 1: SURAT KETERANGAN KELULUSAN (SKL)
     ======================================================================== */

  function renderKopHelper(prefix, state, docCfg) {
    const { sekolah, aset } = state;
    const imgWrap = $(`${prefix}KopImageWrap`);
    const imgEl = $(`${prefix}KopImage`);
    const stdWrap = $(`${prefix}KopStandardWrap`);
    const divEl = $(`${prefix}KopDivider`);

    if (docCfg.tampilkan_kop === false) {
      $(`${prefix}KopWrap`).classList.add("hidden");
      return;
    }
    $(`${prefix}KopWrap`).classList.remove("hidden");

    const useFullKop = (docCfg.pakai_kop === "kop_gambar" || Boolean(aset.kop)) && docCfg.pakai_kop !== "kop_teks_logo" && Boolean(aset.kop);
    if (useFullKop) {
      imgEl.src = aset.kop;
      imgWrap.classList.remove("hidden");
      stdWrap.classList.add("hidden");
      divEl.classList.remove("hidden");
      return;
    }

    imgWrap.classList.add("hidden");
    stdWrap.classList.remove("hidden");
    stdWrap.classList.remove("logo-kiri-saja", "logo-kanan-saja", "logo-sembunyikan");

    const pos = docCfg.posisi_logo || "kiri_kanan";
    const leftWrap = $(`${prefix}LogoLeftWrap`);
    const rightWrap = $(`${prefix}LogoRightWrap`);
    const logoDaerah = $(`${prefix}LogoDaerah`);
    const logoSekolah = $(`${prefix}LogoSekolah`);

    leftWrap.classList.remove("hidden");
    rightWrap.classList.remove("hidden");

    if (pos === "sembunyikan") {
      stdWrap.classList.add("logo-sembunyikan");
      leftWrap.classList.add("hidden");
      rightWrap.classList.add("hidden");
    } else if (pos === "kiri_saja") {
      stdWrap.classList.add("logo-kiri-saja");
      rightWrap.classList.add("hidden");
      setImgOrHide(logoDaerah, aset.logo_sekolah || aset.logo_daerah);
    } else if (pos === "kanan_saja") {
      stdWrap.classList.add("logo-kanan-saja");
      leftWrap.classList.add("hidden");
      setImgOrHide(logoSekolah, aset.logo_sekolah || aset.logo_daerah);
    } else {
      setImgOrHide(logoDaerah, aset.logo_daerah);
      setImgOrHide(logoSekolah, aset.logo_sekolah);
    }

    const kopLines = String(docCfg.kop_teks || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    $(`${prefix}KopInstansi`).innerHTML = kopLines.map(escHtml).join("<br>");
    $(`${prefix}KopSekolah`).textContent = sekolah.nama_sekolah.toUpperCase();
    $(`${prefix}KopAlamat`).textContent = sekolah.alamat || `NPSN: ${sekolah.npsn}`;
  }

  function setImgOrHide(el, src) {
    if (!el) return;
    if (src) {
      el.src = src;
      el.classList.remove("hidden");
    } else {
      el.removeAttribute("src");
      el.classList.add("hidden");
    }
  }

  function renderBioRows(tbodyEl, fields, siswa, sekolah) {
    const map = {
      nama: ["Nama Peserta Didik", escHtml(siswa.nama_siswa), true],
      nis: ["NIS", escHtml(siswa.nis), false],
      nisn: ["NISN", escHtml(siswa.nisn), false],
      ttl: ["Tempat, Tanggal Lahir", escHtml(formatTtl(siswa.tempat_lahir, siswa.tanggal_lahir)), false],
      rombel: ["Kelas / Rombel", escHtml(siswa.rombel), false],
      jurusan: [
        sekolah.jenjang === "SMK" ? "Kompetensi Keahlian" : "Jurusan / Peminatan",
        escHtml(siswa.jurusan || "-"),
        false
      ],
      nama_ortu: ["Nama Orang Tua / Wali", escHtml(siswa.nama_ortu || "-"), false],
      alamat: ["Alamat", escHtml(siswa.alamat || "-"), false]
    };

    tbodyEl.innerHTML = fields
      .filter((k) => map[k])
      .map(
        (k) => `
          <tr>
            <td class="id-label">${map[k][0]}</td>
            <td class="id-colon">:</td>
            <td class="id-value ${map[k][2] ? "is-strong" : ""}">${map[k][1]}</td>
          </tr>
        `
      )
      .join("");
  }

  function renderSklDocument(state, dict) {
    const { sekolah, siswa, aset, skl } = state;
    const paper = $("sklPaper");

    paper.classList.remove("paper-a4", "paper-f4", "paper-letter");
    paper.classList.add(skl.paper.cls);
    paper.style.width = `${skl.paper.w}mm`;
    paper.style.minHeight = `${skl.paper.h}mm`;
    paper.style.padding = `${skl.margin_atas}mm ${skl.margin_kanan}mm ${skl.margin_bawah}mm ${skl.margin_kiri}mm`;
    paper.style.fontSize = `${skl.ukuran_font}pt`;
    paper.style.fontFamily = skl.font_kop;

    renderKopHelper("skl", state, skl);

    $("sklJudulSurat").textContent = applyVarsPlain(skl.judul, dict);
    $("sklNomorSurat").textContent = `Nomor: ${applyVarsPlain(skl.nomor_surat, dict)}`;
    $("sklPembuka").innerHTML = applyVarsHtml(skl.paragraf_1, dict);

    renderBioRows($("sklIdentityBody"), skl.blok_data_siswa, siswa, sekolah);

    const box = $("sklDecisionBox");
    box.textContent = siswa.status_lulus;
    box.classList.remove("status-tidak-lulus", "status-ditunda");
    if (siswa.status_cat === "tidak") box.classList.add("status-tidak-lulus");
    if (siswa.status_cat === "tunda") box.classList.add("status-ditunda");

    const ketEl = $("sklKeteranganSiswa");
    if (siswa.keterangan && siswa.keterangan !== "-") {
      ketEl.textContent = siswa.keterangan;
      ketEl.classList.remove("hidden");
    } else {
      ketEl.classList.add("hidden");
    }

    $("sklParagrafIsi").innerHTML = applyVarsHtml(skl.paragraf_2, dict);

    // Tabel Nilai Opsional di SKL
    const nilaiSec = $("sklNilaiSection");
    if (skl.tampilkan_nilai && siswa.data_nilai.length > 0) {
      nilaiSec.classList.remove("hidden");
      let sum = 0;
      let cnt = 0;
      $("sklNilaiBody").innerHTML = siswa.data_nilai
        .map((g, i) => {
          const num = parseFloat(String(g.nilai).replace(",", "."));
          if (Number.isFinite(num)) {
            sum += num;
            cnt += 1;
          }
          return `
            <tr>
              <td class="col-no">${i + 1}</td>
              <td class="col-mapel">${escHtml(g.mapel)}</td>
              <td class="col-nilai">${escHtml(g.nilai)}</td>
            </tr>
          `;
        })
        .join("");

      if (cnt > 0) {
        $("sklNilaiRata").innerHTML = `<strong>${(sum / cnt).toFixed(2).replace(".", ",")}</strong>`;
        $("sklNilaiFoot").classList.remove("hidden");
      } else {
        $("sklNilaiFoot").classList.add("hidden");
      }
    } else {
      nilaiSec.classList.add("hidden");
    }

    $("sklPenutup").innerHTML = applyVarsHtml(skl.penutup, dict);

    // TTD & Stempel
    const ttdWrap = $("sklTtdWrapper");
    ttdWrap.classList.remove("align-right", "align-left", "align-center");
    ttdWrap.classList.add(
      skl.posisi_ttd === "kiri" ? "align-left" : skl.posisi_ttd === "tengah" ? "align-center" : "align-right"
    );

    $("sklKotaTanggal").textContent = [applyVarsPlain(skl.kota_surat, dict), applyVarsPlain(skl.tanggal_surat, dict)]
      .filter(Boolean)
      .join(", ");
    const jab = applyVarsPlain(skl.jabatan_ks, dict);
    $("sklJabatanKs").textContent = jab.endsWith(",") ? jab : `${jab},`;

    setImgOrHide($("sklTtdImg"), aset.ttd_ks);
    setImgOrHide($("sklStempelImg"), skl.tampilkan_stempel ? aset.stempel : "");

    $("sklNamaKs").textContent = applyVarsPlain(skl.nama_ks, dict);
    const nip = applyVarsPlain(skl.nip_ks, dict).trim();
    $("sklNipKs").textContent = nip && nip !== "-" ? (/^NIP/i.test(nip) ? nip : `NIP. ${nip}`) : "";
  }

  /* ========================================================================
     RENDER DOKUMEN 2: TRANSKRIP NILAI (DENGAN PENGATURAN DESIMAL 0/1/2)
     ======================================================================== */

  function renderTranskripDocument(state, dict) {
    const { sekolah, siswa, aset, transkrip: tr, skl } = state;
    const paper = $("transkripPaper");

    paper.classList.remove("paper-a4", "paper-f4", "paper-letter");
    paper.classList.add(tr.paper.cls);
    paper.style.width = `${tr.paper.w}mm`;
    paper.style.minHeight = `${tr.paper.h}mm`;
    paper.style.padding = `${tr.margin_atas}mm ${tr.margin_kanan}mm ${tr.margin_bawah}mm ${tr.margin_kiri}mm`;
    paper.style.fontSize = `${tr.ukuran_font}pt`;
    paper.style.fontFamily = skl.font_kop;

    renderKopHelper("tr", state, {
      tampilkan_kop: tr.tampilkan_kop,
      pakai_kop: skl.pakai_kop,
      kop_teks: skl.kop_teks,
      posisi_logo: tr.posisi_logo
    });

    $("trJudulSurat").textContent = applyVarsPlain(tr.judul, dict);
    $("trNomorSurat").textContent = `Nomor: ${applyVarsPlain(tr.nomor_surat, dict)}`;
    $("trPembuka").innerHTML = applyVarsHtml(tr.paragraf_pembuka, dict);

    renderBioRows($("trIdentityBody"), tr.fields_siswa, siswa, sekolah);

    const grades = siswa.data_nilai;
    const showPred = tr.tampil_predikat;
    $("trThPredikat").classList.toggle("hidden", !showPred);
    $("trFootPredikat1").classList.toggle("hidden", !showPred);
    $("trFootPredikat2").classList.toggle("hidden", !showPred);

    const gradesTable = $("trGradesTable");
    gradesTable.style.fontSize = `${tr.ukuran_font_tabel}pt`;

    let sum = 0;
    let cnt = 0;

    if (grades.length === 0) {
      $("trNilaiBody").innerHTML = `<tr><td colspan="${showPred ? 4 : 3}" class="text-center">Data nilai belum tersedia.</td></tr>`;
    } else {
      $("trNilaiBody").innerHTML = grades
        .map((g, i) => {
          const num = parseFloat(String(g.nilai).replace(",", "."));
          if (Number.isFinite(num)) {
            sum += num;
            cnt += 1;
          }
          const formattedScore = formatDecimal(g.nilai, tr.desimal);
          return `
            <tr>
              <td class="col-no">${i + 1}</td>
              <td class="col-mapel">${escHtml(g.mapel)}</td>
              <td class="col-nilai">${escHtml(formattedScore)}</td>
              ${showPred ? `<td class="col-predikat">${escHtml(g.predikat || "-")}</td>` : ""}
            </tr>
          `;
        })
        .join("");
    }

    $("trRowJumlah").classList.toggle("hidden", !tr.tampil_jumlah || cnt === 0);
    $("trRowRata").classList.toggle("hidden", !tr.tampil_rata || cnt === 0);
    $("trNilaiFoot").classList.toggle("hidden", cnt === 0 || (!tr.tampil_jumlah && !tr.tampil_rata));

    if (cnt > 0) {
      $("trNilaiJumlah").innerHTML = `<strong>${sum.toFixed(tr.desimal).replace(".", ",")}</strong>`;
      $("trNilaiRata").innerHTML = `<strong>${(sum / cnt).toFixed(tr.desimal).replace(".", ",")}</strong>`;
    }

    const kkmEl = $("trCatatanKkm");
    if (tr.catatan_kkm && tr.catatan_kkm.trim()) {
      kkmEl.innerHTML = applyVarsHtml(tr.catatan_kkm, dict);
      kkmEl.classList.remove("hidden");
    } else {
      kkmEl.classList.add("hidden");
    }

    $("trPenutup").innerHTML = applyVarsHtml(tr.penutup, dict);

    const ttdWrap = $("trTtdWrapper");
    ttdWrap.classList.remove("align-right", "align-left", "align-center");
    ttdWrap.classList.add(
      tr.posisi_ttd === "kiri" ? "align-left" : tr.posisi_ttd === "tengah" ? "align-center" : "align-right"
    );

    $("trKotaTanggal").textContent = [applyVarsPlain(tr.kota_surat, dict), applyVarsPlain(tr.tanggal_surat, dict)]
      .filter(Boolean)
      .join(", ");
    const jab = applyVarsPlain(tr.jabatan_ks, dict);
    $("trJabatanKs").textContent = jab.endsWith(",") ? jab : `${jab},`;

    setImgOrHide($("trTtdImg"), aset.ttd_ks);
    setImgOrHide($("trStempelImg"), tr.tampilkan_stempel ? aset.stempel : "");

    $("trNamaKs").textContent = applyVarsPlain(tr.nama_ks, dict);
    const nip = applyVarsPlain(tr.nip_ks, dict).trim();
    $("trNipKs").textContent = nip && nip !== "-" ? (/^NIP/i.test(nip) ? nip : `NIP. ${nip}`) : "";
  }

  /* ========================================================================
     SWITCH TAB DOKUMEN & ATURAN CETAK @page DINAMIS
     ======================================================================== */

  function switchDocumentTab(docType) {
    activeDocTab = docType === "transkrip" ? "transkrip" : "skl";
    document.body.setAttribute("data-print-doc", activeDocTab);

    const isSkl = activeDocTab === "skl";
    $("tabDocSkl").classList.toggle("active", isSkl);
    $("tabDocSkl").setAttribute("aria-selected", String(isSkl));
    $("tabDocTranskrip").classList.toggle("active", !isSkl);
    $("tabDocTranskrip").setAttribute("aria-selected", String(!isSkl));

    $("sklSheetViewport").classList.toggle("hidden", !isSkl);
    $("transkripSheetViewport").classList.toggle("hidden", isSkl);

    if (appState) {
      const cfg = isSkl ? appState.skl : appState.transkrip;
      injectDynamicPageCss(cfg);
    }
  }

  function injectDynamicPageCss(cfg) {
    let tag = document.getElementById("pk-dynamic-page-css");
    if (!tag) {
      tag = document.createElement("style");
      tag.id = "pk-dynamic-page-css";
      document.head.appendChild(tag);
    }
    tag.textContent = `
      @media print {
        @page {
          size: ${cfg.paper.cssSize};
          margin: ${cfg.margin_atas}mm ${cfg.margin_kanan}mm ${cfg.margin_bawah}mm ${cfg.margin_kiri}mm;
        }
      }
    `;
  }

  /* ========================================================================
     SIMPAN KARTU PENGUMUMAN (JPG HD / PDF VEKTOR)
     ======================================================================== */

  function showToastMsg(msg) {
    const el = $("actionStatusToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add("hidden"), 4500);
  }

  function loadImageSafe(src) {
    if (!src) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function getThemeColors(themeKey) {
    const map = {
      "blue-teal": ["#0f2d48", "#154d79", "#1c7274"],
      "emerald-gold": ["#064e3b", "#0f766e", "#115e59"],
      "navy-royal": ["#102a4c", "#1e3a8a", "#2563eb"],
      "maroon-classic": ["#4c0519", "#881337", "#9f1239"]
    };
    return map[themeKey] || map["blue-teal"];
  }

  async function saveAnnouncementAsJpg(state) {
    const btn = $("btnSaveAnnouncement");
    btn.disabled = true;
    showToastMsg("Menyiapkan gambar kartu pengumuman...");

    try {
      const { sekolah, siswa, aset, pengumumanCard: cfg } = state;
      const dict = buildVarsMap(state);
      const isLandscape = cfg.orientasi === "landscape";

      const scale = 2; // Retina 2x tajam
      const W = isLandscape ? 1120 : 720;
      const pad = 42;
      const [c1, c2, c3] = getThemeColors(cfg.tema);

      const [logoImg, ttdImg, stempelImg] = await Promise.all([
        cfg.tampil_logo ? loadImageSafe(aset.logo_sekolah) : null,
        cfg.tampil_pengesahan && cfg.tampil_ttd ? loadImageSafe(aset.ttd_ks) : null,
        cfg.tampil_pengesahan && cfg.tampil_stempel ? loadImageSafe(aset.stempel) : null
      ]);

      // Hitung tinggi dinamis
      const headerH = logoImg ? 225 : 148;
      const footerH = 54;
      const bodyH = isLandscape ? 540 : 760;
      const H = headerH + bodyH + footerH;

      const canvas = document.createElement("canvas");
      canvas.width = W * scale;
      canvas.height = H * scale;
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);

      // Background putih
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);

      // Header Gradasi
      const hGrad = ctx.createLinearGradient(0, 0, W, headerH);
      hGrad.addColorStop(0, c1);
      hGrad.addColorStop(0.55, c2);
      hGrad.addColorStop(1, c3);
      ctx.fillStyle = hGrad;
      ctx.fillRect(0, 0, W, headerH);

      let curY = 28;
      if (logoImg) {
        const r = 42;
        ctx.save();
        ctx.beginPath();
        ctx.arc(W / 2, curY + r, r, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.restore();

        const fit = fitContain(logoImg.width, logoImg.height, 64, 64);
        ctx.drawImage(logoImg, W / 2 - fit.w / 2, curY + r - fit.h / 2, fit.w, fit.h);
        curY += r * 2 + 16;
      } else {
        curY = 34;
      }

      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 24px system-ui, -apple-system, sans-serif";
      ctx.fillText(applyVarsPlain(cfg.judul, dict).toUpperCase(), W / 2, curY + 18);
      curY += 28;

      ctx.font = "700 16px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillText(`TAHUN AJARAN ${state.tahun_ajaran}`, W / 2, curY + 14);
      curY += 24;

      ctx.font = "800 18px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#fde68a";
      ctx.fillText(sekolah.nama_sekolah.toUpperCase(), W / 2, curY + 14);

      // Badan Putih
      let by = headerH + 34;
      const contentW = W - pad * 2;
      const colW = isLandscape ? (contentW - 30) / 2 : contentW;

      ctx.textAlign = "left";
      ctx.fillStyle = "#334155";
      ctx.font = "400 16px system-ui, -apple-system, sans-serif";
      by = drawCanvasWrappedText(ctx, applyVarsPlain(cfg.paragraf_awal, dict), pad, by, colW, 24);
      by += 14;

      // Kotak Biodata
      const bioItems = [];
      if (cfg.fields_siswa.includes("nama")) bioItems.push(["Nama Lengkap", siswa.nama_siswa]);
      if (cfg.fields_siswa.includes("nis_nisn")) bioItems.push(["NIS / NISN", `${siswa.nis} / ${siswa.nisn}`]);
      if (cfg.fields_siswa.includes("ttl")) bioItems.push(["Tempat, Tgl Lahir", formatTtl(siswa.tempat_lahir, siswa.tanggal_lahir)]);
      if (cfg.fields_siswa.includes("rombel")) bioItems.push(["Kelas / Rombel", siswa.rombel]);
      if (cfg.fields_siswa.includes("jurusan")) bioItems.push(["Jurusan", siswa.jurusan || "-"]);

      if (bioItems.length > 0) {
        const boxH = bioItems.length * 32 + 24;
        ctx.fillStyle = "#f8fafc";
        roundRect(ctx, pad, by, colW, boxH, 12);
        ctx.fill();
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        let ry = by + 28;
        bioItems.forEach(([lbl, val]) => {
          ctx.fillStyle = "#64748b";
          ctx.font = "600 15px system-ui, -apple-system, sans-serif";
          ctx.fillText(lbl, pad + 16, ry);
          ctx.fillText(":", pad + 165, ry);
          ctx.fillStyle = "#0f172a";
          ctx.font = "700 15px system-ui, -apple-system, sans-serif";
          ctx.fillText(String(val), pad + 180, ry, colW - 196);
          ry += 32;
        });
        by += boxH + 24;
      }

      // Kolom kanan jika landscape, atau lanjut ke bawah jika portrait
      let sx = isLandscape ? pad + colW + 30 : pad;
      let sy = isLandscape ? headerH + 34 : by;

      ctx.textAlign = "center";
      ctx.fillStyle = "#475569";
      ctx.font = "600 15px system-ui, -apple-system, sans-serif";
      ctx.fillText(applyVarsPlain(cfg.label_dinyatakan, dict), sx + colW / 2, sy + 12);
      sy += 24;

      const pillW = 280;
      const pillH = 54;
      const pillX = sx + (colW - pillW) / 2;
      const isTidak = siswa.status_cat === "tidak";
      ctx.fillStyle = isTidak ? "#fef2f2" : "#ecfdf5";
      roundRect(ctx, pillX, sy, pillW, pillH, 12);
      ctx.fill();
      ctx.strokeStyle = isTidak ? "#fca5a5" : "#86efac";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = isTidak ? "#b91c1c" : "#15803d";
      ctx.font = "900 26px system-ui, -apple-system, sans-serif";
      ctx.fillText(siswa.status_lulus.toUpperCase(), sx + colW / 2, sy + 36);
      sy += pillH + 22;

      ctx.fillStyle = "#334155";
      ctx.font = "400 15px system-ui, -apple-system, sans-serif";
      const statusText = applyVarsPlain(isTidak ? cfg.pesan_tidak_lulus : cfg.pesan_lulus, dict);
      sy = drawCanvasWrappedTextCentered(ctx, statusText, sx + colW / 2, sy, colW - 20, 22);
      sy += 16;

      // Pengesahan Kepala Sekolah
      if (cfg.tampil_pengesahan) {
        const signX = sx + colW - 240;
        ctx.textAlign = "left";
        ctx.fillStyle = "#0f172a";
        ctx.font = "400 14px system-ui, -apple-system, sans-serif";

        if (cfg.tampil_kota_tgl) {
          const kt = [applyVarsPlain(cfg.kota_surat, dict), applyVarsPlain(cfg.tanggal_surat, dict)]
            .filter(Boolean)
            .join(", ");
          if (kt) {
            ctx.fillText(kt, signX, sy + 12);
            sy += 20;
          }
        }
        if (cfg.tampil_jabatan) {
          ctx.fillText(applyVarsPlain(cfg.jabatan_ks, dict), signX, sy + 12);
          sy += 18;
        }
        if (ttdImg) {
          const ft = fitContain(ttdImg.width, ttdImg.height, 140, 56);
          ctx.drawImage(ttdImg, signX + 6, sy + 4, ft.w, ft.h);
        }
        if (stempelImg) {
          const fs = fitContain(stempelImg.width, stempelImg.height, 74, 74);
          ctx.drawImage(stempelImg, signX - 18, sy - 4, fs.w, fs.h);
        }
        sy += 68;
        if (cfg.tampil_nama_ks) {
          ctx.font = "800 15px system-ui, -apple-system, sans-serif";
          ctx.fillText(applyVarsPlain(cfg.nama_ks, dict), signX, sy + 12);
          sy += 20;
        }
        if (cfg.tampil_nip_ks && cfg.nip_ks && cfg.nip_ks !== "-") {
          ctx.font = "400 13px system-ui, -apple-system, sans-serif";
          ctx.fillStyle = "#475569";
          ctx.fillText(`NIP. ${applyVarsPlain(cfg.nip_ks, dict)}`, signX, sy + 10);
        }
      }

      // Footer Gradasi (Kiri: Tanggal & Jam Akses | Kanan: Nama Sekolah)
      const fy = H - footerH;
      const fGrad = ctx.createLinearGradient(0, fy, W, H);
      fGrad.addColorStop(0, c1);
      fGrad.addColorStop(0.55, c2);
      fGrad.addColorStop(1, c3);
      ctx.fillStyle = fGrad;
      ctx.fillRect(0, fy, W, footerH);

      ctx.fillStyle = "#ffffff";
      ctx.font = "600 14px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(formatAccessTimestamp(state.accessedAt), 24, fy + 32);
      ctx.textAlign = "right";
      ctx.fillText(sekolah.nama_sekolah, W - 24, fy + 32);

      const link = document.createElement("a");
      link.download = `${document.title || "Pengumuman_Kelulusan"}.jpg`;
      link.href = canvas.toDataURL("image/jpeg", 0.92);
      link.click();

      showToastMsg("Kartu pengumuman (JPG) berhasil disimpan.");
    } catch (err) {
      console.error("Gagal menyimpan gambar pengumuman:", err);
      showToastMsg("Gagal menyimpan gambar. Silakan coba kembali.");
    } finally {
      btn.disabled = false;
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fitContain(sw, sh, mw, mh) {
    if (!sw || !sh) return { w: mw, h: mh };
    const ratio = Math.min(mw / sw, mh / sh);
    return { w: sw * ratio, h: sh * ratio };
  }

  function drawCanvasWrappedText(ctx, text, x, y, maxW, lineH) {
    const words = String(text || "").split(/\s+/);
    let line = "";
    words.forEach((word) => {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y);
        line = word;
        y += lineH;
      } else {
        line = test;
      }
    });
    if (line) {
      ctx.fillText(line, x, y);
      y += lineH;
    }
    return y;
  }

  function drawCanvasWrappedTextCentered(ctx, text, cx, y, maxW, lineH) {
    const words = String(text || "").split(/\s+/);
    let line = "";
    words.forEach((word) => {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, cx, y);
        line = word;
        y += lineH;
      } else {
        line = test;
      }
    });
    if (line) {
      ctx.fillText(line, cx, y);
      y += lineH;
    }
    return y;
  }

  /* ========================================================================
     GENERATOR PDF VEKTOR CLIENT-SIDE (LAZY-LOAD JSPDF)
     ======================================================================== */

  function ensureJsPdf() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (jsPdfPromise) return jsPdfPromise;
    jsPdfPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = JSPDF_CDN;
      s.async = true;
      s.onload = () => (window.jspdf && window.jspdf.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error("jsPDF gagal dimuat")));
      s.onerror = () => {
        jsPdfPromise = null;
        reject(new Error("Gagal mengunduh modul PDF."));
      };
      document.head.appendChild(s);
    });
    return jsPdfPromise;
  }

  async function downloadActiveDocumentPdf(state, docType) {
    const btn = $("btnDownloadActivePdf");
    if (btn) btn.disabled = true;
    showToastMsg("Menyiapkan dokumen PDF vektor tajam...");

    try {
      const JsPDF = await ensureJsPdf();
      const isTranskrip = docType === "transkrip";
      const cfg = isTranskrip ? state.transkrip : state.skl;
      const dict = buildVarsMap(state);
      const { sekolah, siswa } = state;

      const doc = new JsPDF({
        orientation: "portrait",
        unit: "mm",
        format: [cfg.paper.w, cfg.paper.h],
        compress: true
      });

      const mL = cfg.margin_kiri;
      const mR = cfg.margin_kanan;
      const mT = cfg.margin_atas;
      const mB = cfg.margin_bawah;
      const cW = cfg.paper.w - mL - mR;
      let y = mT;
      const step = cfg.ukuran_font * 0.46;

      // Header Sekolah
      doc.setFont("times", "bold");
      doc.setFontSize(cfg.ukuran_font + 2.5);
      doc.text(sekolah.nama_sekolah.toUpperCase(), cfg.paper.w / 2, y + 4, { align: "center" });
      y += 6.5;

      if (sekolah.alamat) {
        doc.setFont("times", "normal");
        doc.setFontSize(9);
        doc.text(sekolah.alamat, cfg.paper.w / 2, y + 3, { align: "center", maxWidth: cW });
        y += 5.5;
      }

      doc.setLineWidth(0.7);
      doc.line(mL, y, cfg.paper.w - mR, y);
      doc.setLineWidth(0.2);
      doc.line(mL, y + 1.1, cfg.paper.w - mR, y + 1.1);
      y += 6;

      // Judul & Nomor
      doc.setFont("times", "bold");
      doc.setFontSize(cfg.ukuran_font + 1.5);
      const judul = applyVarsPlain(cfg.judul, dict).toUpperCase();
      doc.text(judul, cfg.paper.w / 2, y + 2, { align: "center" });
      y += 5.5;

      doc.setFont("times", "normal");
      doc.setFontSize(cfg.ukuran_font - 0.5);
      doc.text(`Nomor: ${applyVarsPlain(cfg.nomor_surat, dict)}`, cfg.paper.w / 2, y + 1.5, { align: "center" });
      y += 7;

      // Paragraf Pembuka
      const p1 = applyVarsPlain(isTranskrip ? cfg.paragraf_pembuka : cfg.paragraf_1, dict);
      const p1Lines = doc.splitTextToSize(p1, cW);
      doc.text(p1Lines, mL, y);
      y += p1Lines.length * step + 3;

      // Identitas
      const bioList = [
        ["Nama Peserta Didik", siswa.nama_siswa.toUpperCase()],
        ["NIS / NISN", `${siswa.nis} / ${siswa.nisn}`],
        ["Tempat, Tanggal Lahir", formatTtl(siswa.tempat_lahir, siswa.tanggal_lahir)],
        ["Kelas / Rombel", siswa.rombel]
      ];
      bioList.forEach(([l, v]) => {
        doc.setFont("times", "normal");
        doc.text(l, mL + 6, y);
        doc.text(":", mL + 56, y);
        doc.setFont("times", "bold");
        doc.text(String(v), mL + 60, y);
        y += step + 0.5;
      });
      y += 3;

      if (!isTranskrip) {
        doc.setFont("times", "normal");
        doc.text("Dinyatakan:", cfg.paper.w / 2, y, { align: "center" });
        y += 4;
        doc.setFont("times", "bold");
        doc.setFontSize(cfg.ukuran_font + 3);
        doc.rect(cfg.paper.w / 2 - 42, y, 84, 10);
        doc.text(siswa.status_lulus.toUpperCase(), cfg.paper.w / 2, y + 6.8, { align: "center" });
        y += 15;

        doc.setFont("times", "normal");
        doc.setFontSize(cfg.ukuran_font);
        const p2Lines = doc.splitTextToSize(applyVarsPlain(cfg.paragraf_2, dict), cW);
        doc.text(p2Lines, mL, y);
        y += p2Lines.length * step + 3;
      }

      // Tabel Nilai (jika Transkrip atau SKL tampil nilai)
      const showGrades = isTranskrip || cfg.tampilkan_nilai;
      if (showGrades && siswa.data_nilai.length > 0) {
        const dec = isTranskrip ? cfg.desimal : 2;
        const rowH = 6;
        doc.setFont("times", "bold");
        doc.setFontSize(9.5);
        doc.rect(mL, y, cW, rowH);
        doc.text("No", mL + 6, y + 4.2, { align: "center" });
        doc.text("Mata Pelajaran", mL + 14, y + 4.2);
        doc.text("Nilai", cfg.paper.w - mR - 12, y + 4.2, { align: "center" });
        y += rowH;

        let sum = 0;
        let cnt = 0;
        doc.setFont("times", "normal");
        siswa.data_nilai.forEach((g, idx) => {
          if (y + rowH > cfg.paper.h - mB) {
            doc.addPage([cfg.paper.w, cfg.paper.h]);
            y = mT;
          }
          doc.rect(mL, y, cW, rowH);
          doc.text(String(idx + 1), mL + 6, y + 4.2, { align: "center" });
          doc.text(String(g.mapel), mL + 14, y + 4.2, { maxWidth: cW - 40 });
          doc.text(formatDecimal(g.nilai, dec), cfg.paper.w - mR - 12, y + 4.2, { align: "center" });
          const num = parseFloat(String(g.nilai).replace(",", "."));
          if (Number.isFinite(num)) {
            sum += num;
            cnt += 1;
          }
          y += rowH;
        });

        if (cnt > 0) {
          doc.setFont("times", "bold");
          doc.rect(mL, y, cW, rowH);
          doc.text("Rata-rata Nilai", cfg.paper.w - mR - 28, y + 4.2, { align: "right" });
          doc.text((sum / cnt).toFixed(dec).replace(".", ","), cfg.paper.w - mR - 12, y + 4.2, { align: "center" });
          y += rowH + 4;
        }
      }

      // Penutup & TTD
      doc.setFont("times", "normal");
      doc.setFontSize(cfg.ukuran_font);
      const penutupLines = doc.splitTextToSize(applyVarsPlain(cfg.penutup, dict), cW);
      doc.text(penutupLines, mL, y);
      y += penutupLines.length * step + 6;

      const signX = cfg.paper.w - mR - 68;
      doc.text([applyVarsPlain(cfg.kota_surat, dict), applyVarsPlain(cfg.tanggal_surat, dict)].filter(Boolean).join(", "), signX, y);
      y += step;
      doc.text(applyVarsPlain(cfg.jabatan_ks, dict), signX, y);
      y += 20;
      doc.setFont("times", "bold");
      doc.text(applyVarsPlain(cfg.nama_ks, dict), signX, y);
      y += step;
      doc.setFont("times", "normal");
      doc.text(`NIP. ${applyVarsPlain(cfg.nip_ks, dict)}`, signX, y);

      const safeNisn = sanitizeFilename(siswa.nisn !== "-" ? siswa.nisn : siswa.nis);
      const safeNama = sanitizeFilename(siswa.nama_siswa);
      const prefixName = isTranskrip ? "Transkrip" : "SKL";
      doc.save(`${prefixName}_${safeNisn}_${safeNama}.pdf`);
      showToastMsg(`File ${prefixName} (PDF) berhasil diunduh.`);
    } catch (err) {
      console.error("Gagal generate PDF:", err);
      showToastMsg("Silakan gunakan tombol Cetak / Simpan PDF.");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ========================================================================
     ANIMASI KONFETI SUPER RINGAN (<= 3 DETIK)
     ======================================================================== */

  function launchConfetti() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const layer = $("confettiLayer");
    if (!layer) return;
    const colors = ["#154d79", "#1c7274", "#16a34a", "#eab308", "#2563eb"];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 22; i++) {
      const el = document.createElement("span");
      el.className = "pk-confetti-piece";
      el.style.left = `${Math.round(Math.random() * 96 + 2)}%`;
      el.style.backgroundColor = colors[i % colors.length];
      el.style.animationDelay = `${(Math.random() * 0.45).toFixed(2)}s`;
      el.style.setProperty("--drift", `${Math.round((Math.random() - 0.5) * 90)}px`);
      frag.appendChild(el);
    }
    layer.innerHTML = "";
    layer.appendChild(frag);
    layer.classList.remove("hidden");
    setTimeout(() => {
      layer.classList.add("hidden");
      layer.innerHTML = "";
    }, 3000);
  }

  /* ========================================================================
     EVENT HANDLERS & INISIALISASI
     ======================================================================== */

  function handleLogout() {
    const kode = appState && appState.sekolah ? appState.sekolah.kode_akses : "";
    [SESSION_KEY, ...RESULT_KEYS].forEach((k) => {
      try {
        sessionStorage.removeItem(k);
        localStorage.removeItem(k);
      } catch (_) {}
    });
    window.location.href = kode ? `index.html?kode=${encodeURIComponent(kode)}` : "index.html";
  }

  function bindEvents() {
    $("btnLogout")?.addEventListener("click", handleLogout);

    $("btnClosePreview")?.addEventListener("click", () => {
      if (window.opener) window.close();
      else window.location.href = "admin-dashboard.html";
    });

    $("btnSaveAnnouncement")?.addEventListener("click", () => {
      if (!appState) return;
      if (appState.pengumumanCard.format_unduhan === "pdf") {
        downloadActiveDocumentPdf(appState, "skl");
      } else {
        saveAnnouncementAsJpg(appState);
      }
    });

    $("btnDownloadSkl")?.addEventListener("click", () => {
      switchDocumentTab("skl");
      $("docViewerSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => window.print(), 280);
    });

    $("btnDownloadTranskrip")?.addEventListener("click", () => {
      switchDocumentTab("transkrip");
      $("docViewerSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => window.print(), 280);
    });

    $("tabDocSkl")?.addEventListener("click", () => switchDocumentTab("skl"));
    $("tabDocTranskrip")?.addEventListener("click", () => switchDocumentTab("transkrip"));

    $("btnPrintActiveDoc")?.addEventListener("click", () => {
      window.print();
    });

    $("btnDownloadActivePdf")?.addEventListener("click", () => {
      if (appState) downloadActiveDocumentPdf(appState, activeDocTab);
    });
  }

  function init() {
    document.body.classList.add("page-ready");
    bindEvents();

    const { payload, isPreview } = readStoredPayload();
    if (!payload) {
      $("topbar").classList.add("hidden");
      $("mainContent").classList.add("hidden");
      $("emptyState").classList.remove("hidden");
      const savedCode = localStorage.getItem(LAST_CODE_KEY) || "";
      if (savedCode) {
        $("btnBackLogin").href = `index.html?kode=${encodeURIComponent(savedCode)}`;
      }
      return;
    }

    appState = normalizePayload(payload);
    if (appState.sekolah.kode_akses) {
      try {
        localStorage.setItem(LAST_CODE_KEY, appState.sekolah.kode_akses);
      } catch (_) {}
    }

    renderAll(appState, isPreview);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
