/* ==========================================================================
   Logika Halaman Awal: Jam Realtime (Format Tanggal DD Mmm YYYY) + 5x Klik Dev,
   Cek 6 Kode Akses + Tombol Reset + Auto-Hide Alert, Countdown Tersinkron,
   Loading Antrian Otomatis, Login Siswa & Admin
   ========================================================================== */

(function () {
  "use strict";

  const { loadDB, getActiveTahunAjaran, getPengaturan, showToast, formatDateID, resetDB } = window.AppConfig;
  const { runOpeningQueue, cacheStudentResult } = window.NetQueue;
  const { setSession, navigateTo } = window.AppAuth;

  const SHORT_MONTHS_ID = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
  ];

  let currentTZ = detectIndonesiaTZ();
  let selectedSchool = null;
  let selectedSetting = null;
  let selectedTA = null;
  let countdownTimer = null;
  let activeLoginTab = "siswa";
  let loginScheduleState = "open"; // "before_open" | "open" | "closed"
  let beforeOpenRedirectTimer = null;
  let secretClicks = 0;
  let secretResetTimer = null;
  const alertAutoHideTimers = {};

  function detectIndonesiaTZ() {
    const offsetMin = -new Date().getTimezoneOffset();
    if (offsetMin === 480) return "WITA";
    if (offsetMin === 540) return "WIT";
    return "WIB";
  }

  function getIANAForTZ(tz) {
    if (tz === "WITA") return "Asia/Makassar";
    if (tz === "WIT") return "Asia/Jayapura";
    return "Asia/Jakarta";
  }

  function formatShortDateDDMmmYYYY(dateObj, ianaTz) {
    const parts = new Intl.DateTimeFormat("en-US", {
      day: "2-digit",
      month: "numeric",
      year: "numeric",
      timeZone: ianaTz,
    }).formatToParts(dateObj);

    let day = "01";
    let monthNum = 1;
    let year = "2026";

    parts.forEach((p) => {
      if (p.type === "day") day = p.value.padStart(2, "0");
      if (p.type === "month") monthNum = parseInt(p.value, 10) || 1;
      if (p.type === "year") year = p.value;
    });

    const monthShort = SHORT_MONTHS_ID[monthNum - 1] || "Jan";
    return `${day} ${monthShort} ${year}`;
  }

  /* ---------- 1. Realtime Clock (Tanggal DD Mmm YYYY, Jam:Menit:Detik WIB/WITA/WIT) ---------- */
  function updateRealtimeClock() {
    const now = new Date();
    const tz = getIANAForTZ(currentTZ);

    const dateStr = formatShortDateDDMmmYYYY(now, tz);

    const timeParts = new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone: tz,
    })
      .format(now)
      .replace(/\./g, ":");

    const dateEl = document.getElementById("rt-date");
    const timeEl = document.getElementById("rt-time");
    const tzEl = document.getElementById("rt-tz-label");

    if (dateEl) dateEl.textContent = dateStr;
    if (timeEl) timeEl.textContent = timeParts;
    if (tzEl) tzEl.textContent = currentTZ;
  }

  function initClockAndSecretDev() {
    const tzBtns = document.querySelectorAll(".tz-btn");
    tzBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tz === currentTZ);
      btn.addEventListener("click", () => {
        currentTZ = btn.dataset.tz;
        tzBtns.forEach((b) => b.classList.toggle("active", b.dataset.tz === currentTZ));
        updateRealtimeClock();
        if (selectedSetting) {
          document.getElementById("cd-schedule-info").textContent =
            "Dibuka pada: " + formatDateID(selectedSetting.waktu_buka, currentTZ);
        }
      });
    });

    updateRealtimeClock();
    setInterval(updateRealtimeClock, 1000);

    // Tombol Icon Jam: Klik 5x berturut-turut untuk masuk ke form Login Developer
    const secretBtn = document.getElementById("btn-secret-clock");
    if (secretBtn) {
      secretBtn.addEventListener("click", () => {
        secretBtn.classList.add("tap-pulse");
        setTimeout(() => secretBtn.classList.remove("tap-pulse"), 130);

        secretClicks += 1;
        clearTimeout(secretResetTimer);
        secretResetTimer = setTimeout(() => {
          secretClicks = 0;
        }, 3000);

        if (secretClicks >= 5) {
          secretClicks = 0;
          clearTimeout(secretResetTimer);
          stopCountdown();
          clearBeforeOpenRedirect();
          switchView("view-dev-login");
          document.getElementById("dev-username").focus();
        }
      });
    }
  }

  /* ---------- 2. Soft Panel Switcher & Auto-Hide Alert ---------- */
  function clearBeforeOpenRedirect() {
    if (beforeOpenRedirectTimer) {
      clearTimeout(beforeOpenRedirectTimer);
      beforeOpenRedirectTimer = null;
    }
  }

  function clearAlertTimer(id) {
    if (alertAutoHideTimers[id]) {
      clearTimeout(alertAutoHideTimers[id].main);
      clearTimeout(alertAutoHideTimers[id].fade);
      delete alertAutoHideTimers[id];
    }
  }

  function hideAlert(id) {
    clearAlertTimer(id);
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove("alert-fading");
    el.classList.add("hidden");
    el.textContent = "";
    delete el.dataset.autoHideManaged;
  }

  function switchView(panelId) {
    if (panelId !== "view-login") {
      clearBeforeOpenRedirect();
    }
    document.querySelectorAll(".view-panel").forEach((el) => {
      el.classList.toggle("active", el.id === panelId);
    });
    hideAllAlerts();
  }

  function hideAllAlerts() {
    Object.keys(alertAutoHideTimers).forEach((id) => clearAlertTimer(id));
    document.querySelectorAll("[data-alert]").forEach((el) => {
      el.classList.remove("alert-fading");
      el.classList.add("hidden");
      el.textContent = "";
      delete el.dataset.autoHideManaged;
    });
  }

  function showAlert(id, msg, variant, autoHideMs) {
    const el = document.getElementById(id);
    if (!el) return;

    clearAlertTimer(id);
    el.classList.remove("alert-error", "alert-warning", "alert-fading");
    el.classList.add(variant === "warning" ? "alert-warning" : "alert-error");
    el.textContent = msg;

    if (autoHideMs && autoHideMs > 0) {
      el.dataset.autoHideManaged = "true";
      const mainTimer = setTimeout(() => {
        el.classList.add("alert-fading");
        const fadeTimer = setTimeout(() => {
          hideAlert(id);
        }, 280);
        alertAutoHideTimers[id] = { main: null, fade: fadeTimer };
      }, autoHideMs);
      alertAutoHideTimers[id] = { main: mainTimer, fade: null };
    } else {
      delete el.dataset.autoHideManaged;
    }

    el.classList.remove("hidden");
  }

  /* ---------- 3. Input 6 Karakter Huruf Kapital ---------- */
  function getCodeInputs() {
    return Array.from(document.querySelectorAll(".code-char"));
  }

  function getAccessCodeValue() {
    return getCodeInputs()
      .map((i) => i.value.trim().toUpperCase())
      .join("");
  }

  function fillAccessCode(code) {
    const clean = String(code || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    const inputs = getCodeInputs();
    inputs.forEach((inp, idx) => {
      inp.value = clean[idx] || "";
      inp.classList.toggle("filled", Boolean(inp.value));
    });
  }

  function resetCodeInputsAndFocus() {
    hideAlert("alert-kode");
    fillAccessCode("");
    const firstInput = document.getElementById("code-0");
    if (firstInput) firstInput.focus();
  }

  function initCodeInputs() {
    const inputs = getCodeInputs();

    inputs.forEach((inp, idx) => {
      inp.addEventListener("input", () => {
        hideAlert("alert-kode");
        const val = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (val.length > 1) {
          fillAccessCode(val);
          inputs[Math.min(5, val.length - 1)].focus();
          return;
        }
        inp.value = val;
        inp.classList.toggle("filled", Boolean(val));
        if (val && idx < inputs.length - 1) {
          inputs[idx + 1].focus();
        }
      });

      inp.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !inp.value && idx > 0) {
          inputs[idx - 1].focus();
          inputs[idx - 1].value = "";
          inputs[idx - 1].classList.remove("filled");
        }
        if (e.key === "ArrowLeft" && idx > 0) inputs[idx - 1].focus();
        if (e.key === "ArrowRight" && idx < inputs.length - 1) inputs[idx + 1].focus();
      });

      inp.addEventListener("paste", (e) => {
        e.preventDefault();
        hideAlert("alert-kode");
        const text = (e.clipboardData || window.clipboardData).getData("text");
        fillAccessCode(text);
        const filledLen = getAccessCodeValue().length;
        inputs[Math.min(5, Math.max(0, filledLen - 1))].focus();
      });
    });

    const resetKodeBtn = document.getElementById("btn-reset-kode");
    if (resetKodeBtn) {
      resetKodeBtn.addEventListener("click", () => {
        resetCodeInputsAndFocus();
      });
    }

    document.getElementById("form-kode").addEventListener("submit", (e) => {
      e.preventDefault();
      handleCheckSchoolCode();
    });

    // Tombol cepat kode demo
    document.querySelectorAll("[data-demo-code]").forEach((btn) => {
      btn.addEventListener("click", () => {
        fillAccessCode(btn.dataset.demoCode);
        handleCheckSchoolCode();
      });
    });

    document.getElementById("btn-reset-demo").addEventListener("click", () => {
      resetDB();
      showToast("Data dummy berhasil direset. Kode SMPN02 siap hitung mundur 18 detik.");
      fillAccessCode("");
      switchView("view-kode");
    });
  }

  /* ---------- 4. Cek Kode Sekolah & Evaluasi Jadwal ---------- */
  function evaluateScheduleState(setting) {
    const nowMs = Date.now();
    const openMs = new Date(setting.waktu_buka).getTime();
    const closeMs = new Date(setting.waktu_tutup).getTime();

    if (nowMs < openMs) return "before_open";
    if (nowMs > closeMs) return "closed";
    return "open";
  }

  function handleCheckSchoolCode() {
    hideAllAlerts();
    const code = getAccessCodeValue();
    if (code.length !== 6) {
      showAlert(
        "alert-kode",
        "Masukkan tepat 6 karakter kode akses sekolah (huruf kapital/angka).",
        "error",
        4000
      );
      return;
    }

    const db = loadDB();
    const school = db.sekolah.find((s) => s.kode_akses.toUpperCase() === code && s.is_active);
    if (!school) {
      showAlert(
        "alert-kode",
        `Kode akses "${code}" tidak ditemukan atau sekolah sedang nonaktif.`,
        "error",
        4000
      );
      return;
    }

    const ta = getActiveTahunAjaran(db);
    const setting = getPengaturan(db, school.id, ta.id);

    selectedSchool = school;
    selectedTA = ta;
    selectedSetting = setting;

    const state = evaluateScheduleState(setting);
    if (state === "before_open") {
      startCountdownView(new Date(setting.waktu_buka).getTime());
    } else if (state === "closed") {
      openLoginView("closed", "siswa");
    } else {
      openLoginView("open", "siswa");
    }
  }

  /* ---------- 5. Countdown Pengumuman + Auto Refresh via Antrian ---------- */
  function stopCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function startCountdownView(targetOpenMs) {
    stopCountdown();
    document.getElementById("cd-jenjang-badge").textContent =
      `${selectedSchool.jenjang} • TA ${selectedTA.nama} • ${selectedSchool.kode_akses}`;
    document.getElementById("cd-school-name").textContent = selectedSchool.nama_sekolah;
    document.getElementById("cd-schedule-info").textContent =
      "Dibuka pada: " + formatDateID(new Date(targetOpenMs).toISOString(), currentTZ);

    switchView("view-countdown");

    function renderRemaining() {
      const diff = targetOpenMs - Date.now();
      if (diff <= 0) {
        stopCountdown();
        document.getElementById("cd-days").textContent = "00";
        document.getElementById("cd-hours").textContent = "00";
        document.getElementById("cd-mins").textContent = "00";
        document.getElementById("cd-secs").textContent = "00";
        triggerAutoQueueRefresh();
        return;
      }

      const totalSec = Math.floor(diff / 1000);
      const days = Math.floor(totalSec / 86400);
      const hours = Math.floor((totalSec % 86400) / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = totalSec % 60;

      document.getElementById("cd-days").textContent = String(days).padStart(2, "0");
      document.getElementById("cd-hours").textContent = String(hours).padStart(2, "0");
      document.getElementById("cd-mins").textContent = String(mins).padStart(2, "0");
      document.getElementById("cd-secs").textContent = String(secs).padStart(2, "0");
    }

    renderRemaining();
    countdownTimer = setInterval(renderRemaining, 1000);
  }

  async function triggerAutoQueueRefresh() {
    switchView("view-queue");
    const bar = document.getElementById("queue-progress-bar");
    const sub = document.getElementById("queue-subtext");

    await runOpeningQueue(({ pct, remaining, queueNo }) => {
      bar.style.width = `${pct}%`;
      sub.textContent = `Antrean #${queueNo} • Menghubungkan otomatis dalam ±${remaining} detik...`;
    });

    openLoginView("open", "siswa");
    showToast("Waktu pengumuman telah dibuka! Silakan login.");
  }

  /* ---------- 6. Login Siswa (Default) & Login Admin ---------- */
  function setSiswaFormDisabled(disabled) {
    const siswaForm = document.getElementById("form-login-siswa");
    const nisnInput = document.getElementById("siswa-nisn");
    const tokenInput = document.getElementById("siswa-token");
    const togglePassBtn = document.getElementById("btn-toggle-siswa-pass");
    const siswaSubmit = document.getElementById("btn-login-siswa");
    const tabSiswa = document.getElementById("tab-siswa");

    if (nisnInput) nisnInput.disabled = disabled;
    if (tokenInput) tokenInput.disabled = disabled;
    if (togglePassBtn) togglePassBtn.disabled = disabled;
    if (siswaSubmit) siswaSubmit.disabled = disabled;
    if (siswaForm) siswaForm.classList.toggle("is-locked-form", disabled);
    if (tabSiswa) tabSiswa.classList.toggle("is-locked-tab", loginScheduleState === "before_open");
  }

  function triggerBeforeOpenWarningAndRedirect() {
    clearBeforeOpenRedirect();
    showAlert(
      "alert-login",
      "Pengumuman belum dibuka! Anda akan diarahkan kembali ke halaman cek kode sekolah dalam 3 detik...",
      "warning"
    );

    beforeOpenRedirectTimer = setTimeout(() => {
      beforeOpenRedirectTimer = null;
      hideAllAlerts();
      fillAccessCode("");
      switchView("view-kode");
      const firstCodeBox = document.getElementById("code-0");
      if (firstCodeBox) firstCodeBox.focus();
    }, 3000);
  }

  function openLoginView(state, defaultTab) {
    stopCountdown();
    clearBeforeOpenRedirect();
    loginScheduleState = state || "open";

    document.getElementById("login-school-logo").src =
      selectedSetting.aset_grafis.logo_sekolah || window.AppConfig.SVG_LOGO_SEKOLAH;
    document.getElementById("login-school-name").textContent = selectedSchool.nama_sekolah;
    document.getElementById("login-school-meta").textContent =
      `Jenjang ${selectedSchool.jenjang} • Kode ${selectedSchool.kode_akses} • TA ${selectedTA.nama}`;

    const closedNote = document.getElementById("login-closed-warning");
    const isClosed = loginScheduleState === "closed";
    const isBeforeOpen = loginScheduleState === "before_open";

    if (isClosed) {
      closedNote.classList.remove("hidden");
    } else {
      closedNote.classList.add("hidden");
    }

    setSiswaFormDisabled(isClosed || isBeforeOpen);
    setLoginTab(defaultTab || "siswa");
    switchView("view-login");
  }

  function setLoginTab(tab) {
    activeLoginTab = tab;
    if (tab === "admin") {
      clearBeforeOpenRedirect();
      hideAllAlerts();
    }

    document.getElementById("tab-siswa").classList.toggle("active", tab === "siswa");
    document.getElementById("tab-admin").classList.toggle("active", tab === "admin");
    document.getElementById("form-login-siswa").classList.toggle("hidden", tab !== "siswa");
    document.getElementById("form-login-admin").classList.toggle("hidden", tab !== "admin");

    if (tab === "siswa" && loginScheduleState === "before_open") {
      triggerBeforeOpenWarningAndRedirect();
    }
  }

  function initLoginAndNavigation() {
    // Tombol Back dari Countdown -> Kode Akses
    document.getElementById("btn-back-from-cd").addEventListener("click", () => {
      stopCountdown();
      switchView("view-kode");
    });

    // Tombol Simulasi 5 Detik di Countdown (khusus uji coba cepat)
    document.getElementById("btn-sim-5s").addEventListener("click", () => {
      const target = Date.now() + 5200;
      startCountdownView(target);
      showToast("Simulasi cepat aktif: countdown diset ke 5 detik.");
    });

    // Tombol Masuk Admin dari halaman Countdown:
    // Login siswa tetap disable jika jadwal belum terlampaui, namun admin tetap bisa masuk
    document.getElementById("btn-admin-from-cd").addEventListener("click", () => {
      const currentState = selectedSetting ? evaluateScheduleState(selectedSetting) : "before_open";
      openLoginView(currentState, "admin");
      const adminUserInput = document.getElementById("admin-username");
      if (adminUserInput) adminUserInput.focus();
    });

    // Tombol Back dari Login -> Kode Akses
    document.getElementById("btn-back-from-login").addEventListener("click", () => {
      clearBeforeOpenRedirect();
      switchView("view-kode");
    });

    // Tombol Back dari Login Dev -> Kode Akses
    document.getElementById("btn-back-from-dev").addEventListener("click", () => {
      switchView("view-kode");
    });

    // Switch Tab Siswa / Admin
    document.getElementById("tab-siswa").addEventListener("click", () => {
      setLoginTab("siswa");
    });
    document.getElementById("tab-admin").addEventListener("click", () => {
      setLoginTab("admin");
    });

    // Klik pada area form siswa saat terkunci sebelum jadwal buka
    const formLoginSiswa = document.getElementById("form-login-siswa");
    if (formLoginSiswa) {
      formLoginSiswa.addEventListener("click", (e) => {
        if (loginScheduleState === "before_open" && e.target.id !== "btn-back-from-login") {
          triggerBeforeOpenWarningAndRedirect();
        }
      });
    }

    // Toggle lihat password
    document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const target = document.getElementById(btn.dataset.togglePass);
        if (!target) return;
        target.type = target.type === "password" ? "text" : "password";
      });
    });

    // Submit Login Siswa
    document.getElementById("form-login-siswa").addEventListener("submit", (e) => {
      e.preventDefault();
      if (loginScheduleState === "before_open") {
        triggerBeforeOpenWarningAndRedirect();
        return;
      }
      if (loginScheduleState === "closed") {
        return;
      }

      hideAllAlerts();
      const identitas = document.getElementById("siswa-nisn").value.trim();
      const token = document.getElementById("siswa-token").value.trim().toUpperCase();

      if (!identitas || !token) {
        showAlert("alert-login", "Harap lengkapi NISN/NIS dan Token/Password Anda.");
        return;
      }

      const db = loadDB();
      const student = db.siswa_kelulusan.find(
        (s) =>
          s.sekolah_id === selectedSchool.id &&
          s.tahun_ajaran_id === selectedTA.id &&
          (s.nisn === identitas || s.nis === identitas) &&
          s.token_akses.toUpperCase() === token
      );

      if (!student) {
        showAlert(
          "alert-login",
          "Data NISN/NIS atau Token tidak cocok. Periksa kembali kartu ujian/pengumuman Anda."
        );
        return;
      }

      const rombel = db.rombel.find((r) => r.id === student.rombel_id) || {
        nama_rombel: "-",
        jurusan: "-",
      };

      const payload = {
        role: "siswa",
        sekolah: selectedSchool,
        tahun_ajaran: selectedTA,
        pengaturan: selectedSetting,
        rombel,
        siswa: student,
      };

      setSession({
        role: "siswa",
        sekolah_id: selectedSchool.id,
        tahun_ajaran_id: selectedTA.id,
        siswa_id: student.id,
      });
      cacheStudentResult(payload);
      navigateTo("pengumuman.html");
    });

    // Submit Login Admin Sekolah
    document.getElementById("form-login-admin").addEventListener("submit", (e) => {
      e.preventDefault();
      clearBeforeOpenRedirect();
      hideAllAlerts();
      const user = document.getElementById("admin-username").value.trim();
      const pass = document.getElementById("admin-password").value;

      const db = loadDB();
      const school = db.sekolah.find((s) => s.id === selectedSchool.id);
      if (!school || school.admin_username !== user || school.admin_password !== pass) {
        showAlert("alert-login", "Username atau password Admin Sekolah tidak sesuai.");
        return;
      }

      setSession({
        role: "admin_sekolah",
        sekolah_id: school.id,
        tahun_ajaran_id: selectedTA.id,
        nama: `Admin ${school.nama_sekolah}`,
      });
      navigateTo("admin-dashboard.html");
    });

    // Submit Login Developer
    document.getElementById("form-login-dev").addEventListener("submit", (e) => {
      e.preventDefault();
      hideAllAlerts();
      const user = document.getElementById("dev-username").value.trim();
      const pass = document.getElementById("dev-password").value;

      const db = loadDB();
      if (user !== db.devAccount.username || pass !== db.devAccount.password) {
        showAlert("alert-dev", "Kredensial Developer tidak valid.");
        return;
      }

      setSession({
        role: "dev",
        nama: db.devAccount.nama,
      });
      navigateTo("dev-dashboard.html");
    });
  }

  function checkURLQueryKode() {
    const params = new URLSearchParams(window.location.search);
    const kode = params.get("kode");
    if (kode && kode.trim().length === 6) {
      fillAccessCode(kode);
      handleCheckSchoolCode();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    initClockAndSecretDev();
    initCodeInputs();
    initLoginAndNavigation();
    checkURLQueryKode();
  });
})();
