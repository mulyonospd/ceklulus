/* ==========================================================================
   Logika Halaman Awal (Terhubung Penuh ke Supabase):
   - Jam Realtime (Format Tanggal DD Mmm YYYY) + 5x Klik Login Developer
   - Cek 6 Kode Akses Sekolah via RPC get_info_sekolah
   - Countdown Tersinkron Waktu Server Supabase + Zona Waktu Sekolah + Antrean Otomatis
   - Login Siswa (RPC cek_kelulusan_siswa), Login Admin Sekolah (RPC login_admin_sekolah),
     dan Login Developer (RPC login_developer)
   ========================================================================== */

(function () {
  "use strict";

  const { getSupabaseClient, showToast, formatDateID, SVG_LOGO_SEKOLAH } = window.AppConfig;
  const { runOpeningQueue, cacheStudentResult, withRetry } = window.NetQueue || {};
  const { setSession, navigateTo } = window.AppAuth;

  const SHORT_MONTHS_ID = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
  ];

  let currentTZ = detectIndonesiaTZ();
  let selectedSchool = null;
  let selectedSetting = null;
  let selectedTA = null;
  let selectedSemester = null;
  let serverOffsetMs = 0;
  let countdownTimer = null;
  let activeLoginTab = "siswa";
  let loginScheduleState = "open"; // "before_open" | "open" | "closed"
  let beforeOpenRedirectTimer = null;
  let secretClicks = 0;
  let secretResetTimer = null;
  const alertAutoHideTimers = {};

  function getServerNowMs() {
    return Date.now() + serverOffsetMs;
  }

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

  function applyTimezoneSelection(tz) {
    const validTz = ["WIB", "WITA", "WIT"].includes(tz) ? tz : "WIB";
    currentTZ = validTz;
    document.querySelectorAll(".tz-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tz === currentTZ);
    });
    updateRealtimeClock();
    if (selectedSetting && selectedSetting.waktu_buka) {
      const schedEl = document.getElementById("cd-schedule-info");
      if (schedEl) {
        schedEl.textContent =
          "Dibuka pada: " + formatDateID(selectedSetting.waktu_buka, currentTZ);
      }
    }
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

  /* ---------- 1. Realtime Clock & 5x Klik Akses Developer ---------- */
  function updateRealtimeClock() {
    const now = new Date(getServerNowMs());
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
        applyTimezoneSelection(btn.dataset.tz);
      });
    });

    updateRealtimeClock();
    setInterval(updateRealtimeClock, 1000);

    // Klik icon jam 5x berturut-turut untuk membuka Login Panel Developer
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
          const devUserInput = document.getElementById("dev-username");
          if (devUserInput) devUserInput.focus();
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

  /* ---------- 3. Input 6 Karakter Kode Akses Sekolah ---------- */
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
  }

  /* ---------- 4. Helper Eksekusi RPC Supabase ---------- */
  async function callSupabaseRpc(fnName, params) {
    const sb = getSupabaseClient();
    if (!sb) {
      throw new Error("Koneksi Supabase belum terinisialisasi. Periksa js/config.js.");
    }

    const exec = async () => {
      const { data, error } = await sb.rpc(fnName, params);
      if (error) {
        const err = new Error(error.message || "Gagal terhubung ke server Supabase.");
        err.status = error.code;
        throw err;
      }
      return data;
    };

    if (typeof withRetry === "function") {
      return await withRetry(exec, { maxAttempts: 3, baseDelayMs: 1200 });
    }
    return await exec();
  }

  /* ---------- 5. Cek Kode Sekolah ke Supabase & Evaluasi Jadwal ---------- */
  function evaluateScheduleState(setting) {
    if (!setting) return "open";
    const nowMs = getServerNowMs();
    const openMs = setting.waktu_buka ? new Date(setting.waktu_buka).getTime() : NaN;
    const closeMs = setting.waktu_tutup ? new Date(setting.waktu_tutup).getTime() : NaN;

    if (!Number.isNaN(openMs) && nowMs < openMs) return "before_open";
    if (!Number.isNaN(closeMs) && nowMs > closeMs) return "closed";
    return "open";
  }

  async function handleCheckSchoolCode() {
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

    const btnCek = document.getElementById("btn-cek-kode");
    const origText = btnCek ? btnCek.textContent : "Cek Kode Sekolah →";
    if (btnCek) {
      btnCek.disabled = true;
      btnCek.textContent = "Memeriksa...";
    }

    try {
      const res = await callSupabaseRpc("get_info_sekolah", { p_kode_akses: code });

      if (!res || !res.success) {
        showAlert(
          "alert-kode",
          (res && res.message) || `Kode akses "${code}" tidak ditemukan atau sekolah sedang nonaktif.`,
          "error",
          4000
        );
        return;
      }

      if (res.server_time) {
        serverOffsetMs = new Date(res.server_time).getTime() - Date.now();
      }

      selectedSchool = res.school;
      selectedTA = res.tahun_ajaran || { id: null, nama: res.school.tahun_pelajaran || "2026/2027" };
      selectedSemester = res.semester || null;
      selectedSetting = res.pengaturan || null;

      if (selectedSetting && selectedSetting.zona_waktu) {
        applyTimezoneSelection(selectedSetting.zona_waktu);
      }

      const state = evaluateScheduleState(selectedSetting);
      if (state === "before_open") {
        startCountdownView(new Date(selectedSetting.waktu_buka).getTime());
      } else if (state === "closed") {
        openLoginView("closed", "siswa");
      } else {
        openLoginView("open", "siswa");
      }
    } catch (err) {
      showAlert(
        "alert-kode",
        "Terjadi kendala koneksi ke database: " + (err.message || "Coba beberapa saat lagi."),
        "error",
        4500
      );
    } finally {
      if (btnCek) {
        btnCek.disabled = false;
        btnCek.textContent = origText;
      }
    }
  }

  /* ---------- 6. Countdown Pengumuman + Auto Refresh via Antrian ---------- */
  function stopCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function startCountdownView(targetOpenMs) {
    stopCountdown();
    const jenjang = selectedSchool.jenjang || selectedSchool.tingkat || "-";
    const taNama = selectedTA.nama || selectedTA.name || selectedSchool.tahun_pelajaran || "-";
    const kode = selectedSchool.kode_akses || selectedSchool.access_code || "-";

    document.getElementById("cd-jenjang-badge").textContent = `${jenjang} • TA ${taNama} • ${kode}`;
    document.getElementById("cd-school-name").textContent = selectedSchool.nama_sekolah || selectedSchool.name;
    document.getElementById("cd-schedule-info").textContent =
      "Dibuka pada: " + formatDateID(new Date(targetOpenMs).toISOString(), currentTZ);

    switchView("view-countdown");

    function renderRemaining() {
      const diff = targetOpenMs - getServerNowMs();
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

    if (typeof runOpeningQueue === "function") {
      await runOpeningQueue(({ pct, remaining, queueNo }) => {
        bar.style.width = `${pct}%`;
        sub.textContent = `Antrean #${queueNo} • Menghubungkan otomatis dalam ±${remaining} detik...`;
      });
    }

    openLoginView("open", "siswa");
    if (typeof showToast === "function") {
      showToast("Waktu pengumuman telah dibuka! Silakan login.");
    }
  }

  /* ---------- 7. Login Siswa (Default) & Login Admin Sekolah ---------- */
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

    const aset = (selectedSetting && selectedSetting.aset_grafis) || {};
    document.getElementById("login-school-logo").src = aset.logo_sekolah || SVG_LOGO_SEKOLAH;
    document.getElementById("login-school-name").textContent =
      selectedSchool.nama_sekolah || selectedSchool.name;

    const jenjang = selectedSchool.jenjang || selectedSchool.tingkat || "-";
    const kode = selectedSchool.kode_akses || selectedSchool.access_code || "-";
    const taNama = selectedTA.nama || selectedTA.name || selectedSchool.tahun_pelajaran || "-";
    document.getElementById("login-school-meta").textContent =
      `Jenjang ${jenjang} • Kode ${kode} • TA ${taNama}`;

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
    document.getElementById("btn-back-from-cd").addEventListener("click", () => {
      stopCountdown();
      switchView("view-kode");
    });

    // Tombol Masuk Admin dari halaman Countdown
    document.getElementById("btn-admin-from-cd").addEventListener("click", () => {
      const currentState = selectedSetting ? evaluateScheduleState(selectedSetting) : "before_open";
      openLoginView(currentState, "admin");
      const adminTokenInput = document.getElementById("admin-token");
      if (adminTokenInput) adminTokenInput.focus();
    });

    document.getElementById("btn-back-from-login").addEventListener("click", () => {
      clearBeforeOpenRedirect();
      switchView("view-kode");
    });

    document.getElementById("btn-back-from-dev").addEventListener("click", () => {
      switchView("view-kode");
    });

    document.getElementById("tab-siswa").addEventListener("click", () => {
      setLoginTab("siswa");
    });
    document.getElementById("tab-admin").addEventListener("click", () => {
      setLoginTab("admin");
    });

    const formLoginSiswa = document.getElementById("form-login-siswa");
    if (formLoginSiswa) {
      formLoginSiswa.addEventListener("click", (e) => {
        if (loginScheduleState === "before_open" && e.target.id !== "btn-back-from-login") {
          triggerBeforeOpenWarningAndRedirect();
        }
      });
    }

    document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const target = document.getElementById(btn.dataset.togglePass);
        if (!target) return;
        target.type = target.type === "password" ? "text" : "password";
      });
    });

    // Validasi angka saja pada Token Admin 4 Digit
    const adminTokenInput = document.getElementById("admin-token");
    if (adminTokenInput) {
      adminTokenInput.addEventListener("input", () => {
        adminTokenInput.value = adminTokenInput.value.replace(/[^0-9]/g, "").slice(0, 4);
      });
    }

    // Submit Login Siswa -> RPC Supabase cek_kelulusan_siswa
    document.getElementById("form-login-siswa").addEventListener("submit", async (e) => {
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
        showAlert("alert-login", "Harap lengkapi NISN/NIS dan Password/Token Anda.");
        return;
      }

      const btnSubmit = document.getElementById("btn-login-siswa");
      const origText = btnSubmit ? btnSubmit.textContent : "Lihat Hasil →";
      if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.textContent = "Memeriksa...";
      }

      try {
        const kodeAkses = selectedSchool.kode_akses || selectedSchool.access_code;
        const res = await callSupabaseRpc("cek_kelulusan_siswa", {
          p_kode_akses: kodeAkses,
          p_identitas: identitas,
          p_token: token,
        });

        if (!res || !res.success) {
          showAlert(
            "alert-login",
            (res && res.message) || "Data NISN/NIS atau Password tidak cocok."
          );
          return;
        }

        const payload = {
          role: "siswa",
          sekolah: res.sekolah,
          tahun_ajaran: res.tahun_ajaran,
          pengaturan: res.pengaturan,
          rombel: res.rombel,
          siswa: res.siswa,
        };

        setSession({
          role: "siswa",
          sekolah_id: res.sekolah.id,
          tahun_ajaran_id: res.tahun_ajaran ? res.tahun_ajaran.id : null,
          siswa_id: res.siswa.id,
        });
        if (typeof cacheStudentResult === "function") {
          cacheStudentResult(payload);
        }
        navigateTo("pengumuman.html");
      } catch (err) {
        showAlert(
          "alert-login",
          "Gagal memverifikasi data siswa: " + (err.message || "Periksa koneksi internet Anda.")
        );
      } finally {
        if (btnSubmit) {
          btnSubmit.disabled = false;
          btnSubmit.textContent = origText;
        }
      }
    });

    // Submit Login Admin Sekolah -> RPC Supabase login_admin_sekolah
    document.getElementById("form-login-admin").addEventListener("submit", async (e) => {
      e.preventDefault();
      clearBeforeOpenRedirect();
      hideAllAlerts();

      const token = (document.getElementById("admin-token").value || "").trim();
      if (!/^\d{4}$/.test(token)) {
        showAlert("alert-login", "Masukkan tepat 4 digit angka Token Admin Sekolah.");
        return;
      }

      const btnAdminSubmit = document.getElementById("btn-login-admin");
      const origText = btnAdminSubmit ? btnAdminSubmit.textContent : "Masuk Admin →";
      if (btnAdminSubmit) {
        btnAdminSubmit.disabled = true;
        btnAdminSubmit.textContent = "Memverifikasi...";
      }

      try {
        const kodeAkses = selectedSchool.kode_akses || selectedSchool.access_code;
        const res = await callSupabaseRpc("login_admin_sekolah", {
          p_kode_akses: kodeAkses,
          p_token: token,
        });

        if (!res || !res.success) {
          showAlert(
            "alert-login",
            (res && res.message) || "Token Admin Sekolah tidak sesuai."
          );
          return;
        }

        const schoolData = res.school;
        const adminDisplayName = schoolData.admin_name
          ? `${schoolData.admin_name} (${schoolData.name})`
          : `Admin ${schoolData.name}`;

        setSession({
          role: "admin_sekolah",
          sekolah_id: schoolData.id,
          tahun_ajaran_id: res.tahun_ajaran ? res.tahun_ajaran.id : null,
          semester_id: res.semester ? res.semester.id : null,
          nama: adminDisplayName,
          school: schoolData,
          tahun_ajaran: res.tahun_ajaran,
          semester: res.semester,
        });

        if (typeof showToast === "function") {
          showToast(`Selamat datang, ${adminDisplayName}!`);
        }
        navigateTo("admin-dashboard.html");
      } catch (err) {
        showAlert(
          "alert-login",
          "Gagal masuk sebagai Admin Sekolah: " + (err.message || "Periksa koneksi internet Anda.")
        );
      } finally {
        if (btnAdminSubmit) {
          btnAdminSubmit.disabled = false;
          btnAdminSubmit.textContent = origText;
        }
      }
    });

    // Submit Login Developer -> RPC Supabase login_developer
    document.getElementById("form-login-dev").addEventListener("submit", async (e) => {
      e.preventDefault();
      hideAllAlerts();

      const user = document.getElementById("dev-username").value.trim();
      const pass = document.getElementById("dev-password").value;

      if (!user || !pass) {
        showAlert("alert-dev", "Username dan password developer wajib diisi.");
        return;
      }

      const btnDevSubmit = document.getElementById("btn-login-dev");
      const origText = btnDevSubmit ? btnDevSubmit.textContent : "Masuk Dev →";
      if (btnDevSubmit) {
        btnDevSubmit.disabled = true;
        btnDevSubmit.textContent = "Memverifikasi...";
      }

      try {
        const res = await callSupabaseRpc("login_developer", {
          p_username: user,
          p_password: pass,
        });

        if (!res || !res.success) {
          showAlert(
            "alert-dev",
            (res && res.message) || "Username atau password Developer tidak valid."
          );
          return;
        }

        setSession({
          role: "dev",
          id: res.dev.id,
          username: res.dev.username,
          nama: res.dev.nama || "Developer",
        });

        navigateTo("dev-dashboard.html");
      } catch (err) {
        showAlert(
          "alert-dev",
          "Gagal terhubung ke database Supabase: " + (err.message || "Coba beberapa saat lagi.")
        );
      } finally {
        if (btnDevSubmit) {
          btnDevSubmit.disabled = false;
          btnDevSubmit.textContent = origText;
        }
      }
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
