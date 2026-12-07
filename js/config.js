/* ==========================================================================
   Konfigurasi Koneksi Supabase & Utilitas Global Aplikasi Pengumuman Kelulusan
   ========================================================================== */

(function (global) {
  "use strict";

  const SUPABASE_URL = "https://kllmcaylawujrpvkbvwt.supabase.co";
  const SUPABASE_ANON_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtsbG1jYXlsYXd1anJwdmtidnd0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDEwNDMsImV4cCI6MjExMTcxNzA0M30.6irIeO11wakG7Y14c0NY8DLPGAMNJ9oWNjfLPD9VsLY";
  const LOCAL_DB_KEY = "pk_local_fallback_db_v1";

  global.SUPABASE_URL = SUPABASE_URL;
  global.SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;
  global.APP_CONFIG = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
  };

  function getSupabaseClient() {
    if (global.supabaseClient) return global.supabaseClient;
    if (global.sb) {
      global.supabaseClient = global.sb;
      return global.supabaseClient;
    }
    if (global.supabase && typeof global.supabase.createClient === "function") {
      global.supabaseClient = global.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      });
      global.sb = global.supabaseClient;
      return global.supabaseClient;
    }
    return null;
  }

  // Inisialisasi langsung jika SDK @supabase/supabase-js sudah dimuat
  getSupabaseClient();

  function loadDB() {
    try {
      const raw = localStorage.getItem(LOCAL_DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch (_) {}
    return {
      schools: [],
      academic_years: [],
      announcement_settings: [],
      rombels: [],
      students: [],
    };
  }

  function saveDB(db) {
    try {
      localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db || {}));
    } catch (_) {}
  }

  function getPengaturan(db, schoolId, taId) {
    const list = (db && (db.announcement_settings || db.pengaturan_pengumuman)) || [];
    return (
      list.find(
        (item) =>
          String(item.school_id || item.sekolah_id || "") === String(schoolId) &&
          (!taId || String(item.academic_year_id || item.tahun_ajaran_id || "") === String(taId))
      ) ||
      list.find((item) => String(item.school_id || item.sekolah_id || "") === String(schoolId)) ||
      null
    );
  }

  // SVG Data URI ringan (< 2KB) sebagai fallback aset grafis standar
  const SVG_LOGO_SEKOLAH =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="54" fill="#102a4c" stroke="#d49a1a" stroke-width="6"/>
        <polygon points="60,22 96,42 60,62 24,42" fill="#eab32e"/>
        <path d="M36 52 v22 c0 8 11 14 24 14 s24-6 24-14 V52 l-24 13 z" fill="#ffffff"/>
        <rect x="92" y="42" width="4" height="30" fill="#eab32e"/>
        <circle cx="94" cy="74" r="5" fill="#eab32e"/>
      </svg>`
    );

  const SVG_LOGO_DAERAH =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
        <path d="M60 10 L104 28 V62 C104 88 84 106 60 112 C36 106 16 88 16 62 V28 Z" fill="#1a3f6f" stroke="#d49a1a" stroke-width="5"/>
        <polygon points="60,26 67,46 88,46 71,58 77,78 60,66 43,78 49,58 32,46 53,46" fill="#eab32e"/>
      </svg>`
    );

  const SVG_STEMPEL =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 140">
        <circle cx="70" cy="70" r="62" fill="none" stroke="#1e3a8a" stroke-width="4" stroke-dasharray="4 2"/>
        <circle cx="70" cy="70" r="52" fill="none" stroke="#1e3a8a" stroke-width="2"/>
        <text x="70" y="54" text-anchor="middle" font-size="11" font-family="serif" font-weight="bold" fill="#1e3a8a">DINAS PENDIDIKAN</text>
        <line x1="26" y1="64" x2="114" y2="64" stroke="#1e3a8a" stroke-width="1.5"/>
        <text x="70" y="79" text-anchor="middle" font-size="11" font-family="serif" font-weight="bold" fill="#1e3a8a">STEMPEL RESMI</text>
        <line x1="26" y1="86" x2="114" y2="86" stroke="#1e3a8a" stroke-width="1.5"/>
        <text x="70" y="102" text-anchor="middle" font-size="9" font-family="serif" fill="#1e3a8a">TERVERIFIKASI</text>
      </svg>`
    );

  const SVG_TTD =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 100">
        <path d="M22 72 C40 20, 62 18, 56 64 C52 84, 78 30, 96 42 C110 52, 95 78, 122 52 C142 32, 152 68, 174 48 C188 36, 200 58, 222 44" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M36 82 Q120 72 204 80" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round"/>
      </svg>`
    );

  function showToast(message) {
    let el = document.getElementById("app-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "app-toast";
      el.className = "toast";
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function escapeHTML(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDateID(isoString, tz) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "-";
    const tzMap = { WIB: "Asia/Jakarta", WITA: "Asia/Makassar", WIT: "Asia/Jayapura" };
    const timeZone = tzMap[tz] || "Asia/Jakarta";
    const formatter = new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone,
    });
    return `${formatter.format(date)} ${tz || "WIB"}`;
  }

  global.AppConfig = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    getSupabaseClient,
    loadDB,
    saveDB,
    getPengaturan,
    SVG_LOGO_SEKOLAH,
    SVG_LOGO_DAERAH,
    SVG_STEMPEL,
    SVG_TTD,
    showToast,
    escapeHTML,
    formatDateID,
  };
})(window);
