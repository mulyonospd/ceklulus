/* ==========================================================================
   Halaman Hasil Kelulusan Siswa: Render Variabel SKL, Nilai, Cetak/PDF Vektor
   ========================================================================== */

(function () {
  "use strict";

  const { loadDB, getPengaturan, escapeHTML } = window.AppConfig;
  const { getCachedStudentResult, cacheStudentResult } = window.NetQueue;
  const { requireRole, navigateTo, logout } = window.AppAuth;

  function applyTemplateVars(text, vars) {
    let out = String(text || "");
    Object.keys(vars).forEach((key) => {
      const re = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, "g");
      out = out.replace(re, vars[key]);
    });
    return out;
  }

  function injectPrintPageRule(configCetak) {
    let styleEl = document.getElementById("dynamic-print-page");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "dynamic-print-page";
      document.head.appendChild(styleEl);
    }

    const sizeMap = {
      A4: "210mm 297mm",
      F4: "215mm 330mm",
      Letter: "216mm 279mm",
    };
    const size = sizeMap[configCetak.ukuran_kertas] || "210mm 297mm";
    const margin = Number(configCetak.margin_mm) || 16;
    const fontSize = Number(configCetak.ukuran_font) || 12;

    styleEl.textContent = `
      @page { size: ${size}; margin: ${margin}mm; }
      @media print { .skl-sheet { font-size: ${fontSize}pt !important; } }
    `;
  }

  function launchLightCelebration() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const layer = document.createElement("div");
    layer.className = "confetti-layer";
    const colors = ["#d49a1a", "#eab32e", "#1a3f6f", "#2563eb", "#16a34a"];
    for (let i = 0; i < 28; i++) {
      const dot = document.createElement("span");
      dot.className = "confetti-dot";
      dot.style.left = `${Math.random() * 100}%`;
      dot.style.background = colors[i % colors.length];
      dot.style.animationDelay = `${Math.random() * 0.65}s`;
      layer.appendChild(dot);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 3000);
  }

  function resolveStudentData(session) {
    // Prioritaskan cache sessionStorage (hemat request database)
    const cached = getCachedStudentResult();
    const db = loadDB();

    // Jika sedang mode preview dari admin, muat data terbaru
    const params = new URLSearchParams(window.location.search);
    const previewSiswaId = params.get("preview_siswa");

    if (previewSiswaId && (session.role === "admin_sekolah" || session.role === "dev")) {
      const siswa = db.siswa_kelulusan.find((s) => s.id === previewSiswaId);
      if (siswa) {
        const sekolah = db.sekolah.find((s) => s.id === siswa.sekolah_id);
        const ta = db.tahun_ajaran.find((t) => t.id === siswa.tahun_ajaran_id);
        const rombel = db.rombel.find((r) => r.id === siswa.rombel_id) || { nama_rombel: "-", jurusan: "-" };
        const pengaturan = getPengaturan(db, sekolah.id, ta.id);
        return { sekolah, tahun_ajaran: ta, pengaturan, rombel, siswa, isPreview: true };
      }
    }

    if (cached && cached.siswa && cached.siswa.id === session.siswa_id) {
      return cached;
    }

    const siswa = db.siswa_kelulusan.find((s) => s.id === session.siswa_id);
    if (!siswa) return null;
    const sekolah = db.sekolah.find((s) => s.id === siswa.sekolah_id);
    const ta = db.tahun_ajaran.find((t) => t.id === siswa.tahun_ajaran_id);
    const rombel = db.rombel.find((r) => r.id === siswa.rombel_id) || { nama_rombel: "-", jurusan: "-" };
    const pengaturan = getPengaturan(db, sekolah.id, ta.id);
    const fresh = { sekolah, tahun_ajaran: ta, pengaturan, rombel, siswa };
    cacheStudentResult(fresh);
    return fresh;
  }

  function renderPage(data) {
    const { sekolah, tahun_ajaran, pengaturan, rombel, siswa, isPreview } = data;
    const redaksi = pengaturan.template_redaksi;
    const aset = pengaturan.aset_grafis;
    const cetak = pengaturan.config_cetak;

    injectPrintPageRule(cetak);

    document.getElementById("top-school-name").textContent = sekolah.nama_sekolah;
    document.getElementById("top-school-sub").textContent =
      `Tahun Ajaran ${tahun_ajaran.nama} • ${rombel.nama_rombel}`;

    // Tombol Back adaptif (jika preview dari admin, kembali ke admin-siswa)
    const btnBack = document.getElementById("btn-back-portal");
    if (isPreview) {
      btnBack.textContent = "← Kembali ke Data Siswa";
      btnBack.addEventListener("click", () => navigateTo("admin-siswa.html"));
    } else {
      btnBack.addEventListener("click", () => navigateTo(`index.html?kode=${sekolah.kode_akses}`));
    }

    document.getElementById("btn-logout").addEventListener("click", () => logout("index.html"));

    // Status Banner
    const isLulus = String(siswa.status_lulus).toUpperCase() === "LULUS";
    const banner = document.getElementById("status-banner");
    banner.className = `status-banner ${isLulus ? "lulus" : "tidak-lulus"}`;
    document.getElementById("banner-nama").textContent = siswa.nama_siswa;
    document.getElementById("banner-status").textContent = siswa.status_lulus;
    document.getElementById("banner-pesan").textContent = isLulus
      ? redaksi.pesan_lulus
      : redaksi.pesan_tidak_lulus;

    if (isLulus) {
      launchLightCelebration();
    }

    // Variabel Dinamis
    const vars = {
      nama_siswa: siswa.nama_siswa,
      nis: siswa.nis,
      nisn: siswa.nisn,
      rombel: rombel.nama_rombel,
      jurusan: rombel.jurusan || "-",
      status_lulus: siswa.status_lulus,
      keterangan: siswa.keterangan || "-",
      nama_sekolah: sekolah.nama_sekolah,
      tahun_ajaran: tahun_ajaran.nama,
      nama_ks: redaksi.nama_ks,
      nip_ks: redaksi.nip_ks,
      jabatan_ks: redaksi.jabatan_ks,
      kota_surat: redaksi.kota_surat,
      tanggal_surat: redaksi.tanggal_surat,
    };

    // Kop Surat (Gambar utuh atau 2 logo + teks)
    const kopContainer = document.getElementById("skl-kop-container");
    if (aset.kop) {
      kopContainer.innerHTML = `<img src="${aset.kop}" alt="Kop Sekolah" class="skl-kop-img-full">`;
    } else {
      const instansiLines = escapeHTML(redaksi.header_instansi || "").replace(/\n/g, "<br>");
      kopContainer.innerHTML = `
        <div class="skl-kop-grid">
          <img src="${aset.logo_daerah || window.AppConfig.SVG_LOGO_DAERAH}" alt="Logo Daerah">
          <div>
            <div style="font-size:0.86rem;font-weight:700;line-height:1.25;">${instansiLines}</div>
            <div style="font-size:1.18rem;font-weight:800;margin-top:2px;">${escapeHTML(sekolah.nama_sekolah).toUpperCase()}</div>
            <div style="font-size:0.78rem;margin-top:2px;">${escapeHTML(sekolah.alamat || "")} • NPSN: ${escapeHTML(sekolah.npsn)}</div>
          </div>
          <img src="${aset.logo_sekolah || window.AppConfig.SVG_LOGO_SEKOLAH}" alt="Logo Sekolah">
        </div>
      `;
    }

    document.getElementById("skl-judul").textContent = applyTemplateVars(redaksi.judul, vars);
    document.getElementById("skl-nomor").textContent = `Nomor: ${applyTemplateVars(redaksi.nomor_surat, vars)}`;
    document.getElementById("skl-p1").textContent = applyTemplateVars(redaksi.paragraf_pembuka, vars);
    document.getElementById("skl-p2").textContent = applyTemplateVars(redaksi.paragraf_isi, vars);
    document.getElementById("skl-p3").textContent = applyTemplateVars(redaksi.paragraf_penutup, vars);

    // Biodata
    document.getElementById("skl-bio").innerHTML = `
      <tr><td>Nama Peserta Didik</td><td>:</td><td><strong>${escapeHTML(siswa.nama_siswa)}</strong></td></tr>
      <tr><td>NIS / NISN</td><td>:</td><td>${escapeHTML(siswa.nis)} / ${escapeHTML(siswa.nisn)}</td></tr>
      <tr><td>Kelas / Rombel</td><td>:</td><td>${escapeHTML(rombel.nama_rombel)}</td></tr>
      <tr><td>Kompetensi / Jurusan</td><td>:</td><td>${escapeHTML(rombel.jurusan || "-")}</td></tr>
      <tr><td>Status Kelulusan</td><td>:</td><td><strong>${escapeHTML(siswa.status_lulus)}</strong></td></tr>
      <tr><td>Keterangan</td><td>:</td><td>${escapeHTML(siswa.keterangan || "-")}</td></tr>
    `;

    // Tabel Nilai (jika diaktifkan admin)
    const nilaiWrap = document.getElementById("skl-nilai-wrap");
    if (pengaturan.tampilkan_nilai && Array.isArray(siswa.data_nilai) && siswa.data_nilai.length > 0) {
      const total = siswa.data_nilai.reduce((acc, item) => acc + Number(item.nilai || 0), 0);
      const avg = (total / siswa.data_nilai.length).toFixed(2);
      const rows = siswa.data_nilai
        .map(
          (item, i) => `
          <tr>
            <td style="text-align:center;width:44px;">${i + 1}</td>
            <td>${escapeHTML(item.mapel)}</td>
            <td style="text-align:center;width:110px;font-weight:700;">${escapeHTML(item.nilai)}</td>
          </tr>`
        )
        .join("");

      nilaiWrap.innerHTML = `
        <table class="skl-nilai-table">
          <thead>
            <tr><th>No</th><th>Mata Pelajaran</th><th>Nilai Akhir</th></tr>
          </thead>
          <tbody>
            ${rows}
            <tr>
              <td colspan="2" style="text-align:right;font-weight:700;">Rata-Rata Nilai</td>
              <td style="text-align:center;font-weight:800;">${avg}</td>
            </tr>
          </tbody>
        </table>
      `;
      nilaiWrap.classList.remove("hidden");
    } else {
      nilaiWrap.classList.add("hidden");
    }

    // Tanda Tangan & Stempel
    document.getElementById("skl-kota-tgl").textContent = `${redaksi.kota_surat}, ${redaksi.tanggal_surat}`;
    document.getElementById("skl-jabatan-ks").textContent = redaksi.jabatan_ks;
    document.getElementById("skl-nama-ks").textContent = redaksi.nama_ks;
    document.getElementById("skl-nip-ks").textContent = `NIP. ${redaksi.nip_ks}`;

    const ttdImg = document.getElementById("skl-ttd-img");
    const stempelImg = document.getElementById("skl-stempel-img");
    ttdImg.src = aset.ttd_ks || window.AppConfig.SVG_TTD;
    stempelImg.src = aset.stempel || window.AppConfig.SVG_STEMPEL;
    stempelImg.classList.toggle("hidden", !cetak.tampilkan_stempel);

    // Tombol Cetak / Download PDF & Link Eksternal
    document.getElementById("paper-info-badge").textContent =
      `Format Cetak: ${cetak.ukuran_kertas} • Vektor Tajam`;

    document.getElementById("btn-print-pdf").addEventListener("click", () => {
      window.print();
    });

    const extBtn = document.getElementById("btn-ext-download");
    const extLink = siswa.link_file_pribadi || pengaturan.link_download_umum;
    if ((pengaturan.mode_download === "link_eksternal" || pengaturan.mode_download === "keduanya") && extLink) {
      extBtn.href = extLink;
      extBtn.classList.remove("hidden");
    } else {
      extBtn.classList.add("hidden");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const session = requireRole(["siswa", "admin_sekolah", "dev"]);
    if (!session) return;
    const data = resolveStudentData(session);
    if (!data) {
      navigateTo("index.html");
      return;
    }
    renderPage(data);
  });
})();
