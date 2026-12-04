/* ==========================================================================
   Portal Login Terpadu (Siswa, Admin Sekolah, Developer) — js/index.js
   - Sinkron penuh dengan struktur elemen index.html & js/net-queue.js
   - Anti-lonjakan trafik di detik yang sama tanpa menampilkan error teknis / 404:
     * Progress bar menyatu langsung di tombol "Cek Kode Sekolah" dengan durasi
       dinamis mengikuti antrean & otomatis mengulang putaran jika belum masuk
     * Progress bar interaktif di form Login Siswa (NIS/NISN & Password) dengan
       animasi tahapan berjalan & loop putaran otomatis jika server sedang padat
   - Mendukung parameter URL ?kode=KODESEKOLAH
   - Countdown tersinkronisasi waktu server + antrean otomatis anti-lonjakan
   ========================================================================== */
(function () {
  "use strict";

  const SESSION_KEY = "pk_active_session_v1";
  const STUDENT_RESULT_KEY = "pk_student_result_v1";
  const SCHOOL_CACHE_KEY = "pk_school_meta_cache_v1";
  const SCHOOL_CACHE_TTL_MS = 3 * 60 * 1000;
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

  function runQueued(fn, options) {
    if (window.NetQueue && typeof window.NetQueue.enqueue === "function") {
      return window.NetQueue.enqueue(fn, options);
    }
    if (window.NetQueue && typeof window.NetQueue.run === "function") {
      return window.NetQueue.run(fn);
    }
    return fn();
  }

  function isTransientError(errOrRes) {
    if (window.NetQueue && typeof window.NetQueue.isTransientTrafficError === "function") {
      return window.NetQueue.isTransientTrafficError(errOrRes);
    }
    if (!errOrRes) return false;
    const status = Number(errOrRes.status || errOrRes.code || 0);
    if ([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 524].includes(status)) {
      return true;
    }
    const msg = String(errOrRes.message || errOrRes.details || errOrRes.code || "").toLowerCase();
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
    return Math.min(12000, 1400 * w + Math.floor(Math.random() * 800));
  }

  /* ---------- Cache Metadata Sekolah (Meredam Lonjakan Refresh Serentak) ---------- */
  function readCachedSchoolInfo(code) {
    try {
      const raw =
        sessionStorage.getItem(SCHOOL_CACHE_KEY) || localStorage.getItem(SCHOOL_CACHE_KEY);
      if (!raw) return null;
      const map = JSON.parse(raw);
      const entry = map && map[code];
      if (!entry || !entry.info) return null;
      if (Date.now() - Number(entry.savedAt || 0) > SCHOOL_CACHE_TTL_MS) return null;
      return entry.info;
    } catch (_) {
      return null;
    }
  }

  function writeCachedSchoolInfo(code, info) {
    if (!code || !info) return;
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

  /* ---------- Animator Progress Bar Gelombang (Smooth 60fps + Auto-Loop) ---------- */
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

  /* ---------- Cek Kode Akses Sekolah (Progress Bar Menyatu Tombol + Auto-Loop) ---------- */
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
      if (
        payload &&
        payload.ok !== false &&
        (payload.school_id || payload.id || payload.nama_sekolah || payload.name)
      ) {
        if (payload.server_time) {
          const st = new Date(payload.server_time).getTime();
          if (!Number.isNaN(st)) serverOffsetMs = st - Date.now();
        }
        const aset = payload.aset_grafis || {};
        return {
          status: "found",
          info: {
            school_id: payload.school_id || payload.id,
            nama_sekolah: payload.nama_sekolah || payload.name,
            jenjang: payload.jenjang || payload.tingkat || "SEKOLAH",
            kode_akses: code,
            alamat: payload.alamat || "",
            npsn: payload.npsn || "-",
            admin_token: payload.admin_token || null,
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

    const resS = await runQueued(
      () => sb.from("schools").select("*").ilike("access_code", code).maybeSingle(),
      { timeoutMs: 8000 }
    );

    if (resS.error) {
      if (isTransientError(resS.error)) {
        return { status: "retry" };
      }
      return { status: "not_found" };
    }

    if (!resS.data) {
      return { status: "not_found" };
    }

    if (resS.data.is_active === false) {
      return { status: "invalid", message: "Akun sekolah sedang dinonaktifkan." };
    }

    const resTa = await runQueued(
      () =>
        sb
          .from("academic_years")
          .select("*")
          .eq("school_id", resS.data.id)
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      { timeoutMs: 8000 }
    );

    if (resTa.error && isTransientError(resTa.error)) {
      return { status: "retry" };
    }

    let setRow = null;
    if (resTa.data?.id) {
      const resSet = await runQueued(
        () =>
          sb
            .from("announcement_settings")
            .select("*")
            .eq("school_id", resS.data.id)
            .eq("academic_year_id", resTa.data.id)
            .maybeSingle(),
        { timeoutMs: 8000 }
      );
      if (resSet.error && isTransientError(resSet.error)) {
        return { status: "retry" };
      }
      setRow = resSet.data;
    }

    const aset = setRow?.aset_grafis || {};
    return {
      status: "found",
      info: {
        school_id: resS.data.id,
        nama_sekolah: resS.data.name,
        jenjang: resS.data.tingkat || "SEKOLAH",
        kode_akses: code,
        alamat: resS.data.alamat || "",
        npsn: resS.data.npsn || "-",
        admin_token: resS.data.admin_token || setRow?.admin_token || null,
        logo_sekolah: aset.logo_sekolah || resS.data.logo_url || "",
        tahun_ajaran_id: resTa.data?.id || null,
        tahun_ajaran: resTa.data?.name || resS.data.tahun_pelajaran || "2026/2027",
        waktu_buka: setRow?.waktu_buka || null,
        waktu_tutup: setRow?.waktu_tutup || null,
        zona_waktu: setRow?.zona_waktu || "WIB"
      }
    };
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
      nama_sekolah: s.nama_sekolah || s.name,
      jenjang: s.jenjang || s.tingkat || "SEKOLAH",
      kode_akses: code,
      alamat: s.alamat || "",
      npsn: s.npsn || "-",
      admin_token: s.admin_token || st?.admin_token || null,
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
        await sleep(Math.min(720, fastDur));
        await progressCtrl.finishWave(160);
        resolvedInfo = cachedInfo;
      } else if (sb) {
        let wave = 1;
        while (!resolvedInfo) {
          const waveDuration = getWaveDuration("school", wave);
          progressCtrl.startWave(wave, waveDuration);

          const minVisualGate = sleep(Math.min(waveDuration, wave === 1 ? 820 : 1250));
          let attemptOutcome = { status: "retry" };

          try {
            const [res] = await Promise.all([
              fetchSchoolInfoOnce(sb, code),
              minVisualGate
            ]);
            attemptOutcome = res;
          } catch (err) {
            await minVisualGate;
            if (isTransientError(err)) {
              if (window.NetQueue?.reportCongestion) window.NetQueue.reportCongestion(1);
            }
            attemptOutcome = { status: "retry" };
          }

          if (attemptOutcome.status === "found" && attemptOutcome.info) {
            await progressCtrl.finishWave(180);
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
              await progressCtrl.finishWave(180);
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

          // Belum masuk karena trafik padat/limit: tuntaskan gelombang lalu kembali ke progress bar lagi
          await progressCtrl.finishWave(240);
          wave += 1;
        }
      } else {
        progressCtrl.startWave(1, 650);
        await sleep(520);
        const localInfo = lookupLocalSchoolFallback(code);
        if (!localInfo) {
          progressCtrl.stop();
          showAlert(
            "Kode akses sekolah tidak ditemukan. Periksa kembali 6 karakter kode sekolah Anda.",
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

    const nowServer = Date.now() + serverOffsetMs;
    const tBuka = activeSchoolInfo.waktu_buka ? new Date(activeSchoolInfo.waktu_buka).getTime() : 0;
    const tTutup = activeSchoolInfo.waktu_tutup ? new Date(activeSchoolInfo.waktu_tutup).getTime() : 0;

    if (tBuka && nowServer < tBuka) {
      const zona = activeSchoolInfo.zona_waktu || "WIB";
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

  /* ---------- Helper Validasi Username (NIS / NISN terisi) & Password ---------- */
  function isStudentIdentityMatch(studentRow, inputIdentitas) {
    const cleanIdent = String(inputIdentitas || "").trim();
    if (!cleanIdent) return false;

    const cleanNis = String(studentRow.nis || "").trim();
    const rawNisn = String(studentRow.nisn || "").trim();
    const hasValidNisn =
      rawNisn !== "" && rawNisn !== "-" && rawNisn.toLowerCase() !== "null";

    if (cleanNis !== "" && cleanNis === cleanIdent) return true;
    if (hasValidNisn && rawNisn === cleanIdent) return true;
    return false;
  }

  function isStudentPasswordMatch(studentRow, inputPassword) {
    const cleanPass = String(inputPassword || "").trim();
    if (!cleanPass) return false;

    const colPassword =
      studentRow.password !== undefined && studentRow.password !== null
        ? String(studentRow.password).trim()
        : "";
    const colToken =
      studentRow.token_akses !== undefined && studentRow.token_akses !== null
        ? String(studentRow.token_akses).trim()
        : "";

    const expectedPass = colPassword !== "" ? colPassword : colToken;
    return expectedPass !== "" && expectedPass === cleanPass;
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
        rawSiswa.school_id ||
        rawSiswa.sekolah_id ||
        activeSchoolInfo?.school_id ||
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
      "-";

    const rombelJurusan =
      rawRombel.jurusan ||
      rawSiswa.jurusan ||
      rawSiswa.rombels?.jurusan ||
      "-";

    const cleanNis = String(rawSiswa.nis || "").trim();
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
      nisn: String(rawSiswa.nisn || "").trim() || "-",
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

    const schoolId = activeSchoolInfo.school_id;
    const yearId = activeSchoolInfo.tahun_ajaran_id;
    if (!schoolId) {
      return { status: "retry" };
    }

    const safeIdent = identitas.replace(/[,()"'\\]/g, "");
    let qBuilder = sb
      .from("students")
      .select("*, rombels(name, jurusan)")
      .eq("school_id", schoolId)
      .or(`nis.eq.${safeIdent},nisn.eq.${safeIdent}`);
    if (yearId) {
      qBuilder = qBuilder.eq("academic_year_id", yearId);
    }

    let qRes = await runQueued(() => qBuilder, { timeoutMs: 8500 });

    if (qRes.error) {
      if (isTransientError(qRes.error)) {
        return { status: "retry" };
      }
      let qPlain = sb
        .from("students")
        .select("*")
        .eq("school_id", schoolId)
        .or(`nis.eq.${safeIdent},nisn.eq.${safeIdent}`);
      if (yearId) {
        qPlain = qPlain.eq("academic_year_id", yearId);
      }
      qRes = await runQueued(() => qPlain, { timeoutMs: 8500 });
    }

    if (qRes.error) {
      if (isTransientError(qRes.error)) {
        return { status: "retry" };
      }
      return { status: "invalid", message: "NIS/NISN atau Password siswa tidak sesuai." };
    }

    if (Array.isArray(qRes.data)) {
      const matched = qRes.data.find((st) => {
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
              .from("students")
              .update({ checked_at: matched.checked_at || new Date().toISOString() })
              .eq("id", matched.id),
          { timeoutMs: 5000 }
        ).catch(() => {});

        const effectiveYearId = matched.academic_year_id || yearId;
        let resSet = { data: null };
        if (effectiveYearId) {
          resSet = await runQueued(
            () =>
              sb
                .from("announcement_settings")
                .select("*")
                .eq("school_id", schoolId)
                .eq("academic_year_id", effectiveYearId)
                .maybeSingle(),
            { timeoutMs: 8000 }
          );
          if (resSet.error && isTransientError(resSet.error)) {
            return { status: "retry" };
          }
        }

        return {
          status: "success",
          payload: {
            ok: true,
            sekolah: activeSchoolInfo,
            pengaturan: resSet.data || {},
            siswa: {
              ...matched,
              rombel_nama: matched.rombels?.name || matched.rombel_nama || "-",
              jurusan: matched.rombels?.jurusan || matched.jurusan || "-"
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

  /* ---------- Login Siswa dengan Antrean Trafik & Loop Progress Bar ---------- */
  async function handleStudentLogin(e) {
    e.preventDefault();
    if (isLoggingInStudent) return;
    hideAlert("alert-login");

    if (!activeSchoolInfo) {
      showAlert("Silakan masukkan kode akses sekolah terlebih dahulu.", "error", "alert-kode");
      switchView("view-kode");
      return;
    }

    const identitas = ($("siswa-nisn")?.value || "").trim();
    const password = ($("siswa-token")?.value || "").trim();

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
        while (!studentPayload) {
          const waveDuration = getWaveDuration("student_login", wave);
          progressCtrl.startWave(wave, waveDuration);

          const minVisualGate = sleep(Math.min(waveDuration, wave === 1 ? 1050 : 1450));
          let outcome = { status: "retry" };

          try {
            const [res] = await Promise.all([
              attemptStudentAuthOnce(sb, kode, identitas, password),
              minVisualGate
            ]);
            outcome = res;
          } catch (err) {
            await minVisualGate;
            if (isTransientError(err)) {
              if (window.NetQueue?.reportCongestion) window.NetQueue.reportCongestion(1);
            }
            outcome = { status: "retry" };
          }

          if (outcome.status === "success" && outcome.payload) {
            await progressCtrl.finishWave(240);
            studentPayload = outcome.payload;
            break;
          }

          if (outcome.status === "invalid") {
            const localMatch = lookupLocalStudentFallback(kode, identitas, password);
            if (localMatch) {
              await progressCtrl.finishWave(220);
              studentPayload = localMatch;
              break;
            }
            progressCtrl.stop();
            setStudentLoginProgressUI(false, 0, 1);
            showAlert(outcome.message, "error", "alert-login");
            return;
          }

          // Jika belum berhasil masuk (limit Supabase / trafik padat), tuntaskan putaran ini
          // lalu ulangi progress bar dari awal putaran berikutnya tanpa memunculkan pesan error!
          await progressCtrl.finishWave(280);
          wave += 1;
        }
      } else {
        progressCtrl.startWave(1, 850);
        await sleep(750);
        const localMatch = lookupLocalStudentFallback(kode, identitas, password);
        if (!localMatch) {
          progressCtrl.stop();
          setStudentLoginProgressUI(false, 0, 1);
          showAlert(
            "NIS/NISN atau Password siswa tidak sesuai. Periksa kembali data Anda.",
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

      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(studentSession));
        localStorage.setItem(SESSION_KEY, JSON.stringify(studentSession));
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

  /* ---------- Login Admin Sekolah (Token Admin 4 Digit) ---------- */
  async function handleAdminLogin(e) {
    e.preventDefault();
    hideAlert("alert-login");

    if (!activeSchoolInfo) {
      showAlert("Masukkan kode akses sekolah terlebih dahulu.", "error", "alert-kode");
      switchView("view-kode");
      return;
    }

    const tokenInput = ($("admin-token")?.value || "").trim();
    if (!/^\d{4}$/.test(tokenInput)) {
      showAlert("Token Admin Sekolah harus berupa 4 digit angka.", "error", "alert-login");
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

      if (sb) {
        const rpcAdmin = await runQueued(() =>
          sb.rpc("login_admin_sekolah", {
            p_kode_akses: activeSchoolInfo.kode_akses,
            p_admin_token: tokenInput
          })
        );

        if (!rpcAdmin.error && rpcAdmin.data) {
          const payload = Array.isArray(rpcAdmin.data) ? rpcAdmin.data[0] : rpcAdmin.data;
          if (payload && payload.ok === true) {
            sessionObj = {
              role: "admin_sekolah",
              school_id: payload.school_id || activeSchoolInfo.school_id,
              sekolah_id: payload.school_id || activeSchoolInfo.school_id,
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

        if (!sessionObj) {
          let validToken = String(activeSchoolInfo.admin_token || "").trim();
          if (!validToken && activeSchoolInfo.school_id) {
            const sRes = await runQueued(() =>
              sb
                .from("schools")
                .select("id, name, admin_token")
                .eq("id", activeSchoolInfo.school_id)
                .maybeSingle()
            );
            if (!sRes.error && sRes.data) {
              validToken = String(sRes.data.admin_token || "").trim();
            }
          }

          if (validToken && validToken === tokenInput) {
            sessionObj = {
              role: "admin_sekolah",
              school_id: activeSchoolInfo.school_id,
              sekolah_id: activeSchoolInfo.school_id,
              kode_akses: activeSchoolInfo.kode_akses,
              nama_sekolah: activeSchoolInfo.nama_sekolah,
              nama_admin: `Admin ${activeSchoolInfo.nama_sekolah}`
            };
          }
        }
      }

      if (!sessionObj && window.AppConfig && typeof window.AppConfig.loadDB === "function") {
        const db = window.AppConfig.loadDB();
        const s = (db.schools || []).find(
          (x) =>
            x.id === activeSchoolInfo.school_id ||
            String(x.kode_akses || x.access_code || "").toUpperCase() ===
              activeSchoolInfo.kode_akses
        );
        const localToken = String(s?.admin_token || activeSchoolInfo.admin_token || "").trim();
        if (localToken && localToken === tokenInput) {
          sessionObj = {
            role: "admin_sekolah",
            school_id: s?.id || activeSchoolInfo.school_id,
            sekolah_id: s?.id || activeSchoolInfo.school_id,
            kode_akses: activeSchoolInfo.kode_akses,
            nama_sekolah: activeSchoolInfo.nama_sekolah,
            nama_admin: `Admin ${activeSchoolInfo.nama_sekolah}`
          };
        }
      }

      if (!sessionObj) {
        showAlert("Token Admin Sekolah tidak sesuai.", "error", "alert-login");
        $("admin-token")?.focus();
        return;
      }

      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionObj));
        localStorage.setItem(SESSION_KEY, JSON.stringify(sessionObj));
      } catch (_) {}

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

  /* ---------- Login Developer ---------- */
  async function handleDevLogin(e) {
    e.preventDefault();
    hideAlert("alert-dev");

    const username = ($("dev-username")?.value || "").trim();
    const pass = ($("dev-password")?.value || "").trim();
    if (!username || !pass) {
      showAlert("Masukkan username dan password developer.", "error", "alert-dev");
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

      if (sb) {
        if (!username.includes("@")) {
          const rpcDev = await runQueued(() =>
            sb.rpc("login_developer", {
              p_username: username,
              p_password: pass
            })
          );
          if (!rpcDev.error && rpcDev.data) {
            const payload = Array.isArray(rpcDev.data) ? rpcDev.data[0] : rpcDev.data;
            if (payload && payload.ok === true) {
              sessionObj = {
                role: "dev",
                user_id: payload.user_id || "dev-rpc",
                username,
                email: payload.email || username,
                nama_admin: payload.nama_admin || "Developer Sistem"
              };
            }
          }
        }

        if (!sessionObj && username.includes("@")) {
          const authRes = await sb.auth.signInWithPassword({
            email: username,
            password: pass
          });
          if (!authRes.error && authRes.data?.user) {
            const uid = authRes.data.user.id;
            const profRes = await sb.from("profiles").select("*").eq("id", uid).maybeSingle();
            if (profRes.data && profRes.data.role === "dev") {
              sessionObj = {
                role: "dev",
                user_id: uid,
                username,
                email: username,
                nama_admin: profRes.data.full_name || "Developer Sistem"
              };
            }
          }
        }
      }

      if (!sessionObj && window.AppConfig && window.AppConfig.DEV_CREDENTIALS) {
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
            username,
            email: cfg.email || username,
            nama_admin: "Developer Sistem"
          };
        }
      }

      if (!sessionObj) {
        showAlert("Username atau password developer tidak valid.", "error", "alert-dev");
        return;
      }

      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionObj));
        localStorage.setItem(SESSION_KEY, JSON.stringify(sessionObj));
      } catch (_) {}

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
      const clean = String(e.target.value || "").replace(/\D/g, "").slice(0, 4);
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
