/* ==========================================================================
   Admin Sekolah Dashboard — Pengumuman Kelulusan
   Mendukung Supabase Realtime-Polling + Defensive Fallback,
   Panel Kiri Tetap Gradasi Soft, Animasi Panel Kiri-ke-Kanan,
   Mobile Fixed Header/Footer, Pie 3D, Manajemen Rombel & Siswa Lengkap
   (5 Kartu Statistik, Filter Rombel Dropdown, Ceklis & Hapus Massal,
   Sorting Kolom, Pagination, Toggle Aktif/Non-Aktif, Template .xlsx + Validasi,
   Kolom Password 3-10 Alfanumerik / Auto-Generate 6 Digit, Tempat Lahir,
   dan Tanggal Lahir Format DD/MM/YYYY), Editor Redaksi & Live Preview SKL.
   ========================================================================== */
(function () {
  "use strict";

  const SESSION_KEY = "pk_active_session_v1";
  const THEME_KEY = "pk_admin_theme_v1";
  const SIDEBAR_KEY = "pk_admin_sidebar_collapsed_v1";
  const COOLDOWN_MS = 5 * 60 * 1000; // 5 menit

  const GRAD_CAP_SVG_LARGE = `
    <svg width="84" height="84" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>
    </svg>`;
  const GRAD_CAP_SVG_SMALL = `
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>
    </svg>`;

  const TAB_META = {
    "tab-dashboard": {
      title: "Dashboard Ringkasan",
      sub: "Pemantauan pengumuman kelulusan realtime."
    },
    "tab-jadwal": {
      title: "Setting Jadwal",
      sub: "Atur tanggal, jam buka & tutup, serta zona waktu penayangan pengumuman."
    },
    "tab-redaksi": {
      title: "Redaksi & Logo",
      sub: "Sesuaikan variabel redaksi surat keputusan kelulusan dan unggah kop, logo, stempel, serta tanda tangan."
    },
    "tab-siswa": {
      title: "Rombel & Siswa",
      sub: "Unduh template Excel, unggah data siswa per rombel, dan kelola status kelulusan maupun keaktifan akun."
    },
    "tab-dokumen": {
      title: "Pengaturan Dokumen",
      sub: "Atur ukuran kertas, margin, penempatan elemen surat, pratinjau langsung, dan link unduhan."
    }
  };

  let sbClient = null;
  let session = null;
  let schoolData = null;
  let activeYear = null;
  let settingData = null;
  let rombelList = [];
  let studentList = [];

  // State Tab Rombel & Siswa
  let selectedRombelFilter = "";
  let hasInitializedRombelDefault = false;
  let isStudentSearchMode = false;
  let selectedStudentIds = new Set();
  let studentSortCol = "no";
  let studentSortDir = "asc";
  let studentPageSize = 20;
  let studentCurrentPage = 1;
  let supportsStudentActiveCol = true;
  let supportsStudentBirthCols = true;

  let lastFocusedField = null;
  let clockTimer = null;
  let pollTimer = null;
  let cooldownTimer = null;

  /* ---------- Utilities ---------- */
  function $(id) {
    return document.getElementById(id);
  }

  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg) {
    if (window.AppConfig && typeof window.AppConfig.showToast === "function") {
      window.AppConfig.showToast(msg);
      return;
    }
    let el = document.querySelector(".toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 3400);
  }

  function isUuid(val) {
    return typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);
  }

  function runQueued(fn) {
    if (window.NetQueue && typeof window.NetQueue.run === "function") {
      return window.NetQueue.run(fn);
    }
    return fn();
  }

  /* ---------- Password Generator & Date (DD/MM/YYYY) Validators ---------- */
  /**
   * Generate password otomatis 6 digit:
   * - 3 huruf KAPITAL dulu tanpa huruf O dan I (ABCDEFGHJKLMNPQRSTUVWXYZ)
   * - diikuti 3 angka tanpa 0 dan 1 (23456789)
   */
  function generateAutoStudentPassword() {
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const digits = "23456789";
    let result = "";
    for (let i = 0; i < 3; i++) {
      result += letters.charAt(Math.floor(Math.random() * letters.length));
    }
    for (let i = 0; i < 3; i++) {
      result += digits.charAt(Math.floor(Math.random() * digits.length));
    }
    return result;
  }

  /**
   * Validasi kolom Password siswa:
   * - Boleh kosong (akan digenerate otomatis 6 digit)
   * - Jika diisi: wajib 3 - 10 karakter bebas huruf atau angka ([A-Za-z0-9]{3,10})
   */
  function validateStudentPassword(rawVal) {
    const clean = String(rawVal == null ? "" : rawVal).trim();
    if (!clean) {
      return { ok: true, value: generateAutoStudentPassword(), generated: true };
    }
    if (!/^[A-Za-z0-9]{3,10}$/.test(clean)) {
      return {
        ok: false,
        message: `Password "${clean}" tidak valid (harus 3–10 karakter huruf atau angka tanpa spasi/simbol).`
      };
    }
    return { ok: true, value: clean, generated: false };
  }

  /**
   * Validasi & normalisasi Tanggal Lahir wajib format DD/MM/YYYY
   * Mendukung nilai string "DD/MM/YYYY", objek Date, maupun serial date Excel.
   */
  function validateAndFormatBirthDate(rawVal) {
    if (rawVal == null || String(rawVal).trim() === "") {
      return { ok: true, value: "" };
    }

    let strVal = "";
    if (rawVal instanceof Date && !Number.isNaN(rawVal.getTime())) {
      const dd = String(rawVal.getUTCDate()).padStart(2, "0");
      const mm = String(rawVal.getUTCMonth() + 1).padStart(2, "0");
      const yyyy = String(rawVal.getUTCFullYear());
      strVal = `${dd}/${mm}/${yyyy}`;
    } else if (typeof rawVal === "number" && Number.isFinite(rawVal) && rawVal > 1000 && rawVal < 100000) {
      // Konversi serial date Excel (epoch 1899-12-30)
      const utcMs = Math.round((rawVal - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        const dd = String(d.getUTCDate()).padStart(2, "0");
        const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
        const yyyy = String(d.getUTCFullYear());
        strVal = `${dd}/${mm}/${yyyy}`;
      } else {
        strVal = String(rawVal).trim();
      }
    } else {
      strVal = String(rawVal).trim();
    }

    const match = strVal.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) {
      return {
        ok: false,
        message: `Tanggal Lahir "${strVal}" harus berformat DD/MM/YYYY (contoh: 15/08/2008).`
      };
    }

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);

    if (month < 1 || month > 12 || year < 1950 || year > 2035) {
      return {
        ok: false,
        message: `Tanggal Lahir "${strVal}" tidak valid (bulan/tahun di luar batas wajar).`
      };
    }

    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day < 1 || day > daysInMonth) {
      return {
        ok: false,
        message: `Tanggal Lahir "${strVal}" tidak ada dalam kalender.`
      };
    }

    return { ok: true, value: strVal };
  }

  function formatTtl(tempat, tanggal) {
    const t = String(tempat || "").trim();
    const d = String(tanggal || "").trim();
    if (t && d) return `${t}, ${d}`;
    return t || d || "-";
  }

  function getSupabase() {
    if (sbClient) return sbClient;
    if (window.AppConfig && typeof window.AppConfig.getSupabaseClient === "function") {
      sbClient = window.AppConfig.getSupabaseClient();
      if (sbClient) return sbClient;
    }
    if (window.supabaseClient) {
      sbClient = window.supabaseClient;
      return sbClient;
    }
    const url = window.AppConfig?.SUPABASE_URL || window.SUPABASE_URL;
    const key = window.AppConfig?.SUPABASE_ANON_KEY || window.SUPABASE_ANON_KEY;
    if (url && key && window.supabase && typeof window.supabase.createClient === "function") {
      sbClient = window.supabase.createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
    }
    return sbClient;
  }

  function resolveSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.role === "admin_sekolah" || parsed.school_id || parsed.sekolah_id)) {
          if (window.AppAuth && typeof window.AppAuth.setSession === "function") {
            window.AppAuth.setSession(parsed);
          }
          return parsed;
        }
      }
    } catch (_) {}

    if (window.AppAuth && typeof window.AppAuth.requireRole === "function") {
      return window.AppAuth.requireRole("admin_sekolah");
    }
    window.location.href = "index.html";
    return null;
  }

  /* ---------- Theme & Sidebar ---------- */
  function applyTheme(theme) {
    const clean = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", clean);
    try {
      localStorage.setItem(THEME_KEY, clean);
      localStorage.setItem("theme", clean);
    } catch (_) {}

    document.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-set-theme") === clean);
    });
  }

  function initThemeAndSidebar() {
    let savedTheme = "light";
    try {
      savedTheme = localStorage.getItem(THEME_KEY) || localStorage.getItem("theme") || "light";
    } catch (_) {}
    applyTheme(savedTheme);

    document.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.getAttribute("data-set-theme")));
    });

    const mobThemeBtn = $("btn-mob-theme");
    if (mobThemeBtn) {
      mobThemeBtn.addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme");
        applyTheme(cur === "dark" ? "light" : "dark");
      });
    }

    const shell = $("admin-shell");
    const toggleBtn = $("btn-toggle-sidebar");
    try {
      if (localStorage.getItem(SIDEBAR_KEY) === "1" && shell) {
        shell.classList.add("sidebar-collapsed");
      }
    } catch (_) {}

    if (toggleBtn && shell) {
      toggleBtn.addEventListener("click", () => {
        shell.classList.toggle("sidebar-collapsed");
        try {
          localStorage.setItem(SIDEBAR_KEY, shell.classList.contains("sidebar-collapsed") ? "1" : "0");
        } catch (_) {}
      });
    }
  }

  /* ---------- Navigation ---------- */
  function switchTab(tabId) {
    if (!TAB_META[tabId]) tabId = "tab-dashboard";

    document.querySelectorAll(".admin-tab-panel").forEach((sec) => {
      const isTarget = sec.id === tabId;
      if (isTarget) {
        sec.classList.add("hidden");
        void sec.offsetWidth;
        sec.classList.remove("hidden");
      } else {
        sec.classList.add("hidden");
      }
    });

    document.querySelectorAll("[data-nav-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-nav-tab") === tabId);
    });

    const meta = TAB_META[tabId];
    if ($("desk-page-title")) $("desk-page-title").textContent = meta.title;
    if ($("desk-page-sub")) $("desk-page-sub").textContent = meta.sub;

    if (tabId === "tab-dashboard") {
      draw3DPieChart();
    } else if (tabId === "tab-siswa") {
      renderStudentStats();
      renderRombelFilterDropdown();
      renderStudentTable();
    } else if (tabId === "tab-dokumen") {
      renderLiveDocumentPreview();
    }
  }

  function initNavigation() {
    document.querySelectorAll("[data-nav-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchTab(btn.getAttribute("data-nav-tab"));
      });
    });
    switchTab("tab-dashboard");
  }

  /* ---------- Default Redaksi & Settings ---------- */
  function defaultSettingObj(schoolId, yearId) {
    return {
      school_id: schoolId,
      academic_year_id: yearId,
      waktu_buka: new Date(Date.now() + 86400000).toISOString(),
      waktu_tutup: new Date(Date.now() + 30 * 86400000).toISOString(),
      zona_waktu: "WIB",
      tampilkan_nilai: false,
      mode_download: "print_client",
      link_download_umum: "",
      aset_grafis: {
        kop: "",
        logo_sekolah: "",
        logo_daerah: "",
        stempel: "",
        ttd_ks: ""
      },
      template_redaksi: {
        pakai_kop: "kop_teks_logo",
        kop_teks: "PEMERINTAH PROVINSI / KABUPATEN\nDINAS PENDIDIKAN\n" + (schoolData?.name || "SEKOLAH").toUpperCase(),
        judul: "SURAT KETERANGAN KELULUSAN",
        nomor_surat: "421.3/101/SKL/{{tahun_ajaran}}",
        paragraf_1a: "Yang bertanda tangan di bawah ini Kepala {{nama_sekolah}} menerangkan bahwa:",
        paragraf_1b: "Berdasarkan hasil rapat dewan guru tentang penetapan kelulusan peserta didik Tahun Ajaran {{tahun_ajaran}}, dengan ini menyatakan bahwa peserta didik:",
        blok_data_siswa: ["nama", "nis", "nisn", "rombel", "jurusan", "status_lulus"],
        paragraf_2a: "Dinyatakan {{status_lulus}} dari satuan pendidikan pada Tahun Ajaran {{tahun_ajaran}}.",
        paragraf_2b: "Surat Keterangan Kelulusan ini bersifat sementara dan berlaku sampai diterbitkannya Ijazah asli.",
        penutup: "Demikian surat keterangan ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.",
        kata_lulus: "SELAMAT! Anda dinyatakan LULUS. Teruslah belajar, berkarya, dan raih cita-cita terbaik.",
        kata_tidak_lulus: "Tetap semangat. Silakan menghubungi wali kelas atau bagian kurikulum sekolah untuk informasi tindak lanjut.",
        nama_ks: "Drs. H. Ahmad Fauzi, M.Pd.",
        nip_ks: "19700512 199802 1 003",
        jabatan_ks: "Kepala Sekolah",
        kota_surat: "Jakarta",
        tanggal_surat: "2 Juni 2026"
      },
      config_cetak: {
        ukuran_kertas: "A4",
        margin_atas: 16,
        margin_bawah: 16,
        margin_kiri: 18,
        margin_kanan: 18,
        ukuran_font: 12,
        posisi_logo: "kiri_kanan",
        tampilkan_kop: true,
        posisi_ttd: "kanan",
        tampilkan_stempel: true,
        links_eksternal: []
      }
    };
  }

  function ensureSettingReady() {
    if (!settingData) {
      const schoolId = schoolData?.id || session?.school_id || session?.sekolah_id || null;
      settingData = defaultSettingObj(schoolId, activeYear?.id || null);
    }
    if (!settingData.aset_grafis) settingData.aset_grafis = {};
    if (!settingData.template_redaksi) settingData.template_redaksi = {};
    if (!settingData.config_cetak) settingData.config_cetak = { links_eksternal: [] };
    return settingData;
  }

  /* ---------- Load Data (Supabase Primary + LocalStorage Fallback) ---------- */
  async function loadAllData(silent) {
    const sb = getSupabase();
    const schoolId = session.school_id || session.sekolah_id;
    ensureSettingReady();

    if (sb && isUuid(schoolId)) {
      try {
        const resSchool = await runQueued(() => sb.from("schools").select("*").eq("id", schoolId).maybeSingle());
        if (resSchool.error) throw resSchool.error;
        if (!resSchool.data) {
          if (!silent) toast("Data sekolah tidak ditemukan di database.");
          return;
        }
        schoolData = resSchool.data;

        const resTa = await runQueued(() =>
          sb
            .from("academic_years")
            .select("*")
            .eq("school_id", schoolId)
            .eq("is_active", true)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle()
        );

        if (resTa.error) throw resTa.error;

        if (resTa.data) {
          activeYear = resTa.data;
        } else {
          const resAnyTa = await runQueued(() =>
            sb
              .from("academic_years")
              .select("*")
              .eq("school_id", schoolId)
              .order("name", { ascending: false })
              .limit(1)
              .maybeSingle()
          );
          if (resAnyTa.error) throw resAnyTa.error;
          activeYear = resAnyTa.data || { id: null, name: schoolData.tahun_pelajaran || "2026/2027", is_active: true };
        }

        let settingRow = null;
        if (activeYear && activeYear.id) {
          const resSet = await runQueued(() =>
            sb
              .from("announcement_settings")
              .select("*")
              .eq("school_id", schoolId)
              .eq("academic_year_id", activeYear.id)
              .maybeSingle()
          );
          if (resSet.error) throw resSet.error;
          settingRow = resSet.data;
        }

        const defSet = defaultSettingObj(schoolId, activeYear?.id || null);
        if (settingRow) {
          settingData = {
            ...defSet,
            ...settingRow,
            aset_grafis: { ...defSet.aset_grafis, ...(settingRow.aset_grafis || {}) },
            template_redaksi: { ...defSet.template_redaksi, ...(settingRow.template_redaksi || {}) },
            config_cetak: { ...defSet.config_cetak, ...(settingRow.config_cetak || {}) }
          };
        } else {
          settingData = defSet;
        }

        if (activeYear && activeYear.id) {
          const [resRombels, resStudents] = await Promise.all([
            runQueued(() =>
              sb.from("rombels").select("*").eq("school_id", schoolId).eq("academic_year_id", activeYear.id).order("name")
            ),
            runQueued(() =>
              sb.from("students").select("*").eq("school_id", schoolId).eq("academic_year_id", activeYear.id).order("nama_siswa")
            )
          ]);
          if (resRombels.error) throw resRombels.error;
          if (resStudents.error) throw resStudents.error;

          rombelList = resRombels.data || [];
          const rombelMap = Object.fromEntries(rombelList.map((r) => [r.id, r]));
          studentList = (resStudents.data || []).map((st, i) => {
            const r = rombelMap[st.rombel_id] || {};
            const extraBio = (st.data_nilai && typeof st.data_nilai === "object" && st.data_nilai._bio) || {};
            return {
              ...st,
              _origIdx: i + 1,
              is_active: st.is_active !== false,
              rombel_nama: r.name || st.rombel_nama || "-",
              jurusan: r.jurusan || st.jurusan || "-",
              tempat_lahir: st.tempat_lahir != null ? st.tempat_lahir : (extraBio.tempat_lahir || ""),
              tanggal_lahir: st.tanggal_lahir != null ? st.tanggal_lahir : (extraBio.tanggal_lahir || ""),
              password_siswa: st.token_akses || st.password || ""
            };
          });
        } else {
          rombelList = [];
          studentList = [];
        }

        const validIds = new Set(studentList.map((s) => String(s.id)));
        selectedStudentIds = new Set([...selectedStudentIds].filter((id) => validIds.has(id)));

        hydrateUI();
        if (!silent) draw3DPieChart();
        return;
      } catch (err) {
        console.error("Gagal memuat data dari Supabase:", err);
        if (!silent) {
          toast("Gagal memuat data dari server: " + (err.message || err));
        }
      }
    }

    // Fallback Mode Lokal
    if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
      const db = window.AppConfig.loadDB();
      const s = db.schools.find((x) => x.id === schoolId) || db.schools[0];
      if (!s) return;
      schoolData = {
        id: s.id,
        name: s.nama_sekolah,
        tingkat: s.jenjang,
        access_code: s.kode_akses,
        max_rombel: s.kuota_rombel || 20,
        admin_name: session.nama_admin || "Admin Sekolah"
      };
      activeYear = db.academic_years.find((y) => y.school_id === s.id && y.is_active) || { id: "ta-local", name: "2026/2027", is_active: true };
      const rawSet = window.AppConfig.getPengaturan(db, s.id, activeYear.id);
      const defSet = defaultSettingObj(s.id, activeYear.id);
      settingData = {
        ...defSet,
        ...rawSet,
        aset_grafis: { ...defSet.aset_grafis, ...(rawSet.aset_grafis || {}) },
        template_redaksi: { ...defSet.template_redaksi, ...(rawSet.template_redaksi || {}) },
        config_cetak: { ...defSet.config_cetak, ...(rawSet.config_cetak || {}) }
      };
      rombelList = db.rombels.filter((r) => r.school_id === s.id && r.academic_year_id === activeYear.id);
      const rMap = Object.fromEntries(rombelList.map((r) => [r.id, r]));
      studentList = db.students
        .filter((st) => st.school_id === s.id && st.academic_year_id === activeYear.id)
        .map((st, i) => ({
          ...st,
          _origIdx: i + 1,
          is_active: st.is_active !== false,
          rombel_nama: rMap[st.rombel_id]?.name || rMap[st.rombel_id]?.nama_rombel || "-",
          jurusan: rMap[st.rombel_id]?.jurusan || "-",
          tempat_lahir: st.tempat_lahir || "",
          tanggal_lahir: st.tanggal_lahir || "",
          password_siswa: st.token_akses || st.password || ""
        }));

      const validIds = new Set(studentList.map((st) => String(st.id)));
      selectedStudentIds = new Set([...selectedStudentIds].filter((id) => validIds.has(id)));

      hydrateUI();
      if (!silent) draw3DPieChart();
    } else if (!schoolData && session) {
      schoolData = {
        id: schoolId || "local-school",
        name: session.nama_sekolah || session.school_name || "Admin Sekolah",
        tingkat: session.tingkat || session.jenjang || "-",
        access_code: session.kode_akses || session.access_code || "------",
        admin_name: session.nama_admin || "Admin Sekolah"
      };
      activeYear = { id: null, name: "2026/2027", is_active: true };
      ensureSettingReady();
      hydrateUI();
    }
  }

  /* ---------- Hydrate All UI Sections ---------- */
  function hydrateUI() {
    if (!schoolData || !settingData) return;

    const schoolName = schoolData.name || schoolData.nama_sekolah || "Sekolah";
    const taName = activeYear?.name || "2026/2027";
    const code = (schoolData.access_code || "------").toUpperCase();
    const adminName = session?.nama_admin || schoolData.admin_name || "Admin Sekolah";

    if ($("sidebar-school-name")) $("sidebar-school-name").textContent = schoolName;
    if ($("mob-school-name")) $("mob-school-name").textContent = schoolName;
    if ($("sidebar-ta-text")) $("sidebar-ta-text").textContent = "TA " + taName;
    if ($("mob-ta-badge")) $("mob-ta-badge").textContent = "TA " + taName + " • Kode " + code;
    if ($("sidebar-code-display")) $("sidebar-code-display").textContent = code;
    if ($("sidebar-admin-name")) $("sidebar-admin-name").textContent = adminName;
    if ($("sidebar-admin-sub")) $("sidebar-admin-sub").textContent = "Admin • Jenjang " + (schoolData.tingkat || "-");
    if ($("sidebar-admin-avatar")) {
      const initials = adminName.split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "AS";
      $("sidebar-admin-avatar").textContent = initials;
    }

    if ($("modal-dev-school")) $("modal-dev-school").textContent = schoolName;
    if ($("modal-dev-ta")) $("modal-dev-ta").textContent = taName;
    if ($("modal-dev-code")) $("modal-dev-code").textContent = code;

    const baseUrl = window.location.href.replace(/admin-dashboard\.html.*$/i, "index.html");
    if ($("portal-direct-url")) $("portal-direct-url").value = `${baseUrl}?kode=${encodeURIComponent(code)}`;

    updateSchoolLogoDisplay(settingData.aset_grafis?.logo_sekolah || "");
    updateCooldownUI();
    renderDashboardStatsAndLogs();
    hydrateJadwalForm();
    hydrateRedaksiForm();
    renderStudentStats();
    renderRombelFilterDropdown();
    renderStudentTable();
    hydrateDokumenForm();
  }

  function updateSchoolLogoDisplay(logoDataUrl) {
    const deskCircle = $("sidebar-logo-circle");
    const mobCircle = $("mob-logo-box");
    if (logoDataUrl) {
      if (deskCircle) deskCircle.innerHTML = `<img src="${escHtml(logoDataUrl)}" alt="Logo Sekolah">`;
      if (mobCircle) mobCircle.innerHTML = `<img src="${escHtml(logoDataUrl)}" alt="Logo Sekolah">`;
    } else {
      if (deskCircle) deskCircle.innerHTML = GRAD_CAP_SVG_LARGE;
      if (mobCircle) mobCircle.innerHTML = GRAD_CAP_SVG_SMALL;
    }
  }

  /* ---------- Custom 6-Char Access Code ---------- */
  function getCooldownRemainingMs() {
    const localKey = `pk_code_cd_${schoolData?.id || "default"}`;
    let dbTs = schoolData?.access_code_updated_at ? new Date(schoolData.access_code_updated_at).getTime() : 0;
    let locTs = 0;
    try {
      locTs = Number(localStorage.getItem(localKey) || 0);
    } catch (_) {}
    const latest = Math.max(dbTs || 0, locTs || 0);
    if (!latest) return 0;
    const rem = latest + COOLDOWN_MS - Date.now();
    return rem > 0 ? rem : 0;
  }

  function updateCooldownUI() {
    clearInterval(cooldownTimer);
    const editBtn = $("btn-edit-code");
    const cdLabel = $("sidebar-code-cooldown");
    const editForm = $("sidebar-code-edit-form");

    function tickCooldown() {
      const rem = getCooldownRemainingMs();
      if (rem > 0) {
        const totalSec = Math.ceil(rem / 1000);
        const mm = String(Math.floor(totalSec / 60)).padStart(2, "0");
        const ss = String(totalSec % 60).padStart(2, "0");
        if (editBtn) editBtn.disabled = true;
        if (editForm) editForm.classList.add("hidden");
        if (cdLabel) {
          cdLabel.classList.remove("hidden");
          cdLabel.textContent = `Terkunci sementara (${mm}:${ss})`;
        }
      } else {
        if (editBtn) editBtn.disabled = false;
        if (cdLabel) cdLabel.classList.add("hidden");
        clearInterval(cooldownTimer);
      }
    }

    tickCooldown();
    if (getCooldownRemainingMs() > 0) {
      cooldownTimer = setInterval(tickCooldown, 1000);
    }
  }

  function initAccessCodeControls() {
    const copyBtn = $("btn-copy-code");
    const editBtn = $("btn-edit-code");
    const cancelBtn = $("btn-cancel-code");
    const saveBtn = $("btn-save-code");
    const inputCode = $("input-new-code");
    const editForm = $("sidebar-code-edit-form");

    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        const code = $("sidebar-code-display")?.textContent || "";
        navigator.clipboard?.writeText(code);
        toast("Kode akses " + code + " berhasil disalin.");
      });
    }

    if (inputCode) {
      inputCode.addEventListener("input", () => {
        inputCode.value = inputCode.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      });
    }

    if (editBtn && editForm) {
      editBtn.addEventListener("click", () => {
        if (getCooldownRemainingMs() > 0) {
          toast("Harap tunggu hingga masa jeda 5 menit berakhir.");
          return;
        }
        editForm.classList.toggle("hidden");
        if (!editForm.classList.contains("hidden") && inputCode) {
          inputCode.value = (schoolData?.access_code || "").toUpperCase();
          inputCode.focus();
        }
      });
    }

    if (cancelBtn && editForm) {
      cancelBtn.addEventListener("click", () => editForm.classList.add("hidden"));
    }

    if (saveBtn && inputCode) {
      saveBtn.addEventListener("click", async () => {
        if (!schoolData) {
          toast("Data sekolah belum termuat.");
          return;
        }
        if (getCooldownRemainingMs() > 0) {
          toast("Kode akses sedang dalam masa jeda 5 menit.");
          return;
        }
        const newCode = inputCode.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (newCode.length !== 6) {
          toast("Kode akses wajib tepat 6 karakter huruf atau angka.");
          return;
        }
        if (newCode === (schoolData?.access_code || "").toUpperCase()) {
          editForm?.classList.add("hidden");
          toast("Kode akses tidak berubah.");
          return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = "Menyimpan...";

        try {
          const sb = getSupabase();
          const nowIso = new Date().toISOString();

          if (sb && isUuid(schoolData.id)) {
            const rpcRes = await runQueued(() =>
              sb.rpc("update_school_access_code", {
                p_school_id: schoolData.id,
                p_new_code: newCode
              })
            );

            if (!rpcRes.error && rpcRes.data) {
              if (!rpcRes.data.ok) {
                toast(rpcRes.data.message || "Gagal mengubah kode akses.");
                saveBtn.disabled = false;
                saveBtn.textContent = "Simpan";
                return;
              }
              schoolData.access_code = rpcRes.data.access_code || newCode;
              schoolData.access_code_updated_at = rpcRes.data.access_code_updated_at || nowIso;
            } else {
              const dupCheck = await runQueued(() =>
                sb
                  .from("schools")
                  .select("id")
                  .ilike("access_code", newCode)
                  .neq("id", schoolData.id)
                  .limit(1)
              );

              if (dupCheck.data && dupCheck.data.length > 0) {
                toast(`Kode akses "${newCode}" sudah digunakan sekolah lain.`);
                saveBtn.disabled = false;
                saveBtn.textContent = "Simpan";
                return;
              }

              const upd = await runQueued(() =>
                sb
                  .from("schools")
                  .update({ access_code: newCode, access_code_updated_at: nowIso })
                  .eq("id", schoolData.id)
              );
              if (upd.error) throw upd.error;
              schoolData.access_code = newCode;
              schoolData.access_code_updated_at = nowIso;
            }
          } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
            const db = window.AppConfig.loadDB();
            const exists = db.schools.some(
              (s) => s.id !== schoolData.id && (s.kode_akses || "").toUpperCase() === newCode
            );
            if (exists) {
              toast(`Kode akses "${newCode}" sudah digunakan sekolah lain.`);
              saveBtn.disabled = false;
              saveBtn.textContent = "Simpan";
              return;
            }
            const target = db.schools.find((s) => s.id === schoolData.id);
            if (target) target.kode_akses = newCode;
            window.AppConfig.saveDB(db);
            schoolData.access_code = newCode;
            schoolData.access_code_updated_at = nowIso;
          }

          try {
            localStorage.setItem(`pk_code_cd_${schoolData.id}`, String(Date.now()));
          } catch (_) {}

          editForm?.classList.add("hidden");
          hydrateUI();
          toast("Kode akses baru (" + newCode + ") tersimpan! Jeda ubah 5 menit aktif.");
        } catch (err) {
          toast("Gagal menyimpan kode akses: " + (err.message || err));
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = "Simpan";
        }
      });
    }
  }

  /* ---------- Dashboard Clock, Schedule, Countdown, 3D Pie & Check Logs ---------- */
  function formatIndoDateTime(isoStr, zona) {
    if (!isoStr) return "-";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "-";
    const opts = {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    };
    return d.toLocaleString("id-ID", opts).replace(/\./g, ":") + " " + (zona || "WIB");
  }

  function startRealtimeClock() {
    clearInterval(clockTimer);

    function tick() {
      const now = new Date();
      const zona = settingData?.zona_waktu || "WIB";

      const dateText = now.toLocaleDateString("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      });
      const timeText = now.toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }).replace(/\./g, ":");

      if ($("dash-now-date")) $("dash-now-date").textContent = dateText;
      if ($("dash-now-time")) $("dash-now-time").textContent = timeText;
      if ($("dash-now-tz")) $("dash-now-tz").textContent = zona;

      const tBuka = settingData?.waktu_buka ? new Date(settingData.waktu_buka).getTime() : 0;
      const tTutup = settingData?.waktu_tutup ? new Date(settingData.waktu_tutup).getTime() : 0;
      const nowMs = now.getTime();

      if ($("dash-sched-buka")) $("dash-sched-buka").textContent = formatIndoDateTime(settingData?.waktu_buka, zona);
      if ($("dash-sched-tutup")) $("dash-sched-tutup").textContent = formatIndoDateTime(settingData?.waktu_tutup, zona);

      let diff = 0;
      let statusLabel = "Hitung Mundur Menuju Jadwal Buka";
      let badgeText = "Belum Dibuka";
      let badgeClass = "badge badge-gold";

      if (tBuka && nowMs < tBuka) {
        diff = tBuka - nowMs;
        statusLabel = "Hitung Mundur Menuju Pembukaan";
        badgeText = "Terjadwal";
        badgeClass = "badge badge-gold";
      } else if (tTutup && nowMs <= tTutup) {
        diff = tTutup - nowMs;
        statusLabel = "Pengumuman Sedang Dibuka (Sisa Waktu)";
        badgeText = "Aktif Dibuka";
        badgeClass = "badge badge-success";
      } else if (tTutup && nowMs > tTutup) {
        diff = 0;
        statusLabel = "Masa Tayang Pengumuman Telah Berakhir";
        badgeText = "Ditutup";
        badgeClass = "badge badge-danger";
      }

      if ($("dash-cd-status-label")) $("dash-cd-status-label").textContent = statusLabel;
      if ($("dash-cd-badge")) {
        $("dash-cd-badge").textContent = badgeText;
        $("dash-cd-badge").className = badgeClass;
      }

      const totalSec = Math.max(0, Math.floor(diff / 1000));
      const d = Math.floor(totalSec / 86400);
      const h = Math.floor((totalSec % 86400) / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;

      if ($("cd-days")) $("cd-days").textContent = String(d).padStart(2, "0");
      if ($("cd-hours")) $("cd-hours").textContent = String(h).padStart(2, "0");
      if ($("cd-mins")) $("cd-mins").textContent = String(m).padStart(2, "0");
      if ($("cd-secs")) $("cd-secs").textContent = String(s).padStart(2, "0");
    }

    tick();
    clockTimer = setInterval(tick, 1000);
  }

  function renderDashboardStatsAndLogs() {
    const activeStudents = studentList.filter((s) => s.is_active !== false);
    const total = activeStudents.length;
    const lulus = activeStudents.filter((s) => (s.status_lulus || "").toUpperCase() === "LULUS").length;
    const tidakLulus = activeStudents.filter((s) => (s.status_lulus || "").toUpperCase() === "TIDAK LULUS").length;

    const uniqueRombelNames = new Set(
      [
        ...rombelList.map((r) => r.name || r.nama_rombel),
        ...studentList.map((s) => s.rombel_nama)
      ].filter((x) => x && x !== "-")
    );

    if ($("st-siswa")) $("st-siswa").textContent = total.toLocaleString("id-ID");
    if ($("st-lulus")) $("st-lulus").textContent = lulus.toLocaleString("id-ID");
    if ($("st-tidak")) $("st-tidak").textContent = tidakLulus.toLocaleString("id-ID");
    if ($("st-rombel")) $("st-rombel").textContent = uniqueRombelNames.size.toLocaleString("id-ID");

    const checkedStudents = activeStudents
      .filter((s) => Boolean(s.checked_at))
      .sort((a, b) => new Date(b.checked_at).getTime() - new Date(a.checked_at).getTime());

    const checkedCount = checkedStudents.length;
    const uncheckedCount = Math.max(0, total - checkedCount);
    const checkedPct = total > 0 ? Math.round((checkedCount / total) * 100) : 0;
    const uncheckedPct = total > 0 ? 100 - checkedPct : 0;

    if ($("pie-checked-count")) $("pie-checked-count").textContent = checkedCount.toLocaleString("id-ID");
    if ($("pie-checked-pct")) $("pie-checked-pct").textContent = checkedPct + "%";
    if ($("pie-unchecked-count")) $("pie-unchecked-count").textContent = uncheckedCount.toLocaleString("id-ID");
    if ($("pie-unchecked-pct")) $("pie-unchecked-pct").textContent = uncheckedPct + "%";
    if ($("check-log-count-badge")) $("check-log-count-badge").textContent = `${checkedCount} Tercatat`;

    draw3DPieChart(checkedCount, uncheckedCount);
    renderCheckLogTable(checkedStudents);
  }

  function renderCheckLogTable(checkedStudentsInput) {
    const tbody = $("tbody-check-log");
    if (!tbody) return;

    const query = ($("search-check-log")?.value || "").trim().toLowerCase();
    const baseList = checkedStudentsInput || studentList
      .filter((s) => s.is_active !== false && Boolean(s.checked_at))
      .sort((a, b) => new Date(b.checked_at).getTime() - new Date(a.checked_at).getTime());

    const filtered = baseList.filter((s) => {
      if (!query) return true;
      return (
        (s.rombel_nama || "").toLowerCase().includes(query) ||
        (s.nama_siswa || "").toLowerCase().includes(query) ||
        (s.nis || "").toLowerCase().includes(query)
      );
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:22px;">Belum ada siswa yang tercatat mengecek kelulusan.</td></tr>`;
      return;
    }

    const zona = settingData?.zona_waktu || "WIB";
    tbody.innerHTML = filtered
      .slice(0, 100)
      .map((s) => {
        const stUpper = (s.status_lulus || "LULUS").toUpperCase();
        const badgeCls = stUpper === "LULUS" ? "badge-success" : stUpper === "TIDAK LULUS" ? "badge-danger" : "badge-gold";
        const d = new Date(s.checked_at);
        const timeStr = Number.isNaN(d.getTime())
          ? "-"
          : d.toLocaleString("id-ID", {
              day: "2-digit",
              month: "short",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              hour12: false
            }).replace(/\./g, ":") + " " + zona;

        return `
          <tr>
            <td><strong>${escHtml(s.rombel_nama || "-")}</strong></td>
            <td>${escHtml(s.nama_siswa || "-")}</td>
            <td class="tabular">${escHtml(s.nis || "-")}</td>
            <td><span class="badge ${badgeCls}">${escHtml(stUpper)}</span></td>
            <td class="tabular">${escHtml(timeStr)}</td>
          </tr>`;
      })
      .join("");
  }

  /* ---------- Custom HTML5 Canvas 3D Extruded Pie Chart ---------- */
  function draw3DPieChart(checkedArg, uncheckedArg) {
    const canvas = $("pie3d-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cssW = 320;
    const cssH = 205;
    if (canvas.width !== cssW * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const activeStudents = studentList.filter((s) => s.is_active !== false);
    const total = activeStudents.length;
    const checked = typeof checkedArg === "number" ? checkedArg : activeStudents.filter((s) => Boolean(s.checked_at)).length;
    const unchecked = typeof uncheckedArg === "number" ? uncheckedArg : Math.max(0, total - checked);

    const cx = cssW / 2;
    const cy = 92;
    const rx = 112;
    const ry = 62;
    const depth = 22;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy + depth + 8, rx * 0.96, ry * 0.9, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 34, 56, 0.16)";
    ctx.fill();
    ctx.restore();

    if (total === 0) {
      for (let z = depth; z >= 1; z--) {
        ctx.beginPath();
        ctx.ellipse(cx, cy + z, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#94a3b8";
        ctx.fill();
      }
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#cbd5e1";
      ctx.fill();
      ctx.fillStyle = "#334155";
      ctx.font = "700 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Belum ada data siswa", cx, cy + 4);
      return;
    }

    const checkedPct = Math.round((checked / total) * 100);
    const uncheckedPct = 100 - checkedPct;

    const slices = [
      {
        value: checked,
        topColor: "#289b8b",
        sideColor: "#186358",
        label: checkedPct + "%"
      },
      {
        value: unchecked,
        topColor: "#f0b929",
        sideColor: "#b58410",
        label: uncheckedPct + "%"
      }
    ].filter((s) => s.value > 0);

    let startAngle = -Math.PI * 0.65;

    for (let z = depth; z >= 1; z--) {
      let a0 = startAngle;
      for (const sl of slices) {
        const sweep = (sl.value / total) * Math.PI * 2;
        const a1 = a0 + sweep;
        ctx.beginPath();
        ctx.moveTo(cx, cy + z);
        ctx.ellipse(cx, cy + z, rx, ry, 0, a0, a1);
        ctx.closePath();
        ctx.fillStyle = sl.sideColor;
        ctx.fill();
        a0 = a1;
      }
    }

    let a0 = startAngle;
    for (const sl of slices) {
      const sweep = (sl.value / total) * Math.PI * 2;
      const a1 = a0 + sweep;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.ellipse(cx, cy, rx, ry, 0, a0, a1);
      ctx.closePath();
      ctx.fillStyle = sl.topColor;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(255,255,255,0.65)";
      ctx.stroke();

      const mid = a0 + sweep / 2;
      const lx = cx + Math.cos(mid) * (rx * 0.56);
      const ly = cy + Math.sin(mid) * (ry * 0.56) + 4;
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(sl.label, lx, ly);

      a0 = a1;
    }
  }

  /* ---------- Tab 2: Setting Jadwal ---------- */
  function isoToLocalParts(isoStr, zona) {
    const offsetMap = { WIB: 7, WITA: 8, WIT: 9 };
    const offHours = offsetMap[zona] || 7;
    const d = isoStr ? new Date(isoStr) : new Date();
    if (Number.isNaN(d.getTime())) return { date: "", time: "08:00" };
    const shifted = new Date(d.getTime() + offHours * 3600000);
    const yyyy = shifted.getUTCFullYear();
    const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(shifted.getUTCDate()).padStart(2, "0");
    const hh = String(shifted.getUTCHours()).padStart(2, "0");
    const min = String(shifted.getUTCMinutes()).padStart(2, "0");
    return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:${min}` };
  }

  function localPartsToIso(dateStr, timeStr, zona) {
    const offsetSuffix = { WIB: "+07:00", WITA: "+08:00", WIT: "+09:00" }[zona] || "+07:00";
    if (!dateStr) return new Date().toISOString();
    const cleanTime = timeStr || "00:00";
    const parsed = new Date(`${dateStr}T${cleanTime}:00${offsetSuffix}`);
    return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  }

  function hydrateJadwalForm() {
    ensureSettingReady();
    const zona = settingData.zona_waktu || "WIB";
    const pBuka = isoToLocalParts(settingData.waktu_buka, zona);
    const pTutup = isoToLocalParts(settingData.waktu_tutup, zona);

    if ($("cfg-tgl-buka")) $("cfg-tgl-buka").value = pBuka.date;
    if ($("cfg-jam-buka")) $("cfg-jam-buka").value = pBuka.time;
    if ($("cfg-tgl-tutup")) $("cfg-tgl-tutup").value = pTutup.date;
    if ($("cfg-jam-tutup")) $("cfg-jam-tutup").value = pTutup.time;
    if ($("cfg-zona")) $("cfg-zona").value = zona;
  }

  function collectJadwalFromForm() {
    ensureSettingReady();
    const zona = $("cfg-zona")?.value || "WIB";
    const tglBuka = $("cfg-tgl-buka")?.value;
    const jamBuka = $("cfg-jam-buka")?.value;
    const tglTutup = $("cfg-tgl-tutup")?.value;
    const jamTutup = $("cfg-jam-tutup")?.value;

    settingData.zona_waktu = zona;
    if (tglBuka) settingData.waktu_buka = localPartsToIso(tglBuka, jamBuka, zona);
    if (tglTutup) settingData.waktu_tutup = localPartsToIso(tglTutup, jamTutup, zona);
  }

  /* ---------- Tab 3: Redaksi & Logo ---------- */
  function hydrateRedaksiForm() {
    ensureSettingReady();
    const r = settingData.template_redaksi || {};
    const a = settingData.aset_grafis || {};

    if ($("red-pakai-kop")) $("red-pakai-kop").value = r.pakai_kop || "kop_teks_logo";
    if ($("red-kop-teks")) $("red-kop-teks").value = r.kop_teks || r.header_instansi || "";
    if ($("red-judul")) $("red-judul").value = r.judul || "";
    if ($("red-nomor")) $("red-nomor").value = r.nomor_surat || "";
    if ($("red-p1a")) $("red-p1a").value = r.paragraf_1a || r.paragraf_pembuka || "";
    if ($("red-p1b")) $("red-p1b").value = r.paragraf_1b || "";
    if ($("red-p2a")) $("red-p2a").value = r.paragraf_2a || r.paragraf_isi || "";
    if ($("red-p2b")) $("red-p2b").value = r.paragraf_2b || "";
    if ($("red-penutup")) $("red-penutup").value = r.penutup || r.paragraf_penutup || "";
    if ($("red-kata-lulus")) $("red-kata-lulus").value = r.kata_lulus || r.pesan_lulus || "";
    if ($("red-kata-tidak")) $("red-kata-tidak").value = r.kata_tidak_lulus || r.pesan_tidak_lulus || "";
    if ($("red-nama-ks")) $("red-nama-ks").value = r.nama_ks || "";
    if ($("red-nip-ks")) $("red-nip-ks").value = r.nip_ks || "";
    if ($("red-jabatan-ks")) $("red-jabatan-ks").value = r.jabatan_ks || "Kepala Sekolah";
    if ($("red-kota")) $("red-kota").value = r.kota_surat || "";
    if ($("red-tgl")) $("red-tgl").value = r.tanggal_surat || "";
    if ($("cfg-tampil-nilai")) $("cfg-tampil-nilai").checked = Boolean(settingData.tampilkan_nilai);

    const activeBio = Array.isArray(r.blok_data_siswa) ? r.blok_data_siswa : ["nama", "nis", "nisn", "rombel", "jurusan", "status_lulus"];
    document.querySelectorAll(".bio-field-chk").forEach((chk) => {
      chk.checked = activeBio.includes(chk.value);
    });

    ["kop", "logo_sekolah", "logo_daerah", "stempel", "ttd_ks"].forEach((key) => {
      refreshAssetPreview(key, a[key] || "");
    });
  }

  function refreshAssetPreview(key, dataUrl) {
    const img = $("preview-" + key);
    const info = $("info-" + key);
    if (!img) return;
    if (dataUrl) {
      img.src = dataUrl;
      img.classList.remove("hidden");
      if (info) {
        const kb = Math.round((dataUrl.length * 3) / 4 / 1024);
        info.textContent = `Tersimpan (~${kb} KB)`;
      }
    } else {
      img.removeAttribute("src");
      img.classList.add("hidden");
      if (info) {
        info.textContent = key === "logo_sekolah" ? "Default memakai ikon topi wisuda." : "Belum ada gambar.";
      }
    }
  }

  function collectRedaksiFromForm() {
    ensureSettingReady();
    const bioSelected = Array.from(document.querySelectorAll(".bio-field-chk:checked")).map((c) => c.value);
    const kopTeks = $("red-kop-teks")?.value || "";
    const p1a = $("red-p1a")?.value || "";
    const p1b = $("red-p1b")?.value || "";
    const p2a = $("red-p2a")?.value || "";
    const p2b = $("red-p2b")?.value || "";
    const penutup = $("red-penutup")?.value || "";
    const kataLulus = $("red-kata-lulus")?.value || "";
    const kataTidak = $("red-kata-tidak")?.value || "";

    settingData.tampilkan_nilai = Boolean($("cfg-tampil-nilai")?.checked);
    settingData.template_redaksi = {
      ...(settingData.template_redaksi || {}),
      pakai_kop: $("red-pakai-kop")?.value || "kop_teks_logo",
      kop_teks: kopTeks,
      header_instansi: kopTeks,
      judul: $("red-judul")?.value || "SURAT KETERANGAN KELULUSAN",
      nomor_surat: $("red-nomor")?.value || "",
      paragraf_1a: p1a,
      paragraf_1b: p1b,
      paragraf_pembuka: [p1a, p1b].filter(Boolean).join("\n"),
      blok_data_siswa: bioSelected,
      paragraf_2a: p2a,
      paragraf_2b: p2b,
      paragraf_isi: [p2a, p2b].filter(Boolean).join("\n"),
      penutup: penutup,
      paragraf_penutup: penutup,
      kata_lulus: kataLulus,
      pesan_lulus: kataLulus,
      kata_tidak_lulus: kataTidak,
      pesan_tidak_lulus: kataTidak,
      nama_ks: $("red-nama-ks")?.value || "",
      nip_ks: $("red-nip-ks")?.value || "",
      jabatan_ks: $("red-jabatan-ks")?.value || "Kepala Sekolah",
      kota_surat: $("red-kota")?.value || "",
      tanggal_surat: $("red-tgl")?.value || ""
    };
  }

  async function fallbackCompressImage(file, maxW, maxH, keepAlpha) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          const ratio = Math.min(maxW / w, maxH / h, 1);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          const mime = keepAlpha ? "image/png" : "image/jpeg";
          const dataUrl = canvas.toDataURL(mime, 0.82);
          resolve({ dataUrl, sizeKB: Math.round((dataUrl.length * 3) / 4 / 1024) });
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function initRedaksiAndAssets() {
    document.querySelectorAll("#tab-redaksi input, #tab-redaksi textarea").forEach((el) => {
      el.addEventListener("focus", () => {
        lastFocusedField = el;
      });
    });

    document.querySelectorAll("[data-insert-var]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const token = chip.getAttribute("data-insert-var");
        const target = lastFocusedField || $("red-p2a");
        if (!target) return;
        const start = target.selectionStart ?? target.value.length;
        const end = target.selectionEnd ?? target.value.length;
        target.value = target.value.slice(0, start) + token + target.value.slice(end);
        target.focus();
        target.setSelectionRange(start + token.length, start + token.length);
      });
    });

    document.querySelectorAll("[data-asset-input]").forEach((inp) => {
      inp.addEventListener("change", async () => {
        const key = inp.getAttribute("data-asset-input");
        const file = inp.files?.[0];
        if (!file) return;
        try {
          ensureSettingReady();
          let res;
          if (window.ImageCompress && typeof window.ImageCompress.compressAsset === "function") {
            res = await window.ImageCompress.compressAsset(file, key);
          } else {
            const dims = {
              kop: [1200, 260, false],
              logo_sekolah: [240, 240, true],
              logo_daerah: [240, 240, true],
              stempel: [260, 260, true],
              ttd_ks: [320, 180, true]
            }[key] || [600, 600, true];
            res = await fallbackCompressImage(file, dims[0], dims[1], dims[2]);
          }
          settingData.aset_grafis[key] = res.dataUrl;
          refreshAssetPreview(key, res.dataUrl);
          if (key === "logo_sekolah") {
            updateSchoolLogoDisplay(res.dataUrl);
          }
          renderLiveDocumentPreview();
          toast(`Gambar ${key} berhasil dikompresi (${res.sizeKB} KB).`);
        } catch (err) {
          toast("Gagal memproses gambar: " + (err.message || err));
        }
      });
    });

    document.querySelectorAll("[data-clear-asset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ensureSettingReady();
        const key = btn.getAttribute("data-clear-asset");
        settingData.aset_grafis[key] = "";
        refreshAssetPreview(key, "");
        if (key === "logo_sekolah") {
          updateSchoolLogoDisplay("");
        }
        renderLiveDocumentPreview();
        toast(`Aset ${key} dihapus.`);
      });
    });
  }

  /* ---------- Tab 4: Rombel & Siswa ---------- */
  function renderStudentStats() {
    const total = studentList.length;
    const activeStudents = studentList.filter((s) => s.is_active !== false);
    const nonAktif = studentList.filter((s) => s.is_active === false).length;
    const lulus = activeStudents.filter((s) => (s.status_lulus || "").toUpperCase() === "LULUS").length;
    const tidakLulus = activeStudents.filter((s) => (s.status_lulus || "").toUpperCase() === "TIDAK LULUS").length;

    const uniqueRombels = new Set(
      [
        ...rombelList.map((r) => r.name || r.nama_rombel),
        ...studentList.map((s) => s.rombel_nama)
      ].filter((x) => x && x !== "-")
    );

    if ($("stu-stat-total")) $("stu-stat-total").textContent = total.toLocaleString("id-ID");
    if ($("stu-stat-lulus")) $("stu-stat-lulus").textContent = lulus.toLocaleString("id-ID");
    if ($("stu-stat-tidak")) $("stu-stat-tidak").textContent = tidakLulus.toLocaleString("id-ID");
    if ($("stu-stat-rombel")) $("stu-stat-rombel").textContent = uniqueRombels.size.toLocaleString("id-ID");
    if ($("stu-stat-nonaktif")) $("stu-stat-nonaktif").textContent = nonAktif.toLocaleString("id-ID");
  }

  function getSortedRombelCounts() {
    const counts = {};
    studentList.forEach((s) => {
      const rName = s.rombel_nama || "Tanpa Rombel";
      counts[rName] = (counts[rName] || 0) + 1;
    });
    rombelList.forEach((r) => {
      const rName = r.name || r.nama_rombel;
      if (rName && counts[rName] == null) counts[rName] = 0;
    });
    const names = Object.keys(counts).sort((a, b) => a.localeCompare(b, "id", { numeric: true }));
    return { counts, names };
  }

  function renderRombelFilterDropdown() {
    const selectEl = $("select-rombel-filter");
    const searchWrap = $("siswa-search-box-wrap");
    if (!selectEl) return;

    const { counts, names } = getSortedRombelCounts();

    if (!hasInitializedRombelDefault && names.length > 0) {
      selectedRombelFilter = names[0];
      hasInitializedRombelDefault = true;
    } else if (selectedRombelFilter && selectedRombelFilter !== "ALL" && !names.includes(selectedRombelFilter)) {
      selectedRombelFilter = names.length > 0 ? names[0] : "ALL";
    } else if (!selectedRombelFilter) {
      selectedRombelFilter = names.length > 0 ? names[0] : "ALL";
    }

    const opts = [`<option value="__SEARCH__">🔍 Cari...</option>`];
    names.forEach((n) => {
      opts.push(`<option value="${escHtml(n)}">${escHtml(n)} (${counts[n]})</option>`);
    });
    opts.push(`<option value="ALL">Semua Rombel (${studentList.length})</option>`);

    selectEl.innerHTML = opts.join("");
    selectEl.value = selectedRombelFilter;

    if (isStudentSearchMode) {
      selectEl.classList.add("hidden");
      if (searchWrap) searchWrap.classList.remove("hidden");
    } else {
      selectEl.classList.remove("hidden");
      if (searchWrap) searchWrap.classList.add("hidden");
    }
  }

  function getFilteredAndSortedStudents() {
    const q = ($("search-siswa-input")?.value || "").trim().toLowerCase();

    const filtered = studentList.filter((s) => {
      if (selectedRombelFilter !== "ALL" && (s.rombel_nama || "Tanpa Rombel") !== selectedRombelFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (s.nama_siswa || "").toLowerCase().includes(q) ||
        (s.nis || "").toLowerCase().includes(q) ||
        (s.nisn || "").toLowerCase().includes(q) ||
        (s.tempat_lahir || "").toLowerCase().includes(q) ||
        (s.tanggal_lahir || "").toLowerCase().includes(q) ||
        (s.rombel_nama || "").toLowerCase().includes(q) ||
        (s.jurusan || "").toLowerCase().includes(q) ||
        (s.alamat || "").toLowerCase().includes(q) ||
        (s.nama_ortu || "").toLowerCase().includes(q) ||
        (s.password_siswa || s.token_akses || "").toLowerCase().includes(q) ||
        (s.status_lulus || "").toLowerCase().includes(q) ||
        (s.keterangan || "").toLowerCase().includes(q)
      );
    });

    const dir = studentSortDir === "desc" ? -1 : 1;
    const sorted = [...filtered].sort((a, b) => {
      let va;
      let vb;
      switch (studentSortCol) {
        case "no":
          return ((a._origIdx || 0) - (b._origIdx || 0)) * dir;
        case "rombel":
          va = a.rombel_nama || "";
          vb = b.rombel_nama || "";
          break;
        case "jurusan":
          va = a.jurusan || "";
          vb = b.jurusan || "";
          break;
        case "nis":
          va = a.nis || "";
          vb = b.nis || "";
          break;
        case "nisn":
          va = a.nisn || "";
          vb = b.nisn || "";
          break;
        case "tempat_lahir":
          va = a.tempat_lahir || "";
          vb = b.tempat_lahir || "";
          break;
        case "tanggal_lahir":
          va = a.tanggal_lahir || "";
          vb = b.tanggal_lahir || "";
          break;
        case "alamat":
          va = a.alamat || "";
          vb = b.alamat || "";
          break;
        case "ortu":
          va = a.nama_ortu || "";
          vb = b.nama_ortu || "";
          break;
        case "password":
          va = a.password_siswa || a.token_akses || "";
          vb = b.password_siswa || b.token_akses || "";
          break;
        case "status":
          va = a.status_lulus || "";
          vb = b.status_lulus || "";
          break;
        case "keterangan":
          va = a.keterangan || "";
          vb = b.keterangan || "";
          break;
        case "aktif":
          va = a.is_active !== false ? "1_AKTIF" : "2_NONAKTIF";
          vb = b.is_active !== false ? "1_AKTIF" : "2_NONAKTIF";
          break;
        case "nama":
        default:
          va = a.nama_siswa || "";
          vb = b.nama_siswa || "";
          break;
      }
      return String(va).localeCompare(String(vb), "id", { numeric: true }) * dir;
    });

    return sorted;
  }

  function updateSortHeadersUI() {
    document.querySelectorAll("#table-siswa-master th.sortable-th").forEach((th) => {
      const col = th.getAttribute("data-sort-col");
      const ind = th.querySelector(".sort-ind");
      if (col === studentSortCol) {
        th.classList.add("sort-active");
        if (ind) ind.textContent = studentSortDir === "asc" ? "▲" : "▼";
      } else {
        th.classList.remove("sort-active");
        if (ind) ind.textContent = "⇅";
      }
    });
  }

  function updateBulkActionButtonsUI(pageItems) {
    const count = selectedStudentIds.size;
    const delBtn = $("btn-delete-selected");
    if (delBtn) {
      delBtn.disabled = count === 0;
      delBtn.textContent = `Hapus (${count})`;
    }

    const chkAll = $("chk-header-all");
    if (chkAll) {
      if (!pageItems || pageItems.length === 0) {
        chkAll.checked = false;
        chkAll.indeterminate = false;
      } else {
        const checkedOnPage = pageItems.filter((s) => selectedStudentIds.has(String(s.id))).length;
        chkAll.checked = checkedOnPage === pageItems.length;
        chkAll.indeterminate = checkedOnPage > 0 && checkedOnPage < pageItems.length;
      }
    }
  }

  function renderStudentTable() {
    const tbody = $("tbody-siswa");
    const summaryBadge = $("siswa-table-summary");
    const pageInd = $("siswa-page-indicator");
    const prevBtn = $("btn-prev-page");
    const nextBtn = $("btn-next-page");
    if (!tbody) return;

    updateSortHeadersUI();

    const sorted = getFilteredAndSortedStudents();
    const totalFiltered = sorted.length;

    let totalPages = 1;
    let pageItems = sorted;
    let startIdx = 0;

    if (studentPageSize !== "ALL") {
      const sizeNum = Number(studentPageSize) || 20;
      totalPages = Math.max(1, Math.ceil(totalFiltered / sizeNum));
      if (studentCurrentPage > totalPages) studentCurrentPage = totalPages;
      if (studentCurrentPage < 1) studentCurrentPage = 1;
      startIdx = (studentCurrentPage - 1) * sizeNum;
      pageItems = sorted.slice(startIdx, startIdx + sizeNum);
    } else {
      studentCurrentPage = 1;
    }

    if (summaryBadge) {
      if (selectedRombelFilter && selectedRombelFilter !== "ALL") {
        summaryBadge.innerHTML = `<span class="lbl-desktop">Menampilkan </span>${pageItems.length} dari ${totalFiltered} (${escHtml(selectedRombelFilter)})`;
      } else {
        summaryBadge.innerHTML = `<span class="lbl-desktop">Menampilkan </span>${pageItems.length} dari ${totalFiltered} Siswa`;
      }
    }
    if (pageInd) {
      pageInd.textContent = `Hal ${studentCurrentPage} / ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = studentCurrentPage <= 1;
    if (nextBtn) nextBtn.disabled = studentCurrentPage >= totalPages;

    if (pageItems.length === 0) {
      tbody.innerHTML = `<tr><td colspan="15" style="text-align:center;color:var(--muted);padding:24px;">Tidak ada data siswa yang cocok dengan filter saat ini.</td></tr>`;
      updateBulkActionButtonsUI([]);
      return;
    }

    tbody.innerHTML = pageItems
      .map((s, idx) => {
        const sid = String(s.id);
        const isChecked = selectedStudentIds.has(sid);
        const isActive = s.is_active !== false;
        const stUpper = (s.status_lulus || "LULUS").toUpperCase();
        const badgeCls = stUpper === "LULUS" ? "badge-success" : stUpper === "TIDAK LULUS" ? "badge-danger" : "badge-gold";
        const rowNum = startIdx + idx + 1;
        const passVal = s.password_siswa || s.token_akses || "-";

        return `
          <tr class="${isActive ? "" : "stu-row-inactive"}" data-row-id="${escHtml(sid)}">
            <td class="col-no tabular">
              <span class="td-no-wrap">
                <input type="checkbox" class="stu-row-chk" data-stu-id="${escHtml(sid)}" ${isChecked ? "checked" : ""} aria-label="Pilih ${escHtml(s.nama_siswa || "")}">
                <span>${rowNum}</span>
              </span>
            </td>
            <td class="col-nama sticky-nama-col" title="${escHtml(s.nama_siswa || "")}">
              <div class="cell-clamp-2"><strong>${escHtml(s.nama_siswa || "-")}</strong></div>
            </td>
            <td title="${escHtml(s.rombel_nama || "-")}"><div class="cell-clamp-2">${escHtml(s.rombel_nama || "-")}</div></td>
            <td title="${escHtml(s.jurusan || "-")}"><div class="cell-clamp-2">${escHtml(s.jurusan || "-")}</div></td>
            <td class="tabular">${escHtml(s.nis || "-")}</td>
            <td class="tabular">${escHtml(s.nisn || "-")}</td>
            <td title="${escHtml(s.tempat_lahir || "-")}"><div class="cell-clamp-2">${escHtml(s.tempat_lahir || "-")}</div></td>
            <td class="tabular">${escHtml(s.tanggal_lahir || "-")}</td>
            <td title="${escHtml(s.alamat || "-")}"><div class="cell-clamp-2">${escHtml(s.alamat || "-")}</div></td>
            <td title="${escHtml(s.nama_ortu || "-")}"><div class="cell-clamp-2">${escHtml(s.nama_ortu || "-")}</div></td>
            <td class="tabular"><span class="stu-pass-pill">${escHtml(passVal)}</span></td>
            <td><span class="badge ${badgeCls}">${escHtml(stUpper)}</span></td>
            <td title="${escHtml(s.keterangan || "-")}"><div class="cell-clamp-2">${escHtml(s.keterangan || "-")}</div></td>
            <td>
              ${
                isActive
                  ? `<span class="badge badge-teal">Aktif</span>`
                  : `<span class="badge-muted">Non-Aktif</span>`
              }
            </td>
            <td style="white-space:nowrap;">
              <div style="display:inline-flex;align-items:center;gap:4px;">
                <button type="button" class="btn btn-outline btn-xs" data-edit-stu="${escHtml(sid)}">Edit</button>
                <button type="button" class="btn ${isActive ? "btn-warn-soft" : "btn-success-soft"} btn-xs" data-toggle-active="${escHtml(sid)}" title="${isActive ? "Nonaktifkan akun siswa agar dikecualikan dari kelulusan" : "Aktifkan kembali akun siswa"}">
                  ${isActive ? "Nonaktif" : "Aktifkan"}
                </button>
              </div>
            </td>
          </tr>`;
      })
      .join("");

    // Bind checkbox per baris
    tbody.querySelectorAll(".stu-row-chk").forEach((chk) => {
      chk.addEventListener("change", () => {
        const id = chk.getAttribute("data-stu-id");
        if (chk.checked) selectedStudentIds.add(id);
        else selectedStudentIds.delete(id);
        updateBulkActionButtonsUI(pageItems);
      });
    });

    // Bind tombol Edit
    tbody.querySelectorAll("[data-edit-stu]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const stu = studentList.find((x) => String(x.id) === btn.getAttribute("data-edit-stu"));
        if (stu) openStudentModal(stu);
      });
    });

    // Bind tombol Aktif / Non-Aktif
    tbody.querySelectorAll("[data-toggle-active]").forEach((btn) => {
      btn.addEventListener("click", () => toggleStudentActiveStatus(btn.getAttribute("data-toggle-active"), btn));
    });

    updateBulkActionButtonsUI(pageItems);
  }

  /* ---------- Toggle Aktif / Non-Aktif Siswa ---------- */
  async function toggleStudentActiveStatus(stuId, triggerBtn) {
    const stu = studentList.find((x) => String(x.id) === String(stuId));
    if (!stu) return;

    const nextActive = stu.is_active === false;
    if (triggerBtn) triggerBtn.disabled = true;

    try {
      const sb = getSupabase();
      if (sb && isUuid(stu.id)) {
        const res = await runQueued(() =>
          sb.from("students").update({ is_active: nextActive }).eq("id", stu.id)
        );
        if (res.error) {
          const msg = String(res.error.message || "");
          if (msg.includes("is_active") || msg.includes("column")) {
            supportsStudentActiveCol = false;
            toast("Kolom is_active belum ada di database. Menjalankan mode lokal sementara.");
          } else {
            throw res.error;
          }
        }
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        const target = db.students.find((x) => String(x.id) === String(stu.id));
        if (target) target.is_active = nextActive;
        window.AppConfig.saveDB(db);
      }

      stu.is_active = nextActive;
      renderStudentStats();
      renderStudentTable();
      renderDashboardStatsAndLogs();
      toast(
        nextActive
          ? `Akun ${stu.nama_siswa} diaktifkan kembali.`
          : `Akun ${stu.nama_siswa} dinonaktifkan (dikecualikan & tidak dapat login).`
      );
    } catch (err) {
      toast("Gagal mengubah status siswa: " + (err.message || err));
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  /* ---------- Hapus Banyak Siswa Terceklis ---------- */
  async function deleteSelectedStudents() {
    const ids = [...selectedStudentIds];
    if (ids.length === 0) return;

    const ok = window.confirm(
      `Hapus permanen ${ids.length} data siswa yang dipilih? Tindakan ini tidak dapat dibatalkan.`
    );
    if (!ok) return;

    const delBtn = $("btn-delete-selected");
    if (delBtn) {
      delBtn.disabled = true;
      delBtn.textContent = "Menghapus...";
    }

    try {
      const sb = getSupabase();
      const uuidIds = ids.filter((id) => isUuid(id));

      if (sb && uuidIds.length > 0) {
        const chunkSize = 100;
        for (let i = 0; i < uuidIds.length; i += chunkSize) {
          const chunk = uuidIds.slice(i, i + chunkSize);
          const res = await runQueued(() => sb.from("students").delete().in("id", chunk));
          if (res.error) throw res.error;
        }
      }

      if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        const idSet = new Set(ids);
        db.students = db.students.filter((st) => !idSet.has(String(st.id)));
        window.AppConfig.saveDB(db);
      }

      selectedStudentIds.clear();
      await loadAllData(true);
      toast(`${ids.length} data siswa berhasil dihapus.`);
    } catch (err) {
      toast("Gagal menghapus data siswa terpilih: " + (err.message || err));
    } finally {
      renderStudentTable();
    }
  }

  /* ---------- Lazy-Load SheetJS & Template Excel (.xlsx) ---------- */
  function loadSheetJS() {
    return new Promise((resolve, reject) => {
      if (window.XLSX) {
        resolve(window.XLSX);
        return;
      }
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
      script.onload = () => resolve(window.XLSX);
      script.onerror = () => reject(new Error("Gagal memuat pustaka Excel (SheetJS). Periksa koneksi internet Anda."));
      document.head.appendChild(script);
    });
  }

  function downloadCsvFallbackTemplate() {
    const header = "No,Rombel,Jurusan,NIS,NISN,Nama,Tempat Lahir,Tanggal Lahir,Alamat,Nama Ortu,Lulus atau Tidak,Keterangan,Password";
    const sample1 = '1,XII MIPA 1,MIPA,0026001,0081234561,Ahmad Zaki Pratama,Jakarta,14/05/2008,"Jl. Merdeka No. 10, Jakarta",H. Budi Santoso,LULUS,Lulus dengan predikat Sangat Baik,ZAKI26';
    const sample2 = '2,XII MIPA 1,MIPA,0026002,,Siti Aisyah Rahma,Bandung,22/09/2008,"Jl. Melati No. 5, Bandung",Drs. Hendra Wijaya,LULUS,,';
    const csvContent = "\uFEFF" + [header, sample1, sample2].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Template_Data_Siswa_${(schoolData?.access_code || "SEKOLAH").toUpperCase()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Template CSV berhasil diunduh.");
  }

  async function downloadStudentTemplateExcel() {
    const btn = $("btn-download-template");
    if (btn) btn.disabled = true;

    try {
      const XLSX = await loadSheetJS();
      const wb = XLSX.utils.book_new();

      const rows = [
        [
          "No",
          "Rombel",
          "Jurusan",
          "NIS",
          "NISN",
          "Nama",
          "Tempat Lahir",
          "Tanggal Lahir",
          "Alamat",
          "Nama Ortu",
          "Lulus atau Tidak",
          "Keterangan",
          "Password"
        ],
        [
          1,
          "XII MIPA 1",
          "MIPA",
          "0026001",
          "0081234561",
          "Ahmad Zaki Pratama",
          "Jakarta",
          "14/05/2008",
          "Jl. Merdeka No. 10, Jakarta",
          "H. Budi Santoso",
          "LULUS",
          "Lulus dengan predikat Sangat Baik",
          "ZAKI26"
        ],
        [
          2,
          "XII MIPA 1",
          "MIPA",
          "0026002",
          "",
          "Siti Aisyah Rahma",
          "Bandung",
          "22/09/2008",
          "Jl. Melati No. 5, Bandung",
          "Drs. Hendra Wijaya",
          "LULUS",
          "",
          ""
        ]
      ];

      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws["!cols"] = [
        { wch: 6 },  // No
        { wch: 16 }, // Rombel
        { wch: 16 }, // Jurusan
        { wch: 14 }, // NIS
        { wch: 15 }, // NISN
        { wch: 28 }, // Nama
        { wch: 18 }, // Tempat Lahir
        { wch: 16 }, // Tanggal Lahir
        { wch: 30 }, // Alamat
        { wch: 24 }, // Nama Ortu
        { wch: 18 }, // Lulus atau Tidak
        { wch: 32 }, // Keterangan
        { wch: 16 }  // Password
      ];

      // Paksa format Text (@) pada NIS (D), NISN (E), Tanggal Lahir (H), dan Password (M)
      ["D2", "E2", "H2", "M2", "D3", "E3", "H3", "M3"].forEach((cellRef) => {
        if (ws[cellRef]) {
          ws[cellRef].t = "s";
          ws[cellRef].z = "@";
        }
      });

      XLSX.utils.book_append_sheet(wb, ws, "Data_Siswa");

      const guideRows = [
        ["Kolom", "Wajib / Opsional", "Aturan Validasi Sistem"],
        ["No", "Opsional", "Nomor urut baris (angka)."],
        ["Rombel", "WAJIB", "Nama kelas/rombel siswa (contoh: XII MIPA 1, IX-A, VI-B). Tidak boleh kosong."],
        ["Jurusan", "Opsional", "Nama jurusan/peminatan (boleh dikosongkan untuk jenjang SD/SMP)."],
        ["NIS", "WAJIB", "2 sampai 10 digit angka saja, unik (tidak boleh duplikat dalam 1 tahun ajaran)."],
        ["NISN", "Opsional", "Jika diisi wajib tepat 10 digit angka saja dan unik. Jika terisi, siswa dapat login memakai NIS maupun NISN."],
        ["Nama", "WAJIB", "Nama lengkap siswa minimal 3 karakter."],
        ["Tempat Lahir", "Opsional", "Kota/kabupaten tempat lahir siswa (contoh: Jakarta, Surabaya)."],
        ["Tanggal Lahir", "Opsional", "Jika diisi wajib format DD/MM/YYYY (contoh: 14/05/2008). Gunakan format Text agar Excel tidak mengubah format."],
        ["Alamat", "Opsional", "Alamat lengkap tempat tinggal siswa (boleh dikosongkan)."],
        ["Nama Ortu", "WAJIB", "Nama orang tua atau wali minimal 3 karakter."],
        ["Lulus atau Tidak", "WAJIB", "Isi dengan salah satu: LULUS, TIDAK LULUS, atau DITUNDA."],
        ["Keterangan", "Opsional", "Catatan tambahan yang ditampilkan pada surat keterangan kelulusan."],
        ["Password", "Opsional", "3 sampai 10 karakter huruf atau angka. Jika dikosongkan, sistem otomatis generate 6 karakter (3 huruf KAPITAL tanpa O & I + 3 angka tanpa 0 & 1)."]
      ];
      const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
      wsGuide["!cols"] = [{ wch: 20 }, { wch: 18 }, { wch: 88 }];
      XLSX.utils.book_append_sheet(wb, wsGuide, "Petunjuk_Validasi");

      const fileName = `Template_Data_Siswa_${(schoolData?.access_code || "SEKOLAH").toUpperCase()}.xlsx`;
      XLSX.writeFile(wb, fileName);
      toast("Template Excel (.xlsx) berhasil diunduh.");
    } catch (err) {
      console.warn("SheetJS tidak tersedia, mengunduh CSV fallback:", err);
      downloadCsvFallbackTemplate();
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- Upload & Validasi Ketat File Excel/CSV ---------- */
  function normalizeHeaderKey(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  function showUploadValidationResult(type, title, errors) {
    const alertBox = $("upload-progress-alert");
    if (!alertBox) return;
    alertBox.className = `alert ${type === "error" ? "alert-error" : type === "success" ? "alert-success" : "alert-info"} upload-validation-box`;
    alertBox.classList.remove("hidden");

    if (errors && errors.length > 0) {
      const shownErrors = errors.slice(0, 25);
      const moreCount = errors.length - shownErrors.length;
      alertBox.innerHTML = `
        <strong>${escHtml(title)}</strong>
        <ul>
          ${shownErrors.map((e) => `<li>${escHtml(e)}</li>`).join("")}
          ${moreCount > 0 ? `<li><em>...dan ${moreCount} kesalahan lainnya.</em></li>` : ""}
        </ul>`;
    } else {
      alertBox.innerHTML = `<strong>${escHtml(title)}</strong>`;
    }
  }

  async function handleTemplateUpload(file) {
    if (!file) return;
    const sb = getSupabase();
    const schoolId = schoolData?.id;
    const yearId = activeYear?.id;

    showUploadValidationResult("info", `Membaca dan memvalidasi file "${file.name}"...`, []);

    try {
      const XLSX = await loadSheetJS();
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellDates: false });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        showUploadValidationResult("error", "File Excel kosong atau tidak memiliki lembar kerja.", []);
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: true });

      if (!rawRows || rawRows.length === 0) {
        showUploadValidationResult("error", "Tidak ditemukan baris data siswa di dalam file.", []);
        return;
      }

      // Pemetaan header fleksibel
      const normalizedRows = rawRows.map((row) => {
        const mapped = {};
        Object.keys(row).forEach((k) => {
          mapped[normalizeHeaderKey(k)] = row[k];
        });
        return {
          rombel: String(mapped.rombel || mapped.kelas || mapped.namarombel || "").trim(),
          jurusan: String(mapped.jurusan || mapped.peminatan || "").trim(),
          nis: String(mapped.nis || "").trim(),
          nisn: String(mapped.nisn || "").trim(),
          nama: String(mapped.nama || mapped.namasiswa || mapped.namalengkap || "").trim(),
          tempat_lahir: String(mapped.tempatlahir || mapped.tmplahir || mapped.tempat || "").trim(),
          tanggal_lahir_raw: mapped.tanggallahir != null ? mapped.tanggallahir : (mapped.tgllahir != null ? mapped.tgllahir : ""),
          alamat: String(mapped.alamat || "").trim(),
          nama_ortu: String(mapped.namaortu || mapped.namaorangtua || mapped.orangtua || mapped.wali || "").trim(),
          status_raw: String(mapped.lulusatautidak || mapped.statuslulus || mapped.statuskelulusan || mapped.status || "").trim().toUpperCase(),
          keterangan: String(mapped.keterangan || mapped.catatan || "").trim(),
          password_raw: String(mapped.password || mapped.passwordsiswa || mapped.token || mapped.tokenakses || "").trim()
        };
      });

      // Abaikan baris yang seluruh kolomnya benar-benar kosong
      const nonEmptyRows = normalizedRows
        .map((r, idx) => ({ ...r, excelRowNum: idx + 2 }))
        .filter((r) => r.rombel || r.nis || r.nisn || r.nama || r.nama_ortu || r.tempat_lahir || r.tanggal_lahir_raw || r.password_raw);

      if (nonEmptyRows.length === 0) {
        showUploadValidationResult("error", "Seluruh baris pada file kosong. Isi minimal 1 data siswa.", []);
        return;
      }

      // Validasi Ketat Semua Baris Sebelum Menyimpan
      const errors = [];
      const seenNisInFile = new Map();
      const seenNisnInFile = new Map();
      const existingNisToId = new Map();
      const existingNisnOwner = new Map();

      studentList.forEach((st) => {
        if (st.nis) existingNisToId.set(String(st.nis).trim(), st.id);
        if (st.nisn) existingNisnOwner.set(String(st.nisn).trim(), String(st.nis).trim());
      });

      const validPreparedRows = [];

      nonEmptyRows.forEach((r) => {
        const rowPrefix = `Baris ${r.excelRowNum}`;

        if (!r.rombel) {
          errors.push(`${rowPrefix}: Kolom "Rombel" wajib diisi.`);
        }

        if (!r.nis) {
          errors.push(`${rowPrefix}: Kolom "NIS" wajib diisi.`);
        } else if (!/^\d{2,10}$/.test(r.nis)) {
          errors.push(`${rowPrefix}: NIS "${r.nis}" tidak valid (wajib 2–10 digit angka saja).`);
        } else if (seenNisInFile.has(r.nis)) {
          errors.push(`${rowPrefix}: Duplikat NIS "${r.nis}" di dalam file (sama dengan Baris ${seenNisInFile.get(r.nis)}).`);
        } else {
          seenNisInFile.set(r.nis, r.excelRowNum);
        }

        if (r.nisn) {
          if (!/^\d{10}$/.test(r.nisn)) {
            errors.push(`${rowPrefix}: NISN "${r.nisn}" tidak valid (jika diisi wajib tepat 10 digit angka).`);
          } else if (seenNisnInFile.has(r.nisn)) {
            errors.push(`${rowPrefix}: Duplikat NISN "${r.nisn}" di dalam file (sama dengan Baris ${seenNisnInFile.get(r.nisn)}).`);
          } else {
            seenNisnInFile.set(r.nisn, r.excelRowNum);
            const ownerNis = existingNisnOwner.get(r.nisn);
            if (ownerNis && ownerNis !== r.nis) {
              errors.push(`${rowPrefix}: NISN "${r.nisn}" sudah terdaftar pada siswa dengan NIS ${ownerNis}.`);
            }
          }
        }

        if (!r.nama || r.nama.length < 3) {
          errors.push(`${rowPrefix}: Kolom "Nama" wajib diisi minimal 3 karakter.`);
        }

        const tglCheck = validateAndFormatBirthDate(r.tanggal_lahir_raw);
        if (!tglCheck.ok) {
          errors.push(`${rowPrefix}: ${tglCheck.message}`);
        }

        if (!r.nama_ortu || r.nama_ortu.length < 3) {
          errors.push(`${rowPrefix}: Kolom "Nama Ortu" wajib diisi minimal 3 karakter.`);
        }

        let cleanStatus = r.status_raw;
        if (cleanStatus === "TIDAK" || cleanStatus === "TIDAK_LULUS") cleanStatus = "TIDAK LULUS";
        if (!["LULUS", "TIDAK LULUS", "DITUNDA"].includes(cleanStatus)) {
          errors.push(`${rowPrefix}: Kolom "Lulus atau Tidak" (${r.status_raw || "kosong"}) wajib diisi LULUS, TIDAK LULUS, atau DITUNDA.`);
        }

        const passCheck = validateStudentPassword(r.password_raw);
        if (!passCheck.ok) {
          errors.push(`${rowPrefix}: ${passCheck.message}`);
        }

        validPreparedRows.push({
          ...r,
          tanggal_lahir: tglCheck.ok ? tglCheck.value : "",
          status_lulus: cleanStatus,
          password_final: passCheck.ok ? passCheck.value : ""
        });
      });

      if (errors.length > 0) {
        showUploadValidationResult(
          "error",
          `Upload Dibatalkan: Ditemukan ${errors.length} kesalahan validasi. Perbaiki terlebih dahulu lalu unggah ulang:`,
          errors
        );
        return;
      }

      showUploadValidationResult("info", `Validasi lolos (${validPreparedRows.length} siswa). Menyimpan ke database...`, []);

      // Pastikan Rombel tersedia (buat otomatis jika belum ada)
      const uniqueRombelPairs = new Map();
      validPreparedRows.forEach((p) => {
        if (!uniqueRombelPairs.has(p.rombel)) {
          uniqueRombelPairs.set(p.rombel, p.jurusan || "");
        }
      });

      const rombelNameToId = {};
      rombelList.forEach((rm) => {
        const nm = rm.name || rm.nama_rombel;
        if (nm) rombelNameToId[nm] = rm.id;
      });

      if (sb && isUuid(schoolId) && isUuid(yearId)) {
        const missingRombels = [...uniqueRombelPairs.entries()].filter(([nm]) => !rombelNameToId[nm]);
        if (missingRombels.length > 0) {
          const maxQuota = Number(schoolData?.max_rombel || 50);
          if (rombelList.length + missingRombels.length > maxQuota) {
            showUploadValidationResult(
              "error",
              `Upload Dibatalkan: Jumlah rombel akan melebihi batas kuota sekolah (${maxQuota} rombel).`,
              []
            );
            return;
          }

          const toInsertRombels = missingRombels.map(([nm, jur]) => ({
            school_id: schoolId,
            academic_year_id: yearId,
            name: nm,
            jurusan: jur
          }));

          const insR = await runQueued(() => sb.from("rombels").insert(toInsertRombels).select());
          if (insR.error) throw insR.error;
          (insR.data || []).forEach((rm) => {
            rombelNameToId[rm.name] = rm.id;
          });
        }

        // Batch Upsert ke Supabase (150 siswa per batch)
        const existingMap = new Map(studentList.map((st) => [String(st.nis).trim(), st]));
        const payloads = validPreparedRows.map((p) => {
          const prev = existingMap.get(p.nis);
          const baseObj = {
            school_id: schoolId,
            academic_year_id: yearId,
            rombel_id: rombelNameToId[p.rombel],
            nis: p.nis,
            nisn: p.nisn || null,
            nama_siswa: p.nama,
            alamat: p.alamat,
            nama_ortu: p.nama_ortu,
            status_lulus: p.status_lulus,
            keterangan: p.keterangan,
            token_akses: p.password_final,
            data_nilai: {
              ...(prev?.data_nilai && typeof prev.data_nilai === "object" ? prev.data_nilai : {}),
              _bio: {
                tempat_lahir: p.tempat_lahir,
                tanggal_lahir: p.tanggal_lahir
              }
            }
          };
          if (supportsStudentBirthCols) {
            baseObj.tempat_lahir = p.tempat_lahir;
            baseObj.tanggal_lahir = p.tanggal_lahir;
          }
          if (supportsStudentActiveCol) {
            baseObj.is_active = prev ? prev.is_active !== false : true;
          }
          return baseObj;
        });

        const chunkSize = 150;
        for (let i = 0; i < payloads.length; i += chunkSize) {
          const chunk = payloads.slice(i, i + chunkSize);
          let upRes = await runQueued(() =>
            sb.from("students").upsert(chunk, { onConflict: "school_id,academic_year_id,nis" })
          );
          if (upRes.error) {
            const errMsg = String(upRes.error.message || "");
            if (errMsg.includes("tempat_lahir") || errMsg.includes("tanggal_lahir")) {
              supportsStudentBirthCols = false;
              const retryChunk = chunk.map(({ tempat_lahir, tanggal_lahir, ...rest }) => rest);
              upRes = await runQueued(() =>
                sb.from("students").upsert(retryChunk, { onConflict: "school_id,academic_year_id,nis" })
              );
              if (upRes.error) throw upRes.error;
            } else {
              throw upRes.error;
            }
          }
          const doneCount = Math.min(i + chunk.length, payloads.length);
          showUploadValidationResult("info", `Mengunggah data siswa... (${doneCount} / ${payloads.length})`, []);
        }
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        // Fallback Local DB
        const db = window.AppConfig.loadDB();
        uniqueRombelPairs.forEach((jur, nm) => {
          if (!rombelNameToId[nm]) {
            const newR = {
              id: "rm-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
              school_id: schoolId,
              academic_year_id: yearId,
              name: nm,
              nama_rombel: nm,
              jurusan: jur
            };
            db.rombels.push(newR);
            rombelNameToId[nm] = newR.id;
          }
        });

        validPreparedRows.forEach((p) => {
          const idx = db.students.findIndex(
            (st) => st.school_id === schoolId && st.academic_year_id === yearId && String(st.nis).trim() === p.nis
          );
          const rowData = {
            id: idx >= 0 ? db.students[idx].id : "stu-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
            school_id: schoolId,
            academic_year_id: yearId,
            rombel_id: rombelNameToId[p.rombel],
            nis: p.nis,
            nisn: p.nisn,
            nama_siswa: p.nama,
            tempat_lahir: p.tempat_lahir,
            tanggal_lahir: p.tanggal_lahir,
            alamat: p.alamat,
            nama_ortu: p.nama_ortu,
            status_lulus: p.status_lulus,
            keterangan: p.keterangan,
            is_active: idx >= 0 ? db.students[idx].is_active !== false : true,
            token_akses: p.password_final,
            password: p.password_final
          };
          if (idx >= 0) db.students[idx] = { ...db.students[idx], ...rowData };
          else db.students.push(rowData);
        });
        window.AppConfig.saveDB(db);
      }

      hasInitializedRombelDefault = false;
      await loadAllData(true);
      showUploadValidationResult(
        "success",
        `Berhasil memvalidasi dan menyimpan ${validPreparedRows.length} data siswa ke database!`,
        []
      );
      toast(`${validPreparedRows.length} data siswa berhasil diunggah.`);
    } catch (err) {
      console.error("Upload siswa gagal:", err);
      showUploadValidationResult("error", "Terjadi kesalahan saat mengunggah file: " + (err.message || err), []);
    }
  }

  /* ---------- Modal Tambah / Edit Data Siswa ---------- */
  function openStudentModal(stu) {
    const modal = $("student-modal");
    const errEl = $("stu-modal-error");
    if (!modal) return;
    if (errEl) {
      errEl.classList.add("hidden");
      errEl.textContent = "";
    }

    $("stu-modal-title").textContent = stu ? "Edit Data Siswa" : "Tambah Data Siswa";
    $("stu-edit-id").value = stu ? stu.id : "";
    $("stu-rombel").value = stu ? stu.rombel_nama : (selectedRombelFilter !== "ALL" ? selectedRombelFilter : "");
    $("stu-jurusan").value = stu ? (stu.jurusan === "-" ? "" : stu.jurusan) : "";
    $("stu-nis").value = stu ? stu.nis : "";
    $("stu-nisn").value = stu ? (stu.nisn || "") : "";
    $("stu-nama").value = stu ? stu.nama_siswa : "";
    if ($("stu-tempat-lahir")) $("stu-tempat-lahir").value = stu ? (stu.tempat_lahir || "") : "";
    if ($("stu-tanggal-lahir")) $("stu-tanggal-lahir").value = stu ? (stu.tanggal_lahir || "") : "";
    $("stu-ortu").value = stu ? (stu.nama_ortu || "") : "";
    if ($("stu-password")) $("stu-password").value = stu ? (stu.password_siswa || stu.token_akses || "") : "";
    $("stu-status").value = stu ? (stu.status_lulus || "LULUS") : "LULUS";
    $("stu-alamat").value = stu ? (stu.alamat || "") : "";
    $("stu-ket").value = stu ? (stu.keterangan || "") : "";
    if ($("stu-active")) $("stu-active").value = stu && stu.is_active === false ? "false" : "true";

    modal.classList.add("open");
  }

  function closeStudentModal() {
    $("student-modal")?.classList.remove("open");
  }

  async function saveStudentFromModal() {
    const errEl = $("stu-modal-error");
    const editId = $("stu-edit-id").value;
    const rombelName = $("stu-rombel").value.trim();
    const jurusan = $("stu-jurusan").value.trim();
    const nis = $("stu-nis").value.trim();
    const nisn = $("stu-nisn").value.trim();
    const nama = $("stu-nama").value.trim();
    const tempatLahir = ($("stu-tempat-lahir")?.value || "").trim();
    const tanggalLahirRaw = ($("stu-tanggal-lahir")?.value || "").trim();
    const ortu = $("stu-ortu").value.trim();
    const passwordRaw = ($("stu-password")?.value || "").trim();
    const status = $("stu-status").value;
    const alamat = $("stu-alamat").value.trim();
    const ket = $("stu-ket").value.trim();
    const isActive = $("stu-active") ? $("stu-active").value === "true" : true;

    function showModalErr(msg) {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove("hidden");
      } else {
        toast(msg);
      }
    }

    if (!rombelName) return showModalErr("Rombel / Kelas wajib diisi.");
    if (!/^\d{2,10}$/.test(nis)) return showModalErr("NIS wajib 2 sampai 10 digit angka saja.");
    if (nisn && !/^\d{10}$/.test(nisn)) return showModalErr("NISN harus tepat 10 digit angka saja (atau kosongkan).");
    if (nama.length < 3) return showModalErr("Nama lengkap siswa minimal 3 karakter.");

    const tglCheck = validateAndFormatBirthDate(tanggalLahirRaw);
    if (!tglCheck.ok) return showModalErr(tglCheck.message);

    if (ortu.length < 3) return showModalErr("Nama orang tua / wali minimal 3 karakter.");

    const passCheck = validateStudentPassword(passwordRaw);
    if (!passCheck.ok) return showModalErr(passCheck.message);

    // Cek keunikan NIS & NISN
    const dupNis = studentList.find((s) => String(s.id) !== String(editId) && String(s.nis).trim() === nis);
    if (dupNis) return showModalErr(`NIS "${nis}" sudah digunakan oleh ${dupNis.nama_siswa}.`);

    if (nisn) {
      const dupNisn = studentList.find((s) => String(s.id) !== String(editId) && String(s.nisn || "").trim() === nisn);
      if (dupNisn) return showModalErr(`NISN "${nisn}" sudah digunakan oleh ${dupNisn.nama_siswa}.`);
    }

    const saveBtn = $("btn-save-student");
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "Menyimpan...";
    }

    try {
      const sb = getSupabase();
      const schoolId = schoolData?.id;
      const yearId = activeYear?.id;

      let rombelObj = rombelList.find((r) => (r.name || r.nama_rombel) === rombelName);

      if (sb && isUuid(schoolId) && isUuid(yearId)) {
        if (!rombelObj) {
          const insR = await runQueued(() =>
            sb
              .from("rombels")
              .insert({ school_id: schoolId, academic_year_id: yearId, name: rombelName, jurusan })
              .select()
              .single()
          );
          if (insR.error) throw insR.error;
          rombelObj = insR.data;
        }

        const prevStu = editId ? studentList.find((x) => String(x.id) === String(editId)) : null;
        const payload = {
          school_id: schoolId,
          academic_year_id: yearId,
          rombel_id: rombelObj.id,
          nis,
          nisn: nisn || null,
          nama_siswa: nama,
          alamat,
          nama_ortu: ortu,
          status_lulus: status,
          keterangan: ket,
          token_akses: passCheck.value,
          data_nilai: {
            ...(prevStu?.data_nilai && typeof prevStu.data_nilai === "object" ? prevStu.data_nilai : {}),
            _bio: {
              tempat_lahir: tempatLahir,
              tanggal_lahir: tglCheck.value
            }
          }
        };
        if (supportsStudentBirthCols) {
          payload.tempat_lahir = tempatLahir;
          payload.tanggal_lahir = tglCheck.value;
        }
        if (supportsStudentActiveCol) {
          payload.is_active = isActive;
        }

        let res;
        if (editId && isUuid(editId)) {
          res = await runQueued(() => sb.from("students").update(payload).eq("id", editId));
        } else {
          res = await runQueued(() => sb.from("students").insert(payload));
        }

        if (res.error) {
          const errMsg = String(res.error.message || "");
          if (errMsg.includes("tempat_lahir") || errMsg.includes("tanggal_lahir")) {
            supportsStudentBirthCols = false;
            const { tempat_lahir, tanggal_lahir, ...fallbackPayload } = payload;
            if (editId && isUuid(editId)) {
              res = await runQueued(() => sb.from("students").update(fallbackPayload).eq("id", editId));
            } else {
              res = await runQueued(() => sb.from("students").insert(fallbackPayload));
            }
            if (res.error) throw res.error;
          } else {
            throw res.error;
          }
        }
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        if (!rombelObj) {
          rombelObj = {
            id: "rm-" + Date.now(),
            school_id: schoolId,
            academic_year_id: yearId,
            name: rombelName,
            nama_rombel: rombelName,
            jurusan
          };
          db.rombels.push(rombelObj);
        }
        if (editId) {
          const target = db.students.find((x) => String(x.id) === String(editId));
          if (target) {
            Object.assign(target, {
              rombel_id: rombelObj.id,
              nis,
              nisn,
              nama_siswa: nama,
              tempat_lahir: tempatLahir,
              tanggal_lahir: tglCheck.value,
              nama_ortu: ortu,
              token_akses: passCheck.value,
              password: passCheck.value,
              status_lulus: status,
              alamat,
              keterangan: ket,
              is_active: isActive
            });
          }
        } else {
          db.students.push({
            id: "stu-" + Date.now(),
            school_id: schoolId,
            academic_year_id: yearId,
            rombel_id: rombelObj.id,
            nis,
            nisn,
            nama_siswa: nama,
            tempat_lahir: tempatLahir,
            tanggal_lahir: tglCheck.value,
            nama_ortu: ortu,
            token_akses: passCheck.value,
            password: passCheck.value,
            status_lulus: status,
            alamat,
            keterangan: ket,
            is_active: isActive
          });
        }
        window.AppConfig.saveDB(db);
      }

      closeStudentModal();
      await loadAllData(true);
      toast(
        passCheck.generated
          ? `Data siswa tersimpan. Password otomatis: ${passCheck.value}`
          : "Data siswa berhasil disimpan."
      );
    } catch (err) {
      showModalErr("Gagal menyimpan siswa: " + (err.message || err));
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = "Simpan Siswa";
      }
    }
  }

  function initStudentManagementControls() {
    $("btn-download-template")?.addEventListener("click", downloadStudentTemplateExcel);

    const fileInput = $("input-upload-template");
    if (fileInput) {
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (file) {
          await handleTemplateUpload(file);
          fileInput.value = "";
        }
      });
    }

    // Dropdown Nama Rombel + Opsi Cari
    const rombelSelect = $("select-rombel-filter");
    const searchWrap = $("siswa-search-box-wrap");
    const searchInput = $("search-siswa-input");
    const closeSearchBtn = $("btn-close-siswa-search");

    if (rombelSelect) {
      rombelSelect.addEventListener("change", () => {
        if (rombelSelect.value === "__SEARCH__") {
          isStudentSearchMode = true;
          selectedRombelFilter = "ALL";
          rombelSelect.classList.add("hidden");
          if (searchWrap) searchWrap.classList.remove("hidden");
          if (searchInput) {
            searchInput.value = "";
            searchInput.focus();
          }
          studentCurrentPage = 1;
          renderStudentTable();
        } else {
          selectedRombelFilter = rombelSelect.value;
          studentCurrentPage = 1;
          renderStudentTable();
        }
      });
    }

    if (closeSearchBtn) {
      closeSearchBtn.addEventListener("click", () => {
        isStudentSearchMode = false;
        if (searchInput) searchInput.value = "";
        const { names } = getSortedRombelCounts();
        selectedRombelFilter = names.length > 0 ? names[0] : "ALL";
        renderRombelFilterDropdown();
        studentCurrentPage = 1;
        renderStudentTable();
      });
    }

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        studentCurrentPage = 1;
        renderStudentTable();
      });
    }

    // Select Page Size
    const pageSizeSelect = $("select-page-size");
    if (pageSizeSelect) {
      pageSizeSelect.addEventListener("change", () => {
        studentPageSize = pageSizeSelect.value === "ALL" ? "ALL" : Number(pageSizeSelect.value) || 20;
        studentCurrentPage = 1;
        renderStudentTable();
      });
    }

    $("btn-prev-page")?.addEventListener("click", () => {
      if (studentCurrentPage > 1) {
        studentCurrentPage--;
        renderStudentTable();
      }
    });

    $("btn-next-page")?.addEventListener("click", () => {
      studentCurrentPage++;
      renderStudentTable();
    });

    // Header Checkbox
    $("chk-header-all")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      document.querySelectorAll("#tbody-siswa .stu-row-chk").forEach((cb) => {
        const id = cb.getAttribute("data-stu-id");
        if (checked) selectedStudentIds.add(id);
        else selectedStudentIds.delete(id);
      });
      renderStudentTable();
    });

    // Select All (seluruh hasil filter aktif)
    $("btn-select-all")?.addEventListener("click", () => {
      const filtered = getFilteredAndSortedStudents();
      filtered.forEach((s) => selectedStudentIds.add(String(s.id)));
      renderStudentTable();
    });

    // Batal (Unselect All)
    $("btn-unselect-all")?.addEventListener("click", () => {
      selectedStudentIds.clear();
      renderStudentTable();
    });

    // Invert Selection (pada seluruh hasil filter aktif)
    $("btn-invert-selection")?.addEventListener("click", () => {
      const filtered = getFilteredAndSortedStudents();
      filtered.forEach((s) => {
        const id = String(s.id);
        if (selectedStudentIds.has(id)) selectedStudentIds.delete(id);
        else selectedStudentIds.add(id);
      });
      renderStudentTable();
    });

    // Delete Selected
    $("btn-delete-selected")?.addEventListener("click", deleteSelectedStudents);

    // Refresh
    $("btn-refresh-siswa")?.addEventListener("click", async () => {
      await loadAllData(false);
      toast("Data rombel & siswa diperbarui.");
    });

    // Sorting Header Columns
    document.querySelectorAll("#table-siswa-master th.sortable-th").forEach((th) => {
      th.addEventListener("click", (e) => {
        if (e.target && e.target.id === "chk-header-all") return;
        const col = th.getAttribute("data-sort-col");
        if (!col) return;
        if (studentSortCol === col) {
          studentSortDir = studentSortDir === "asc" ? "desc" : "asc";
        } else {
          studentSortCol = col;
          studentSortDir = "asc";
        }
        studentCurrentPage = 1;
        renderStudentTable();
      });
    });

    // Modal Siswa Events
    $("btn-cancel-student")?.addEventListener("click", closeStudentModal);
    $("btn-save-student")?.addEventListener("click", saveStudentFromModal);
    $("student-modal")?.addEventListener("click", (e) => {
      if (e.target === $("student-modal")) closeStudentModal();
    });
  }

  /* ---------- Tab 5: Dokumen, Link Tambahan (1, 2, 3...) & Live Preview SKL ---------- */
  function hydrateDokumenForm() {
    ensureSettingReady();
    const c = settingData.config_cetak || {};

    if ($("prt-kertas")) $("prt-kertas").value = c.ukuran_kertas || "A4";
    if ($("prt-font")) $("prt-font").value = c.ukuran_font || 12;
    if ($("prt-margin-top")) $("prt-margin-top").value = c.margin_atas ?? 16;
    if ($("prt-margin-bottom")) $("prt-margin-bottom").value = c.margin_bawah ?? 16;
    if ($("prt-margin-left")) $("prt-margin-left").value = c.margin_kiri ?? 18;
    if ($("prt-margin-right")) $("prt-margin-right").value = c.margin_kanan ?? 18;
    if ($("prt-posisi-logo")) $("prt-posisi-logo").value = c.posisi_logo || "kiri_kanan";
    if ($("prt-posisi-ttd")) $("prt-posisi-ttd").value = c.posisi_ttd || "kanan";
    if ($("prt-tampil-kop")) $("prt-tampil-kop").checked = c.tampilkan_kop !== false;
    if ($("prt-stempel")) $("prt-stempel").checked = c.tampilkan_stempel !== false;
    if ($("cfg-mode-dl")) $("cfg-mode-dl").value = settingData.mode_download || "print_client";
    if ($("cfg-link-umum")) $("cfg-link-umum").value = settingData.link_download_umum || "";

    renderExternalLinksEditor();
    renderLiveDocumentPreview();
  }

  function renderExternalLinksEditor() {
    const wrap = $("ext-links-container");
    if (!wrap) return;
    ensureSettingReady();
    const links = Array.isArray(settingData.config_cetak.links_eksternal)
      ? settingData.config_cetak.links_eksternal
      : [];

    if (links.length === 0) {
      wrap.innerHTML = `<div style="font-size:0.82rem;color:var(--muted);padding:8px 0;">Belum ada link tambahan. Klik <strong>+ Tambah Link</strong> untuk menambahkan Link 1, Link 2, dst.</div>`;
      return;
    }

    wrap.innerHTML = links
      .map(
        (item, idx) => `
        <div class="ext-link-row" data-link-idx="${idx}">
          <span class="ext-link-badge">Link ${idx + 1}</span>
          <input type="text" class="input ext-link-label" placeholder="Judul tombol (mis. Unduh SKL Kelas XII)" value="${escHtml(item.label || "")}">
          <input type="url" class="input ext-link-url" placeholder="https://drive.google.com/..." value="${escHtml(item.url || "")}">
          <button type="button" class="btn btn-danger btn-xs" data-remove-link="${idx}" title="Hapus Link ${idx + 1}">Hapus</button>
        </div>`
      )
      .join("");

    wrap.querySelectorAll(".ext-link-label").forEach((inp, i) => {
      inp.addEventListener("input", () => {
        settingData.config_cetak.links_eksternal[i].label = inp.value;
      });
    });

    wrap.querySelectorAll(".ext-link-url").forEach((inp, i) => {
      inp.addEventListener("input", () => {
        settingData.config_cetak.links_eksternal[i].url = inp.value;
      });
    });

    wrap.querySelectorAll("[data-remove-link]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-remove-link"));
        settingData.config_cetak.links_eksternal.splice(idx, 1);
        renderExternalLinksEditor();
      });
    });
  }

  function collectDokumenFromForm() {
    ensureSettingReady();
    settingData.mode_download = $("cfg-mode-dl")?.value || "print_client";
    settingData.link_download_umum = ($("cfg-link-umum")?.value || "").trim();

    const links = [];
    document.querySelectorAll("#ext-links-container .ext-link-row").forEach((row, i) => {
      const label = row.querySelector(".ext-link-label")?.value.trim() || `Link ${i + 1}`;
      const url = row.querySelector(".ext-link-url")?.value.trim() || "";
      if (url) links.push({ label, url });
    });

    settingData.config_cetak = {
      ...(settingData.config_cetak || {}),
      ukuran_kertas: $("prt-kertas")?.value || "A4",
      ukuran_font: Number($("prt-font")?.value || 12),
      margin_atas: Number($("prt-margin-top")?.value ?? 16),
      margin_bawah: Number($("prt-margin-bottom")?.value ?? 16),
      margin_kiri: Number($("prt-margin-left")?.value ?? 18),
      margin_kanan: Number($("prt-margin-right")?.value ?? 18),
      posisi_logo: $("prt-posisi-logo")?.value || "kiri_kanan",
      tampilkan_kop: Boolean($("prt-tampil-kop")?.checked),
      posisi_ttd: $("prt-posisi-ttd")?.value || "kanan",
      tampilkan_stempel: Boolean($("prt-stempel")?.checked),
      links_eksternal: links
    };
  }

  function applyVars(str, sampleStu) {
    const map = {
      "{{nama_siswa}}": sampleStu.nama_siswa,
      "{{nis}}": sampleStu.nis,
      "{{nisn}}": sampleStu.nisn || "-",
      "{{tempat_lahir}}": sampleStu.tempat_lahir || "-",
      "{{tanggal_lahir}}": sampleStu.tanggal_lahir || "-",
      "{{ttl}}": formatTtl(sampleStu.tempat_lahir, sampleStu.tanggal_lahir),
      "{{password}}": sampleStu.password_siswa || sampleStu.token_akses || "-",
      "{{rombel}}": sampleStu.rombel_nama,
      "{{jurusan}}": sampleStu.jurusan || "-",
      "{{alamat}}": sampleStu.alamat || "-",
      "{{nama_ortu}}": sampleStu.nama_ortu || "-",
      "{{status_lulus}}": sampleStu.status_lulus,
      "{{keterangan}}": sampleStu.keterangan || "-",
      "{{nama_sekolah}}": schoolData?.name || "SMA Negeri 1 Nusantara",
      "{{tahun_ajaran}}": activeYear?.name || "2026/2027",
      "{{nama_ks}}": settingData?.template_redaksi?.nama_ks || "Kepala Sekolah"
    };
    let out = String(str || "");
    Object.keys(map).forEach((k) => {
      out = out.split(k).join(map[k]);
    });
    return out;
  }

  function renderLiveDocumentPreview() {
    const sheet = $("doc-live-preview-sheet");
    if (!sheet || !settingData) return;

    const c = settingData.config_cetak || {};
    const r = settingData.template_redaksi || {};
    const a = settingData.aset_grafis || {};

    const sampleStu = studentList[0] || {
      nama_siswa: "AHMAD ZAKI PRATAMA",
      nis: "0026001",
      nisn: "0081234561",
      tempat_lahir: "Jakarta",
      tanggal_lahir: "14/05/2008",
      rombel_nama: "XII MIPA 1",
      jurusan: "MIPA",
      alamat: "Jl. Merdeka No. 10, Jakarta",
      nama_ortu: "H. Budi Santoso",
      password_siswa: "ZAKI26",
      status_lulus: "LULUS",
      keterangan: "Lulus dengan predikat Sangat Baik"
    };

    const paperWidths = { A4: "210mm", F4: "215mm", Letter: "216mm" };
    const paperHeights = { A4: "297mm", F4: "330mm", Letter: "279mm" };

    sheet.style.width = paperWidths[c.ukuran_kertas] || "210mm";
    sheet.style.minHeight = paperHeights[c.ukuran_kertas] || "297mm";
    sheet.style.padding = `${c.margin_atas ?? 16}mm ${c.margin_kanan ?? 18}mm ${c.margin_bawah ?? 16}mm ${c.margin_kiri ?? 18}mm`;
    sheet.style.fontSize = `${c.ukuran_font || 12}pt`;

    let kopHtml = "";
    if (c.tampilkan_kop !== false && r.pakai_kop !== "tanpa_kop") {
      if (r.pakai_kop === "kop_gambar" && a.kop) {
        kopHtml = `<div style="border-bottom:3px double #0f172a;padding-bottom:8px;margin-bottom:16px;"><img src="${escHtml(a.kop)}" style="width:100%;max-height:135px;object-fit:contain;"></div>`;
      } else {
        const pos = c.posisi_logo || "kiri_kanan";
        const leftLogo =
          pos === "kiri_kanan" && a.logo_daerah
            ? `<img src="${escHtml(a.logo_daerah)}" style="width:68px;height:68px;object-fit:contain;">`
            : pos === "kiri_saja" && a.logo_sekolah
            ? `<img src="${escHtml(a.logo_sekolah)}" style="width:68px;height:68px;object-fit:contain;">`
            : `<div style="width:68px;"></div>`;
        const rightLogo =
          (pos === "kiri_kanan" || pos === "kanan_saja") && a.logo_sekolah
            ? `<img src="${escHtml(a.logo_sekolah)}" style="width:68px;height:68px;object-fit:contain;">`
            : `<div style="width:68px;"></div>`;

        const kopLines = escHtml(r.kop_teks || schoolData?.name || "NAMA SEKOLAH").replace(/\n/g, "<br>");
        kopHtml = `
          <div style="display:grid;grid-template-columns:72px 1fr 72px;align-items:center;gap:10px;border-bottom:3px double #0f172a;padding-bottom:10px;margin-bottom:16px;text-align:center;">
            <div>${leftLogo}</div>
            <div style="font-weight:700;line-height:1.35;">${kopLines}</div>
            <div>${rightLogo}</div>
          </div>`;
      }
    }

    const bioFields = Array.isArray(r.blok_data_siswa) ? r.blok_data_siswa : ["nama", "nis", "nisn", "rombel", "jurusan", "status_lulus"];
    const bioRowsMap = {
      nama: ["Nama Peserta Didik", `<strong>${escHtml(sampleStu.nama_siswa)}</strong>`],
      nis: ["NIS", escHtml(sampleStu.nis)],
      nisn: ["NISN", escHtml(sampleStu.nisn || "-")],
      ttl: ["Tempat, Tanggal Lahir", escHtml(formatTtl(sampleStu.tempat_lahir, sampleStu.tanggal_lahir))],
      rombel: ["Kelas / Rombel", escHtml(sampleStu.rombel_nama)],
      jurusan: ["Program / Jurusan", escHtml(sampleStu.jurusan || "-")],
      nama_ortu: ["Nama Orang Tua / Wali", escHtml(sampleStu.nama_ortu || "-")],
      alamat: ["Alamat", escHtml(sampleStu.alamat || "-")],
      status_lulus: ["Keputusan Kelulusan", `<strong>${escHtml(sampleStu.status_lulus)}</strong>`]
    };

    const bioTableHtml = `
      <table style="width:100%;border-collapse:collapse;margin:10px 0 12px 14px;">
        ${bioFields
          .filter((k) => bioRowsMap[k])
          .map(
            (k) => `
            <tr>
              <td style="width:190px;padding:3px 4px;vertical-align:top;">${bioRowsMap[k][0]}</td>
              <td style="width:14px;padding:3px 2px;vertical-align:top;">:</td>
              <td style="padding:3px 4px;vertical-align:top;">${bioRowsMap[k][1]}</td>
            </tr>`
          )
          .join("")}
      </table>`;

    const ttdAlign = c.posisi_ttd === "kiri" ? "flex-start" : c.posisi_ttd === "tengah" ? "center" : "flex-end";
    const stempelHtml =
      c.tampilkan_stempel !== false && a.stempel
        ? `<img src="${escHtml(a.stempel)}" alt="Stempel" style="position:absolute;left:-26px;top:-4px;width:94px;height:94px;object-fit:contain;opacity:0.88;pointer-events:none;">`
        : "";
    const ttdImgHtml = a.ttd_ks
      ? `<img src="${escHtml(a.ttd_ks)}" alt="TTD KS" style="height:68px;max-width:170px;object-fit:contain;position:relative;z-index:2;">`
      : `<div style="height:62px;"></div>`;

    sheet.innerHTML = `
      ${kopHtml}
      <div style="text-align:center;margin-bottom:14px;">
        <div style="font-weight:800;text-decoration:underline;font-size:1.12em;">${escHtml(applyVars(r.judul || "SURAT KETERANGAN KELULUSAN", sampleStu))}</div>
        <div style="font-size:0.95em;margin-top:2px;">Nomor: ${escHtml(applyVars(r.nomor_surat || "-", sampleStu))}</div>
      </div>
      <p style="margin:0 0 8px;text-align:justify;">${escHtml(applyVars(r.paragraf_1a, sampleStu))}</p>
      ${r.paragraf_1b ? `<p style="margin:0 0 8px;text-align:justify;">${escHtml(applyVars(r.paragraf_1b, sampleStu))}</p>` : ""}
      ${bioTableHtml}
      <p style="margin:0 0 8px;text-align:justify;">${escHtml(applyVars(r.paragraf_2a, sampleStu))}</p>
      ${r.paragraf_2b ? `<p style="margin:0 0 8px;text-align:justify;">${escHtml(applyVars(r.paragraf_2b, sampleStu))}</p>` : ""}
      <p style="margin:0 0 18px;text-align:justify;">${escHtml(applyVars(r.penutup, sampleStu))}</p>

      <div style="display:flex;justify-content:${ttdAlign};margin-top:18px;">
        <div style="width:245px;text-align:left;position:relative;">
          <div>${escHtml(r.kota_surat || "Kota")}, ${escHtml(r.tanggal_surat || "")}</div>
          <div>${escHtml(r.jabatan_ks || "Kepala Sekolah")},</div>
          <div style="position:relative;min-height:74px;margin:6px 0;display:flex;align-items:center;">
            ${stempelHtml}
            ${ttdImgHtml}
          </div>
          <div style="font-weight:800;text-decoration:underline;">${escHtml(r.nama_ks || "")}</div>
          <div>NIP. ${escHtml(r.nip_ks || "-")}</div>
        </div>
      </div>
    `;
  }

  function initDokumenControls() {
    $("btn-add-ext-link")?.addEventListener("click", () => {
      ensureSettingReady();
      if (!Array.isArray(settingData.config_cetak.links_eksternal)) {
        settingData.config_cetak.links_eksternal = [];
      }
      settingData.config_cetak.links_eksternal.push({ label: "", url: "" });
      renderExternalLinksEditor();
    });

    document.querySelectorAll("#tab-dokumen input, #tab-dokumen select, #tab-redaksi input, #tab-redaksi textarea, #tab-redaksi select").forEach((el) => {
      el.addEventListener("input", () => {
        collectRedaksiFromForm();
        collectDokumenFromForm();
        renderLiveDocumentPreview();
      });
      el.addEventListener("change", () => {
        collectRedaksiFromForm();
        collectDokumenFromForm();
        renderLiveDocumentPreview();
      });
    });

    $("btn-open-full-preview")?.addEventListener("click", () => {
      collectRedaksiFromForm();
      collectDokumenFromForm();
      const previewWin = window.open("", "_blank");
      if (!previewWin) {
        toast("Popup diblokir browser. Izinkan popup untuk membuka pratinjau penuh.");
        return;
      }
      const sheetHtml = $("doc-live-preview-sheet")?.outerHTML || "";
      previewWin.document.write(`
        <!DOCTYPE html>
        <html lang="id">
        <head>
          <meta charset="UTF-8">
          <title>Pratinjau Dokumen SKL</title>
          <style>
            body { margin: 0; padding: 20px; background: #e2e8f0; display: flex; justify-content: center; font-family: "Times New Roman", Times, serif; }
            .skl-sheet { background: #fff; color: #0f172a; box-shadow: 0 10px 30px rgba(0,0,0,0.18); box-sizing: border-box; }
            @media print { body { background: #fff; padding: 0; } .skl-sheet { box-shadow: none; } }
          </style>
        </head>
        <body>${sheetHtml}</body>
        </html>
      `);
      previewWin.document.close();
    });
  }

  /* ---------- Save Settings to Supabase / LocalStorage ---------- */
  async function saveSettingsToDatabase(sectionName, triggerBtn) {
    collectJadwalFromForm();
    collectRedaksiFromForm();
    collectDokumenFromForm();

    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.dataset.origText = triggerBtn.textContent;
      triggerBtn.textContent = "Menyimpan...";
    }

    try {
      const sb = getSupabase();
      const schoolId = schoolData?.id;
      const yearId = activeYear?.id;

      if (sb && isUuid(schoolId) && isUuid(yearId)) {
        const payload = {
          school_id: schoolId,
          academic_year_id: yearId,
          waktu_buka: settingData.waktu_buka,
          waktu_tutup: settingData.waktu_tutup,
          zona_waktu: settingData.zona_waktu || "WIB",
          tampilkan_nilai: Boolean(settingData.tampilkan_nilai),
          mode_download: settingData.mode_download || "print_client",
          link_download_umum: settingData.link_download_umum || "",
          aset_grafis: settingData.aset_grafis || {},
          template_redaksi: settingData.template_redaksi || {},
          config_cetak: settingData.config_cetak || {}
        };

        const res = await runQueued(() =>
          sb.from("announcement_settings").upsert(payload, { onConflict: "school_id,academic_year_id" })
        );
        if (res.error) throw res.error;
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        const idx = db.announcement_settings.findIndex(
          (x) => x.school_id === schoolId && x.academic_year_id === yearId
        );
        if (idx >= 0) db.announcement_settings[idx] = { ...db.announcement_settings[idx], ...settingData };
        else db.announcement_settings.push({ id: "set-" + Date.now(), ...settingData });
        window.AppConfig.saveDB(db);
      }

      renderLiveDocumentPreview();
      toast(`${sectionName} berhasil disimpan.`);
    } catch (err) {
      console.error("Gagal menyimpan pengaturan:", err);
      toast(`Gagal menyimpan ${sectionName}: ` + (err.message || err));
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = triggerBtn.dataset.origText || "Simpan";
      }
    }
  }

  /* ---------- Modals, Copy Portal URL, Logout & Realtime Polling ---------- */
  function initMiscEvents() {
    $("btn-contact-dev")?.addEventListener("click", () => {
      $("dev-info-modal")?.classList.add("open");
    });

    $("btn-close-dev-modal")?.addEventListener("click", () => {
      $("dev-info-modal")?.classList.remove("open");
    });

    $("dev-info-modal")?.addEventListener("click", (e) => {
      if (e.target === $("dev-info-modal")) $("dev-info-modal").classList.remove("open");
    });

    $("btn-copy-portal-url")?.addEventListener("click", () => {
      const val = $("portal-direct-url")?.value || "";
      navigator.clipboard?.writeText(val);
      toast("Link portal siswa berhasil disalin.");
    });

    $("search-check-log")?.addEventListener("input", () => renderCheckLogTable());

    $("btn-refresh-dashboard")?.addEventListener("click", async () => {
      await loadAllData(false);
      toast("Data dashboard realtime diperbarui.");
    });

    $("btn-save-jadwal")?.addEventListener("click", (e) => saveSettingsToDatabase("Jadwal Pengumuman", e.currentTarget));
    $("btn-save-redaksi")?.addEventListener("click", (e) => saveSettingsToDatabase("Redaksi & Logo", e.currentTarget));
    $("btn-save-dokumen")?.addEventListener("click", (e) => saveSettingsToDatabase("Pengaturan Dokumen", e.currentTarget));

    function doLogout() {
      clearInterval(clockTimer);
      clearInterval(pollTimer);
      clearInterval(cooldownTimer);
      try {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
      } catch (_) {}
      if (window.AppAuth && typeof window.AppAuth.logout === "function") {
        window.AppAuth.logout();
      } else {
        window.location.href = "index.html";
      }
    }

    $("btn-logout")?.addEventListener("click", doLogout);
    $("btn-mob-logout")?.addEventListener("click", doLogout);

    if (session?.impersonated_by_dev && $("btn-back-dev")) {
      $("btn-back-dev").classList.remove("hidden");
      $("btn-back-dev").addEventListener("click", () => {
        window.location.href = "dev-dashboard.html";
      });
    }

    window.addEventListener("resize", () => {
      if (!$("tab-dashboard")?.classList.contains("hidden")) {
        draw3DPieChart();
      }
    });
  }

  function startRealtimePolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      const activeTab = document.querySelector(".admin-tab-panel:not(.hidden)")?.id;
      if (activeTab === "tab-dashboard" && !document.hidden) {
        await loadAllData(true);
      }
    }, 20000);
  }

  /* ---------- Bootstrap ---------- */
  document.addEventListener("DOMContentLoaded", async () => {
    document.body.classList.add("page-ready");
    session = resolveSession();
    if (!session) return;

    initThemeAndSidebar();
    initNavigation();
    initAccessCodeControls();
    initRedaksiAndAssets();
    initStudentManagementControls();
    initDokumenControls();
    initMiscEvents();

    startRealtimeClock();
    await loadAllData(false);
    startRealtimePolling();
  });
})();
