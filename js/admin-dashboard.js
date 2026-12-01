/* ==========================================================================
   Panel Admin Sekolah: Jadwal, Kode Akses, 5 Aset Kompresi Otomatis,
   Editor Redaksi & Variabel SKL, Pengaturan Kertas/PDF
   ========================================================================== */

(function () {
  "use strict";

  const { loadDB, saveDB, getPengaturan, showToast } = window.AppConfig;
  const { compressAsset } = window.ImageCompress;
  const { requireRole, setSession, navigateTo, logout } = window.AppAuth;

  let session = null;
  let activeTextarea = null;

  function toLocalInputValue(isoString) {
    const d = new Date(isoString);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function loadFormValues() {
    const db = loadDB();
    const school = db.sekolah.find((s) => s.id === session.sekolah_id);
    if (!school) {
      logout("index.html");
      return;
    }

    // Isi selector Tahun Ajaran
    const taSelect = document.getElementById("admin-ta-select");
    taSelect.innerHTML = db.tahun_ajaran
      .map((t) => `<option value="${t.id}" ${t.id === session.tahun_ajaran_id ? "selected" : ""}>TA ${t.nama}${t.is_active ? " (Aktif)" : ""}</option>`)
      .join("");

    const setting = getPengaturan(db, school.id, session.tahun_ajaran_id);

    document.getElementById("top-school-title").textContent = school.nama_sekolah;
    document.getElementById("top-school-sub").textContent = `Jenjang ${school.jenjang} • Kode ${school.kode_akses}`;

    // Statistik
    const siswaList = db.siswa_kelulusan.filter(
      (s) => s.sekolah_id === school.id && s.tahun_ajaran_id === session.tahun_ajaran_id
    );
    const rombelList = db.rombel.filter(
      (r) => r.sekolah_id === school.id && r.tahun_ajaran_id === session.tahun_ajaran_id
    );
    document.getElementById("st-siswa").textContent = siswaList.length;
    document.getElementById("st-lulus").textContent = siswaList.filter((s) => s.status_lulus === "LULUS").length;
    document.getElementById("st-tidak").textContent = siswaList.filter((s) => s.status_lulus !== "LULUS").length;
    document.getElementById("st-rombel").textContent = rombelList.length;

    // Tab 1: Jadwal & Kode Akses
    document.getElementById("cfg-kode").value = school.kode_akses;
    document.getElementById("cfg-waktu-buka").value = toLocalInputValue(setting.waktu_buka);
    document.getElementById("cfg-waktu-tutup").value = toLocalInputValue(setting.waktu_tutup);
    document.getElementById("cfg-zona").value = setting.zona_waktu || "WIB";
    document.getElementById("cfg-mode-dl").value = setting.mode_download || "print_client";
    document.getElementById("cfg-link-umum").value = setting.link_download_umum || "";
    document.getElementById("cfg-tampil-nilai").checked = Boolean(setting.tampilkan_nilai);

    // Tab 2: 5 Aset Grafis
    const assetKeys = ["kop", "logo_sekolah", "logo_daerah", "stempel", "ttd_ks"];
    assetKeys.forEach((key) => {
      const imgEl = document.getElementById(`preview-${key}`);
      const val = setting.aset_grafis[key];
      if (val) {
        imgEl.src = val;
        imgEl.classList.remove("hidden");
      } else {
        imgEl.removeAttribute("src");
        imgEl.classList.add("hidden");
      }
    });

    // Tab 3: Redaksi & Variabel
    const r = setting.template_redaksi;
    document.getElementById("red-instansi").value = r.header_instansi || "";
    document.getElementById("red-judul").value = r.judul || "";
    document.getElementById("red-nomor").value = r.nomor_surat || "";
    document.getElementById("red-p1").value = r.paragraf_pembuka || "";
    document.getElementById("red-p2").value = r.paragraf_isi || "";
    document.getElementById("red-p3").value = r.paragraf_penutup || "";
    document.getElementById("red-pesan-lulus").value = r.pesan_lulus || "";
    document.getElementById("red-pesan-tidak").value = r.pesan_tidak_lulus || "";
    document.getElementById("red-nama-ks").value = r.nama_ks || "";
    document.getElementById("red-nip-ks").value = r.nip_ks || "";
    document.getElementById("red-jabatan-ks").value = r.jabatan_ks || "";
    document.getElementById("red-kota").value = r.kota_surat || "";
    document.getElementById("red-tgl").value = r.tanggal_surat || "";

    // Tab 4: Setting Cetak / PDF
    const c = setting.config_cetak;
    document.getElementById("prt-kertas").value = c.ukuran_kertas || "A4";
    document.getElementById("prt-margin").value = c.margin_mm || 16;
    document.getElementById("prt-font").value = c.ukuran_font || 12;
    document.getElementById("prt-stempel").checked = Boolean(c.tampilkan_stempel);
  }

  function saveAllSettings() {
    const db = loadDB();
    const school = db.sekolah.find((s) => s.id === session.sekolah_id);
    if (!school) return;

    const newKode = document
      .getElementById("cfg-kode")
      .value.trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

    if (newKode.length !== 6) {
      showToast("Kode akses sekolah wajib tepat 6 karakter huruf kapital/angka.");
      return;
    }

    const dup = db.sekolah.find((s) => s.kode_akses === newKode && s.id !== school.id);
    if (dup) {
      showToast(`Kode akses ${newKode} sudah dipakai sekolah lain.`);
      return;
    }

    school.kode_akses = newKode;
    const setting = getPengaturan(db, school.id, session.tahun_ajaran_id);

    setting.waktu_buka = new Date(document.getElementById("cfg-waktu-buka").value).toISOString();
    setting.waktu_tutup = new Date(document.getElementById("cfg-waktu-tutup").value).toISOString();
    setting.zona_waktu = document.getElementById("cfg-zona").value;
    setting.mode_download = document.getElementById("cfg-mode-dl").value;
    setting.link_download_umum = document.getElementById("cfg-link-umum").value.trim();
    setting.tampilkan_nilai = document.getElementById("cfg-tampil-nilai").checked;

    setting.template_redaksi = {
      header_instansi: document.getElementById("red-instansi").value.trim(),
      judul: document.getElementById("red-judul").value.trim(),
      nomor_surat: document.getElementById("red-nomor").value.trim(),
      paragraf_pembuka: document.getElementById("red-p1").value.trim(),
      paragraf_isi: document.getElementById("red-p2").value.trim(),
      paragraf_penutup: document.getElementById("red-p3").value.trim(),
      pesan_lulus: document.getElementById("red-pesan-lulus").value.trim(),
      pesan_tidak_lulus: document.getElementById("red-pesan-tidak").value.trim(),
      nama_ks: document.getElementById("red-nama-ks").value.trim(),
      nip_ks: document.getElementById("red-nip-ks").value.trim(),
      jabatan_ks: document.getElementById("red-jabatan-ks").value.trim(),
      kota_surat: document.getElementById("red-kota").value.trim(),
      tanggal_surat: document.getElementById("red-tgl").value.trim(),
    };

    setting.config_cetak = {
      ukuran_kertas: document.getElementById("prt-kertas").value,
      margin_mm: Number(document.getElementById("prt-margin").value) || 16,
      ukuran_font: Number(document.getElementById("prt-font").value) || 12,
      tampilkan_stempel: document.getElementById("prt-stempel").checked,
    };

    saveDB(db);
    document.getElementById("top-school-sub").textContent = `Jenjang ${school.jenjang} • Kode ${school.kode_akses}`;
    showToast("Seluruh pengaturan sekolah & template SKL berhasil disimpan.");
  }

  function initTabs() {
    const pills = document.querySelectorAll(".nav-pill");
    const panels = document.querySelectorAll(".admin-tab-panel");

    pills.forEach((pill) => {
      pill.addEventListener("click", () => {
        const target = pill.dataset.tab;
        pills.forEach((p) => p.classList.toggle("active", p === pill));
        panels.forEach((panel) => panel.classList.toggle("hidden", panel.id !== target));
      });
    });
  }

  function initAssetUploaders() {
    document.querySelectorAll("[data-asset-input]").forEach((input) => {
      input.addEventListener("change", async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        const assetKey = input.dataset.assetInput;
        const infoEl = document.getElementById(`info-${assetKey}`);

        try {
          infoEl.textContent = "Mengompresi gambar di browser...";
          const res = await compressAsset(file, assetKey);
          const db = loadDB();
          const setting = getPengaturan(db, session.sekolah_id, session.tahun_ajaran_id);
          setting.aset_grafis[assetKey] = res.dataUrl;
          saveDB(db);

          const imgEl = document.getElementById(`preview-${assetKey}`);
          imgEl.src = res.dataUrl;
          imgEl.classList.remove("hidden");
          infoEl.textContent = `Terkompresi: ${res.originalLabel} → ${res.compressedLabel} (${res.width}×${res.height}px)`;
          showToast(`Aset berhasil dikompresi (${res.compressedLabel}).`);
        } catch (err) {
          infoEl.textContent = err.message || "Gagal memproses gambar.";
        }
      });
    });

    document.querySelectorAll("[data-clear-asset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.clearAsset;
        const db = loadDB();
        const setting = getPengaturan(db, session.sekolah_id, session.tahun_ajaran_id);
        setting.aset_grafis[key] = "";
        saveDB(db);
        const imgEl = document.getElementById(`preview-${key}`);
        imgEl.removeAttribute("src");
        imgEl.classList.add("hidden");
        document.getElementById(`info-${key}`).textContent = "Aset dikosongkan.";
      });
    });
  }

  function initVariableChips() {
    document.querySelectorAll("#tab-redaksi textarea, #tab-redaksi input[type='text']").forEach((el) => {
      el.addEventListener("focus", () => {
        activeTextarea = el;
      });
    });

    document.querySelectorAll("[data-insert-var]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = activeTextarea || document.getElementById("red-p2");
        const token = btn.dataset.insertVar;
        const start = target.selectionStart || target.value.length;
        const end = target.selectionEnd || target.value.length;
        target.value = target.value.slice(0, start) + token + target.value.slice(end);
        target.focus();
        showToast(`Variabel ${token} disisipkan.`);
      });
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    session = requireRole("admin_sekolah");
    if (!session) return;

    // Tombol Back ke Dev jika masuk lewat mode dev, atau ke Portal
    const btnBack = document.getElementById("btn-back-admin");
    if (session.from_dev) {
      btnBack.textContent = "← Kembali ke Dev";
      btnBack.addEventListener("click", () => {
        setSession({ role: "dev", nama: "Developer Sistem Kelulusan" });
        navigateTo("dev-dashboard.html");
      });
    } else {
      btnBack.addEventListener("click", () => navigateTo("index.html"));
    }

    document.getElementById("btn-next-siswa").addEventListener("click", () => navigateTo("admin-siswa.html"));
    document.getElementById("btn-next-siswa-bottom").addEventListener("click", () => navigateTo("admin-siswa.html"));
    document.getElementById("btn-logout").addEventListener("click", () => logout("index.html"));

    document.getElementById("btn-preview-skl").addEventListener("click", () => {
      const db = loadDB();
      const sample = db.siswa_kelulusan.find(
        (s) => s.sekolah_id === session.sekolah_id && s.tahun_ajaran_id === session.tahun_ajaran_id
      );
      if (!sample) {
        showToast("Belum ada data siswa pada tahun ajaran ini untuk dipratinjau.");
        return;
      }
      navigateTo(`pengumuman.html?preview_siswa=${encodeURIComponent(sample.id)}`);
    });

    document.getElementById("admin-ta-select").addEventListener("change", (e) => {
      session.tahun_ajaran_id = e.target.value;
      setSession(session);
      loadFormValues();
      showToast("Tahun Ajaran tampilan diganti.");
    });

    document.getElementById("btn-save-all").addEventListener("click", saveAllSettings);
    document.getElementById("btn-save-all-top").addEventListener("click", saveAllSettings);

    initTabs();
    initAssetUploaders();
    initVariableChips();
    loadFormValues();
  });
})();
