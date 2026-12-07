/* ==========================================================================
   Portal Login Terpadu (Siswa, Admin Sekolah, Developer) — js/index.js
   - Sinkron penuh dengan struktur elemen index.html & js/net-queue.js
   - Mendukung skema database Supabase bahasa Inggris maupun bahasa Indonesia
     (schools/sekolah, academic_years/tahun_ajaran, announcement_settings/
      pengaturan_pengumuman, students/siswa_kelulusan, rombels/rombel)
   - Anti-lonjakan trafik dengan batas putaran aman agar tidak infinite loop
   - Mendukung parameter URL ?kode=KODESEKOLAH
   ========================================================================== */
(function () {
  "use strict";

  const SESSION_KEY = "pk_active_session_v1";
  const STUDENT_RESULT_KEY = "pk_student_result_v1";
  const SCHOOL_CACHE_KEY = "pk_school_meta_cache_v1";
  const SCHOOL_CACHE_TTL_MS = 3 * 60 * 1000;
  const MAX_TRANSIENT_WAVES = 6;
  const ZONES = ["WIB", "WITA", "WIT"];
  const ZONE_OFFSETS = { WIB: 7, WITA: 8, WIT: 9 };
  const SHORT_MONTHS = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des"
  ];

  let sbClient = null;
  let serverOffsetMs = 0;
  let currentZoneIdx = 0;
  let clockTimer = null;
  let countdownTimer = null;
  let queueTimer = null;
  let activeSchoolInfo = null;
  let isCheckingSchool = false;
  let isLoggingInStudent = false;

  function $(id) {
    return document.getElementById(id);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  }

  function withTimeout(promise, timeoutMs) {
    const ms = Number(timeoutMs) || 8500;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const err = new Error("Request timeout");
        err.code = "TIMEOUT";
        reject(err);
      }, ms);

      Promise.resolve(promise)
        .then((val) => {
          clearTimeout(timer);
          resolve(val);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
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
    if (window.sb) {
      sbClient = window.sb;
      return sbClient;
    }
    const url = window.AppConfig?.SUPABASE_URL || window.SUPABASE_URL;
    const key = window.AppConfig?.SUPABASE_ANON_KEY || window.SUPABASE_ANON_KEY;
    if (url && key && window.supabase && typeof window.supabase.createClient === "function") {
      sbClient = window.supabase.createClient(url, key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
    }
    return sbClient;
  }

  function runQueued(fn, options) {
    const timeoutMs = options?.timeoutMs || 8500;
    const exec = () => withTimeout(fn(), timeoutMs);
    if (window.NetQueue && typeof window.NetQueue.enqueue === "function") {
      return withTimeout(window.NetQueue.enqueue(fn, options), timeoutMs + 1500);
    }
    if (window.NetQueue && typeof window.NetQueue.run === "function") {
      return withTimeout(window.NetQueue.run(fn), timeoutMs + 1500);
    }
    return exec();
  }

  function isTransientError(errOrRes) {
    if (window.NetQueue && typeof window.NetQueue.isTransientTrafficError === "function") {
      if (window.NetQueue.isTransientTrafficError(errOrRes)) return true;
    }
    if (!errOrRes) return false;
    const status = Number(errOrRes.status || errOrRes.code || 0);
    if ([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 524].includes(status)) {
      return true;
    }
    const codeStr = String(errOrRes.code || "").toUpperCase();
    // PGRST202 = fungsi RPC tidak ditemukan, 42P01 = tabel tidak ditemukan -> bukan transient trafik
    if (codeStr === "PGRST202" || codeStr === "42P01" || codeStr === "42703" || codeStr === "42501") {
      return false;
    }
    const msg = String(errOrRes.message || errOrRes.details || codeStr).toLowerCase();
    return (
      msg.includes("429") ||
      msg.includes("timeout") ||
      msg.includes("failed to fetch") ||
      msg.includes("network") ||
      msg.includes("abort") ||
      msg.includes("502") ||
      msg.includes("503") ||
      msg.includes("504")
    );
  }

  function getWaveDuration(channel, wave) {
    if (window.NetQueue && typeof window.NetQueue.getWaveDurationMs === "function") {
      return window.NetQueue.getWaveDurationMs(channel, wave);
    }
    const w = Math.max(1, Number(wave) || 1);
    return Math.min(10000, 1300 * w + Math.floor(Math.random() * 700));
  }

  function saveActiveSession(sessionObj) {
    if (!sessionObj) return;
    if (window.AppAuth && typeof window.AppAuth.setSession === "function") {
      window.AppAuth.setSession(sessionObj);
      return;
    }
    try {
      const serialized = JSON.stringify(sessionObj);
      sessionStorage.setItem(SESSION_KEY, serialized);
      localStorage.setItem(SESSION_KEY, serialized);
    } catch (_) {}
  }

  function parseScheduleTimestamp(rawVal, zona) {
    if (!rawVal) return 0;
    if (rawVal instanceof Date) {
      const t = rawVal.getTime();
      return Number.isNaN(t) ? 0 : t;
    }
    const str = String(rawVal).trim();
    if (!str) return 0;

    // Jika sudah memiliki zona waktu eksplisit (Z atau +07:00 / -05:00)
    if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) {
      const t = new Date(str).getTime();
      return Number.isNaN(t) ? 0 : t;
    }

    // Jika format YYYY-MM-DD HH:mm:ss atau YYYY-MM-DDTHH:mm:ss tanpa offset zona waktu,
    // terapkan offset zona waktu sekolah (WIB +07:00, WITA +08:00, WIT +09:00)
    const offsetMap = { WIB: "+07:00", WITA: "+08:00", WIT: "+09:00" };
    const tzOffset = offsetMap[String(zona || "WIB").toUpperCase()] || "+07:00";
    const isoCandidate = str.replace(" ", "T") + tzOffset;
    const parsedIso = new Date(isoCandidate).getTime();
    if (!Number.isNaN(parsedIso)) return parsedIso;

    const fallback = new Date(str).getTime();
    return Number.isNaN(fallback) ? 0 : fallback;
  }

  /* ---------- Cache Metadata Sekolah ---------- */
  function readCachedSchoolInfo(code) {
    try {
      const raw =
        sessionStorage.getItem(SCHOOL_CACHE_KEY) || localStorage.getItem(SCHOOL_CACHE_KEY);
      if (!raw) return null;
      const map = JSON.parse(raw);
      const entry = map && map[code];
      if (!entry || !entry.info || !entry.info.school_id) return null;
      if (Date.now() - Number(entry.savedAt || 0) > SCHOOL_CACHE_TTL_MS) return null;
      return entry.info;
    } catch (_) {
      return null;
    }
  }

  function writeCachedSchoolInfo(code, info) {
    if (!code || !info || !info.school_id) return;
    try {
      const raw =
        sessionStorage.getItem(SCHOOL_CACHE_KEY) || localStorage.getItem(SCHOOL_CACHE_KEY);
      const map = raw ? JSON.parse(raw) : {};
      map[code] = { savedAt: Date.now(), info };
      const serialized = JSON.stringify(map);
      sessionStorage.setItem(SCHOOL_CACHE_KEY, serialized);
      localStorage.setItem(SCHOOL_CACHE_KEY, serialized);
    } catch (_) {}
  }

  /* ---------- Animator Progress Bar Gelombang ---------- */
  function createWaveProgressController(onTick) {
    let rafId = null;
    let active = false;
    let startTs = 0;
    let durationMs = 1500;
    let wave = 1;
    let currentPct = 0;

    function stopRaf() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function step(now) {
      if (!active) return;
      const elapsed = now - startTs;
      const ratio = Math.min(1, elapsed / Math.max(450, durationMs));
      const eased = 1 - Math.pow(1 - ratio, 2.15);
      currentPct = Math.min(94, Math.max(currentPct, Math.round(eased * 94)));
      if (typeof onTick === "function") {
        onTick({ pct: currentPct, wave, elapsed, durationMs, done: false });
      }
      if (ratio < 1) {
        rafId = requestAnimationFrame(step);
      }
    }

    return {
      startWave(nextWave, nextDurationMs) {
        stopRaf();
        active = true;
        wave = Math.max(1, Number(nextWave) || 1);
        durationMs = Math.max(600, Number(nextDurationMs) || 1500);
        currentPct = 4;
        startTs = performance.now();
        if (typeof onTick === "function") {
          onTick({ pct: currentPct, wave, elapsed: 0, durationMs, done: false });
        }
        rafId = requestAnimationFrame(step);
      },
      async finishWave(pauseMs) {
        stopRaf();
        currentPct = 100;
        if (typeof onTick === "function") {
          onTick({ pct: 100, wave, elapsed: durationMs, durationMs, done: true });
        }
        if (pauseMs && pauseMs > 0) {
          await sleep(pauseMs);
        }
      },
      stop() {
        active = false;
        stopRaf();
        currentPct = 0;
      }
    };
  }

  function getActiveViewId() {
    const activePanel = document.querySelector(".view-panel.active");
    return activePanel ? activePanel.id : "view-kode";
  }

  function resolveAlertElement(targetId) {
    if (targetId && $(targetId)) return $(targetId);
    const activeView = getActiveViewId();
    if (activeView === "view-login") return $("alert-login");
    if (activeView === "view-dev-login") return $("alert-dev");
    return $("alert-kode");
  }

  function showAlert(msg, type, targetId) {
    const box = resolveAlertElement(targetId);
    if (!box) return;
    box.textContent = msg;
    const variant =
      type === "success"
        ? "alert-success"
        : type === "warning"
        ? "alert-warning"
        : type === "info"
        ? "alert-info"
        : "alert-error";
    box.className = `alert ${variant}`;
    box.classList.remove("hidden", "alert-fading");
  }

  function hideAlert(targetId) {
    const targets = targetId
      ? [$(targetId)]
      : [$("alert-kode"), $("alert-login"), $("alert-dev")];
    targets.forEach((box) => {
      if (!box) return;
      box.classList.remove("alert-fading");
      box.classList.add("hidden");
      box.textContent = "";
    });
  }

  function switchView(viewId) {
    document.querySelectorAll(".view-panel").forEach((el) => {
      if (el.id === viewId) {
        el.classList.add("active");
        el.classList.remove("hidden");
      } else {
        el.classList.remove("active");
      }
    });
  }

  function buildInitialsLogoDataUri(schoolName) {
    const words = String(schoolName || "SK")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const initials =
      words.length >= 2
        ? (words[0][0] + words[1][0]).toUpperCase()
        : String(schoolName || "SK").slice(0, 2).toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="22" fill="#143263"/><rect x="4" y="4" width="88" height="88" rx="19" fill="none" stroke="#e0a71d" stroke-width="3"/><text x="48" y="57" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="34" font-weight="800" fill="#ffffff">${initials}</text></svg>`;
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
  }

  function setStudentFormLocked(locked) {
    const wrap = $("siswa-locked-wrap");
    const nisnInput = $("siswa-nisn");
    const tokenInput = $("siswa-token");
    const submitBtn = $("btn-login-siswa");
    const closedWarn = $("login-closed-warning");

    if (wrap) wrap.classList.toggle("is-locked", !!locked);
    if (nisnInput) nisnInput.disabled = !!locked;
    if (tokenInput) tokenInput.disabled = !!locked;
    if (submitBtn) submitBtn.disabled = !!locked;
    if (closedWarn) closedWarn.classList.toggle("hidden", !locked);
  }

  function activateLoginTab(role) {
    const isAdmin = role === "admin";
    const tabSiswa = $("tab-siswa");
    const tabAdmin = $("tab-admin");
    const formSiswa = $("form-login-siswa");
    const formAdmin = $("form-login-admin");

    if (tabSiswa) {
      tabSiswa.classList.toggle("active", !isAdmin);
      tabSiswa.setAttribute("aria-selected", !isAdmin ? "true" : "false");
    }
    if (tabAdmin) {
      tabAdmin.classList.toggle("active", isAdmin);
      tabAdmin.setAttribute("aria-selected", isAdmin ? "true" : "false");
    }

    hideAlert("alert-login");

    if (isAdmin) {
      formSiswa?.classList.add("hidden");
      formAdmin?.classList.remove("hidden");
      $("admin-token")?.focus();
    } else {
      formAdmin?.classList.add("hidden");
      formSiswa?.classList.remove("hidden");
      if (!$("siswa-nisn")?.disabled) {
        $("siswa-nisn")?.focus();
      }
    }
  }

  /* ---------- Jam Realtime & Zona Waktu ---------- */
  function renderClock() {
    const zona = ZONES[currentZoneIdx] || "WIB";
    const offHours = ZONE_OFFSETS[zona] || 7;
    const nowServerMs = Date.now() + serverOffsetMs;
    const shifted = new Date(nowServerMs + offHours * 3600000);

    const dd = String(shifted.getUTCDate()).padStart(2, "0");
    const monthShort = SHORT_MONTHS[shifted.getUTCMonth()] || "Jan";
    const yyyy = shifted.getUTCFullYear();

    const hh = String(shifted.getUTCHours()).padStart(2, "0");
    const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
    const ss = String(shifted.getUTCSeconds()).padStart(2, "0");

    if ($("rt-time")) $("rt-time").textContent = `${hh}:${mm}:${ss}`;
    if ($("rt-date")) $("rt-date").textContent = `${dd} ${monthShort} ${yyyy}`;
    if ($("rt-tz-label")) $("rt-tz-label").textContent = zona;
  }

  function startPortalClock() {
    clearInterval(clockTimer);
    renderClock();
    clockTimer = setInterval(renderClock, 1000);
  }

  /* ---------- Helper UI Progress Bar Tombol Cek Kode Sekolah ---------- */
  function setCheckCodeButtonProgress(isLoading, pct, wave) {
    const btnCek = $("btn-cek-kode");
    const fillEl = $("btn-cek-progress-fill");
    const spinEl = $("btn-cek-spinner");
    const labelEl = $("btn-cek-label");
    const pctEl = $("btn-cek-pct");
    const resetBtn = $("btn-reset-kode");

    if (!btnCek) return;

    if (!isLoading) {
      btnCek.disabled = false;
      btnCek.classList.remove("is-queue-loading");
      if (fillEl) fillEl.style.width = "0%";
      if (spinEl) spinEl.classList.add("hidden");
      if (pctEl) {
        pctEl.classList.add("hidden");
        pctEl.textContent = "0%";
      }
      if (labelEl) labelEl.textContent = "Cek Kode Sekolah →";
      if (resetBtn) resetBtn.disabled = false;
      return;
    }

    const safePct = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    const safeWave = Math.max(1, Number(wave) || 1);

    btnCek.disabled = true;
    btnCek.classList.add("is-queue-loading");
    if (resetBtn) resetBtn.disabled = true;
    if (fillEl) fillEl.style.width = `${safePct}%`;
    if (spinEl) spinEl.classList.remove("hidden");
    if (pctEl) {
      pctEl.classList.remove("hidden");
      pctEl.textContent = `${safePct}%`;
    }

    if (labelEl) {
      if (safeWave === 1) {
        labelEl.textContent = safePct < 55 ? "Mengantre Akses..." : "Memeriksa Kode...";
      } else {
        labelEl.textContent = `Antrean Putaran #${safeWave}...`;
      }
    }
  }

  /* ---------- Cek Kode Akses Sekolah (Multi-Skema & Anti-Lonjakan) ---------- */
  async function querySchoolTableFallback(sb, code) {
    // 1. Coba tabel "schools" (skema Inggris)
    let schoolRow = null;
    let isIndonesianSchema = false;

    const resEn = await runQueued(
      () => sb.from("schools").select("*").ilike("access_code", code).maybeSingle(),
      { timeoutMs: 8000 }
    );

    if (resEn.error && isTransientError(resEn.error)) {
      return { status: "retry" };
    }

    if (!resEn.error && resEn.data) {
      schoolRow = resEn.data;
    } else {
      // 2. Coba tabel "sekolah" (skema Indonesia)
      const resId = await runQueued(
        () => sb.from("sekolah").select("*").ilike("kode_akses", code).maybeSingle(),
        { timeoutMs: 8000 }
      );
      if (resId.error && isTransientError(resId.error)) {
        return { status: "retry" };
      }
      if (!resId.error && resId.data) {
        schoolRow = resId.data;
        isIndonesianSchema = true;
      }
    }

    if (!schoolRow) {
      return { status: "not_found" };
    }

    if (schoolRow.is_active === false) {
      return { status: "invalid", message: "Akun sekolah sedang dinonaktifkan." };
    }

    // Ambil tahun ajaran aktif
    let taRow = null;
    if (!isIndonesianSchema) {
      const resTaEn = await runQueued(
        () =>
          sb
            .from("academic_years")
            .select("*")
            .eq("school_id", schoolRow.id)
            .eq("is_active", true)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        { timeoutMs: 8000 }
      );
      if (resTaEn.error && isTransientError(resTaEn.error)) {
        return { status: "retry" };
      }
      taRow = resTaEn.data || null;
    }

    if (!taRow) {
      const resTaId = await runQueued(
        () =>
          sb
            .from("tahun_ajaran")
            .select("*")
            .eq("is_active", true)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        { timeoutMs: 8000 }
      );
      if (resTaId.error && isTransientError(resTaId.error)) {
        return { status: "retry" };
      }
      taRow = resTaId.data || null;
    }

    // Ambil pengaturan pengumuman
    let setRow = null;
    if (!isIndonesianSchema) {
      let qSet = sb.from("announcement_settings").select("*").eq("school_id", schoolRow.id);
      if (taRow?.id) qSet = qSet.eq("academic_year_id", taRow.id);
      const resSetEn = await runQueued(() => qSet.limit(1).maybeSingle(), { timeoutMs: 8000 });
      if (resSetEn.error && isTransientError(resSetEn.error)) {
        return { status: "retry" };
      }
      setRow = resSetEn.data || null;
    }

    if (!setRow) {
      let qSetId = sb.from("pengaturan_pengumuman").select("*").eq("sekolah_id", schoolRow.id);
      if (taRow?.id) qSetId = qSetId.eq("tahun_ajaran_id", taRow.id);
      const resSetId = await runQueued(() => qSetId.limit(1).maybeSingle(), { timeoutMs: 8000 });
      if (resSetId.error && isTransientError(resSetId.error)) {
        return { status: "retry" };
      }
      setRow = resSetId.data || null;
    }

    const aset = setRow?.aset_grafis || {};
    return {
      status: "found",
      info: {
        school_id: schoolRow.id,
        sekolah_id: schoolRow.id,
        nama_sekolah: schoolRow.nama_sekolah || schoolRow.name || "Sekolah",
        jenjang: schoolRow.jenjang || schoolRow.tingkat || "SEKOLAH",
        kode_akses: code,
        alamat: schoolRow.alamat || "",
        npsn: schoolRow.npsn || "-",
        admin_token: schoolRow.admin_token || schoolRow.token_admin || setRow?.admin_token || null,
        logo_sekolah: aset.logo_sekolah || schoolRow.logo_url || "",
        tahun_ajaran_id: taRow?.id || null,
        tahun_ajaran: taRow?.nama || taRow?.name || schoolRow.tahun_pelajaran || "2026/2027",
        waktu_buka: setRow?.waktu_buka || null,
        waktu_tutup: setRow?.waktu_tutup || null,
        zona_waktu: setRow?.zona_waktu || "WIB"
      }
    };
  }

  async function fetchSchoolInfoOnce(sb, code) {
    const rpcRes = await runQueued(
      () => sb.rpc("get_info_sekolah", { p_kode_akses: code }),
      { timeoutMs: 8000 }
    );

    if (rpcRes.error) {
      if (isTransientError(rpcRes.error)) {
        return { status: "retry" };
      }
    } else if (rpcRes.data) {
      const payload = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
      const resolvedSchoolId = payload?.school_id || payload?.sekolah_id || payload?.id;
      if (
        payload &&
        payload.ok !== false &&
        (resolvedSchoolId || payload.nama_sekolah || payload.name)
      ) {
        if (payload.server_time) {
          const st = new Date(payload.server_time).getTime();
          if (!Number.isNaN(st)) serverOffsetMs = st - Date.now();
        }
        const aset = payload.aset_grafis || {};
        // Jika RPC belum menyertakan school_id, lengkapi dari tabel
        if (!resolvedSchoolId) {
          const fallbackFull = await querySchoolTableFallback(sb, code);
          if (fallbackFull.status === "found" && fallbackFull.info) {
            return fallbackFull;
          }
        }
        return {
          status: "found",
          info: {
            school_id: resolvedSchoolId,
            sekolah_id: resolvedSchoolId,
            nama_sekolah: payload.nama_sekolah || payload.name,
            jenjang: payload.jenjang || payload.tingkat || "SEKOLAH",
            kode_akses: code,
            alamat: payload.alamat || "",
            npsn: payload.npsn || "-",
            admin_token: payload.admin_token || payload.token_admin || null,
            logo_sekolah: payload.logo_sekolah || aset.logo_sekolah || "",
            tahun_ajaran_id: payload.tahun_ajaran_id || payload.academic_year_id || null,
            tahun_ajaran: payload.tahun_ajaran || payload.academic_year || "2026/2027",
            waktu_buka: payload.waktu_buka || null,
            waktu_tutup: payload.waktu_tutup || null,
            zona_waktu: payload.zona_waktu || "WIB"
          }
        };
      }
      if (payload && payload.ok === false) {
        return {
          status: "invalid",
          message: payload.message || "Kode akses sekolah tidak ditemukan atau tidak aktif."
        };
      }
    }

    return querySchoolTableFallback(sb, code);
  }

  function lookupLocalSchoolFallback(code) {
    if (!window.AppConfig || typeof window.AppConfig.loadDB !== "function") return null;
    const db = window.AppConfig.loadDB();
    const s = (db.schools || db.sekolah || []).find(
      (x) => String(x.kode_akses || x.access_code || "").toUpperCase() === code
    );
    if (!s) return null;

    const taList = db.academic_years || db.tahun_ajaran || [];
    const ta =
      taList.find((y) => (y.school_id || y.sekolah_id) === s.id && y.is_active) || {
        id: "ta-local",
        name: "2026/2027",
        nama: "2026/2027"
      };
    const st =
      typeof window.AppConfig.getPengaturan === "function"
        ? window.AppConfig.getPengaturan(db, s.id, ta.id)
        : null;
    return {
      school_id: s.id,
      sekolah_id: s.id,
      nama_sekolah: s.nama_sekolah || s.name,
      jenjang: s.jenjang || s.tingkat || "SEKOLAH",
      kode_akses: code,
      alamat: s.alamat || "",
      npsn: s.npsn || "-",
      admin_token: s.admin_token || s.token_admin || st?.admin_token || null,
      logo_sekolah: st?.aset_grafis?.logo_sekolah || "",
      tahun_ajaran_id: ta.id,
      tahun_ajaran: ta.name || ta.nama || "2026/2027",
      waktu_buka: st?.waktu_buka || null,
      waktu_tutup: st?.waktu_tutup || null,
      zona_waktu: st?.zona_waktu || "WIB"
    };
  }

  async function lookupSchoolByCode(rawCode) {
    if (isCheckingSchool) return;

    const code = String(rawCode || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

    if (code.length !== 6) {
      showAlert("Kode akses sekolah harus 6 karakter huruf atau angka.", "error", "alert-kode");
      return;
    }

    hideAlert("alert-kode");
    isCheckingSchool = true;

    const progressCtrl = createWaveProgressController(({ pct, wave }) => {
      setCheckCodeButtonProgress(true, pct, wave);
    });

    try {
      const sb = getSupabase();
      let resolvedInfo = null;

      const cachedInfo = readCachedSchoolInfo(code);
      if (cachedInfo) {
        const fastDur = getWaveDuration("cached_fast", 1);
        progressCtrl.startWave(1, fastDur);
        await sleep(Math.min(620, fastDur));
        await progressCtrl.finishWave(140);
        resolvedInfo = cachedInfo;
      } else if (sb) {
        let wave = 1;
        while (!resolvedInfo && wave <= MAX_TRANSIENT_WAVES) {
          const waveDuration = getWaveDuration("school", wave);
          progressCtrl.startWave(wave, waveDuration);

          const minVisualGate = sleep(Math.min(waveDuration, wave === 1 ? 750 : 1150));
          let attemptOutcome = { status: "retry" };

          try {
            const [res] = await Promise.all([
              fetchSchoolInfoOnce(sb, code),
              minVisualGate
            ]);
            attemptOutcome = res;
          } catch (err) {
            await minVisualGate;
            if (isTransientError(err) && window.NetQueue?.reportCongestion) {
              window.NetQueue.reportCongestion(1);
            }
            attemptOutcome = { status: "retry" };
          }

          if (attemptOutcome.status === "found" && attemptOutcome.info) {
            await progressCtrl.finishWave(160);
            resolvedInfo = attemptOutcome.info;
            writeCachedSchoolInfo(code, resolvedInfo);
            break;
          }

          if (attemptOutcome.status === "invalid") {
            progressCtrl.stop();
            showAlert(attemptOutcome.message, "error", "alert-kode");
            return;
          }

          if (attemptOutcome.status === "not_found") {
            const localInfo = lookupLocalSchoolFallback(code);
            if (localInfo) {
              await progressCtrl.finishWave(160);
              resolvedInfo = localInfo;
              break;
            }
            progressCtrl.stop();
            showAlert(
              "Kode akses sekolah tidak ditemukan. Periksa kembali 6 karakter kode sekolah Anda.",
              "error",
              "alert-kode"
            );
            return;
          }

          await progressCtrl.finishWave(220);
          wave += 1;
        }

        if (!resolvedInfo) {
          progressCtrl.stop();
          showAlert(
            "Server sedang sibuk atau koneksi tidak stabil. Silakan tekan Cek Kode Sekolah kembali.",
            "warning",
            "alert-kode"
          );
          return;
        }
      } else {
        progressCtrl.startWave(1, 650);
        await sleep(520);
        const localInfo = lookupLocalSchoolFallback(code);
        if (!localInfo) {
          progressCtrl.stop();
          showAlert(
            "Koneksi ke server Supabase belum siap. Periksa jaringan internet Anda lalu muat ulang halaman.",
            "error",
            "alert-kode"
          );
          return;
        }
        await progressCtrl.finishWave(160);
        resolvedInfo = localInfo;
      }

      activeSchoolInfo = resolvedInfo;
      if (resolvedInfo.zona_waktu && ZONES.includes(resolvedInfo.zona_waktu)) {
        currentZoneIdx = ZONES.indexOf(resolvedInfo.zona_waktu);
        renderClock();
      }

      if ($("login-school-name")) $("login-school-name").textContent = resolvedInfo.nama_sekolah;
      if ($("login-school-meta")) {
        $("login-school-meta").textContent =
          `${resolvedInfo.jenjang} • TA ${resolvedInfo.tahun_ajaran} • Kode ${code}`;
      }
      const logoImg = $("login-school-logo");
      if (logoImg) {
        logoImg.onerror = () => {
          logoImg.onerror = null;
          logoImg.src = buildInitialsLogoDataUri(resolvedInfo.nama_sekolah);
        };
        logoImg.src = resolvedInfo.logo_sekolah || buildInitialsLogoDataUri(resolvedInfo.nama_sekolah);
      }

      evaluateScheduleAndRoute();
    } finally {
      progressCtrl.stop();
      setCheckCodeButtonProgress(false, 0, 1);
      isCheckingSchool = false;
    }
  }

  function startQueueTransition() {
    clearInterval(queueTimer);
    switchView("view-queue");

    const bar = $("queue-progress-bar");
    const subtext = $("queue-subtext");
    const totalMs = getWaveDuration("countdown_gate", 1);
    const startTs = Date.now();

    if (bar) bar.style.width = "10%";
    if (subtext) subtext.textContent = "Menghubungkan ke gerbang login...";

    queueTimer = setInterval(() => {
      const elapsed = Date.now() - startTs;
      const pct = Math.min(100, Math.round((elapsed / totalMs) * 100));
      if (bar) bar.style.width = `${pct}%`;
      if (subtext) {
        if (pct < 45) {
          subtext.textContent = `Menunggu giliran antrean sistem (${pct}%)...`;
        } else if (pct < 85) {
          subtext.textContent = `Memverifikasi sesi sekolah (${pct}%)...`;
        } else {
          subtext.textContent = `Membuka panel login siswa (${pct}%)...`;
        }
      }
      if (elapsed >= totalMs) {
        clearInterval(queueTimer);
        setStudentFormLocked(false);
        activateLoginTab("siswa");
        switchView("view-login");
        $("siswa-nisn")?.focus();
      }
    }, 75);
  }

  function evaluateScheduleAndRoute() {
    clearInterval(countdownTimer);
    clearInterval(queueTimer);

    if (!activeSchoolInfo) {
      switchView("view-kode");
      return;
    }

    const zona = activeSchoolInfo.zona_waktu || "WIB";
    const nowServer = Date.now() + serverOffsetMs;
    const tBuka = parseScheduleTimestamp(activeSchoolInfo.waktu_buka, zona);
    const tTutup = parseScheduleTimestamp(activeSchoolInfo.waktu_tutup, zona);

    if (tBuka && nowServer < tBuka) {
      const d = new Date(tBuka);
      const formatted =
        d
          .toLocaleString("id-ID", {
            weekday: "long",
            day: "2-digit",
            month: "long",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
          })
          .replace(/\./g, ":") +
        " " +
        zona;

      if ($("cd-jenjang-badge")) {
        $("cd-jenjang-badge").textContent = `${activeSchoolInfo.jenjang} • TA ${activeSchoolInfo.tahun_ajaran}`;
      }
      if ($("cd-school-name")) $("cd-school-name").textContent = activeSchoolInfo.nama_sekolah;
      if ($("cd-schedule-info")) $("cd-schedule-info").textContent = `Dibuka pada: ${formatted}`;

      switchView("view-countdown");

      const updateCd = () => {
        const rem = tBuka - (Date.now() + serverOffsetMs);
        if (rem <= 0) {
          clearInterval(countdownTimer);
          startQueueTransition();
          return;
        }
        const sec = Math.floor(rem / 1000);
        if ($("cd-days")) $("cd-days").textContent = String(Math.floor(sec / 86400)).padStart(2, "0");
        if ($("cd-hours")) $("cd-hours").textContent = String(Math.floor((sec % 86400) / 3600)).padStart(2, "0");
        if ($("cd-mins")) $("cd-mins").textContent = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
        if ($("cd-secs")) $("cd-secs").textContent = String(sec % 60).padStart(2, "0");
      };

      updateCd();
      countdownTimer = setInterval(updateCd, 1000);
    } else if (tTutup && nowServer > tTutup) {
      setStudentFormLocked(true);
      activateLoginTab("siswa");
      switchView("view-login");
    } else {
      setStudentFormLocked(false);
      activateLoginTab("siswa");
      switchView("view-login");
      $("siswa-nisn")?.focus();
    }
  }

  /* ---------- Helper Validasi Username (NIS / NISN) & Password ---------- */
  function cleanInvisibleChars(val) {
    return String(val ?? "")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .trim();
  }

  function isStudentIdentityMatch(studentRow, inputIdentitas) {
    const cleanIdent = cleanInvisibleChars(inputIdentitas);
    if (!cleanIdent) return false;

    const cleanNis = cleanInvisibleChars(studentRow.nis);
    const rawNisn = cleanInvisibleChars(studentRow.nisn);
    const hasValidNisn =
      rawNisn !== "" && rawNisn !== "-" && rawNisn.toLowerCase() !== "null";

    if (cleanNis !== "" && cleanNis === cleanIdent) return true;
    if (hasValidNisn && rawNisn === cleanIdent) return true;
    return false;
  }

  function isStudentPasswordMatch(studentRow, inputPassword) {
    const cleanPass = cleanInvisibleChars(inputPassword);
    if (!cleanPass) return false;

    const candidates = [
      studentRow.password,
      studentRow.token_akses,
      studentRow.token
    ]
      .map(cleanInvisibleChars)
      .filter((v) => v !== "" && v !== "-" && v.toLowerCase() !== "null");

    return candidates.some((expected) => expected === cleanPass);
  }

  /* ---------- Normalisasi Struktur Data untuk pengumuman.js ---------- */
  function normalizeNilaiArray(rawNilai) {
    let val = rawNilai;
    if (typeof val === "string") {
      try {
        val = JSON.parse(val);
      } catch (_) {
        return [];
      }
    }
    if (Array.isArray(val)) {
      return val.map((item) => ({
        mapel: item?.mapel || item?.nama_mapel || item?.nama || "-",
        nilai: item?.nilai ?? item?.score ?? item?.nilai_akhir ?? 0
      }));
    }
    if (val && typeof val === "object") {
      return Object.entries(val).map(([mapel, nilai]) => ({ mapel, nilai }));
    }
    return [];
  }

  function buildNormalizedStudentPayload(rawPayload) {
    const rawSiswa = rawPayload?.siswa || rawPayload?.student || rawPayload || {};
    const rawSekolah = rawPayload?.sekolah || rawPayload?.school || {};
    const rawPengaturan = rawPayload?.pengaturan || rawPayload?.settings || {};
    const rawRombel = rawPayload?.rombel || {};
    const rawTa = rawPayload?.tahun_ajaran || rawPayload?.academic_year || {};

    const schoolId = String(
      rawSekolah.id ||
        rawSekolah.school_id ||
        rawSekolah.sekolah_id ||
        rawSiswa.school_id ||
        rawSiswa.sekolah_id ||
        activeSchoolInfo?.school_id ||
        activeSchoolInfo?.sekolah_id ||
        "school-1"
    );

    const namaSekolah =
      rawSekolah.nama_sekolah ||
      rawSekolah.name ||
      activeSchoolInfo?.nama_sekolah ||
      "Sekolah";

    const kodeAkses =
      rawSekolah.kode_akses ||
      rawSekolah.access_code ||
      activeSchoolInfo?.kode_akses ||
      "";

    const tahunAjaranId = String(
      (typeof rawTa === "object" && rawTa?.id) ||
        rawSiswa.academic_year_id ||
        rawSiswa.tahun_ajaran_id ||
        activeSchoolInfo?.tahun_ajaran_id ||
        "ta-1"
    );

    const tahunAjaranNama =
      (typeof rawTa === "object" && (rawTa?.nama || rawTa?.name)) ||
      (typeof rawTa === "string" && rawTa) ||
      activeSchoolInfo?.tahun_ajaran ||
      "2026/2027";

    const rombelNama =
      rawRombel.nama_rombel ||
      rawRombel.name ||
      rawSiswa.rombel_nama ||
      rawSiswa.rombels?.name ||
      rawSiswa.rombels?.nama_rombel ||
      rawSiswa.rombel?.nama_rombel ||
      rawSiswa.rombel?.name ||
      "-";

    const rombelJurusan =
      rawRombel.jurusan ||
      rawSiswa.jurusan ||
      rawSiswa.rombels?.jurusan ||
      rawSiswa.rombel?.jurusan ||
      "-";

    const cleanNis = cleanInvisibleChars(rawSiswa.nis);
    const siswaId = String(
      rawSiswa.id ||
        rawSiswa.student_id ||
        rawSiswa.siswa_id ||
        (cleanNis ? `siswa-${cleanNis}` : `siswa-${Date.now()}`)
    );

    const defaultRedaksi = {
      pesan_lulus:
        "Selamat! Berdasarkan hasil rapat dewan guru, Anda dinyatakan LULUS dari satuan pendidikan.",
      pesan_tidak_lulus:
        "Mohon maaf, berdasarkan hasil rapat dewan guru, Anda dinyatakan BELUM LULUS. Silakan menghubungi pihak sekolah.",
      header_instansi: "PEMERINTAH PROVINSI / KABUPATEN\nDINAS PENDIDIKAN",
      judul: "SURAT KETERANGAN KELULUSAN",
      nomor_surat: "421.3 / SKL / {{tahun_ajaran}}",
      paragraf_pembuka:
        "Yang bertanda tangan di bawah ini, Kepala {{nama_sekolah}}, menerangkan bahwa:",
      paragraf_isi:
        "Berdasarkan kriteria kelulusan peserta didik Tahun Pelajaran {{tahun_ajaran}} serta hasil rapat pleno dewan guru, peserta didik tersebut di atas dinyatakan:",
      paragraf_penutup:
        "Demikian surat keterangan ini dibuat untuk dapat dipergunakan sebagaimana mestinya.",
      nama_ks: "Kepala Sekolah",
      nip_ks: "-",
      jabatan_ks: "Kepala Sekolah",
      kota_surat: "Indonesia",
      tanggal_surat: new Date().toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "long",
        year: "numeric"
      })
    };

    const defaultAset = {
      kop: "",
      logo_daerah: "",
      logo_sekolah: activeSchoolInfo?.logo_sekolah || "",
      ttd_ks: "",
      stempel: ""
    };

    const defaultCetak = {
      ukuran_kertas: "A4",
      margin_mm: 16,
      ukuran_font: 12,
      tampilkan_stempel: true
    };

    const mergedPengaturan = {
      ...rawPengaturan,
      template_redaksi: {
        ...defaultRedaksi,
        ...(rawPengaturan.template_redaksi || {})
      },
      aset_grafis: {
        ...defaultAset,
        ...(rawPengaturan.aset_grafis || {})
      },
      config_cetak: {
        ...defaultCetak,
        ...(rawPengaturan.config_cetak || {})
      },
      tampilkan_nilai: Boolean(rawPengaturan.tampilkan_nilai),
      mode_download: rawPengaturan.mode_download || "cetak_pdf",
      link_download_umum: rawPengaturan.link_download_umum || ""
    };

    const normalizedSiswa = {
      ...rawSiswa,
      id: siswaId,
      sekolah_id: schoolId,
      school_id: schoolId,
      tahun_ajaran_id: tahunAjaranId,
      academic_year_id: tahunAjaranId,
      nama_siswa: rawSiswa.nama_siswa || rawSiswa.name || "Peserta Didik",
      nis: cleanNis || "-",
      nisn: cleanInvisibleChars(rawSiswa.nisn) || "-",
      rombel_nama: rombelNama,
      jurusan: rombelJurusan,
      status_lulus: rawSiswa.status_lulus || "LULUS",
      keterangan: rawSiswa.keterangan || "-",
      data_nilai: normalizeNilaiArray(rawSiswa.data_nilai ?? rawSiswa.nilai),
      link_file_pribadi: rawSiswa.link_file_pribadi || ""
    };

    return {
      ok: true,
      sekolah: {
        ...rawSekolah,
        id: schoolId,
        school_id: schoolId,
        sekolah_id: schoolId,
        nama_sekolah: namaSekolah,
        kode_akses: kodeAkses,
        alamat: rawSekolah.alamat || activeSchoolInfo?.alamat || "",
        npsn: rawSekolah.npsn || activeSchoolInfo?.npsn || "-"
      },
      tahun_ajaran: {
        id: tahunAjaranId,
        nama: tahunAjaranNama
      },
      rombel: {
        id: rawRombel.id || rawSiswa.rombel_id || "rombel-1",
        nama_rombel: rombelNama,
        jurusan: rombelJurusan
      },
      pengaturan: mergedPengaturan,
      siswa: normalizedSiswa
    };
  }

  /* ---------- Helper UI Progress Bar Login Siswa ---------- */
  function setStudentLoginProgressUI(visible, pct, wave) {
    const card = $("siswa-login-progress");
    const stageEl = $("siswa-progress-stage");
    const waveEl = $("siswa-progress-wave");
    const pctEl = $("siswa-progress-pct");
    const fillEl = $("siswa-progress-fill");
    const noteEl = $("siswa-progress-note");
    const nisnInput = $("siswa-nisn");
    const tokenInput = $("siswa-token");
    const btn = $("btn-login-siswa");
    const backBtn = $("btn-back-from-login");

    if (!visible) {
      if (card) {
        card.classList.add("hidden");
        card.classList.remove("is-retry-wave");
      }
      if (fillEl) fillEl.style.width = "0%";
      if (nisnInput) nisnInput.disabled = false;
      if (tokenInput) tokenInput.disabled = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Lihat Hasil →";
      }
      if (backBtn) backBtn.disabled = false;
      return;
    }

    const safePct = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    const safeWave = Math.max(1, Number(wave) || 1);

    if (nisnInput) nisnInput.disabled = true;
    if (tokenInput) tokenInput.disabled = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = `Dalam Antrean (${safePct}%)`;
    }
    if (backBtn) backBtn.disabled = true;

    if (card) {
      card.classList.remove("hidden");
      card.classList.toggle("is-retry-wave", safeWave > 1);
    }
    if (fillEl) fillEl.style.width = `${safePct}%`;
    if (pctEl) pctEl.textContent = `${safePct}%`;
    if (waveEl) {
      waveEl.textContent = safeWave === 1 ? "Antrean #1" : `Putaran #${safeWave}`;
    }

    if (stageEl) {
      if (safeWave === 1) {
        if (safePct < 28) {
          stageEl.textContent = "Mengambil slot antrean masuk...";
        } else if (safePct < 62) {
          stageEl.textContent = "Menghubungkan ke server kelulusan...";
        } else if (safePct < 92) {
          stageEl.textContent = "Memverifikasi NIS/NISN & Password...";
        } else {
          stageEl.textContent = "Menyiapkan surat kelulusan...";
        }
      } else {
        if (safePct < 35) {
          stageEl.textContent = "Trafik padat — mengulang antrean otomatis...";
        } else if (safePct < 75) {
          stageEl.textContent = `Menunggu giliran masuk (Putaran #${safeWave})...`;
        } else {
          stageEl.textContent = "Memeriksa ulang jalur masuk siswa...";
        }
      }
    }

    if (noteEl) {
      if (safeWave === 1) {
        noteEl.textContent =
          "Sistem mengatur antrean trafik login secara otomatis. Mohon tunggu sebentar...";
      } else {
        noteEl.textContent =
          "Server sedang ramai diakses bersamaan. Progress bar mengulang otomatis hingga Anda berhasil masuk.";
      }
    }
  }

  /* ---------- Query Tabel Siswa (Mendukung English & Indonesian Schema) ---------- */
  async function queryStudentRowsFallback(sb, schoolId, yearId, safeIdent) {
    // 1. Coba tabel "students" (English schema)
    let qEn = sb
      .from("students")
      .select("*, rombels(name, jurusan)")
      .eq("school_id", schoolId)
      .or(`nis.eq.${safeIdent},nisn.eq.${safeIdent}`);
    if (yearId) qEn = qEn.eq("academic_year_id", yearId);

    let resEn = await runQueued(() => qEn, { timeoutMs: 8500 });
    if (resEn.error && !isTransientError(resEn.error)) {
      let qEnPlain = sb
        .from("students")
        .select("*")
        .eq("school_id", schoolId)
        .or(`nis.eq.${safeIdent},nisn.eq.${safeIdent}`);
      if (yearId) qEnPlain = qEnPlain.eq("academic_year_id", yearId);
      resEn = await runQueued(() => qEnPlain, { timeoutMs: 8500 });
    }

    if (resEn.error && isTransientError(resEn.error)) {
      return { transient: true, rows: [], table: "students" };
    }

    if (!resEn.error && Array.isArray(resEn.data) && resEn.data.length > 0) {
      return { transient: false, rows: resEn.data, table: "students" };
    }

    // Jika filter yearId menghasilkan 0 baris, coba tanpa filter yearId pada tabel "students"
    if (!resEn.error && yearId) {
      const resEnNoYear = await runQueued(
        () =>
          sb
            .from("students")
            .select("*")
            .eq("school_id", schoolId)
            .or(`nis.eq.${safeIdent},nisn.eq.${safeIdent}`),
        { timeoutMs: 8500 }
      );
      if (!resEnNoYear.error && Array.isArray(resEnNoYear.data) && resEnNoYear.data.length > 0) {
        return { transient: false, rows: resEnNoYear.data, table: "students" };
      }
    }

    // 2. Coba tabel "siswa_kelulusan" (Indonesian schema)
    let qId = sb
      .from("siswa_kelulusan")
      .select("*, rombel(nama_rombel, jurusan)")
      .eq("sekolah_id", schoolId)
      .or(`nis.eq.${safeIdent},nisn.eq.${safeIdent}`);
    if (yearId) qId = qId.eq("tahun_ajaran_id", yearId);

    let resId = await runQueued(() => qId, { timeoutMs: 8500 });
    if (resId.error && !isTransientError(resId.error)) {
      let qIdPlain = sb
        .from("siswa_kelulusan")
        .select("*")
        .eq("sekolah_id", schoolId)
        .or(`nis.eq.${safeIdent},nisn.eq.${safeIdent}`);
      if (yearId) qIdPlain = qIdPlain.eq("tahun_ajaran_id", yearId);
      resId = await runQueued(() => qIdPlain, { timeoutMs: 8500 });
    }

    if (resId.error && isTransientError(resId.error)) {
      return { transient: true, rows: [], table: "siswa_kelulusan" };
    }

    if (!resId.error && Array.isArray(resId.data) && resId.data.length > 0) {
      return { transient: false, rows: resId.data, table: "siswa_kelulusan" };
    }

    if (!resId.error && yearId) {
      const resIdNoYear = await runQueued(
        () =>
          sb
            .from("siswa_kelulusan")
            .select("*")
            .eq("sekolah_id", schoolId)
            .or(`nis.eq.${safeIdent},nisn.eq.${safeIdent}`),
        { timeoutMs: 8500 }
      );
      if (!resIdNoYear.error && Array.isArray(resIdNoYear.data) && resIdNoYear.data.length > 0) {
        return { transient: false, rows: resIdNoYear.data, table: "siswa_kelulusan" };
      }
    }

    return { transient: false, rows: [], table: "students" };
  }

  /* ---------- Satu Percobaan Autentikasi Siswa ke Supabase ---------- */
  async function attemptStudentAuthOnce(sb, kode, identitas, password) {
    const rpcRes = await runQueued(
      () =>
        sb.rpc("cek_kelulusan_siswa", {
          p_kode_akses: kode,
          p_identitas: identitas,
          p_token: password
        }),
      { timeoutMs: 8500 }
    );

    if (rpcRes.error) {
      if (isTransientError(rpcRes.error)) {
        return { status: "retry" };
      }
    } else if (rpcRes.data) {
      const resObj = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
      if (resObj && resObj.ok === false) {
        return {
          status: "invalid",
          message: resObj.message || "NIS/NISN atau Password siswa tidak sesuai."
        };
      }
      if (resObj && (resObj.siswa || resObj.student || resObj.nama_siswa)) {
        return { status: "success", payload: resObj };
      }
    }

    const schoolId = activeSchoolInfo.school_id || activeSchoolInfo.sekolah_id;
    const yearId = activeSchoolInfo.tahun_ajaran_id;
    if (!schoolId) {
      return {
        status: "invalid",
        message: "Data sekolah belum lengkap. Silakan kembali dan masukkan ulang kode sekolah."
      };
    }

    const safeIdent = identitas.replace(/[,()"'\\]/g, "");
    const qResult = await queryStudentRowsFallback(sb, schoolId, yearId, safeIdent);

    if (qResult.transient) {
      return { status: "retry" };
    }

    if (Array.isArray(qResult.rows) && qResult.rows.length > 0) {
      const matched = qResult.rows.find((st) => {
        if (st.is_active === false) return false;
        return (
          isStudentIdentityMatch(st, identitas) &&
          isStudentPasswordMatch(st, password)
        );
      });

      if (matched) {
        runQueued(
          () =>
            sb
              .from(qResult.table)
              .update({ checked_at: matched.checked_at || new Date().toISOString() })
              .eq("id", matched.id),
          { timeoutMs: 5000 }
        ).catch(() => {});

        const effectiveYearId = matched.academic_year_id || matched.tahun_ajaran_id || yearId;
        let settingsData = null;

        if (effectiveYearId) {
          const resSetEn = await runQueued(
            () =>
              sb
                .from("announcement_settings")
                .select("*")
                .eq("school_id", schoolId)
                .eq("academic_year_id", effectiveYearId)
                .maybeSingle(),
            { timeoutMs: 8000 }
          );
          if (!resSetEn.error && resSetEn.data) {
            settingsData = resSetEn.data;
          } else {
            const resSetId = await runQueued(
              () =>
                sb
                  .from("pengaturan_pengumuman")
                  .select("*")
                  .eq("sekolah_id", schoolId)
                  .eq("tahun_ajaran_id", effectiveYearId)
                  .maybeSingle(),
              { timeoutMs: 8000 }
            );
            if (!resSetId.error && resSetId.data) {
              settingsData = resSetId.data;
            }
          }
        }

        return {
          status: "success",
          payload: {
            ok: true,
            sekolah: activeSchoolInfo,
            pengaturan: settingsData || {},
            siswa: {
              ...matched,
              rombel_nama:
                matched.rombels?.name ||
                matched.rombel?.nama_rombel ||
                matched.rombel_nama ||
                "-",
              jurusan:
                matched.rombels?.jurusan ||
                matched.rombel?.jurusan ||
                matched.jurusan ||
                "-"
            }
          }
        };
      }
    }

    return {
      status: "invalid",
      message: "NIS/NISN atau Password siswa tidak sesuai. Periksa kembali data Anda."
    };
  }

  function lookupLocalStudentFallback(kode, identitas, password) {
    if (!window.AppConfig || typeof window.AppConfig.loadDB !== "function") return null;
    const db = window.AppConfig.loadDB();
    const s = (db.schools || db.sekolah || []).find(
      (x) => String(x.kode_akses || x.access_code || "").toUpperCase() === kode
    );
    if (!s) return null;

    const taList = db.academic_years || db.tahun_ajaran || [];
    const ta = taList.find((y) => (y.school_id || y.sekolah_id) === s.id && y.is_active);
    const studentList = db.students || db.siswa_kelulusan || [];
    const matched = studentList.find((st) => {
      const stSchoolId = st.school_id || st.sekolah_id;
      const stYearId = st.academic_year_id || st.tahun_ajaran_id;
      if (stSchoolId !== s.id || (ta && stYearId !== ta.id)) return false;
      if (st.is_active === false) return false;
      return (
        isStudentIdentityMatch(st, identitas) &&
        isStudentPasswordMatch(st, password)
      );
    });

    if (!matched) return null;

    matched.checked_at = matched.checked_at || new Date().toISOString();
    if (typeof window.AppConfig.saveDB === "function") {
      window.AppConfig.saveDB(db);
    }
    const rombelList = db.rombels || db.rombel || [];
    const rm = rombelList.find((r) => r.id === matched.rombel_id) || {};
    return {
      ok: true,
      sekolah: { ...s, ...activeSchoolInfo },
      tahun_ajaran: ta || { id: "ta-local", nama: activeSchoolInfo.tahun_ajaran },
      rombel: rm,
      pengaturan:
        typeof window.AppConfig.getPengaturan === "function"
          ? window.AppConfig.getPengaturan(db, s.id, ta?.id)
          : {},
      siswa: {
        ...matched,
        rombel_nama: rm.name || rm.nama_rombel || "-",
        jurusan: rm.jurusan || "-"
      }
    };
  }

  /* ---------- Login Siswa dengan Antrean Trafik & Batas Putaran Aman ---------- */
  async function handleStudentLogin(e) {
    e.preventDefault();
    if (isLoggingInStudent) return;
    hideAlert("alert-login");

    if (!activeSchoolInfo) {
      showAlert("Silakan masukkan kode akses sekolah terlebih dahulu.", "error", "alert-kode");
      switchView("view-kode");
      return;
    }

    const identitas = cleanInvisibleChars($("siswa-nisn")?.value || "");
    const password = cleanInvisibleChars($("siswa-token")?.value || "");

    if (!identitas) {
      showAlert("Masukkan NIS atau NISN Anda.", "error", "alert-login");
      $("siswa-nisn")?.focus();
      return;
    }
    if (!password) {
      showAlert("Masukkan password siswa Anda.", "error", "alert-login");
      $("siswa-token")?.focus();
      return;
    }

    isLoggingInStudent = true;

    const progressCtrl = createWaveProgressController(({ pct, wave }) => {
      setStudentLoginProgressUI(true, pct, wave);
    });

    try {
      const sb = getSupabase();
      const kode = activeSchoolInfo.kode_akses;
      let studentPayload = null;

      if (sb) {
        let wave = 1;
        while (!studentPayload && wave <= MAX_TRANSIENT_WAVES) {
          const waveDuration = getWaveDuration("student_login", wave);
          progressCtrl.startWave(wave, waveDuration);

          const minVisualGate = sleep(Math.min(waveDuration, wave === 1 ? 950 : 1350));
          let outcome = { status: "retry" };

          try {
            const [res] = await Promise.all([
              attemptStudentAuthOnce(sb, kode, identitas, password),
              minVisualGate
            ]);
            outcome = res;
          } catch (err) {
            await minVisualGate;
            if (isTransientError(err) && window.NetQueue?.reportCongestion) {
              window.NetQueue.reportCongestion(1);
            }
            outcome = { status: "retry" };
          }

          if (outcome.status === "success" && outcome.payload) {
            await progressCtrl.finishWave(220);
            studentPayload = outcome.payload;
            break;
          }

          if (outcome.status === "invalid") {
            const localMatch = lookupLocalStudentFallback(kode, identitas, password);
            if (localMatch) {
              await progressCtrl.finishWave(200);
              studentPayload = localMatch;
              break;
            }
            progressCtrl.stop();
            setStudentLoginProgressUI(false, 0, 1);
            showAlert(outcome.message, "error", "alert-login");
            return;
          }

          await progressCtrl.finishWave(260);
          wave += 1;
        }

        if (!studentPayload) {
          progressCtrl.stop();
          setStudentLoginProgressUI(false, 0, 1);
          showAlert(
            "Server sedang sibuk atau koneksi internet terganggu. Silakan tekan Lihat Hasil kembali.",
            "warning",
            "alert-login"
          );
          return;
        }
      } else {
        progressCtrl.startWave(1, 850);
        await sleep(750);
        const localMatch = lookupLocalStudentFallback(kode, identitas, password);
        if (!localMatch) {
          progressCtrl.stop();
          setStudentLoginProgressUI(false, 0, 1);
          showAlert(
            "Koneksi ke server Supabase belum siap. Periksa jaringan internet Anda lalu muat ulang halaman.",
            "error",
            "alert-login"
          );
          return;
        }
        await progressCtrl.finishWave(200);
        studentPayload = localMatch;
      }

      const normalizedPayload = buildNormalizedStudentPayload(studentPayload);
      const studentSession = {
        role: "siswa",
        siswa_id: normalizedPayload.siswa.id,
        student_id: normalizedPayload.siswa.id,
        nis: normalizedPayload.siswa.nis,
        nisn: normalizedPayload.siswa.nisn,
        nama_siswa: normalizedPayload.siswa.nama_siswa,
        school_id: normalizedPayload.sekolah.id,
        sekolah_id: normalizedPayload.sekolah.id,
        kode_akses: normalizedPayload.sekolah.kode_akses,
        tahun_ajaran_id: normalizedPayload.tahun_ajaran.id,
        academic_year_id: normalizedPayload.tahun_ajaran.id,
        login_at: new Date().toISOString()
      };

      saveActiveSession(studentSession);

      try {
        if (window.NetQueue && typeof window.NetQueue.cacheStudentResult === "function") {
          window.NetQueue.cacheStudentResult(normalizedPayload);
        }
        sessionStorage.setItem(STUDENT_RESULT_KEY, JSON.stringify(normalizedPayload));
        localStorage.setItem(STUDENT_RESULT_KEY, JSON.stringify(normalizedPayload));
      } catch (_) {}

      window.location.href = "pengumuman.html";
    } finally {
      progressCtrl.stop();
      isLoggingInStudent = false;
    }
  }

  /* ---------- Login Admin Sekolah ---------- */
  async function handleAdminLogin(e) {
    e.preventDefault();
    hideAlert("alert-login");

    if (!activeSchoolInfo) {
      showAlert("Masukkan kode akses sekolah terlebih dahulu.", "error", "alert-kode");
      switchView("view-kode");
      return;
    }

    const tokenInput = cleanInvisibleChars($("admin-token")?.value || "");
    if (!tokenInput || tokenInput.length < 4 || tokenInput.length > 12) {
      showAlert("Token Admin Sekolah harus terdiri dari 4 hingga 12 karakter.", "error", "alert-login");
      $("admin-token")?.focus();
      return;
    }

    const btn = $("btn-login-admin");
    const defaultBtnText = btn ? btn.textContent : "Masuk Admin →";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Memverifikasi...";
    }

    try {
      const sb = getSupabase();
      let sessionObj = null;
      const schoolId = activeSchoolInfo.school_id || activeSchoolInfo.sekolah_id;

      if (sb) {
        // 1. Coba RPC login_admin_sekolah
        const rpcAdmin = await runQueued(() =>
          sb.rpc("login_admin_sekolah", {
            p_kode_akses: activeSchoolInfo.kode_akses,
            p_admin_token: tokenInput
          })
        );

        if (!rpcAdmin.error && rpcAdmin.data) {
          const payload = Array.isArray(rpcAdmin.data) ? rpcAdmin.data[0] : rpcAdmin.data;
          if (payload && payload.ok === true) {
            const resolvedId = payload.school_id || payload.sekolah_id || schoolId;
            sessionObj = {
              role: "admin_sekolah",
              school_id: resolvedId,
              sekolah_id: resolvedId,
              kode_akses: activeSchoolInfo.kode_akses,
              nama_sekolah: activeSchoolInfo.nama_sekolah,
              nama_admin: payload.nama_admin || `Admin ${activeSchoolInfo.nama_sekolah}`
            };
          } else if (payload && payload.ok === false) {
            showAlert(
              payload.message || "Token Admin Sekolah tidak sesuai.",
              "error",
              "alert-login"
            );
            return;
          }
        }

        // 2. Fallback pembacaan token dari metadata atau tabel schools / sekolah
        if (!sessionObj) {
          let validToken = cleanInvisibleChars(activeSchoolInfo.admin_token || "");
          if (!validToken && schoolId) {
            const sResEn = await runQueued(() =>
              sb
                .from("schools")
                .select("*")
                .eq("id", schoolId)
                .maybeSingle()
            );
            if (!sResEn.error && sResEn.data) {
              validToken = cleanInvisibleChars(
                sResEn.data.admin_token || sResEn.data.token_admin || ""
              );
            } else {
              const sResId = await runQueued(() =>
                sb
                  .from("sekolah")
                  .select("*")
                  .eq("id", schoolId)
                  .maybeSingle()
              );
              if (!sResId.error && sResId.data) {
                validToken = cleanInvisibleChars(
                  sResId.data.admin_token || sResId.data.token_admin || ""
                );
              }
            }
          }

          if (validToken && validToken === tokenInput) {
            sessionObj = {
              role: "admin_sekolah",
              school_id: schoolId,
              sekolah_id: schoolId,
              kode_akses: activeSchoolInfo.kode_akses,
              nama_sekolah: activeSchoolInfo.nama_sekolah,
              nama_admin: `Admin ${activeSchoolInfo.nama_sekolah}`
            };
          }
        }
      }

      // 3. Fallback localStorage
      if (!sessionObj && window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        const s = (db.schools || db.sekolah || []).find(
          (x) =>
            x.id === schoolId ||
            String(x.kode_akses || x.access_code || "").toUpperCase() ===
              activeSchoolInfo.kode_akses
        );
        const localToken = cleanInvisibleChars(
          s?.admin_token || s?.token_admin || activeSchoolInfo.admin_token || ""
        );
        if (localToken && localToken === tokenInput) {
          const resolvedId = s?.id || schoolId;
          sessionObj = {
            role: "admin_sekolah",
            school_id: resolvedId,
            sekolah_id: resolvedId,
            kode_akses: activeSchoolInfo.kode_akses,
            nama_sekolah: activeSchoolInfo.nama_sekolah,
            nama_admin: `Admin ${activeSchoolInfo.nama_sekolah}`
          };
        }
      }

      if (!sessionObj) {
        showAlert(
          "Token Admin Sekolah tidak sesuai atau fungsi login_admin_sekolah belum aktif di Supabase.",
          "error",
          "alert-login"
        );
        $("admin-token")?.focus();
        return;
      }

      saveActiveSession(sessionObj);
      window.location.href = "admin-dashboard.html";
    } catch (err) {
      showAlert("Gagal masuk sebagai admin: " + (err.message || err), "error", "alert-login");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = defaultBtnText;
      }
    }
  }

  /* ---------- Login Developer (Mendukung Username Maupun Email) ---------- */
  async function resolveDeveloperEmails(sb, rawLogin) {
    const clean = cleanInvisibleChars(rawLogin);
    if (!clean) return [];
    if (clean.includes("@")) return [clean];

    const lower = clean.toLowerCase();
    const candidates = [];

    // 1. Prioritas utama: RPC SECURITY DEFINER resolve_dev_email (aman meski RLS profiles aktif)
    try {
      const rpcRes = await runQueued(
        () => sb.rpc("resolve_dev_email", { p_login: clean }),
        { timeoutMs: 6000 }
      );
      if (!rpcRes.error && rpcRes.data) {
        const rows = Array.isArray(rpcRes.data) ? rpcRes.data : [rpcRes.data];
        for (const item of rows) {
          const em =
            typeof item === "string"
              ? item.trim()
              : String(item?.email || item?.resolve_dev_email || "").trim();
          if (em && em.includes("@") && !candidates.includes(em)) {
            candidates.push(em);
          }
        }
      }
    } catch (_) {}

    // 2. Query langsung ke tabel profiles jika kebijakan RLS mengizinkan
    if (candidates.length === 0) {
      try {
        const { data: devRows, error } = await sb
          .from("profiles")
          .select("*")
          .in("role", ["dev", "developer"]);

        if (!error && Array.isArray(devRows) && devRows.length > 0) {
          for (const row of devRows) {
            const email = String(row.email || "").trim();
            if (!email) continue;
            const uname = String(row.username || "").trim().toLowerCase();
            const fullName = String(row.full_name || row.nama_admin || row.name || "")
              .trim()
              .toLowerCase();
            const prefix = email.toLowerCase().split("@")[0];

            if (uname === lower || fullName === lower || prefix === lower) {
              if (!candidates.includes(email)) candidates.push(email);
            }
          }

          if (candidates.length === 0) {
            const withEmails = devRows
              .map((r) => String(r.email || "").trim())
              .filter(Boolean);
            if (withEmails.length === 1) {
              candidates.push(withEmails[0]);
            }
          }
        }
      } catch (_) {}
    }

    // 3. Kredensial cadangan di AppConfig jika dikonfigurasi
    if (window.AppConfig && window.AppConfig.DEV_CREDENTIALS) {
      const cfg = window.AppConfig.DEV_CREDENTIALS;
      const cfgEmail = String(cfg.email || "").trim();
      const cfgUser = String(cfg.username || "").trim().toLowerCase();
      const cfgPrefix = cfgEmail.includes("@") ? cfgEmail.toLowerCase().split("@")[0] : "";
      if (cfgEmail && (cfgUser === lower || cfgPrefix === lower) && !candidates.includes(cfgEmail)) {
        candidates.push(cfgEmail);
      }
    }

    return candidates;
  }

  async function fetchDeveloperProfile(sb, uid, email) {
    try {
      const byId = await sb.from("profiles").select("*").eq("id", uid).maybeSingle();
      if (!byId.error && byId.data) return byId.data;
    } catch (_) {}

    if (email) {
      try {
        const byEmail = await sb.from("profiles").select("*").ilike("email", email).maybeSingle();
        if (!byEmail.error && byEmail.data) return byEmail.data;
      } catch (_) {}
    }

    return null;
  }

  async function syncDeveloperProfile(sb, uid, email, username, userMeta) {
    const fullName =
      userMeta?.full_name ||
      userMeta?.name ||
      "Developer Sistem";
    const uname = username && !username.includes("@")
      ? username
      : email.split("@")[0];

    try {
      const fullUpsert = await sb.from("profiles").upsert(
        {
          id: uid,
          role: "dev",
          email,
          username: uname,
          full_name: fullName
        },
        { onConflict: "id" }
      );
      if (!fullUpsert.error) return;
    } catch (_) {}

    // Fallback jika tabel profiles hanya memiliki kolom minimal (id, role)
    try {
      await sb.from("profiles").upsert(
        {
          id: uid,
          role: "dev"
        },
        { onConflict: "id" }
      );
    } catch (_) {}
  }

  function isMissingRpcError(err) {
    if (!err) return false;
    const code = String(err.code || "").toUpperCase();
    const msg = String(err.message || "").toLowerCase();
    return (
      code === "PGRST202" ||
      code === "42883" ||
      msg.includes("could not find the function") ||
      (msg.includes("function") && msg.includes("does not exist"))
    );
  }

  async function handleDevLogin(e) {
    e.preventDefault();
    hideAlert("alert-dev");

    const username = cleanInvisibleChars($("dev-username")?.value || "");
    const pass = cleanInvisibleChars($("dev-password")?.value || "");
    if (!username || !pass) {
      showAlert("Masukkan username atau email dan password developer.", "error", "alert-dev");
      return;
    }

    const btn = $("btn-login-dev");
    const defaultBtnText = btn ? btn.textContent : "Masuk Dev →";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Memverifikasi...";
    }

    try {
      const sb = getSupabase();
      let sessionObj = null;
      let nonDevBlocked = false;
      let candidateEmails = [];
      let lastAuthErrorMsg = "";
      let devRpcErrorMsg = "";
      let devRpcMissing = false;

      if (sb) {
        // 1. Prioritas Utama: RPC login_dev berbasis tabel public.dev_accounts
        //    Mendukung SEMUA format username (baik dengan '@' seperti dev@ceklulus maupun tanpa '@')
        try {
          const rpcDev = await runQueued(
            () =>
              sb.rpc("login_dev", {
                p_username: username,
                p_password: pass
              }),
            { timeoutMs: 8500 }
          );

          if (rpcDev.error) {
            if (isMissingRpcError(rpcDev.error)) {
              devRpcMissing = true;
            } else {
              lastAuthErrorMsg = String(rpcDev.error.message || "");
            }
          } else if (rpcDev.data) {
            const payload = Array.isArray(rpcDev.data) ? rpcDev.data[0] : rpcDev.data;
            if (payload && payload.ok === true) {
              const devInfo = payload.dev || {};
              const devNama =
                devInfo.nama ||
                payload.nama ||
                payload.nama_admin ||
                devInfo.username ||
                username;
              const devToken = String(payload.token || "").trim();

              sessionObj = {
                role: "dev",
                auth_mode: "dev_rpc",
                user_id: devInfo.id || payload.user_id || "dev-rpc",
                username: devInfo.username || username,
                email: devInfo.username || username,
                nama: devNama,
                nama_admin: devNama,
                dev_token: devToken,
                token: devToken,
                expires_at: payload.expires_at || "",
                timestamp: Date.now()
              };
            } else if (payload && payload.ok === false && payload.message) {
              devRpcErrorMsg = String(payload.message);
            }
          }
        } catch (errRpc) {
          lastAuthErrorMsg = String(errRpc?.message || "");
        }

        // 2. Fallback Legacy: RPC login_developer (jika masih terpasang di database lama)
        if (!sessionObj && devRpcMissing && !username.includes("@")) {
          try {
            const rpcLegacy = await runQueued(() =>
              sb.rpc("login_developer", {
                p_username: username,
                p_password: pass
              })
            );
            if (!rpcLegacy.error && rpcLegacy.data) {
              const payload = Array.isArray(rpcLegacy.data) ? rpcLegacy.data[0] : rpcLegacy.data;
              if (payload && payload.ok === true) {
                const devNama = payload.nama_admin || payload.nama || "Developer Sistem";
                sessionObj = {
                  role: "dev",
                  auth_mode: "dev_rpc_legacy",
                  user_id: payload.user_id || "dev-rpc",
                  username,
                  email: payload.email || username,
                  nama: devNama,
                  nama_admin: devNama,
                  timestamp: Date.now()
                };
              }
            }
          } catch (_) {}
        }

        // 3. Fallback: Autentikasi via Supabase Auth (untuk akun developer berbasis Auth email/password)
        if (!sessionObj) {
          const looksLikeAuthEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username);
          if (looksLikeAuthEmail || devRpcMissing || !devRpcErrorMsg) {
            candidateEmails = looksLikeAuthEmail
              ? [username]
              : await resolveDeveloperEmails(sb, username);

            for (const emailCandidate of candidateEmails) {
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCandidate)) continue;

              const authRes = await sb.auth.signInWithPassword({
                email: emailCandidate,
                password: pass
              });

              if (authRes.error) {
                lastAuthErrorMsg = String(authRes.error.message || "");
                continue;
              }

              if (authRes.data?.user) {
                const user = authRes.data.user;
                const uid = user.id;
                const resolvedEmail = user.email || emailCandidate;
                const prof = await fetchDeveloperProfile(sb, uid, resolvedEmail);

                const rawRole = String(
                  prof?.role ||
                    user.user_metadata?.role ||
                    user.app_metadata?.role ||
                    ""
                )
                  .trim()
                  .toLowerCase();

                if (
                  prof &&
                  rawRole &&
                  rawRole !== "dev" &&
                  rawRole !== "developer" &&
                  rawRole !== "superadmin"
                ) {
                  nonDevBlocked = true;
                  try {
                    await sb.auth.signOut();
                  } catch (_) {}
                  break;
                }

                await syncDeveloperProfile(
                  sb,
                  uid,
                  resolvedEmail,
                  username,
                  user.user_metadata
                );

                const devNama =
                  prof?.full_name ||
                  prof?.nama_admin ||
                  prof?.nama ||
                  user.user_metadata?.full_name ||
                  user.user_metadata?.nama ||
                  "Developer Sistem";

                sessionObj = {
                  role: "dev",
                  auth_mode: "supabase_auth",
                  user_id: uid,
                  username: prof?.username || username,
                  email: resolvedEmail,
                  nama: devNama,
                  nama_admin: devNama,
                  timestamp: Date.now()
                };
                break;
              }
            }
          }
        }
      }

      // 4. Cadangan kredensial lokal jika dikonfigurasi di AppConfig
      if (!sessionObj && !nonDevBlocked && window.AppConfig && window.AppConfig.DEV_CREDENTIALS) {
        const cfg = window.AppConfig.DEV_CREDENTIALS;
        const cfgUser = String(cfg.username || "").toLowerCase();
        const cfgEmail = String(cfg.email || "").toLowerCase();
        const cfgPrefix = cfgEmail.includes("@") ? cfgEmail.split("@")[0] : "";
        const inputLower = username.toLowerCase();

        const userMatches =
          (cfgUser && inputLower === cfgUser) ||
          (cfgEmail && inputLower === cfgEmail) ||
          (cfgPrefix && inputLower === cfgPrefix);

        if (userMatches && pass === cfg.password) {
          sessionObj = {
            role: "dev",
            auth_mode: "local_config",
            username,
            email: cfg.email || username,
            nama: "Developer Sistem",
            nama_admin: "Developer Sistem",
            timestamp: Date.now()
          };
        }
      }

      if (nonDevBlocked) {
        showAlert("Akun ini terdaftar bukan sebagai role Developer.", "error", "alert-dev");
        return;
      }

      if (!sessionObj) {
        const lowerErr = lastAuthErrorMsg.toLowerCase();
        if (devRpcErrorMsg) {
          showAlert(devRpcErrorMsg, "error", "alert-dev");
        } else if (devRpcMissing) {
          showAlert(
            "Fungsi RPC 'login_dev' belum terpasang di Supabase. Jalankan file dev_login_rpc.sql di SQL Editor Supabase terlebih dahulu.",
            "error",
            "alert-dev"
          );
        } else if (lowerErr.includes("email not confirmed")) {
          showAlert(
            "Email akun developer belum dikonfirmasi di Supabase Auth. Centang 'Auto Confirm User' pada dashboard Supabase Auth.",
            "error",
            "alert-dev"
          );
        } else if (lowerErr.includes("failed to fetch") || lowerErr.includes("network") || lowerErr.includes("timeout")) {
          showAlert(
            "Koneksi ke server Supabase sedang lambat atau terputus. Coba klik masuk lagi.",
            "error",
            "alert-dev"
          );
        } else {
          showAlert("Username atau password developer tidak valid.", "error", "alert-dev");
        }
        return;
      }

      saveActiveSession(sessionObj);
      if (sessionObj.dev_token && window.AppAuth && typeof window.AppAuth.setDevToken === "function") {
        window.AppAuth.setDevToken(sessionObj.dev_token);
      }
      window.location.href = "dev-dashboard.html";
    } catch (err) {
      showAlert("Gagal masuk panel developer: " + (err.message || err), "error", "alert-dev");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = defaultBtnText;
      }
    }
  }

  /* ---------- Reset State Kembali ke Input Kode Sekolah ---------- */
  function resetToKodeView() {
    clearInterval(countdownTimer);
    clearInterval(queueTimer);
    activeSchoolInfo = null;
    isCheckingSchool = false;
    isLoggingInStudent = false;
    hideAlert();
    setCheckCodeButtonProgress(false, 0, 1);
    setStudentLoginProgressUI(false, 0, 1);
    setStudentFormLocked(false);

    if ($("kode-sekolah")) {
      $("kode-sekolah").value = "";
      $("kode-sekolah").classList.remove("filled");
    }
    for (let i = 0; i < 6; i++) {
      const box = $("code-" + i);
      if (box) box.value = "";
    }
    if ($("siswa-nisn")) $("siswa-nisn").value = "";
    if ($("siswa-token")) $("siswa-token").value = "";
    if ($("admin-token")) $("admin-token").value = "";

    switchView("view-kode");
    $("kode-sekolah")?.focus();
  }

  /* ---------- Bootstrap ---------- */
  document.addEventListener("DOMContentLoaded", () => {
    startPortalClock();

    document.querySelectorAll(".tz-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tz = (btn.getAttribute("data-tz") || "WIB").toUpperCase();
        const idx = ZONES.indexOf(tz);
        if (idx >= 0) {
          currentZoneIdx = idx;
          renderClock();
        }
      });
    });

    document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("data-toggle-pass");
        const input = $(targetId);
        if (!input) return;
        const isPass = input.type === "password";
        input.type = isPass ? "text" : "password";
        btn.textContent = isPass ? "🙈" : "👁";
      });
    });

    $("form-kode")?.addEventListener("submit", (e) => {
      e.preventDefault();
      lookupSchoolByCode($("kode-sekolah")?.value || "");
    });

    $("btn-back-from-cd")?.addEventListener("click", resetToKodeView);
    $("btn-back-from-login")?.addEventListener("click", resetToKodeView);

    $("btn-back-from-dev")?.addEventListener("click", () => {
      hideAlert("alert-dev");
      if (activeSchoolInfo) evaluateScheduleAndRoute();
      else switchView("view-kode");
    });

    $("btn-admin-from-cd")?.addEventListener("click", () => {
      clearInterval(countdownTimer);
      switchView("view-login");
      activateLoginTab("admin");
    });

    $("tab-siswa")?.addEventListener("click", () => activateLoginTab("siswa"));
    $("tab-admin")?.addEventListener("click", () => activateLoginTab("admin"));

    $("admin-token")?.addEventListener("input", (e) => {
      const clean = String(e.target.value || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 12);
      if (e.target.value !== clean) e.target.value = clean;
    });

    $("form-login-siswa")?.addEventListener("submit", handleStudentLogin);
    $("form-login-admin")?.addEventListener("submit", handleAdminLogin);
    $("form-login-dev")?.addEventListener("submit", handleDevLogin);

    const params = new URLSearchParams(window.location.search);
    const urlKode = (params.get("kode") || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

    if (urlKode.length === 6) {
      if ($("kode-sekolah")) {
        $("kode-sekolah").value = urlKode;
        $("kode-sekolah").dispatchEvent(new Event("input"));
      }
      lookupSchoolByCode(urlKode);
    } else {
      $("kode-sekolah")?.focus();
    }
  });
})();
