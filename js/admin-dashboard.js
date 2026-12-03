/* ==========================================================================
   Admin Sekolah Dashboard — Pengumuman Kelulusan
   Mendukung Supabase Realtime-Polling + Defensive Fallback,
   Panel Kiri Tetap Gradasi Soft, Animasi Panel Kiri-ke-Kanan,
   Mobile Fixed Header/Footer, Pie 3D, Manajemen Rombel & Siswa Lengkap
   (5 Kartu Statistik, Filter Rombel Dropdown, Ceklis & Hapus Massal,
   Sorting Kolom, Pagination, Toggle Aktif/Non-Aktif, Template .xlsx + Validasi),
   Editor Redaksi & Live Preview SKL.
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

  /* ---------- Navigation (Left Sidebar & Mobile Bottom Bar + Left-to-Right Reveal) ---------- */
  function switchTab(tabId) {
    if (!TAB_META[tabId]) tabId = "tab-dashboard";

    document.querySelectorAll(".admin-tab-panel").forEach((sec) => {
      const isTarget = sec.id === tabId;
      if (isTarget) {
        sec.classList.add("hidden");
        void sec.offsetWidth; // trigger reflow agar animasi kiri-ke-kanan berjalan ulang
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

        // Ambil tahun ajaran aktif yang ditetapkan Developer (Read-Only)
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

        // Ambil pengaturan pengumuman untuk tahun ajaran aktif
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

        // Ambil daftar rombel & siswa pada tahun ajaran aktif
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
            return {
              ...st,
              _origIdx: i + 1,
              is_active: st.is_active !== false,
              rombel_nama: r.name || st.rombel_nama || "-",
              jurusan: r.jurusan || st.jurusan || "-"
            };
          });
        } else {
          rombelList = [];
          studentList = [];
        }

        // Bersihkan pilihan ID yang sudah tidak ada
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

    // Fallback Mode Lokal (jika offline / belum terhubung Supabase)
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
          jurusan: rMap[st.rombel_id]?.jurusan || "-"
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

    // Sidebar & Mobile Header Identity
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

    // Modal Dev Info
    if ($("modal-dev-school")) $("modal-dev-school").textContent = schoolName;
    if ($("modal-dev-ta")) $("modal-dev-ta").textContent = taName;
    if ($("modal-dev-code")) $("modal-dev-code").textContent = code;

    // Portal direct URL
    const baseUrl = window.location.href.replace(/admin-dashboard\.html.*$/i, "index.html");
    if ($("portal-direct-url")) $("portal-direct-url").value = `${baseUrl}?kode=${encodeURIComponent(code)}`;

    // Update Sidebar & Mobile Logo (Uploaded or Default Graduation Cap)
    updateSchoolLogoDisplay(settingData.aset_grafis?.logo_sekolah || "");

    // Check 5-minute access code cooldown
    updateCooldownUI();

    // Hydrate Tab 1: Dashboard Stats & Check Logs
    renderDashboardStatsAndLogs();

    // Hydrate Tab 2: Setting Jadwal
    hydrateJadwalForm();

    // Hydrate Tab 3: Redaksi & Logo
    hydrateRedaksiForm();

    // Hydrate Tab 4: Rombel & Siswa
    renderStudentStats();
    renderRombelFilterDropdown();
    renderStudentTable();

    // Hydrate Tab 5: Dokumen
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

  /* ---------- Custom 6-Char Access Code + Unique Check + 5-Min Cooldown ---------- */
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
    // Hanya hitung siswa berstatus aktif untuk statistik kelulusan utama & pie chart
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

  /* ---------- Tab 4: Rombel & Siswa (5 Stats, Dropdown, Sorting, Pagination, Bulk Select, .xlsx) ---------- */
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
        (s.rombel_nama || "").toLowerCase().includes(q) ||
        (s.jurusan || "").toLowerCase().includes(q) ||
        (s.alamat || "").toLowerCase().includes(q) ||
        (s.nama_ortu || "").toLowerCase().includes(q) ||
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
        case "nama":
          va = a.nama_siswa || "";
          vb = b.nama_siswa || "";
          break;
        case "alamat":
          va = a.alamat || "";
          vb = b.alamat || "";
          break;
        case "ortu":
          va = a.nama_ortu || "";
          vb = b.nama_ortu || "";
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
          va = a.is_active !== false ? "1_aktif" : "2_nonaktif";
          vb = b.is_active !== false ? "1_aktif" : "2_nonaktif";
          break;
        default:
          va = a.nama_siswa || "";
          vb = b.nama_siswa || "";
      }
      return String(va).localeCompare(String(vb), "id", { numeric: true, sensitivity: "base" }) * dir;
    });

    return sorted;
  }

  function updateSortHeadersUI() {
    document.querySelectorAll("#table-siswa-master th.sortable-th").forEach((th) => {
      const col = th.getAttribute("data-sort-col");
      const ind = th.querySelector(".sort-ind");
      const isActive = col === studentSortCol;
      th.classList.toggle("sort-active", isActive);
      if (ind) {
        ind.textContent = !isActive ? "⇅" : studentSortDir === "asc" ? "▲" : "▼";
      }
    });
  }

  function updateBulkSelectionUI(currentPageItems) {
    const delBtn = $("btn-delete-selected");
    const count = selectedStudentIds.size;
    if (delBtn) {
      delBtn.textContent = `Hapus (${count})`;
      delBtn.disabled = count === 0;
    }

    const chkHeader = $("chk-header-all");
    if (chkHeader) {
      const items = currentPageItems || [];
      if (items.length === 0) {
        chkHeader.checked = false;
        chkHeader.indeterminate = false;
      } else {
        const checkedOnPage = items.filter((s) => selectedStudentIds.has(String(s.id))).length;
        chkHeader.checked = checkedOnPage === items.length;
        chkHeader.indeterminate = checkedOnPage > 0 && checkedOnPage < items.length;
      }
    }
  }

  function renderStudentTable() {
    const tbody = $("tbody-siswa");
    if (!tbody) return;

    updateSortHeadersUI();

    const filtered = getFilteredAndSortedStudents();
    const totalFiltered = filtered.length;
    const isShowAll = studentPageSize === "ALL";
    const pageSizeNum = isShowAll ? Math.max(1, totalFiltered) : Number(studentPageSize) || 20;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSizeNum));

    if (studentCurrentPage > totalPages) studentCurrentPage = totalPages;
    if (studentCurrentPage < 1) studentCurrentPage = 1;

    const startIdx = isShowAll ? 0 : (studentCurrentPage - 1) * pageSizeNum;
    const pageItems = isShowAll ? filtered : filtered.slice(startIdx, startIdx + pageSizeNum);

    if ($("siswa-table-summary")) {
      if (totalFiltered === 0) {
        $("siswa-table-summary").innerHTML = `<span class="lbl-desktop">Menampilkan </span>0 dari ${studentList.length} Siswa`;
      } else {
        const fromNum = startIdx + 1;
        const toNum = startIdx + pageItems.length;
        $("siswa-table-summary").innerHTML = `<span class="lbl-desktop">Menampilkan </span>${fromNum}–${toNum} dari ${totalFiltered} Siswa`;
      }
    }

    if ($("siswa-page-indicator")) {
      $("siswa-page-indicator").textContent = `Hal ${studentCurrentPage} / ${totalPages}`;
    }
    if ($("btn-prev-page")) {
      $("btn-prev-page").disabled = studentCurrentPage <= 1 || totalFiltered === 0;
    }
    if ($("btn-next-page")) {
      $("btn-next-page").disabled = studentCurrentPage >= totalPages || totalFiltered === 0;
    }

    if (pageItems.length === 0) {
      tbody.innerHTML = `<tr><td colspan="12" style="text-align:center;color:var(--muted);padding:24px;">Tidak ada data siswa yang sesuai filter.</td></tr>`;
      updateBulkSelectionUI([]);
      return;
    }

    tbody.innerHTML = pageItems
      .map((s, idx) => {
        const idStr = String(s.id);
        const isChecked = selectedStudentIds.has(idStr);
        const isActive = s.is_active !== false;
        const stUpper = (s.status_lulus || "LULUS").toUpperCase();
        const badgeCls = stUpper === "LULUS" ? "badge-success" : stUpper === "TIDAK LULUS" ? "badge-danger" : "badge-gold";
        const activeBadge = isActive
          ? `<span class="badge badge-success">Aktif</span>`
          : `<span class="badge-muted">Non-Aktif</span>`;
        const toggleBtn = isActive
          ? `<button type="button" class="btn btn-warn-soft btn-xs" data-toggle-active="${escHtml(idStr)}" title="Nonaktifkan sementara siswa ini">Nonaktifkan</button>`
          : `<button type="button" class="btn btn-success-soft btn-xs" data-toggle-active="${escHtml(idStr)}" title="Aktifkan kembali siswa ini">Aktifkan</button>`;

        return `
          <tr class="${isActive ? "" : "stu-row-inactive"}">
            <td class="col-no tabular">
              <span class="td-no-wrap">
                <input type="checkbox" class="stu-row-chk" data-stu-id="${escHtml(idStr)}" ${isChecked ? "checked" : ""} aria-label="Pilih ${escHtml(s.nama_siswa || "siswa")}">
                <span>${startIdx + idx + 1}</span>
              </span>
            </td>
            <td class="col-nama sticky-nama-col">
              <div class="cell-clamp-2" title="${escHtml(s.nama_siswa || "-")}"><strong>${escHtml(s.nama_siswa || "-")}</strong></div>
            </td>
            <td><div class="cell-clamp-2"><strong>${escHtml(s.rombel_nama || "-")}</strong></div></td>
            <td><div class="cell-clamp-2">${escHtml(s.jurusan || "-")}</div></td>
            <td class="tabular"><div class="cell-clamp-2">${escHtml(s.nis || "-")}</div></td>
            <td class="tabular"><div class="cell-clamp-2">${escHtml(s.nisn || "-")}</div></td>
            <td><div class="cell-clamp-2" title="${escHtml(s.alamat || "-")}">${escHtml(s.alamat || "-")}</div></td>
            <td><div class="cell-clamp-2" title="${escHtml(s.nama_ortu || "-")}">${escHtml(s.nama_ortu || "-")}</div></td>
            <td style="text-align:center;"><span class="badge ${badgeCls}">${escHtml(stUpper)}</span></td>
            <td><div class="cell-clamp-2" title="${escHtml(s.keterangan || "-")}">${escHtml(s.keterangan || "-")}</div></td>
            <td style="text-align:center;">${activeBadge}</td>
            <td style="white-space:nowrap;">
              ${toggleBtn}
              <button type="button" class="btn btn-outline btn-xs" data-edit-student="${escHtml(idStr)}">Edit</button>
              <button type="button" class="btn btn-danger btn-xs" data-del-student="${escHtml(idStr)}">Hapus</button>
            </td>
          </tr>`;
      })
      .join("");

    tbody.querySelectorAll(".stu-row-chk").forEach((chk) => {
      chk.addEventListener("change", () => {
        const sid = chk.getAttribute("data-stu-id");
        if (!sid) return;
        if (chk.checked) selectedStudentIds.add(sid);
        else selectedStudentIds.delete(sid);
        updateBulkSelectionUI(pageItems);
      });
    });

    tbody.querySelectorAll("[data-toggle-active]").forEach((btn) => {
      btn.addEventListener("click", () => toggleStudentActiveById(btn.getAttribute("data-toggle-active")));
    });
    tbody.querySelectorAll("[data-edit-student]").forEach((btn) => {
      btn.addEventListener("click", () => openStudentModal(btn.getAttribute("data-edit-student")));
    });
    tbody.querySelectorAll("[data-del-student]").forEach((btn) => {
      btn.addEventListener("click", () => deleteStudentById(btn.getAttribute("data-del-student")));
    });

    updateBulkSelectionUI(pageItems);
  }

  async function ensureSheetJsLoaded() {
    if (window.XLSX) return window.XLSX;
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
      s.onload = resolve;
      s.onerror = () => reject(new Error("Gagal memuat pustaka Excel. Gunakan format CSV jika offline."));
      document.head.appendChild(s);
    });
    return window.XLSX;
  }

  async function downloadStudentTemplateExcel() {
    const safeSchool = (schoolData?.name || "Sekolah").replace(/[^A-Za-z0-9_-]/g, "_");
    const headers = [
      "No",
      "Rombel",
      "Jurusan",
      "NIS",
      "NISN",
      "Nama",
      "Alamat",
      "Nama Ortu",
      "Lulus atau Tidak",
      "Keterangan"
    ];
    const sample1 = [
      1,
      "XII MIPA 1",
      "MIPA",
      "2026001",
      "0081112233",
      "Ahmad Zaki Pratama",
      "Jl. Merdeka No. 12",
      "Budi Santoso",
      "LULUS",
      "Lulus dengan predikat Sangat Baik"
    ];
    const sample2 = [
      2,
      "XII IPS 1",
      "IPS",
      "2026002",
      "0084445566",
      "Siti Rahmawati",
      "Jl. Melati No. 5",
      "Hendra Wijaya",
      "LULUS",
      "Lulus dengan predikat Baik"
    ];

    try {
      const XLSX = await ensureSheetJsLoaded();
      const wb = XLSX.utils.book_new();
      const wsData = XLSX.utils.aoa_to_sheet([headers, sample1, sample2]);
      wsData["!cols"] = [
        { wch: 5 },
        { wch: 15 },
        { wch: 14 },
        { wch: 14 },
        { wch: 15 },
        { wch: 28 },
        { wch: 26 },
        { wch: 24 },
        { wch: 18 },
        { wch: 32 }
      ];
      XLSX.utils.book_append_sheet(wb, wsData, "Data_Siswa");

      const guideRows = [
        ["PETUNJUK PENGISIAN TEMPLATE DATA SISWA"],
        ["Kolom", "Aturan Validasi"],
        ["Rombel", "Wajib diisi (contoh: XII MIPA 1, IX-A, VI-B). Rombel otomatis dibuat jika belum ada."],
        ["Jurusan", "Opsional. Isi '-' jika jenjang SD/SMP."],
        ["NIS", "Wajib diisi, berupa 2 sampai 10 digit angka unik per tahun ajaran (gunakan format Text di Excel agar angka 0 di depan tidak hilang)."],
        ["NISN", "Opsional. Jika diisi, wajib tepat 10 digit angka unik."],
        ["Nama", "Wajib diisi, minimal 3 karakter."],
        ["Alamat", "Opsional."],
        ["Nama Ortu", "Wajib diisi, minimal 3 karakter."],
        ["Lulus atau Tidak", "Wajib diisi: LULUS, TIDAK LULUS, atau DITUNDA."],
        ["Keterangan", "Opsional (catatan tambahan pada surat kelulusan)."]
      ];
      const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
      wsGuide["!cols"] = [{ wch: 20 }, { wch: 80 }];
      XLSX.utils.book_append_sheet(wb, wsGuide, "Petunjuk_Validasi");

      XLSX.writeFile(wb, `Template_Data_Siswa_${safeSchool}.xlsx`);
      toast("Template Excel (.xlsx) berhasil diunduh.");
    } catch (_) {
      // Fallback ke CSV jika CDN SheetJS tidak terjangkau
      const csvLines = [
        headers.join(","),
        `1,XII MIPA 1,MIPA,2026001,0081112233,Ahmad Zaki Pratama,"Jl. Merdeka No. 12",Budi Santoso,LULUS,Lulus dengan predikat Sangat Baik`,
        `2,XII IPS 1,IPS,2026002,0084445566,Siti Rahmawati,"Jl. Melati No. 5",Hendra Wijaya,LULUS,Lulus dengan predikat Baik`
      ];
      const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Template_Data_Siswa_${safeSchool}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast("Template CSV berhasil diunduh (mode offline).");
    }
  }

  function parseCsvRows(text) {
    const clean = text.replace(/^\uFEFF/, "");
    const firstLine = clean.split(/\r?\n/)[0] || "";
    const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];
      if (ch === '"') {
        if (inQuotes && next === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        row.push(cell.trim());
        cell = "";
      } else if ((ch === "\n" || (ch === "\r" && next === "\n")) && !inQuotes) {
        if (ch === "\r") i++;
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
    }
    return rows;
  }

  function normalizeStatus(raw) {
    const v = String(raw || "").trim().toUpperCase();
    if (v.includes("TIDAK")) return "TIDAK LULUS";
    if (v.includes("TUNDA")) return "DITUNDA";
    if (v === "LULUS") return "LULUS";
    return "";
  }

  function randomStudentToken() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function showUploadValidationErrors(errors) {
    const progressEl = $("upload-progress-alert");
    if (!progressEl) return;
    clearTimeout(progressEl._hideTimer);
    progressEl.style.textAlign = "left";
    progressEl.className = "alert alert-error upload-validation-box";
    progressEl.classList.remove("hidden");
    const itemsHtml = errors
      .slice(0, 40)
      .map((e) => `<li>${escHtml(e)}</li>`)
      .join("");
    const moreHtml = errors.length > 40 ? `<li>...dan ${errors.length - 40} kesalahan lainnya.</li>` : "";
    progressEl.innerHTML = `
      <strong>Upload dibatalkan karena ditemukan ${errors.length} kesalahan validasi pada file:</strong>
      <ul>${itemsHtml}${moreHtml}</ul>
    `;
  }

  async function handleTemplateUpload(file) {
    if (!file) return;
    const progressEl = $("upload-progress-alert");
    if (progressEl) {
      clearTimeout(progressEl._hideTimer);
      progressEl.style.textAlign = "center";
      progressEl.className = "alert alert-info upload-validation-box";
      progressEl.classList.remove("hidden");
      progressEl.textContent = "Membaca dan memvalidasi file " + file.name + "...";
    }

    try {
      let matrix = [];
      if (/\.csv$/i.test(file.name)) {
        const text = await file.text();
        matrix = parseCsvRows(text);
      } else {
        const XLSX = await ensureSheetJsLoaded();
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
      }

      if (matrix.length < 2) {
        throw new Error("File template kosong atau hanya berisi baris judul.");
      }

      const headers = matrix[0].map((h) => String(h || "").trim().toLowerCase());
      const findCol = (...keys) => headers.findIndex((h) => keys.some((k) => h === k || h.includes(k)));

      const idxRombel = findCol("rombel", "kelas");
      const idxJurusan = findCol("jurusan", "kompetensi");
      const idxNis = findCol("nis");
      const idxNisn = findCol("nisn");
      const idxNama = findCol("nama siswa", "nama");
      const idxAlamat = findCol("alamat");
      const idxOrtu = findCol("nama ortu", "ortu", "orang tua");
      const idxStatus = findCol("lulus atau tidak", "status", "lulus");
      const idxKet = findCol("keterangan", "catatan");

      const parsedRows = [];
      const validationErrors = [];
      const seenNisInFile = new Set();
      const seenNisnInFile = new Set();

      for (let r = 1; r < matrix.length; r++) {
        const row = matrix[r];
        const excelRowNum = r + 1;

        const rombelName = String(row[idxRombel >= 0 ? idxRombel : 1] || "").trim();
        const jurusan = String(row[idxJurusan >= 0 ? idxJurusan : 2] || "-").trim() || "-";
        const nis = String(row[idxNis >= 0 ? idxNis : 3] || "").trim();
        const nisn = String(row[idxNisn >= 0 ? idxNisn : 4] || "").trim();
        const nama = String(row[idxNama >= 0 ? idxNama : 5] || "").trim();
        const alamat = String(row[idxAlamat >= 0 ? idxAlamat : 6] || "").trim();
        const namaOrtu = String(row[idxOrtu >= 0 ? idxOrtu : 7] || "").trim();
        const rawStatus = String(row[idxStatus >= 0 ? idxStatus : 8] || "").trim();
        const keterangan = String(row[idxKet >= 0 ? idxKet : 9] || "").trim();

        // Lewati baris yang benar-benar kosong
        if (!rombelName && !nis && !nisn && !nama && !namaOrtu && !rawStatus) continue;

        if (!rombelName) {
          validationErrors.push(`Baris ${excelRowNum}: Kolom Rombel / Kelas wajib diisi.`);
        }
        if (!/^\d{2,10}$/.test(nis)) {
          validationErrors.push(`Baris ${excelRowNum} (${nama || "Tanpa Nama"}): NIS "${nis}" wajib berupa 2–10 digit angka.`);
        } else if (seenNisInFile.has(nis)) {
          validationErrors.push(`Baris ${excelRowNum}: Duplikat NIS "${nis}" di dalam file.`);
        } else {
          seenNisInFile.add(nis);
        }

        if (nisn) {
          if (!/^\d{10}$/.test(nisn)) {
            validationErrors.push(`Baris ${excelRowNum} (${nama || nis}): NISN "${nisn}" harus tepat 10 digit angka.`);
          } else if (seenNisnInFile.has(nisn)) {
            validationErrors.push(`Baris ${excelRowNum}: Duplikat NISN "${nisn}" di dalam file.`);
          } else {
            seenNisnInFile.add(nisn);
          }
        }

        if (nama.length < 3) {
          validationErrors.push(`Baris ${excelRowNum}: Nama Siswa "${nama}" minimal 3 karakter.`);
        }
        if (namaOrtu.length < 3) {
          validationErrors.push(`Baris ${excelRowNum} (${nama || nis}): Nama Orang Tua "${namaOrtu}" minimal 3 karakter.`);
        }

        const statusLulus = rawStatus ? normalizeStatus(rawStatus) : "LULUS";
        if (!statusLulus) {
          validationErrors.push(`Baris ${excelRowNum} (${nama || nis}): Status "${rawStatus}" tidak valid (gunakan LULUS, TIDAK LULUS, atau DITUNDA).`);
        }

        parsedRows.push({
          rombelName: rombelName || "Umum",
          jurusan,
          nis,
          nisn,
          nama_siswa: nama,
          alamat,
          nama_ortu: namaOrtu,
          status_lulus: statusLulus || "LULUS",
          keterangan
        });
      }

      if (parsedRows.length === 0 && validationErrors.length === 0) {
        throw new Error("Tidak ditemukan baris data siswa di dalam file.");
      }

      if (validationErrors.length > 0) {
        showUploadValidationErrors(validationErrors);
        toast("Upload dibatalkan: periksa kesalahan validasi pada file.");
        return;
      }

      const distinctRombels = new Map();
      parsedRows.forEach((p) => {
        if (!distinctRombels.has(p.rombelName)) {
          distinctRombels.set(p.rombelName, p.jurusan);
        }
      });

      const maxRombel = Number(schoolData?.max_rombel || 50);
      if (distinctRombels.size > maxRombel) {
        throw new Error(`Jumlah rombel pada file (${distinctRombels.size}) melebihi kuota sekolah (${maxRombel} rombel).`);
      }

      const sb = getSupabase();
      if (sb && isUuid(schoolData?.id) && isUuid(activeYear?.id)) {
        const existingMap = Object.fromEntries(rombelList.map((r) => [r.name.toLowerCase(), r]));
        const rombelIdByName = {};

        for (const [rName, rJur] of distinctRombels.entries()) {
          const found = existingMap[rName.toLowerCase()];
          if (found) {
            rombelIdByName[rName] = found.id;
          } else {
            const insR = await runQueued(() =>
              sb
                .from("rombels")
                .insert([{
                  school_id: schoolData.id,
                  academic_year_id: activeYear.id,
                  name: rName,
                  jurusan: rJur
                }])
                .select("id")
                .single()
            );
            if (insR.error) throw insR.error;
            rombelIdByName[rName] = insR.data.id;
          }
        }

        const existingStudentByNis = Object.fromEntries(studentList.map((s) => [String(s.nis || "").trim(), s]));
        const payloads = parsedRows.map((p) => {
          const prev = existingStudentByNis[p.nis];
          const rec = {
            ...(prev?.id ? { id: prev.id } : {}),
            school_id: schoolData.id,
            academic_year_id: activeYear.id,
            rombel_id: rombelIdByName[p.rombelName],
            nis: p.nis,
            nisn: p.nisn || "",
            token_akses: prev?.token_akses || p.nis || randomStudentToken(),
            nama_siswa: p.nama_siswa,
            alamat: p.alamat,
            nama_ortu: p.nama_ortu,
            status_lulus: p.status_lulus,
            keterangan: p.keterangan
          };
          if (supportsStudentActiveCol) {
            rec.is_active = prev ? prev.is_active !== false : true;
          }
          return rec;
        });

        const CHUNK = 100;
        for (let i = 0; i < payloads.length; i += CHUNK) {
          const slice = payloads.slice(i, i + CHUNK);
          if (progressEl) {
            progressEl.textContent = `Mengunggah data siswa (${Math.min(i + CHUNK, payloads.length)} / ${payloads.length})...`;
          }
          const withId = slice.filter((x) => x.id);
          const withoutId = slice.filter((x) => !x.id);
          if (withId.length > 0) {
            let u1 = await runQueued(() => sb.from("students").upsert(withId));
            if (u1.error && /is_active/i.test(u1.error.message || "")) {
              supportsStudentActiveCol = false;
              withId.forEach((x) => delete x.is_active);
              u1 = await runQueued(() => sb.from("students").upsert(withId));
            }
            if (u1.error) throw u1.error;
          }
          if (withoutId.length > 0) {
            let u2 = await runQueued(() => sb.from("students").insert(withoutId));
            if (u2.error && /is_active/i.test(u2.error.message || "")) {
              supportsStudentActiveCol = false;
              withoutId.forEach((x) => delete x.is_active);
              u2 = await runQueued(() => sb.from("students").insert(withoutId));
            }
            if (u2.error) throw u2.error;
          }
        }
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        for (const [rName, rJur] of distinctRombels.entries()) {
          let rObj = db.rombels.find((r) => r.school_id === schoolData.id && r.academic_year_id === activeYear.id && (r.name || r.nama_rombel) === rName);
          if (!rObj) {
            rObj = { id: "rmb-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6), school_id: schoolData.id, academic_year_id: activeYear.id, name: rName, nama_rombel: rName, jurusan: rJur };
            db.rombels.push(rObj);
          }
        }
        parsedRows.forEach((p) => {
          const rObj = db.rombels.find((r) => r.school_id === schoolData.id && r.academic_year_id === activeYear.id && (r.name || r.nama_rombel) === p.rombelName);
          const idx = db.students.findIndex((s) => s.school_id === schoolData.id && s.academic_year_id === activeYear.id && s.nis === p.nis);
          const prev = idx >= 0 ? db.students[idx] : null;
          const rec = {
            id: prev ? prev.id : "stu-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
            school_id: schoolData.id,
            academic_year_id: activeYear.id,
            rombel_id: rObj.id,
            nis: p.nis,
            nisn: p.nisn || "",
            token_akses: prev ? prev.token_akses : p.nis,
            nama_siswa: p.nama_siswa,
            alamat: p.alamat,
            nama_ortu: p.nama_ortu,
            status_lulus: p.status_lulus,
            keterangan: p.keterangan,
            is_active: prev ? prev.is_active !== false : true
          };
          if (idx >= 0) db.students[idx] = rec;
          else db.students.push(rec);
        });
        window.AppConfig.saveDB(db);
      } else {
        throw new Error("Koneksi database sekolah atau tahun ajaran aktif belum siap.");
      }

      await loadAllData(true);
      if (progressEl) {
        clearTimeout(progressEl._hideTimer);
        progressEl.style.textAlign = "center";
        progressEl.className = "alert alert-success upload-validation-box";
        progressEl.textContent = `Berhasil mengimpor ${parsedRows.length} siswa ke dalam ${distinctRombels.size} rombel!`;
        progressEl._hideTimer = setTimeout(() => {
          progressEl.classList.add("hidden");
        }, 4000);
      }
      toast(`Impor ${parsedRows.length} siswa selesai!`);
    } catch (err) {
      if (progressEl) {
        clearTimeout(progressEl._hideTimer);
        progressEl.style.textAlign = "center";
        progressEl.className = "alert alert-error upload-validation-box";
        progressEl.textContent = "Gagal mengunggah template: " + (err.message || err);
      }
      toast("Gagal unggah template: " + (err.message || err));
    }
  }

  function setStudentModalError(msg) {
    const errEl = $("stu-modal-error");
    if (!errEl) return;
    if (!msg) {
      errEl.textContent = "";
      errEl.classList.add("hidden");
    } else {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
    }
  }

  function openStudentModal(studentId) {
    const modal = $("student-modal");
    if (!modal) return;
    const existing = studentId ? studentList.find((s) => String(s.id) === String(studentId)) : null;

    setStudentModalError("");
    $("stu-modal-title").textContent = existing ? "Edit Data Siswa" : "Tambah Siswa Baru";
    $("stu-edit-id").value = existing?.id || "";
    $("stu-rombel").value = existing?.rombel_nama && existing.rombel_nama !== "-" ? existing.rombel_nama : "";
    $("stu-jurusan").value = existing?.jurusan && existing.jurusan !== "-" ? existing.jurusan : "";
    $("stu-nis").value = existing?.nis || "";
    $("stu-nisn").value = existing?.nisn || "";
    $("stu-nama").value = existing?.nama_siswa || "";
    $("stu-ortu").value = existing?.nama_ortu || "";
    $("stu-status").value = (existing?.status_lulus || "LULUS").toUpperCase();
    $("stu-alamat").value = existing?.alamat || "";
    if ($("stu-active")) {
      $("stu-active").value = existing && existing.is_active === false ? "false" : "true";
    }
    $("stu-ket").value = existing?.keterangan || "";

    modal.classList.add("open");
  }

  async function saveStudentFromModal() {
    setStudentModalError("");
    const editId = ($("stu-edit-id")?.value || "").trim();
    const rombelName = ($("stu-rombel")?.value || "").trim();
    const jurusan = ($("stu-jurusan")?.value || "").trim() || "-";
    const nis = ($("stu-nis")?.value || "").trim();
    const nisn = ($("stu-nisn")?.value || "").trim();
    const nama = ($("stu-nama")?.value || "").trim();
    const ortu = ($("stu-ortu")?.value || "").trim();
    const status = $("stu-status")?.value || "LULUS";
    const alamat = ($("stu-alamat")?.value || "").trim();
    const isActive = ($("stu-active")?.value || "true") === "true";
    const ket = ($("stu-ket")?.value || "").trim();

    if (!rombelName) {
      setStudentModalError("Rombel / Kelas wajib diisi.");
      return;
    }
    if (!/^\d{2,10}$/.test(nis)) {
      setStudentModalError("NIS wajib diisi berupa 2 sampai 10 digit angka.");
      return;
    }
    const dupNis = studentList.find((s) => String(s.id) !== editId && String(s.nis || "").trim() === nis);
    if (dupNis) {
      setStudentModalError(`NIS "${nis}" sudah digunakan oleh siswa ${dupNis.nama_siswa}.`);
      return;
    }
    if (nisn) {
      if (!/^\d{10}$/.test(nisn)) {
        setStudentModalError("NISN harus terdiri dari tepat 10 digit angka (atau kosongkan jika belum ada).");
        return;
      }
      const dupNisn = studentList.find((s) => String(s.id) !== editId && String(s.nisn || "").trim() === nisn);
      if (dupNisn) {
        setStudentModalError(`NISN "${nisn}" sudah digunakan oleh siswa ${dupNisn.nama_siswa}.`);
        return;
      }
    }
    if (nama.length < 3) {
      setStudentModalError("Nama lengkap siswa wajib diisi minimal 3 karakter.");
      return;
    }
    if (ortu.length < 3) {
      setStudentModalError("Nama Orang Tua / Wali wajib diisi minimal 3 karakter.");
      return;
    }

    const sb = getSupabase();
    try {
      if (sb && isUuid(schoolData?.id) && isUuid(activeYear?.id)) {
        let rombelObj = rombelList.find((r) => r.name.toLowerCase() === rombelName.toLowerCase());
        if (!rombelObj) {
          const insR = await runQueued(() =>
            sb
              .from("rombels")
              .insert([{ school_id: schoolData.id, academic_year_id: activeYear.id, name: rombelName, jurusan }])
              .select("*")
              .single()
          );
          if (insR.error) throw insR.error;
          rombelObj = insR.data;
        }

        const payload = {
          school_id: schoolData.id,
          academic_year_id: activeYear.id,
          rombel_id: rombelObj.id,
          nis,
          nisn: nisn || "",
          nama_siswa: nama,
          nama_ortu: ortu,
          alamat,
          status_lulus: status,
          keterangan: ket
        };
        if (supportsStudentActiveCol) {
          payload.is_active = isActive;
        }

        if (editId) {
          let upd = await runQueued(() => sb.from("students").update(payload).eq("id", editId));
          if (upd.error && /is_active/i.test(upd.error.message || "")) {
            supportsStudentActiveCol = false;
            delete payload.is_active;
            upd = await runQueued(() => sb.from("students").update(payload).eq("id", editId));
          }
          if (upd.error) throw upd.error;
        } else {
          payload.token_akses = nis || randomStudentToken();
          let ins = await runQueued(() => sb.from("students").insert([payload]));
          if (ins.error && /is_active/i.test(ins.error.message || "")) {
            supportsStudentActiveCol = false;
            delete payload.is_active;
            ins = await runQueued(() => sb.from("students").insert([payload]));
          }
          if (ins.error) throw ins.error;
        }
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        let rObj = db.rombels.find((r) => r.school_id === schoolData.id && r.academic_year_id === activeYear.id && (r.name || r.nama_rombel) === rombelName);
        if (!rObj) {
          rObj = { id: "rmb-" + Date.now(), school_id: schoolData.id, academic_year_id: activeYear.id, name: rombelName, nama_rombel: rombelName, jurusan };
          db.rombels.push(rObj);
        }
        if (editId) {
          const st = db.students.find((s) => String(s.id) === editId);
          if (st) {
            Object.assign(st, {
              rombel_id: rObj.id,
              nis,
              nisn: nisn || "",
              nama_siswa: nama,
              nama_ortu: ortu,
              alamat,
              status_lulus: status,
              is_active: isActive,
              keterangan: ket
            });
          }
        } else {
          db.students.push({
            id: "stu-" + Date.now(),
            school_id: schoolData.id,
            academic_year_id: activeYear.id,
            rombel_id: rObj.id,
            nis,
            nisn: nisn || "",
            token_akses: nis,
            nama_siswa: nama,
            nama_ortu: ortu,
            alamat,
            status_lulus: status,
            is_active: isActive,
            keterangan: ket
          });
        }
        window.AppConfig.saveDB(db);
      } else {
        throw new Error("Koneksi database sekolah atau tahun ajaran aktif belum siap.");
      }

      $("student-modal")?.classList.remove("open");
      await loadAllData(true);
      toast("Data siswa berhasil disimpan.");
    } catch (err) {
      setStudentModalError("Gagal menyimpan siswa: " + (err.message || err));
    }
  }

  async function toggleStudentActiveById(id) {
    const stu = studentList.find((s) => String(s.id) === String(id));
    if (!stu) return;
    const nextActive = stu.is_active === false;

    const sb = getSupabase();
    try {
      if (sb && isUuid(id)) {
        const upd = await runQueued(() => sb.from("students").update({ is_active: nextActive }).eq("id", id));
        if (upd.error) {
          if (/is_active/i.test(upd.error.message || "")) {
            supportsStudentActiveCol = false;
            toast("Kolom is_active belum tersedia pada tabel students di Supabase.");
            return;
          }
          throw upd.error;
        }
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        const target = db.students.find((s) => String(s.id) === String(id));
        if (target) target.is_active = nextActive;
        window.AppConfig.saveDB(db);
      }

      await loadAllData(true);
      toast(`Akun siswa ${stu.nama_siswa} kini ${nextActive ? "Aktif" : "Non-Aktif"}.`);
    } catch (err) {
      toast("Gagal mengubah status aktif siswa: " + (err.message || err));
    }
  }

  async function deleteStudentById(id) {
    if (!id || !window.confirm("Hapus data siswa ini secara permanen?")) return;
    const sb = getSupabase();
    try {
      if (sb && isUuid(id)) {
        const del = await runQueued(() => sb.from("students").delete().eq("id", id));
        if (del.error) throw del.error;
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        db.students = db.students.filter((s) => String(s.id) !== String(id));
        window.AppConfig.saveDB(db);
      }
      selectedStudentIds.delete(String(id));
      await loadAllData(true);
      toast("Data siswa berhasil dihapus.");
    } catch (err) {
      toast("Gagal menghapus siswa: " + (err.message || err));
    }
  }

  async function deleteSelectedStudents() {
    const ids = [...selectedStudentIds];
    if (ids.length === 0) return;
    if (!window.confirm(`Hapus ${ids.length} data siswa yang dicentang secara permanen?`)) return;

    const sb = getSupabase();
    try {
      if (sb && isUuid(schoolData?.id)) {
        const uuidList = ids.filter(isUuid);
        const CHUNK = 100;
        for (let i = 0; i < uuidList.length; i += CHUNK) {
          const slice = uuidList.slice(i, i + CHUNK);
          const del = await runQueued(() => sb.from("students").delete().in("id", slice));
          if (del.error) throw del.error;
        }
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        const idSet = new Set(ids);
        db.students = db.students.filter((s) => !idSet.has(String(s.id)));
        window.AppConfig.saveDB(db);
      }

      selectedStudentIds.clear();
      await loadAllData(true);
      toast(`${ids.length} data siswa berhasil dihapus.`);
    } catch (err) {
      toast("Gagal menghapus data siswa terpilih: " + (err.message || err));
    }
  }

  /* ---------- Tab 5: Dokumen, Link 1..N & Live Preview SKL ---------- */
  function renderExternalLinksRepeater(links) {
    const container = $("ext-links-container");
    if (!container) return;
    const arr = Array.isArray(links) ? links : [];

    if (arr.length === 0) {
      container.innerHTML = `<p style="font-size:0.8rem;color:var(--muted);margin:0;">Belum ada link tambahan. Klik "+ Tambah Link" untuk menambahkan Link 1, Link 2, Link 3, dst.</p>`;
      return;
    }

    container.innerHTML = arr
      .map(
        (item, idx) => `
        <div class="ext-link-row" data-ext-row="${idx}">
          <input class="input ext-link-label" type="text" placeholder="Label Link ${idx + 1} (mis. Unduh SKL PDF)" value="${escHtml(item.label || "")}">
          <input class="input ext-link-url" type="url" placeholder="https://drive.google.com/..." value="${escHtml(item.url || "")}">
          <button type="button" class="btn btn-danger btn-xs" data-remove-ext-link="${idx}" title="Hapus Link">Hapus</button>
        </div>`
      )
      .join("");

    container.querySelectorAll("[data-remove-ext-link]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ensureSettingReady();
        const idx = Number(btn.getAttribute("data-remove-ext-link"));
        const current = collectExternalLinksFromDOM();
        current.splice(idx, 1);
        settingData.config_cetak.links_eksternal = current;
        renderExternalLinksRepeater(current);
      });
    });
  }

  function collectExternalLinksFromDOM() {
    const rows = document.querySelectorAll("#ext-links-container .ext-link-row");
    return Array.from(rows).map((row) => ({
      label: row.querySelector(".ext-link-label")?.value.trim() || "",
      url: row.querySelector(".ext-link-url")?.value.trim() || ""
    }));
  }

  function hydrateDokumenForm() {
    ensureSettingReady();
    const c = settingData.config_cetak || {};
    if ($("prt-kertas")) $("prt-kertas").value = c.ukuran_kertas || "A4";
    if ($("prt-font")) $("prt-font").value = c.ukuran_font || 12;
    if ($("prt-margin-top")) $("prt-margin-top").value = c.margin_atas ?? c.margin_mm ?? 16;
    if ($("prt-margin-bottom")) $("prt-margin-bottom").value = c.margin_bawah ?? c.margin_mm ?? 16;
    if ($("prt-margin-left")) $("prt-margin-left").value = c.margin_kiri ?? c.margin_mm ?? 18;
    if ($("prt-margin-right")) $("prt-margin-right").value = c.margin_kanan ?? c.margin_mm ?? 18;
    if ($("prt-posisi-logo")) $("prt-posisi-logo").value = c.posisi_logo || "kiri_kanan";
    if ($("prt-posisi-ttd")) $("prt-posisi-ttd").value = c.posisi_ttd || "kanan";
    if ($("prt-tampil-kop")) $("prt-tampil-kop").checked = c.tampilkan_kop !== false;
    if ($("prt-stempel")) $("prt-stempel").checked = c.tampilkan_stempel !== false;
    if ($("cfg-mode-dl")) $("cfg-mode-dl").value = settingData.mode_download || "print_client";
    if ($("cfg-link-umum")) $("cfg-link-umum").value = settingData.link_download_umum || "";

    renderExternalLinksRepeater(c.links_eksternal || []);
    renderLiveDocumentPreview();
  }

  function collectDokumenFromForm() {
    ensureSettingReady();
    const mTop = Number($("prt-margin-top")?.value || 16);
    const mBot = Number($("prt-margin-bottom")?.value || 16);
    const mLeft = Number($("prt-margin-left")?.value || 18);
    const mRight = Number($("prt-margin-right")?.value || 18);

    settingData.mode_download = $("cfg-mode-dl")?.value || "print_client";
    settingData.link_download_umum = ($("cfg-link-umum")?.value || "").trim();
    settingData.config_cetak = {
      ...(settingData.config_cetak || {}),
      ukuran_kertas: $("prt-kertas")?.value || "A4",
      ukuran_font: Number($("prt-font")?.value || 12),
      margin_atas: mTop,
      margin_bawah: mBot,
      margin_kiri: mLeft,
      margin_kanan: mRight,
      margin_mm: mLeft,
      posisi_logo: $("prt-posisi-logo")?.value || "kiri_kanan",
      tampilkan_kop: Boolean($("prt-tampil-kop")?.checked),
      posisi_ttd: $("prt-posisi-ttd")?.value || "kanan",
      tampilkan_stempel: Boolean($("prt-stempel")?.checked),
      links_eksternal: collectExternalLinksFromDOM().filter((x) => x.label || x.url)
    };
  }

  function applyVars(tpl, sampleStu) {
    const r = settingData?.template_redaksi || {};
    const map = {
      nama_siswa: sampleStu.nama_siswa || "AHMAD ZAKI PRATAMA",
      nis: sampleStu.nis || "2026001",
      nisn: sampleStu.nisn || "0081112233",
      rombel: sampleStu.rombel_nama || "XII MIPA 1",
      jurusan: sampleStu.jurusan || "MIPA",
      alamat: sampleStu.alamat || "Jl. Merdeka No. 12",
      nama_ortu: sampleStu.nama_ortu || "Budi Santoso",
      status_lulus: (sampleStu.status_lulus || "LULUS").toUpperCase(),
      keterangan: sampleStu.keterangan || "Lulus dengan predikat Sangat Baik",
      nama_sekolah: schoolData?.name || "SMA Negeri Contoh",
      tahun_ajaran: activeYear?.name || "2026/2027",
      nama_ks: r.nama_ks || "",
      nip_ks: r.nip_ks || "",
      jabatan_ks: r.jabatan_ks || "Kepala Sekolah",
      kota_surat: r.kota_surat || "",
      tanggal_surat: r.tanggal_surat || ""
    };
    return String(tpl || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => (map[k] != null ? map[k] : `{{${k}}}`));
  }

  function renderLiveDocumentPreview() {
    const sheet = $("doc-live-preview-sheet");
    if (!sheet) return;
    ensureSettingReady();

    collectRedaksiFromForm();
    collectDokumenFromForm();

    const r = settingData.template_redaksi || {};
    const a = settingData.aset_grafis || {};
    const c = settingData.config_cetak || {};

    const paperWidthMm = c.ukuran_kertas === "F4" ? 215 : c.ukuran_kertas === "Letter" ? 216 : 210;
    const paperMinHeightMm = c.ukuran_kertas === "F4" ? 330 : c.ukuran_kertas === "Letter" ? 279 : 297;

    sheet.style.width = `${paperWidthMm}mm`;
    sheet.style.minHeight = `${paperMinHeightMm}mm`;
    sheet.style.padding = `${c.margin_atas}mm ${c.margin_kanan}mm ${c.margin_bawah}mm ${c.margin_kiri}mm`;
    sheet.style.fontSize = `${c.ukuran_font}pt`;

    const sample = studentList.find((s) => s.is_active !== false) || studentList[0] || {
      nama_siswa: "AHMAD ZAKI PRATAMA",
      nis: "2026001",
      nisn: "0081112233",
      rombel_nama: "XII MIPA 1",
      jurusan: "MIPA",
      alamat: "Jl. Merdeka No. 12",
      nama_ortu: "Budi Santoso",
      status_lulus: "LULUS",
      keterangan: "Lulus dengan predikat Sangat Baik"
    };

    let kopHtml = "";
    if (c.tampilkan_kop && r.pakai_kop !== "tanpa_kop") {
      if (r.pakai_kop === "kop_gambar" && a.kop) {
        kopHtml = `<img class="skl-kop-img-full" src="${escHtml(a.kop)}" alt="Kop Sekolah">`;
      } else {
        const kopLines = escHtml(applyVars(r.kop_teks, sample)).replace(/\n/g, "<br>");
        const logoSekolahTag = a.logo_sekolah ? `<img src="${escHtml(a.logo_sekolah)}" alt="Logo Sekolah">` : `<div style="font-size:10px;color:#64748b;">[Logo Sekolah]</div>`;
        const logoDaerahTag = a.logo_daerah ? `<img src="${escHtml(a.logo_daerah)}" alt="Logo Daerah">` : `<div style="font-size:10px;color:#64748b;">[Logo Daerah]</div>`;

        if (c.posisi_logo === "kiri_kanan") {
          kopHtml = `<div class="skl-kop-grid"><div>${logoDaerahTag}</div><div>${kopLines}</div><div>${logoSekolahTag}</div></div>`;
        } else if (c.posisi_logo === "kiri_saja") {
          kopHtml = `<div class="skl-kop-grid logo-left-only"><div>${logoSekolahTag}</div><div>${kopLines}</div></div>`;
        } else if (c.posisi_logo === "kanan_saja") {
          kopHtml = `<div class="skl-kop-grid logo-right-only"><div>${kopLines}</div><div>${logoSekolahTag}</div></div>`;
        } else {
          kopHtml = `<div class="skl-kop-grid no-logo"><div>${kopLines}</div></div>`;
        }
      }
    }

    const fieldLabels = {
      nama: ["Nama Peserta Didik", sample.nama_siswa],
      nis: ["NIS", sample.nis],
      nisn: ["NISN", sample.nisn || "-"],
      rombel: ["Kelas / Rombel", sample.rombel_nama],
      jurusan: ["Jurusan / Kompetensi", sample.jurusan],
      nama_ortu: ["Nama Orang Tua / Wali", sample.nama_ortu || "-"],
      alamat: ["Alamat", sample.alamat || "-"],
      status_lulus: ["Status Kelulusan", `<strong>${escHtml((sample.status_lulus || "LULUS").toUpperCase())}</strong>`]
    };

    const bioRows = (r.blok_data_siswa || [])
      .filter((k) => fieldLabels[k])
      .map((k) => {
        const [lbl, val] = fieldLabels[k];
        const renderedVal = k === "status_lulus" ? val : escHtml(val);
        return `<tr><td>${escHtml(lbl)}</td><td>:</td><td>${renderedVal}</td></tr>`;
      })
      .join("");

    const alignCls = c.posisi_ttd === "kiri" ? "align-left" : c.posisi_ttd === "tengah" ? "align-center" : "";
    const ttdImg = a.ttd_ks ? `<img class="skl-ttd-img" src="${escHtml(a.ttd_ks)}" alt="TTD KS">` : "";
    const stempelImg = c.tampilkan_stempel && a.stempel ? `<img class="skl-stempel-img" src="${escHtml(a.stempel)}" alt="Stempel">` : "";

    sheet.innerHTML = `
      ${kopHtml}
      <div class="skl-title-block">
        <h2>${escHtml(applyVars(r.judul, sample))}</h2>
        <p>Nomor: ${escHtml(applyVars(r.nomor_surat, sample))}</p>
      </div>
      <p style="margin:0 0 8px;text-align:justify;">${escHtml(applyVars(r.paragraf_1a, sample))}</p>
      <p style="margin:0 0 8px;text-align:justify;">${escHtml(applyVars(r.paragraf_1b, sample))}</p>
      <table class="skl-bio-table">${bioRows}</table>
      <p style="margin:8px 0;text-align:justify;">${escHtml(applyVars(r.paragraf_2a, sample))}</p>
      <p style="margin:8px 0;text-align:justify;">${escHtml(applyVars(r.paragraf_2b, sample))}</p>
      <p style="margin:8px 0 14px;text-align:justify;">${escHtml(applyVars(r.penutup, sample))}</p>
      <div class="skl-signature-wrap ${alignCls}">
        <div class="skl-signature-box">
          <div>${escHtml(r.kota_surat || "")}, ${escHtml(r.tanggal_surat || "")}</div>
          <div>${escHtml(r.jabatan_ks || "Kepala Sekolah")},</div>
          <div class="skl-stamp-area">
            ${stempelImg}
            ${ttdImg}
          </div>
          <div style="font-weight:bold;text-decoration:underline;">${escHtml(r.nama_ks || "")}</div>
          <div>NIP. ${escHtml(r.nip_ks || "-")}</div>
        </div>
      </div>
    `;
  }

  /* ---------- Save All Announcement Settings to Supabase / Local ---------- */
  async function saveAllSettings() {
    ensureSettingReady();
    collectJadwalFromForm();
    collectRedaksiFromForm();
    collectDokumenFromForm();

    if (settingData.waktu_buka && settingData.waktu_tutup) {
      const tBuka = new Date(settingData.waktu_buka).getTime();
      const tTutup = new Date(settingData.waktu_tutup).getTime();
      if (!Number.isNaN(tBuka) && !Number.isNaN(tTutup) && tTutup <= tBuka) {
        toast("Perhatian: Waktu tutup pengumuman harus lebih akhir daripada waktu buka.");
        return;
      }
    }

    const sb = getSupabase();
    try {
      if (sb && isUuid(schoolData?.id) && isUuid(activeYear?.id)) {
        const payload = {
          school_id: schoolData.id,
          academic_year_id: activeYear.id,
          waktu_buka: settingData.waktu_buka,
          waktu_tutup: settingData.waktu_tutup,
          zona_waktu: settingData.zona_waktu,
          tampilkan_nilai: settingData.tampilkan_nilai,
          mode_download: settingData.mode_download,
          link_download_umum: settingData.link_download_umum,
          aset_grafis: settingData.aset_grafis,
          template_redaksi: settingData.template_redaksi,
          config_cetak: settingData.config_cetak,
          updated_at: new Date().toISOString()
        };

        if (settingData.id && isUuid(settingData.id)) {
          const upd = await runQueued(() => sb.from("announcement_settings").update(payload).eq("id", settingData.id));
          if (upd.error) throw upd.error;
        } else {
          const ups = await runQueued(() =>
            sb
              .from("announcement_settings")
              .upsert([payload], { onConflict: "school_id,academic_year_id" })
              .select("id")
              .maybeSingle()
          );
          if (ups.error) throw ups.error;
          if (ups.data?.id) settingData.id = ups.data.id;
        }
      } else if (window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        const idx = db.announcement_settings.findIndex(
          (x) => x.school_id === schoolData.id && x.academic_year_id === activeYear.id
        );
        if (idx >= 0) {
          db.announcement_settings[idx] = { ...db.announcement_settings[idx], ...settingData };
        } else {
          db.announcement_settings.push({ ...settingData, id: "set-" + Date.now() });
        }
        window.AppConfig.saveDB(db);
      } else {
        throw new Error("Koneksi database sekolah atau tahun ajaran aktif belum siap.");
      }

      renderLiveDocumentPreview();
      toast("Seluruh pengaturan berhasil disimpan!");
    } catch (err) {
      toast("Gagal menyimpan pengaturan: " + (err.message || err));
    }
  }

  /* ---------- Event Wiring ---------- */
  function initEventListeners() {
    ["btn-save-all-top", "btn-save-jadwal", "btn-save-redaksi", "btn-save-dokumen"].forEach((id) => {
      const btn = $(id);
      if (btn) btn.addEventListener("click", saveAllSettings);
    });

    if ($("btn-copy-portal-url")) {
      $("btn-copy-portal-url").addEventListener("click", () => {
        const url = $("portal-direct-url")?.value || "";
        navigator.clipboard?.writeText(url);
        toast("Tautan portal siswa berhasil disalin.");
      });
    }

    if ($("btn-refresh-dashboard")) {
      $("btn-refresh-dashboard").addEventListener("click", async () => {
        await loadAllData(false);
        toast("Data dashboard diperbarui.");
      });
    }

    if ($("search-check-log")) {
      $("search-check-log").addEventListener("input", () => renderCheckLogTable());
    }

    // Tab Rombel & Siswa
    if ($("btn-download-template")) {
      $("btn-download-template").addEventListener("click", downloadStudentTemplateExcel);
    }
    if ($("input-upload-template")) {
      $("input-upload-template").addEventListener("change", (e) => {
        const f = e.target.files?.[0];
        if (f) handleTemplateUpload(f);
        e.target.value = "";
      });
    }

    if ($("select-rombel-filter")) {
      $("select-rombel-filter").addEventListener("change", (e) => {
        const val = e.target.value;
        if (val === "__SEARCH__") {
          isStudentSearchMode = true;
          selectedRombelFilter = "ALL";
          $("select-rombel-filter").classList.add("hidden");
          const wrap = $("siswa-search-box-wrap");
          if (wrap) wrap.classList.remove("hidden");
          studentCurrentPage = 1;
          renderStudentTable();
          setTimeout(() => $("search-siswa-input")?.focus(), 20);
          return;
        }
        selectedRombelFilter = val || "ALL";
        studentCurrentPage = 1;
        renderStudentTable();
      });
    }

    if ($("btn-close-siswa-search")) {
      $("btn-close-siswa-search").addEventListener("click", () => {
        isStudentSearchMode = false;
        const inp = $("search-siswa-input");
        if (inp) inp.value = "";
        const { names } = getSortedRombelCounts();
        selectedRombelFilter = names.length > 0 ? names[0] : "ALL";
        studentCurrentPage = 1;
        renderRombelFilterDropdown();
        renderStudentTable();
      });
    }

    if ($("search-siswa-input")) {
      $("search-siswa-input").addEventListener("input", () => {
        studentCurrentPage = 1;
        renderStudentTable();
      });
      $("search-siswa-input").addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          $("btn-close-siswa-search")?.click();
        }
      });
    }

    if ($("select-page-size")) {
      $("select-page-size").addEventListener("change", (e) => {
        const val = e.target.value;
        studentPageSize = val === "ALL" ? "ALL" : Number(val) || 20;
        studentCurrentPage = 1;
        renderStudentTable();
      });
    }

    if ($("btn-prev-page")) {
      $("btn-prev-page").addEventListener("click", () => {
        if (studentCurrentPage > 1) {
          studentCurrentPage -= 1;
          renderStudentTable();
        }
      });
    }

    if ($("btn-next-page")) {
      $("btn-next-page").addEventListener("click", () => {
        studentCurrentPage += 1;
        renderStudentTable();
      });
    }

    // Sorting Header Tabel Siswa
    document.querySelectorAll("#table-siswa-master th.sortable-th").forEach((th) => {
      th.addEventListener("click", () => {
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

    // Ceklis Massal & Hapus Terpilih
    if ($("chk-header-all")) {
      $("chk-header-all").addEventListener("click", (e) => e.stopPropagation());
      $("chk-header-all").addEventListener("change", (e) => {
        const checked = e.target.checked;
        document.querySelectorAll("#tbody-siswa .stu-row-chk").forEach((chk) => {
          const sid = chk.getAttribute("data-stu-id");
          chk.checked = checked;
          if (sid) {
            if (checked) selectedStudentIds.add(sid);
            else selectedStudentIds.delete(sid);
          }
        });
        updateBulkSelectionUI(getFilteredAndSortedStudents().slice(
          studentPageSize === "ALL" ? 0 : (studentCurrentPage - 1) * (Number(studentPageSize) || 20),
          studentPageSize === "ALL" ? undefined : studentCurrentPage * (Number(studentPageSize) || 20)
        ));
      });
    }

    if ($("btn-check-all")) {
      $("btn-check-all").addEventListener("click", () => {
        getFilteredAndSortedStudents().forEach((s) => selectedStudentIds.add(String(s.id)));
        renderStudentTable();
      });
    }

    if ($("btn-uncheck-all")) {
      $("btn-uncheck-all").addEventListener("click", () => {
        selectedStudentIds.clear();
        renderStudentTable();
      });
    }

    if ($("btn-invert-check")) {
      $("btn-invert-check").addEventListener("click", () => {
        getFilteredAndSortedStudents().forEach((s) => {
          const sid = String(s.id);
          if (selectedStudentIds.has(sid)) selectedStudentIds.delete(sid);
          else selectedStudentIds.add(sid);
        });
        renderStudentTable();
      });
    }

    if ($("btn-delete-selected")) {
      $("btn-delete-selected").addEventListener("click", deleteSelectedStudents);
    }

    if ($("btn-refresh-siswa")) {
      $("btn-refresh-siswa").addEventListener("click", async () => {
        await loadAllData(false);
        toast("Data rombel & siswa diperbarui.");
      });
    }

    if ($("btn-add-student-manual")) {
      $("btn-add-student-manual").addEventListener("click", () => openStudentModal(""));
    }
    if ($("btn-cancel-student")) {
      $("btn-cancel-student").addEventListener("click", () => $("student-modal")?.classList.remove("open"));
    }
    if ($("btn-save-student")) {
      $("btn-save-student").addEventListener("click", saveStudentFromModal);
    }
    if ($("student-modal")) {
      $("student-modal").addEventListener("click", (e) => {
        if (e.target === $("student-modal")) $("student-modal").classList.remove("open");
      });
    }

    // Batasi input digit angka pada modal NIS & NISN
    ["stu-nis", "stu-nisn"].forEach((id) => {
      const inp = $(id);
      if (inp) {
        inp.addEventListener("input", () => {
          inp.value = inp.value.replace(/\D/g, "").slice(0, 10);
        });
      }
    });

    // Tab Dokumen
    if ($("btn-add-ext-link")) {
      $("btn-add-ext-link").addEventListener("click", () => {
        ensureSettingReady();
        const cur = collectExternalLinksFromDOM();
        cur.push({ label: `Link ${cur.length + 1}`, url: "" });
        settingData.config_cetak.links_eksternal = cur;
        renderExternalLinksRepeater(cur);
      });
    }

    [
      "prt-kertas",
      "prt-font",
      "prt-margin-top",
      "prt-margin-bottom",
      "prt-margin-left",
      "prt-margin-right",
      "prt-posisi-logo",
      "prt-posisi-ttd",
      "prt-tampil-kop",
      "prt-stempel"
    ].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener("change", renderLiveDocumentPreview);
    });

    if ($("btn-open-full-preview")) {
      $("btn-open-full-preview").addEventListener("click", async () => {
        await saveAllSettings();
        const firstStu = studentList.find((s) => s.is_active !== false) || studentList[0];
        if (!firstStu) {
          toast("Tambahkan minimal 1 data siswa untuk pratinjau penuh.");
          return;
        }
        window.open(`pengumuman.html?preview_siswa=${encodeURIComponent(firstStu.id)}`, "_blank");
      });
    }

    const openDevModal = () => $("dev-info-modal")?.classList.add("open");
    if ($("btn-contact-dev")) $("btn-contact-dev").addEventListener("click", openDevModal);
    if ($("btn-mob-dev-info")) $("btn-mob-dev-info").addEventListener("click", openDevModal);
    if ($("btn-close-dev-modal")) {
      $("btn-close-dev-modal").addEventListener("click", () => $("dev-info-modal")?.classList.remove("open"));
    }
    if ($("dev-info-modal")) {
      $("dev-info-modal").addEventListener("click", (e) => {
        if (e.target === $("dev-info-modal")) $("dev-info-modal").classList.remove("open");
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        $("student-modal")?.classList.remove("open");
        $("dev-info-modal")?.classList.remove("open");
      }
    });

    if ($("btn-back-dev")) {
      if (session?.from_dev) $("btn-back-dev").classList.remove("hidden");
      $("btn-back-dev").addEventListener("click", () => {
        window.location.href = "dev-dashboard.html";
      });
    }

    const doLogout = () => {
      try {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
      } catch (_) {}
      if (window.AppAuth && typeof window.AppAuth.logout === "function") {
        window.AppAuth.logout();
        return;
      }
      window.location.href = "index.html";
    };
    if ($("btn-logout")) $("btn-logout").addEventListener("click", doLogout);
    if ($("btn-mob-logout")) $("btn-mob-logout").addEventListener("click", doLogout);

    window.addEventListener("resize", () => {
      const dashTab = $("tab-dashboard");
      if (dashTab && !dashTab.classList.contains("hidden")) {
        draw3DPieChart();
      }
    });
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
    initEventListeners();

    await loadAllData(false);
    startRealtimeClock();

    pollTimer = setInterval(() => {
      loadAllData(true);
    }, 30000);
  });
})();
