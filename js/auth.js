/* ==========================================================================
   Pengelola Sesi 3 Role (dev, admin_sekolah, siswa), Verifikasi RPC Dev,
   Guard Akses & Navigasi Soft
   ========================================================================== */

(function (global) {
  "use strict";

  const SESSION_KEY = "pk_active_session_v1";
  const DEV_TOKEN_KEY = "pk_dev_session_token_v1";

  function normalizeRoleName(role) {
    const clean = String(role || "").trim().toLowerCase();
    if (clean === "developer" || clean === "superadmin" || clean === "dev") return "dev";
    if (clean === "admin" || clean === "admin_sekolah" || clean === "school_admin") {
      return "admin_sekolah";
    }
    if (clean === "student" || clean === "siswa") return "siswa";
    return clean;
  }

  function resolveSupabaseClient(explicitClient) {
    if (explicitClient && typeof explicitClient.rpc === "function") return explicitClient;
    if (global.AppConfig && typeof global.AppConfig.getSupabaseClient === "function") {
      const cfgClient = global.AppConfig.getSupabaseClient();
      if (cfgClient) return cfgClient;
    }
    if (global.supabaseClient && typeof global.supabaseClient.rpc === "function") {
      return global.supabaseClient;
    }
    if (global.sb && typeof global.sb.rpc === "function") {
      return global.sb;
    }
    return null;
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

  function normalizeSessionObject(raw) {
    if (!raw || typeof raw !== "object") return null;
    const normalized = { ...raw };

    if (normalized.role) {
      normalized.role = normalizeRoleName(normalized.role);
    } else if (normalized.isDev === true || normalizeRoleName(normalized.user_role) === "dev") {
      normalized.role = "dev";
    }

    if (normalized.school_id && !normalized.sekolah_id) {
      normalized.sekolah_id = normalized.school_id;
    } else if (normalized.sekolah_id && !normalized.school_id) {
      normalized.school_id = normalized.sekolah_id;
    }

    if (normalized.academic_year_id && !normalized.tahun_ajaran_id) {
      normalized.tahun_ajaran_id = normalized.academic_year_id;
    } else if (normalized.tahun_ajaran_id && !normalized.academic_year_id) {
      normalized.academic_year_id = normalized.tahun_ajaran_id;
    }

    if (normalized.role === "dev") {
      const tok = String(normalized.dev_token || normalized.token || "").trim();
      if (tok) {
        normalized.dev_token = tok;
        normalized.token = tok;
      }
      if (!normalized.nama && normalized.nama_admin) {
        normalized.nama = normalized.nama_admin;
      } else if (normalized.nama && !normalized.nama_admin) {
        normalized.nama_admin = normalized.nama;
      }
    }

    return normalized;
  }

  function getDevToken() {
    try {
      const sess = getSession();
      const fromSess = String(sess?.dev_token || sess?.token || "").trim();
      if (fromSess) return fromSess;

      const fromSessionStore = String(sessionStorage.getItem(DEV_TOKEN_KEY) || "").trim();
      if (fromSessionStore) return fromSessionStore;

      const fromLocalStore = String(localStorage.getItem(DEV_TOKEN_KEY) || "").trim();
      if (fromLocalStore) {
        sessionStorage.setItem(DEV_TOKEN_KEY, fromLocalStore);
        return fromLocalStore;
      }
    } catch (_) {}
    return "";
  }

  function setDevToken(token) {
    const clean = String(token || "").trim();
    try {
      if (clean) {
        sessionStorage.setItem(DEV_TOKEN_KEY, clean);
        localStorage.setItem(DEV_TOKEN_KEY, clean);
      } else {
        sessionStorage.removeItem(DEV_TOKEN_KEY);
        localStorage.removeItem(DEV_TOKEN_KEY);
      }
    } catch (_) {}
  }

  function clearDevToken() {
    try {
      sessionStorage.removeItem(DEV_TOKEN_KEY);
      localStorage.removeItem(DEV_TOKEN_KEY);
    } catch (_) {}
  }

  function getSession() {
    try {
      const rawSession = sessionStorage.getItem(SESSION_KEY);
      if (rawSession) {
        const parsed = normalizeSessionObject(JSON.parse(rawSession));
        if (parsed) return parsed;
      }

      const rawLocal = localStorage.getItem(SESSION_KEY);
      if (rawLocal) {
        const parsed = normalizeSessionObject(JSON.parse(rawLocal));
        if (parsed) {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(parsed));
          return parsed;
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function setSession(data) {
    try {
      const normalized = normalizeSessionObject(data) || data;
      const serialized = JSON.stringify(normalized);
      sessionStorage.setItem(SESSION_KEY, serialized);
      localStorage.setItem(SESSION_KEY, serialized);

      if (normalized && normalized.role === "dev") {
        const tok = String(normalized.dev_token || normalized.token || "").trim();
        if (tok) setDevToken(tok);
      }
    } catch (e) {}
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
    clearDevToken();
    if (global.NetQueue && typeof global.NetQueue.clearStudentCache === "function") {
      global.NetQueue.clearStudentCache();
    }
  }

  async function verifyDevSession(explicitClient) {
    const token = getDevToken();
    if (!token) {
      return { ok: false, reason: "no_token", missingRpc: false };
    }

    const sb = resolveSupabaseClient(explicitClient);
    if (!sb) {
      return { ok: false, reason: "no_client", missingRpc: false };
    }

    try {
      const res = await sb.rpc("verify_dev_session", { p_token: token });
      if (res.error) {
        if (isMissingRpcError(res.error)) {
          return { ok: false, reason: "missing_rpc", missingRpc: true, error: res.error };
        }
        return { ok: false, reason: "rpc_error", missingRpc: false, error: res.error };
      }

      const payload = Array.isArray(res.data) ? res.data[0] : res.data;
      if (payload && payload.ok === true) {
        const devInfo = payload.dev || {};
        const currentSess = getSession() || {};
        const merged = {
          ...currentSess,
          role: "dev",
          auth_mode: "dev_rpc",
          user_id: devInfo.id || currentSess.user_id || "",
          username: devInfo.username || currentSess.username || "",
          email: devInfo.username || currentSess.email || "",
          nama: devInfo.nama || currentSess.nama || devInfo.username || "Developer",
          nama_admin: devInfo.nama || currentSess.nama_admin || devInfo.username || "Developer",
          dev_token: token,
          token: token,
          expires_at: payload.expires_at || currentSess.expires_at || "",
          timestamp: Date.now(),
        };
        setSession(merged);
        return { ok: true, token, dev: devInfo, expires_at: payload.expires_at, session: merged };
      }

      return {
        ok: false,
        reason: "invalid_session",
        missingRpc: false,
        message: payload?.message || "Sesi developer tidak valid atau sudah berakhir.",
      };
    } catch (err) {
      return { ok: false, reason: "network_error", missingRpc: false, error: err };
    }
  }

  function navigateTo(url) {
    if (document.body) {
      document.body.classList.add("page-leaving");
    }
    setTimeout(() => {
      window.location.href = url;
    }, 180);
  }

  async function logout(redirectUrl) {
    const devToken = getDevToken();
    const sb = resolveSupabaseClient();

    clearSession();

    if (sb) {
      if (devToken) {
        try {
          await sb.rpc("logout_dev", { p_token: devToken });
        } catch (_) {}
      }
      if (sb.auth && typeof sb.auth.signOut === "function") {
        try {
          await sb.auth.signOut();
        } catch (_) {}
      }
    }

    navigateTo(redirectUrl || "index.html");
  }

  function requireRole(allowedRoles) {
    const session = getSession();
    const list = (Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles]).map(
      normalizeRoleName
    );
    if (!session || !list.includes(normalizeRoleName(session.role))) {
      navigateTo("index.html");
      return null;
    }
    return session;
  }

  document.addEventListener("DOMContentLoaded", () => {
    requestAnimationFrame(() => {
      document.body.classList.add("page-ready");
    });
  });

  window.addEventListener("pageshow", () => {
    document.body.classList.remove("page-leaving");
    document.body.classList.add("page-ready");
  });

  global.AppAuth = {
    SESSION_KEY,
    DEV_TOKEN_KEY,
    normalizeRoleName,
    getSession,
    setSession,
    clearSession,
    getDevToken,
    setDevToken,
    clearDevToken,
    verifyDevSession,
    isMissingRpcError,
    navigateTo,
    logout,
    requireRole,
  };
})(window);
