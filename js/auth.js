/* ==========================================================================
   Pengelola Sesi 3 Role (dev, admin_sekolah, siswa), Guard & Navigasi Soft
   ========================================================================== */

(function (global) {
  "use strict";

  const SESSION_KEY = "pk_active_session_v1";

  function getSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function setSession(data) {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (e) {}
    if (global.NetQueue) {
      global.NetQueue.clearStudentCache();
    }
  }

  function navigateTo(url) {
    document.body.classList.add("page-leaving");
    setTimeout(() => {
      window.location.href = url;
    }, 190);
  }

  function logout(redirectUrl) {
    clearSession();
    navigateTo(redirectUrl || "index.html");
  }

  function requireRole(allowedRoles) {
    const session = getSession();
    const list = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    if (!session || !list.includes(session.role)) {
      navigateTo("index.html");
      return null;
    }
    return session;
  }

  // Aktifkan animasi masuk halaman yang halus
  document.addEventListener("DOMContentLoaded", () => {
    requestAnimationFrame(() => {
      document.body.classList.add("page-ready");
    });
  });

  // Antisipasi tombol Back browser (bfcache) agar halaman tidak tetap transparan
  window.addEventListener("pageshow", () => {
    document.body.classList.remove("page-leaving");
    document.body.classList.add("page-ready");
  });

  global.AppAuth = {
    getSession,
    setSession,
    clearSession,
    navigateTo,
    logout,
    requireRole,
  };
})(window);
