/* ==========================================================================
   pengumuman.js — Halaman Pengumuman Siswa (3 Halaman: Pengumuman, SKL, Transkrip)
   - Sinkronisasi penuh dengan struktur data Admin Dashboard & index.js:
     * pk_student_result_v1 (hasil login siswa dari index.js)
     * pk_admin_preview_payload (mode pratinjau langsung dari admin-dashboard.js)
     * print_config.komponen_pengumuman (download_skl, download_transkrip)
     * Link Drive per siswa (SKL & Transkrip) hasil upload file XLSX terpisah
       (Link_SKL.xlsx & Link_Transkrip.xlsx) dengan validasi format <NIS>.pdf
     * redaksi.ann, redaksi.skl & print_config.skl, redaksi.transkrip & print_config.transkrip
   - Tampil 1 per 1 (default: Pengumuman)
   - SKL & Transkrip muncul hanya jika aktif (enabled) dan diklik
   - Jika disable (nonaktif dari Admin), tombol disabled & tidak bisa diklik
   ========================================================================== */
(function () {
  "use strict";

  var SESSION_KEYS = [
    "pk_student_result_v1",
    "pk_student_session_v1",
    "pk_student_session",
    "pk_siswa_session",
    "pk_pengumuman_session",
    "pengumuman_siswa_session",
    "pk_hasil_kelulusan",
    "pk_kelulusan_siswa"
  ];

  var PREVIEW_KEYS = [
    "pk_admin_preview_payload",
    "pk_admin_preview_v1",
    "pk_preview_pengumuman",
    "pk_admin_preview"
  ];

  var state = {
    session: null,
    pengaturan: {},
    sekolah: {},
    tahunAjaran: {},
    siswa: {},
    isPreview: false,
    activePage: "pengumuman",
    sklEnabled: true,
    transkripEnabled: true,
    sklMode: "template",
    transkripMode: "template",
    sklDriveInfo: null,
    transkripDriveInfo: null,
    logoUrl: "",
    cardSnapshot: null,
    isFullscreen: false,
    fullscreenHistoryPushed: false,
    fullscreenHideTimer: null,
    fullscreenControlsVisible: false,
    initialized: false
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatRichText(text) {
    if (!text) return "";
    var raw = String(text);
    if (/<(p|br|strong|b|em|i|u|span|div|ol|ul|li)\b/i.test(raw)) {
      return raw
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
        .replace(/\son\w+\s*=\s*["'][^"']*["']/gi, "");
    }
    return escapeHtml(raw).split(/\r?\n/).join("<br>");
  }

  function sanitizeKeteranganText(val) {
    if (val === null || val === undefined) return "";
    var raw = String(val).trim();
    if (!raw) return "";
    var stripped = raw
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .trim();
    if (!stripped) return "";
    // Abaikan jika isinya hanya tanda strip/penghubung (-, --, ---, –, —) atau placeholder kosong
    if (/^[-–—―_.\s]+$/.test(stripped)) return "";
    if (/^(null|undefined|none|n\/a|na|kosong)$/i.test(stripped)) return "";
    return raw;
  }

  function parseBooleanFlag(val) {
    if (val === true || val === 1) return true;
    if (typeof val === "string") {
      var s = val.trim().toLowerCase();
      if (s === "true" || s === "1" || s === "aktif" || s === "on" || s === "yes" || s === "ya") {
        return true;
      }
      if (s === "false" || s === "0" || s === "nonaktif" || s === "off" || s === "no" || s === "tidak") {
        return false;
      }
    }
    if (val === false || val === 0) return false;
    return null;
  }

  function firstDefinedBool(candidates, fallback) {
    for (var i = 0; i < candidates.length; i++) {
      var parsed = parseBooleanFlag(candidates[i]);
      if (parsed !== null) return parsed;
    }
    return fallback;
  }

  function firstNonEmptyString(candidates, fallback) {
    for (var i = 0; i < candidates.length; i++) {
      var v = candidates[i];
      if (v && typeof v === "object" && typeof v.url === "string" && v.url.trim() !== "") {
        return v.url.trim();
      }
      if (typeof v === "string" && v.trim() !== "") {
        return v.trim();
      }
    }
    return fallback || "";
  }

  function normalizeStudentKey(val) {
    if (val === null || val === undefined) return "";
    return String(val).trim();
  }

  var BULAN_ID = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];

  var MONTH_LOOKUP_ID = {
    januari: 0, jan: 0, january: 0,
    februari: 1, feb: 1, pebruari: 1, peb: 1, february: 1,
    maret: 2, mar: 2, march: 2,
    april: 3, apr: 3,
    mei: 4, may: 4,
    juni: 5, jun: 5, june: 5,
    juli: 6, jul: 6, july: 6,
    agustus: 7, agu: 7, agust: 7, agt: 7, aug: 7, august: 7,
    september: 8, sep: 8, sept: 8,
    oktober: 9, okt: 9, oct: 9, october: 9,
    november: 10, nov: 10, nopember: 10, nop: 10,
    desember: 11, des: 11, dec: 11, december: 11
  };

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function formatDateIndonesian(rawVal) {
    if (rawVal === null || rawVal === undefined) return "";
    var s = String(rawVal).trim();
    if (!s || s === "-") return s;

    // 1. YYYY-MM-DD atau YYYY/MM/DD
    var isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
    if (isoMatch) {
      var y1 = parseInt(isoMatch[1], 10);
      var m1 = parseInt(isoMatch[2], 10) - 1;
      var d1 = parseInt(isoMatch[3], 10);
      if (m1 >= 0 && m1 <= 11 && d1 >= 1 && d1 <= 31) {
        return pad2(d1) + " " + BULAN_ID[m1] + " " + y1;
      }
    }

    // 2. DD/MM/YYYY atau DD-MM-YYYY
    var dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (dmyMatch) {
      var d2 = parseInt(dmyMatch[1], 10);
      var m2 = parseInt(dmyMatch[2], 10) - 1;
      var y2 = parseInt(dmyMatch[3], 10);
      if (m2 >= 0 && m2 <= 11 && d2 >= 1 && d2 <= 31) {
        return pad2(d2) + " " + BULAN_ID[m2] + " " + y2;
      }
    }

    // 3. D Mmmm YYYY atau DD Mmm YYYY (mis. "2 Juni 2026" -> "02 Juni 2026")
    var textMatch = s.match(/^(\d{1,2})\s+([A-Za-z.]+)\s+(\d{4})$/);
    if (textMatch) {
      var d3 = parseInt(textMatch[1], 10);
      var mKey = textMatch[2].replace(/\./g, "").toLowerCase();
      var y3 = parseInt(textMatch[3], 10);
      if (Object.prototype.hasOwnProperty.call(MONTH_LOOKUP_ID, mKey) && d3 >= 1 && d3 <= 31) {
        return pad2(d3) + " " + BULAN_ID[MONTH_LOOKUP_ID[mKey]] + " " + y3;
      }
    }

    return s;
  }

  function formatTtlIndonesian(rawTtl, tempatLahir, tanggalLahir) {
    var tmp = String(tempatLahir || "").trim();
    var tgl = String(tanggalLahir || "").trim();
    if (tmp || tgl) {
      var fmtDate = tgl ? formatDateIndonesian(tgl) : "";
      if (tmp && fmtDate) return tmp + ", " + fmtDate;
      return tmp || fmtDate;
    }
    var raw = String(rawTtl || "").trim();
    if (!raw || raw === "-") return "-";
    var commaIdx = raw.lastIndexOf(",");
    if (commaIdx !== -1) {
      var placePart = raw.slice(0, commaIdx).trim();
      var datePart = raw.slice(commaIdx + 1).trim();
      var fmtPart = formatDateIndonesian(datePart);
      return placePart ? (placePart + ", " + fmtPart) : fmtPart;
    }
    return formatDateIndonesian(raw);
  }

  function isValidExternalHttpUrl(url) {
    if (typeof url !== "string") return false;
    var clean = url.trim();
    return /^https?:\/\/[^\s]+$/i.test(clean);
  }

  function extractGoogleDriveFileId(url) {
    if (!isValidExternalHttpUrl(url)) return "";
    var clean = url.trim();
    if (!/(?:drive|docs)\.google\.com/i.test(clean)) return "";

    var fileMatch = clean.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch && fileMatch[1]) return fileMatch[1];

    var dMatch = clean.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (dMatch && dMatch[1]) return dMatch[1];

    var idMatch = clean.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (idMatch && idMatch[1]) return idMatch[1];

    return "";
  }

  function extractGoogleDrivePreviewUrl(url) {
    var fileId = extractGoogleDriveFileId(url);
    if (fileId) {
      return "https://drive.google.com/file/d/" + fileId + "/preview";
    }
    return "";
  }

  function extractGoogleDriveDownloadUrl(url) {
    if (!isValidExternalHttpUrl(url)) return "";
    var clean = url.trim();
    var fileId = extractGoogleDriveFileId(clean);
    if (fileId) {
      return "https://drive.google.com/uc?export=download&id=" + fileId;
    }
    return clean;
  }

  function showToast(message, isWarning) {
    var toast = byId("actionStatusToast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle("is-warning", Boolean(isWarning));
    toast.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () {
      toast.classList.add("hidden");
    }, 3200);
  }

  /* ========================================================================
     1. RESOLUSI LOGO & ASET DARI ADMIN DASHBOARD (OBJECT {url} MAUPUN STRING)
     ======================================================================== */
  function resolveAssetUrl(rawInput) {
    if (!rawInput) return "";
    var rawUrl = (typeof rawInput === "object" && rawInput !== null) ? (rawInput.url || rawInput.path || "") : rawInput;
    if (typeof rawUrl !== "string") return "";
    var clean = rawUrl.trim();
    if (!clean) return "";
    if (/^(data:image\/|https?:\/\/|blob:|\/|\.\/|\.\.\/)/i.test(clean)) {
      return clean;
    }
    try {
      var client = (window.AppConfig && typeof window.AppConfig.getSupabaseClient === "function" && window.AppConfig.getSupabaseClient()) ||
                   window.supabaseClient ||
                   window._supabase ||
                   (window.PKConfig && window.PKConfig.supabase);
      var bucket = (window.AppConfig && window.AppConfig.STORAGE_BUCKET) ||
                   (window.PKConfig && window.PKConfig.STORAGE_BUCKET) ||
                   "aset-sekolah";
      if (client && client.storage) {
        var res = client.storage.from(bucket).getPublicUrl(clean);
        if (res && res.data && res.data.publicUrl) {
          return res.data.publicUrl;
        }
      }
      var sbUrl = (window.AppConfig && window.AppConfig.SUPABASE_URL) ||
                  (window.PKConfig && window.PKConfig.SUPABASE_URL) ||
                  window.SUPABASE_URL || "";
      if (sbUrl) {
        return sbUrl.replace(/\/+$/, "") + "/storage/v1/object/public/" + bucket + "/" + clean.replace(/^\/+/, "");
      }
    } catch (_) {}
    return clean;
  }

  function applySchoolLogos(aset, pengaturan, sekolah, showLogoOnCard) {
    aset = aset || {};
    pengaturan = pengaturan || {};
    sekolah = sekolah || {};

    var rawSchoolLogo = firstNonEmptyString([
      aset.logo_sekolah,
      aset.logoSekolah,
      aset.logo,
      aset.school_logo,
      pengaturan.logo_sekolah,
      pengaturan.logoSekolah,
      sekolah.logo_sekolah,
      sekolah.logo_url,
      sekolah.logo
    ], "");

    var rawRegionLogo = firstNonEmptyString([
      aset.logo_kabupaten,
      aset.logo_daerah,
      aset.logoKabupaten,
      aset.logoDaerah,
      aset.logo_pemda,
      pengaturan.logo_kabupaten,
      pengaturan.logo_daerah
    ], "");

    var schoolLogoUrl = resolveAssetUrl(rawSchoolLogo);
    var regionLogoUrl = resolveAssetUrl(rawRegionLogo);
    var primaryLogo = schoolLogoUrl || regionLogoUrl;
    state.logoUrl = primaryLogo;

    // 1) Logo di Header Topbar
    var topbarLogoWrap = byId("topbarLogoWrap");
    var topbarLogo = byId("topbarLogo");
    if (topbarLogo && topbarLogoWrap) {
      if (primaryLogo) {
        topbarLogo.onerror = function () {
          topbarLogoWrap.classList.add("hidden");
        };
        topbarLogo.onload = function () {
          topbarLogoWrap.classList.remove("hidden");
        };
        topbarLogo.src = primaryLogo;
        topbarLogoWrap.classList.remove("hidden");
      } else {
        topbarLogo.removeAttribute("src");
        topbarLogoWrap.classList.add("hidden");
      }
    }

    // 2) Logo di Halaman / Kartu Pengumuman
    var annLogoWrap = byId("annLogoWrap");
    var annLogoImg = byId("annLogoImg");
    if (annLogoImg && annLogoWrap) {
      if (primaryLogo && showLogoOnCard !== false) {
        annLogoImg.onerror = function () {
          annLogoWrap.classList.add("hidden");
        };
        annLogoImg.onload = function () {
          annLogoWrap.classList.remove("hidden");
        };
        annLogoImg.src = primaryLogo;
        annLogoWrap.classList.remove("hidden");
      } else {
        annLogoImg.removeAttribute("src");
        annLogoWrap.classList.add("hidden");
      }
    }

    return {
      schoolLogoUrl: schoolLogoUrl,
      regionLogoUrl: regionLogoUrl
    };
  }

  /* ========================================================================
     1B. RESOLUSI LINK DRIVE SKL & TRANSKRIP PER SISWA (DARI UPLOAD 1 FILE XLSX)
         - Mendukung 2 sheet: SKL & Transkrip
         - Validasi nama file wajib <NIS>.pdf (cell-only, tanpa cek API Drive)
     ======================================================================== */
  function normalizeDocumentMode(rawMode) {
    var m = String(rawMode || "").trim().toLowerCase();
    if (
      m === "link_eksternal" ||
      m === "drive" ||
      m === "gdrive" ||
      m === "google_drive" ||
      m === "xlsx_drive" ||
      m === "file_drive"
    ) {
      return "drive";
    }
    if (m === "keduanya" || m === "both") {
      return "both";
    }
    return "template";
  }

  function lookupDriveEntryInMap(mapObj, nisKey, nisnKey) {
    if (!mapObj || typeof mapObj !== "object") return null;
    if (nisKey && Object.prototype.hasOwnProperty.call(mapObj, nisKey)) {
      return mapObj[nisKey];
    }
    if (nisnKey && Object.prototype.hasOwnProperty.call(mapObj, nisnKey)) {
      return mapObj[nisnKey];
    }
    // Pencocokan toleran (mengabaikan nol di depan jika NIS disimpan sebagai angka di Excel)
    var targetNumeric = nisKey ? nisKey.replace(/^0+/, "") : "";
    if (targetNumeric) {
      var keys = Object.keys(mapObj);
      for (var i = 0; i < keys.length; i++) {
        var k = String(keys[i]).trim();
        if (k === nisKey || k.replace(/^0+/, "") === targetNumeric) {
          return mapObj[keys[i]];
        }
      }
    }
    return null;
  }

  function resolveStudentDriveDocument(docType) {
    var isSkl = docType === "skl";
    var s = state.siswa || {};
    var pg = state.pengaturan || {};
    var cfg = pg.config_cetak || pg.print_config || {};
    var red = pg.template_redaksi || pg.redaksi || {};
    var aset = pg.aset_grafis || pg.assets || {};

    var nis = normalizeStudentKey(s.nis);
    var nisn = normalizeStudentKey(s.nisn);
    var expectedFileName = (nis || nisn || "dokumen") + ".pdf";

    var parsedNilai = s.data_nilai;
    if (typeof parsedNilai === "string") {
      try {
        parsedNilai = JSON.parse(parsedNilai);
      } catch (_) {
        parsedNilai = null;
      }
    }
    var nilaiLinks = (parsedNilai && typeof parsedNilai === "object")
      ? (parsedNilai._drive_links || parsedNilai.drive_links || {})
      : {};

    // 1. Cek langsung pada field objek siswa
    var directCandidate = isSkl
      ? (s.link_skl || s.link_file_skl || s.link_drive_skl || s.skl_url || nilaiLinks.skl)
      : (s.link_transkrip || s.link_file_transkrip || s.link_drive_transkrip || s.transkrip_url || nilaiLinks.transkrip);

    // 2. Cek pada peta hasil upload 1 file XLSX (2 sheet: skl & transkrip) di pengaturan/config_cetak
    var mapContainers = [
      cfg.drive_links_map,
      cfg.drive_links,
      pg.drive_links_map,
      pg.drive_links,
      red.drive_links_map,
      aset.drive_links_map
    ];

    var mappedCandidate = null;
    for (var i = 0; i < mapContainers.length; i++) {
      var container = mapContainers[i];
      if (!container || typeof container !== "object") continue;
      var sheetBucket = isSkl
        ? (container.skl || container.SKL)
        : (container.transkrip || container.TRANSKRIP || container.Transkrip);
      var found = lookupDriveEntryInMap(sheetBucket, nis, nisn);
      if (found) {
        mappedCandidate = found;
        break;
      }
    }

    // 3. Fallback ke link_file_pribadi (hanya untuk SKL jika field khusus kosong)
    var fallbackCandidate = isSkl ? (s.link_file_pribadi || "") : "";

    var chosen = directCandidate || mappedCandidate || fallbackCandidate;
    var url = "";
    var cellFileName = expectedFileName;

    if (chosen && typeof chosen === "object") {
      url = String(chosen.url || chosen.link || chosen.href || "").trim();
      if (chosen.file_name || chosen.nama_file || chosen.filename) {
        cellFileName = String(chosen.file_name || chosen.nama_file || chosen.filename).trim();
      }
    } else if (typeof chosen === "string") {
      url = chosen.trim();
    }

    var hasValidUrl = isValidExternalHttpUrl(url);
    var fileNameMatchesNis = !nis || cellFileName.toLowerCase() === (nis + ".pdf").toLowerCase();
    var isReady = hasValidUrl && fileNameMatchesNis;

    return {
      docType: docType,
      expectedFileName: expectedFileName,
      cellFileName: cellFileName,
      url: isReady ? url : "",
      downloadUrl: isReady ? extractGoogleDriveDownloadUrl(url) : "",
      previewUrl: isReady ? extractGoogleDrivePreviewUrl(url) : "",
      hasUrl: hasValidUrl,
      fileNameMatchesNis: fileNameMatchesNis,
      isReady: isReady
    };
  }

  function hasDriveMapConfiguredForDoc(docType, pg, cfg, red, aset) {
    var isSkl = docType === "skl";
    var containers = [
      cfg && cfg.drive_links_map,
      cfg && cfg.drive_links,
      pg && pg.drive_links_map,
      pg && pg.drive_links,
      red && red.drive_links_map,
      aset && aset.drive_links_map
    ];
    for (var i = 0; i < containers.length; i++) {
      var c = containers[i];
      if (!c || typeof c !== "object") continue;
      var bucket = isSkl
        ? (c.skl || c.SKL)
        : (c.transkrip || c.TRANSKRIP || c.Transkrip);
      if (bucket && typeof bucket === "object" && Object.keys(bucket).length > 0) {
        return true;
      }
      if (isSkl && (c.skl_file_name || c.skl_updated_at)) {
        return true;
      }
      if (!isSkl && (c.transkrip_file_name || c.transkrip_updated_at)) {
        return true;
      }
    }
    return false;
  }

  /* ========================================================================
     2. NAVIGASI 3 HALAMAN (TAMPIL 1 PER 1, DEFAULT: PENGUMUMAN)
     ======================================================================== */
  function updateFooterButtonState(btn, isEnabled) {
    if (!btn) return;
    if (isEnabled) {
      btn.disabled = false;
      btn.removeAttribute("disabled");
      btn.removeAttribute("aria-disabled");
      btn.classList.remove("is-disabled");
    } else {
      btn.disabled = true;
      btn.setAttribute("disabled", "disabled");
      btn.setAttribute("aria-disabled", "true");
      btn.classList.add("is-disabled");
      btn.classList.remove("is-active");
      btn.removeAttribute("aria-current");
    }
  }

  function switchStudentPage(targetPage) {
    var page = targetPage || "pengumuman";

    // Blokir total jika SKL atau Transkrip dalam status disable
    if (page === "skl" && !state.sklEnabled) {
      return;
    }
    if (page === "transkrip" && !state.transkripEnabled) {
      return;
    }

    state.activePage = page;
    document.body.setAttribute("data-active-page", page);

    var pagePengumuman = byId("pagePengumuman");
    var pageSkl = byId("pageSkl");
    var pageTranskrip = byId("pageTranskrip");

    // Pastikan tampil 1 per 1 (2 halaman lainnya selalu hidden)
    if (pagePengumuman) {
      pagePengumuman.classList.toggle("hidden", page !== "pengumuman");
    }
    if (pageSkl) {
      pageSkl.classList.toggle("hidden", page !== "skl" || !state.sklEnabled);
    }
    if (pageTranskrip) {
      pageTranskrip.classList.toggle("hidden", page !== "transkrip" || !state.transkripEnabled);
    }

    // Update target cetak dokumen aktif
    if (page === "pengumuman" || page === "skl" || page === "transkrip") {
      document.body.setAttribute("data-print-doc", page);
    }

    // Update status active tombol footer
    var btnPengumuman = byId("btnNavPengumuman");
    var btnSkl = byId("btnDownloadSkl");
    var btnTranskrip = byId("btnDownloadTranskrip");

    if (btnPengumuman) {
      var activeP = page === "pengumuman";
      btnPengumuman.classList.toggle("is-active", activeP);
      if (activeP) btnPengumuman.setAttribute("aria-current", "page");
      else btnPengumuman.removeAttribute("aria-current");
    }

    if (btnSkl) {
      var activeS = page === "skl" && state.sklEnabled;
      btnSkl.classList.toggle("is-active", activeS);
      if (activeS) btnSkl.setAttribute("aria-current", "page");
      else btnSkl.removeAttribute("aria-current");
    }

    if (btnTranskrip) {
      var activeT = page === "transkrip" && state.transkripEnabled;
      btnTranskrip.classList.toggle("is-active", activeT);
      if (activeT) btnTranskrip.setAttribute("aria-current", "page");
      else btnTranskrip.removeAttribute("aria-current");
    }

    try {
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (_) {
      window.scrollTo(0, 0);
    }
  }

  function evaluateDocumentAccess(pengaturan, redaksi, configCetak) {
    pengaturan = pengaturan || {};
    redaksi = redaksi || {};
    configCetak = configCetak || {};

    var annRed = (redaksi && typeof redaksi.ann === "object" && redaksi.ann) ? redaksi.ann : {};
    var komp = (configCetak && typeof configCetak.komponen_pengumuman === "object" && configCetak.komponen_pengumuman)
      ? configCetak.komponen_pengumuman
      : ((pengaturan && typeof pengaturan.komponen_pengumuman === "object" && pengaturan.komponen_pengumuman)
          ? pengaturan.komponen_pengumuman
          : {});

    // Evaluasi Tombol ke-2 (SKL):
    // Prioritas utama: komponen_pengumuman.download_skl (Panel 2 Admin Dashboard)
    // Cadangan: redaksi.ann.tampil_btn_skl & properti lama
    var kompSkl = parseBooleanFlag(komp.download_skl);
    var sklFlag = (kompSkl !== null)
      ? kompSkl
      : firstDefinedBool([
          annRed.tampil_btn_skl,
          pengaturan.tampilkan_skl,
          pengaturan.aktif_skl,
          pengaturan.skl_aktif,
          pengaturan.enable_skl,
          pengaturan.show_skl,
          pengaturan.fitur_skl,
          redaksi.tampilkan_skl,
          redaksi.aktif_skl,
          redaksi.skl_aktif,
          redaksi.enable_skl,
          redaksi.show_skl,
          configCetak.tampilkan_skl,
          configCetak.aktif_skl,
          configCetak.enable_skl
        ], true);

    // Evaluasi Tombol ke-3 (Transkrip):
    // Prioritas utama: komponen_pengumuman.download_transkrip (Panel 3 Admin Dashboard)
    // Cadangan: redaksi.ann.tampil_btn_transkrip & properti lama
    var kompTranskrip = parseBooleanFlag(komp.download_transkrip);
    var transkripFlag = (kompTranskrip !== null)
      ? kompTranskrip
      : firstDefinedBool([
          annRed.tampil_btn_transkrip,
          pengaturan.tampilkan_transkrip,
          pengaturan.aktif_transkrip,
          pengaturan.transkrip_aktif,
          pengaturan.enable_transkrip,
          pengaturan.show_transkrip,
          pengaturan.fitur_transkrip,
          redaksi.tampilkan_transkrip,
          redaksi.aktif_transkrip,
          redaksi.transkrip_aktif,
          redaksi.enable_transkrip,
          redaksi.show_transkrip,
          configCetak.tampilkan_transkrip,
          configCetak.aktif_transkrip,
          configCetak.enable_transkrip
        ], true);

    state.sklEnabled = Boolean(sklFlag);
    state.transkripEnabled = Boolean(transkripFlag);

    updateFooterButtonState(byId("btnDownloadSkl"), state.sklEnabled);
    updateFooterButtonState(byId("btnDownloadTranskrip"), state.transkripEnabled);

    // Jika halaman aktif saat ini dinonaktifkan, kembalikan ke Pengumuman
    if (state.activePage === "skl" && !state.sklEnabled) {
      switchStudentPage("pengumuman");
    } else if (state.activePage === "transkrip" && !state.transkripEnabled) {
      switchStudentPage("pengumuman");
    } else {
      switchStudentPage(state.activePage || "pengumuman");
    }
  }

  /* ========================================================================
     3. VARIABEL DINAMIS & NORMALISASI NILAI SISWA
     ======================================================================== */
  function buildTemplateVars() {
    var s = state.siswa || {};
    var sch = state.sekolah || {};
    var ta = state.tahunAjaran || {};
    var pg = state.pengaturan || {};
    var red = pg.template_redaksi || pg.redaksi || {};
    var annRed = red.ann || {};
    var sklRed = red.skl || {};
    var trRed = red.transkrip || {};

    var statusRaw = firstNonEmptyString([s.status_lulus, s.status], "LULUS").toUpperCase();
    var namaSekolah = firstNonEmptyString([sch.nama_sekolah, sch.name, pg.nama_sekolah, red.nama_sekolah], "NAMA SEKOLAH");
    var tahunAjaran = firstNonEmptyString([
      (typeof ta === "object" ? (ta.nama || ta.name || ta.year_label) : ta),
      pg.tahun_ajaran,
      s.tahun_ajaran,
      sch.tahun_ajaran,
      red.tahun_ajaran
    ], "2025/2026");

    var tempatLahir = firstNonEmptyString([s.tempat_lahir, s.tmp_lahir, s.birth_place], "");
    var rawTanggalLahir = firstNonEmptyString([s.tanggal_lahir, s.tgl_lahir, s.birth_date], "");
    var tanggalLahir = formatDateIndonesian(rawTanggalLahir);
    var ttlCombined = formatTtlIndonesian(s.ttl, tempatLahir, rawTanggalLahir);
    var rawTanggalSurat = firstNonEmptyString([sklRed.tgl, annRed.tgl, red.tanggal_surat, pg.tanggal_surat], "");
    var cleanKeterangan = sanitizeKeteranganText(s.keterangan) ||
                          sanitizeKeteranganText(s.notes) ||
                          sanitizeKeteranganText(s.catatan) ||
                          "";

    return {
      nama_siswa: firstNonEmptyString([s.nama_siswa, s.nama, s.name], "-"),
      nis: firstNonEmptyString([s.nis], "-"),
      nisn: firstNonEmptyString([s.nisn], "-"),
      rombel: firstNonEmptyString([s.rombel_nama, s.nama_rombel, s.rombel, s.kelas], "-"),
      kelas: firstNonEmptyString([s.rombel_nama, s.nama_rombel, s.rombel, s.kelas], "-"),
      jurusan: firstNonEmptyString([s.jurusan, s.kompetensi_keahlian], "-"),
      tempat_lahir: tempatLahir,
      tanggal_lahir: tanggalLahir,
      ttl: ttlCombined,
      nama_ortu: firstNonEmptyString([s.nama_ortu, s.nama_orang_tua, s.parent_name], "-"),
      alamat: firstNonEmptyString([s.alamat, s.address], "-"),
      status_lulus: statusRaw,
      keterangan: cleanKeterangan,
      nama_sekolah: namaSekolah,
      tahun_ajaran: tahunAjaran,
      nomor_surat: firstNonEmptyString([s.nomor_surat, sklRed.nomor, red.nomor_surat], "-"),
      nomor_surat_transkrip: firstNonEmptyString([s.nomor_transkrip, trRed.nomor, sklRed.nomor, red.nomor_surat], "-"),
      nama_ks: firstNonEmptyString([sklRed.nama_ks, annRed.nama_ks, red.nama_ks, pg.nama_ks], "Kepala Sekolah"),
      nip_ks: firstNonEmptyString([sklRed.nip_ks, annRed.nip_ks, red.nip_ks, pg.nip_ks], "-"),
      jabatan_ks: firstNonEmptyString([sklRed.jabatan_ks, annRed.jabatan_ks, red.jabatan_ks, pg.jabatan_ks], "Kepala Sekolah"),
      kota_surat: firstNonEmptyString([sklRed.kota, annRed.kota, red.kota_surat, pg.kota_surat], ""),
      tanggal_surat: formatDateIndonesian(rawTanggalSurat)
    };
  }

  function applyVars(template, vars) {
    if (!template) return "";
    return String(template).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, function (_, key) {
      var k = key.toLowerCase();
      return Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : "";
    });
  }

  function extractGradesArray(dataNilai) {
    if (!dataNilai) return [];
    if (typeof dataNilai === "string") {
      try {
        dataNilai = JSON.parse(dataNilai);
      } catch (_) {
        return [];
      }
    }
    if (Array.isArray(dataNilai)) {
      return dataNilai.map(function (item, idx) {
        if (typeof item === "object" && item !== null) {
          return {
            no: item.no || idx + 1,
            mapel: item.mapel || item.mata_pelajaran || item.subject || item.nama || "Mata Pelajaran " + (idx + 1),
            nilai: item.nilai !== undefined ? item.nilai : (item.nilai_akhir !== undefined ? item.nilai_akhir : (item.score !== undefined ? item.score : "-")),
            predikat: item.predikat || item.grade || ""
          };
        }
        return { no: idx + 1, mapel: "Mata Pelajaran " + (idx + 1), nilai: item, predikat: "" };
      });
    }
    if (typeof dataNilai === "object") {
      if (Array.isArray(dataNilai.mapel)) {
        return extractGradesArray(dataNilai.mapel);
      }
      var list = [];
      var keys = Object.keys(dataNilai);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k === "rata_rata" || k === "jumlah" || k === "predikat_umum" || k === "_drive_links" || k === "drive_links") continue;
        list.push({
          no: list.length + 1,
          mapel: k,
          nilai: dataNilai[k],
          predikat: ""
        });
      }
      return list;
    }
    return [];
  }

  function formatGradeNumber(val, decimals) {
    var raw = String(val === null || val === undefined ? "" : val).replace(",", ".");
    var num = parseFloat(raw);
    if (isNaN(num)) return String(val === null || val === undefined ? "-" : val);
    var dec = Number.isFinite(decimals) ? Math.max(0, Math.min(4, decimals)) : 2;
    return num.toFixed(dec).replace(".", ",");
  }

  function getGradePredicate(val) {
    var raw = String(val === null || val === undefined ? "" : val).replace(",", ".");
    var num = parseFloat(raw);
    if (isNaN(num)) return "-";
    if (num >= 90) return "A";
    if (num >= 80) return "B";
    if (num >= 70) return "C";
    return "D";
  }

  function computeGradeStats(grades) {
    var sum = 0;
    var count = 0;
    for (var i = 0; i < grades.length; i++) {
      var raw = String(grades[i].nilai).replace(",", ".");
      var num = parseFloat(raw);
      if (!isNaN(num)) {
        sum += num;
        count++;
      }
    }
    return {
      count: count,
      rawSum: sum,
      rawAvg: count > 0 ? (sum / count) : 0,
      sum: count > 0 ? sum.toFixed(2).replace(/\.00$/, "") : "-",
      avg: count > 0 ? (sum / count).toFixed(2) : "-"
    };
  }

  function buildBioRowsList(selectedFields, vars) {
    var fieldMap = {
      nama: ["Nama Peserta Didik", vars.nama_siswa],
      nis: ["Nomor Induk Siswa (NIS)", vars.nis],
      nisn: ["NISN", vars.nisn],
      nis_nisn: [
        "NIS / NISN",
        (vars.nis !== "-" && vars.nisn !== "-") ? (vars.nis + " / " + vars.nisn) : (vars.nisn !== "-" ? vars.nisn : vars.nis)
      ],
      ttl: ["Tempat, Tanggal Lahir", vars.ttl],
      rombel: ["Kelas / Rombel", vars.rombel],
      jurusan: ["Kompetensi / Jurusan", vars.jurusan],
      nama_ortu: ["Nama Orang Tua / Wali", vars.nama_ortu],
      alamat: ["Alamat", vars.alamat],
      status_lulus: ["Status Kelulusan", vars.status_lulus]
    };

    if (Array.isArray(selectedFields) && selectedFields.length > 0) {
      var list = [];
      for (var i = 0; i < selectedFields.length; i++) {
        var key = selectedFields[i];
        if (fieldMap[key]) {
          list.push(fieldMap[key]);
        }
      }
      if (list.length > 0) return list;
    }

    var defaults = [
      ["Nama Peserta Didik", vars.nama_siswa],
      ["NIS / NISN", (vars.nis !== "-" && vars.nisn !== "-") ? (vars.nis + " / " + vars.nisn) : (vars.nisn !== "-" ? vars.nisn : vars.nis)],
      ["Tempat, Tanggal Lahir", vars.ttl || "-"],
      ["Kelas / Rombel", vars.rombel]
    ];
    if (vars.jurusan && vars.jurusan !== "-") {
      defaults.push(["Kompetensi / Jurusan", vars.jurusan]);
    }
    return defaults;
  }

  /* ========================================================================
     4. RENDER HALAMAN 1 (PENGUMUMAN), HALAMAN 2 (SKL), HALAMAN 3 (TRANSKRIP)
     ======================================================================== */
  function renderAnnouncementCard(vars) {
    var pg = state.pengaturan || {};
    var red = pg.template_redaksi || pg.redaksi || {};
    var annRed = red.ann || {};
    var aset = pg.aset_grafis || pg.assets || {};
    var cfg = pg.config_cetak || pg.print_config || {};
    var annCfg = cfg.ann || {};

    // Topbar
    var topbarSchool = byId("topbarSchool");
    var topbarYear = byId("topbarYear");
    if (topbarSchool) topbarSchool.textContent = vars.nama_sekolah;
    if (topbarYear) topbarYear.textContent = "Tahun Ajaran " + vars.tahun_ajaran;

    // Shell theme & orientation
    var shell = byId("annCardShell");
    if (shell) {
      var theme = firstNonEmptyString([annCfg.tema, pg.tema_warna, red.tema_warna], "blue-teal");
      shell.setAttribute("data-ann-theme", theme);
      var orient = String(annCfg.orientasi || red.orientasi_kartu || cfg.orientasi_kartu || "portrait").toLowerCase();
      shell.classList.toggle("is-landscape", orient === "landscape");
    }

    // Header Kartu Pengumuman
    var elJudul = byId("annJudul");
    var elTa = byId("annTahunAjaran");
    var elSekolah = byId("annNamaSekolah");
    if (elJudul) {
      elJudul.textContent = applyVars(firstNonEmptyString([annRed.judul, red.judul_pengumuman, red.judul], "PENGUMUMAN KELULUSAN"), vars);
    }
    if (elTa) elTa.textContent = "TAHUN AJARAN " + vars.tahun_ajaran;
    if (elSekolah) elSekolah.textContent = vars.nama_sekolah;

    // Paragraf Pembuka
    var defaultIntro = "Berdasarkan hasil rapat dewan guru " + vars.nama_sekolah + " Tahun Ajaran " + vars.tahun_ajaran + ", dengan ini menerangkan bahwa peserta didik:";
    var elIntro = byId("annParagrafAwal");
    if (elIntro) {
      elIntro.innerHTML = formatRichText(
        applyVars(firstNonEmptyString([annRed.paragraf_awal, red.paragraf_pembuka_kartu, red.paragraf_pembuka], defaultIntro), vars)
      );
    }

    // Biodata Ringkas
    var bioBody = byId("annBioBody");
    if (bioBody) {
      var rows = buildBioRowsList(annRed.bio_fields, vars);
      bioBody.innerHTML = rows.map(function (r) {
        return '<tr><td class="ann-bio-label">' + escapeHtml(r[0]) + '</td><td class="ann-bio-sep">:</td><td class="ann-bio-val">' + escapeHtml(r[1]) + '</td></tr>';
      }).join("");
    }

    // Label & Status Kelulusan
    var elStatusLbl = byId("annStatusLabel");
    if (elStatusLbl) {
      elStatusLbl.textContent = firstNonEmptyString([annRed.label_dinyatakan], "Dinyatakan:");
    }

    var statusUpper = vars.status_lulus.toUpperCase();
    var rawKetSiswaPill = sanitizeKeteranganText(vars.keterangan);
    var pill = byId("annStatusPill");
    var pillTextEl = byId("annStatusText");
    var pillKetEl = byId("annStatusKet");
    if (pill) {
      if (pillTextEl) {
        pillTextEl.textContent = statusUpper;
      } else {
        pill.textContent = statusUpper;
      }
      if (pillKetEl) {
        if (rawKetSiswaPill) {
          pillKetEl.textContent = rawKetSiswaPill;
          pillKetEl.classList.remove("hidden");
        } else {
          pillKetEl.textContent = "";
          pillKetEl.classList.add("hidden");
        }
      }
      pill.classList.toggle("has-ket", Boolean(rawKetSiswaPill && pillKetEl));
      pill.classList.remove("is-tidak", "is-tunda");
      if (statusUpper.indexOf("TIDAK") !== -1) {
        pill.classList.add("is-tidak");
      } else if (statusUpper.indexOf("TUNDA") !== -1 || statusUpper.indexOf("PENDING") !== -1) {
        pill.classList.add("is-tunda");
      }
    }

    var defaultMsg = statusUpper.indexOf("TIDAK") !== -1
      ? firstNonEmptyString([annRed.kata_tidak, red.pesan_tidak_lulus], "Tetap semangat dan silakan menghubungi pihak sekolah untuk informasi lebih lanjut.")
      : (statusUpper.indexOf("TUNDA") !== -1
        ? firstNonEmptyString([red.pesan_tunda], "Pengumuman kelulusan Anda ditunda. Silakan menghubungi wali kelas atau panitia kelulusan.")
        : firstNonEmptyString([annRed.kata_lulus, red.pesan_lulus], "Selamat atas kelulusan Anda! Semoga sukses menempuh jenjang pendidikan berikutnya."));

    var elStatusMsg = byId("annStatusMsg");
    if (elStatusMsg) {
      elStatusMsg.innerHTML = formatRichText(applyVars(defaultMsg, vars));
    }

    // Catatan (Admin) & Keterangan (Siswa) — 2 Baris Proporsional
    var extraNote = byId("annExtraNote");
    var rawKetAdmin = annRed.tampil_ket === true ? sanitizeKeteranganText(applyVars(annRed.ket_tambahan || "", vars)) : "";
    var rawKetSiswa = sanitizeKeteranganText(vars.keterangan);
    if (extraNote) {
      var noteRowsHtml = [];
      if (rawKetAdmin) {
        noteRowsHtml.push(
          '<tr><td class="ann-note-label">Catatan</td><td class="ann-note-sep">:</td><td class="ann-note-val">' + formatRichText(rawKetAdmin) + "</td></tr>"
        );
      }
      if (rawKetSiswa && !pillKetEl) {
        noteRowsHtml.push(
          '<tr><td class="ann-note-label">Keterangan</td><td class="ann-note-sep">:</td><td class="ann-note-val">' + formatRichText(rawKetSiswa) + "</td></tr>"
        );
      }
      if (noteRowsHtml.length > 0) {
        extraNote.innerHTML = '<table class="ann-note-table"><tbody>' + noteRowsHtml.join("") + "</tbody></table>";
        extraNote.classList.remove("hidden");
      } else {
        extraNote.innerHTML = "";
        extraNote.classList.add("hidden");
      }
    }

    // Pengesahan Kepala Sekolah di Kartu
    var signWrap = byId("annSignWrap");
    var showPengesahan = annRed.tampil_pengesahan !== false;
    if (signWrap) {
      signWrap.classList.toggle("hidden", !showPengesahan);
    }

    var kotaVal = firstNonEmptyString([annRed.kota, vars.kota_surat], "");
    var tglVal = formatDateIndonesian(firstNonEmptyString([annRed.tgl, vars.tanggal_surat], ""));
    var jabVal = firstNonEmptyString([annRed.jabatan_ks, vars.jabatan_ks], "Kepala Sekolah");
    var namaKsVal = firstNonEmptyString([annRed.nama_ks, vars.nama_ks], "Kepala Sekolah");
    var nipKsVal = firstNonEmptyString([annRed.nip_ks, vars.nip_ks], "");

    var kotaTgl = [kotaVal, tglVal].filter(Boolean).join(", ");
    var elKotaTgl = byId("annSignKotaTgl");
    var elJabatan = byId("annSignJabatan");
    var elNamaKs = byId("annSignNamaKs");
    var elNipKs = byId("annSignNipKs");
    if (elKotaTgl) {
      elKotaTgl.textContent = kotaTgl;
      elKotaTgl.classList.toggle("hidden", annRed.tampil_kota_tgl === false || !kotaTgl);
    }
    if (elJabatan) {
      elJabatan.textContent = jabVal.endsWith(",") ? jabVal : jabVal + ",";
      elJabatan.classList.toggle("hidden", annRed.tampil_jabatan === false);
    }
    if (elNamaKs) {
      elNamaKs.textContent = namaKsVal;
      elNamaKs.classList.toggle("hidden", annRed.tampil_nama_ks === false);
    }
    if (elNipKs) {
      var nipFmt = nipKsVal && nipKsVal !== "-" ? (/^NIP/i.test(nipKsVal) ? nipKsVal : "NIP. " + nipKsVal) : "";
      elNipKs.textContent = nipFmt;
      elNipKs.classList.toggle("hidden", annRed.tampil_nip_ks === false || !nipFmt);
    }

    var stempelUrl = resolveAssetUrl(firstNonEmptyString([aset.stempel, aset.stempel_sekolah], ""));
    var ttdUrl = resolveAssetUrl(firstNonEmptyString([aset.ttd_ks, aset.ttd], ""));

    var elStempel = byId("annSignStempel");
    var elTtd = byId("annSignTtd");
    if (elStempel) {
      if (stempelUrl && annRed.tampil_stempel !== false) {
        elStempel.src = stempelUrl;
        elStempel.classList.remove("hidden");
      } else {
        elStempel.classList.add("hidden");
      }
    }
    if (elTtd) {
      if (ttdUrl && annRed.tampil_ttd !== false) {
        elTtd.src = ttdUrl;
        elTtd.classList.remove("hidden");
      } else {
        elTtd.classList.add("hidden");
      }
    }

    // Footer Kartu (Format Tanggal DD Mmmm YYYY HH:mm)
    var now = new Date();
    var stamp = pad2(now.getDate()) + " " + BULAN_ID[now.getMonth()] + " " + now.getFullYear() + " " + pad2(now.getHours()) + ":" + pad2(now.getMinutes());
    var footerLeft = byId("annFooterLeft");
    var footerRight = byId("annFooterRight");
    if (footerLeft) footerLeft.textContent = "Diakses: " + stamp;
    if (footerRight) footerRight.textContent = vars.nama_sekolah;

    var annFormat = firstNonEmptyString([
      annCfg.format,
      annCfg.format_simpan,
      pg.format_simpan_pengumuman,
      red.format_simpan
    ], "jpg").toLowerCase();

    var showLogoCard = annRed.tampil_logo !== false && Boolean(state.logoUrl);
    var resolvedJudul = applyVars(firstNonEmptyString([annRed.judul, red.judul_pengumuman, red.judul], "PENGUMUMAN KELULUSAN"), vars);
    var resolvedIntro = applyVars(firstNonEmptyString([annRed.paragraf_awal, red.paragraf_pembuka_kartu, red.paragraf_pembuka], defaultIntro), vars);
    var resolvedBioRows = buildBioRowsList(annRed.bio_fields, vars);
    var resolvedStatusLbl = firstNonEmptyString([annRed.label_dinyatakan], "Dinyatakan:");
    var resolvedStatusMsg = applyVars(defaultMsg, vars);

    state.cardSnapshot = {
      theme: firstNonEmptyString([annCfg.tema, pg.tema_warna, red.tema_warna], "blue-teal"),
      orientasi: String(annCfg.orientasi || red.orientasi_kartu || cfg.orientasi_kartu || "portrait").toLowerCase(),
      format: annFormat,
      showLogo: showLogoCard,
      logoUrl: showLogoCard ? state.logoUrl : "",
      judul: resolvedJudul,
      namaSekolah: vars.nama_sekolah,
      tahunAjaran: "TAHUN AJARAN " + vars.tahun_ajaran,
      introText: resolvedIntro,
      bioRows: resolvedBioRows,
      statusLabel: resolvedStatusLbl,
      statusValue: statusUpper,
      statusMsg: resolvedStatusMsg,
      catatanAdmin: rawKetAdmin,
      keteranganSiswa: rawKetSiswa,
      showPengesahan: showPengesahan,
      kotaTgl: (annRed.tampil_kota_tgl === false) ? "" : kotaTgl,
      jabatanKs: (annRed.tampil_jabatan === false) ? "" : (jabVal.endsWith(",") ? jabVal : jabVal + ","),
      namaKs: (annRed.tampil_nama_ks === false) ? "" : namaKsVal,
      nipKs: (annRed.tampil_nip_ks === false) ? "" : (nipKsVal && nipKsVal !== "-" ? (/^NIP/i.test(nipKsVal) ? nipKsVal : "NIP. " + nipKsVal) : ""),
      stempelUrl: (stempelUrl && annRed.tampil_stempel !== false) ? stempelUrl : "",
      ttdUrl: (ttdUrl && annRed.tampil_ttd !== false) ? ttdUrl : "",
      footerLeft: "Diakses: " + stamp,
      footerRight: vars.nama_sekolah,
      namaSiswa: vars.nama_siswa
    };

    // Tombol Link Eksternal / Custom Opsional di Kartu Pengumuman
    var customBtnExplicit = parseBooleanFlag(annRed.tampil_btn_custom);
    var customUrl = customBtnExplicit === false
      ? ""
      : firstNonEmptyString([
          annRed.custom_btn_url,
          pg.link_download_umum,
          pg.external_link,
          cfg.skl && cfg.skl.link_umum
        ], "");
    var btnCustom = byId("btnDownloadCustom");
    var btnCustomLabel = byId("btnDownloadCustomLabel");
    var hasCustomBtn = Boolean(
      (customBtnExplicit === true || (customBtnExplicit === null && (pg.link_download_umum || pg.external_link))) &&
      customUrl
    );
    if (btnCustom) {
      if (hasCustomBtn) {
        btnCustom.href = customUrl;
        if (btnCustomLabel) {
          btnCustomLabel.textContent = firstNonEmptyString([annRed.custom_btn_label, red.label_link_download], "Unduh Berkas Kelulusan");
        }
        btnCustom.classList.remove("hidden");
      } else {
        btnCustom.classList.add("hidden");
      }
    }

    // Daftar Link Tambahan Opsional dari Admin Dashboard
    var extraLinksWrap = byId("extraLinksWrap");
    var rawExtraLinks = Array.isArray(pg.extra_links)
      ? pg.extra_links
      : (cfg.skl && Array.isArray(cfg.skl.extra_links) ? cfg.skl.extra_links : []);
    var validExtraLinks = rawExtraLinks.filter(function (item) {
      return item && typeof item.url === "string" && item.url.trim() !== "";
    });
    if (extraLinksWrap) {
      if (validExtraLinks.length > 0) {
        extraLinksWrap.innerHTML = validExtraLinks.map(function (item, idx) {
          var lbl = item.label && item.label.trim() ? item.label.trim() : "Unduh Berkas Tambahan " + (idx + 1);
          return '<a href="' + escapeHtml(item.url.trim()) + '" target="_blank" rel="noopener noreferrer" class="pk-btn pk-btn-custom">' + escapeHtml(lbl) + '</a>';
        }).join("");
        extraLinksWrap.classList.remove("hidden");
      } else {
        extraLinksWrap.innerHTML = "";
        extraLinksWrap.classList.add("hidden");
      }
    }

    var actionsWrap = byId("pkActionsWrap");
    if (actionsWrap) {
      actionsWrap.classList.toggle("hidden", !hasCustomBtn && validExtraLinks.length === 0);
    }

    if (state.isFullscreen) {
      requestAnimationFrame(fitAnnouncementCardToViewport);
    }
  }

  function renderDriveDocumentPanel(prefix, docMode, driveInfo, vars) {
    var isSkl = prefix === "skl";
    var driveViewer = byId(isSkl ? "sklDriveViewer" : "transkripDriveViewer");
    var readyBox = byId(isSkl ? "sklDriveReadyBox" : "transkripDriveReadyBox");
    var missingBox = byId(isSkl ? "sklDriveMissingBox" : "transkripDriveMissingBox");
    var sheetViewport = byId(isSkl ? "sklSheetViewport" : "transkripSheetViewport");
    var printActions = byId(isSkl ? "sklPrintActions" : "transkripPrintActions");
    var driveToolbarActions = byId(isSkl ? "sklDriveToolbarActions" : "transkripDriveToolbarActions");
    var toolbarDownloadBtn = byId(isSkl ? "btnToolbarDownloadDriveSkl" : "btnToolbarDownloadDriveTranskrip");

    var useDrive = docMode === "drive" || docMode === "both";
    var hideWebTemplate = docMode === "drive";

    if (printActions) {
      printActions.classList.toggle("hidden", hideWebTemplate);
    }
    if (sheetViewport) {
      sheetViewport.classList.toggle("hidden", hideWebTemplate);
    }
    if (!driveViewer) return;

    if (!useDrive) {
      driveViewer.classList.add("hidden");
      if (driveToolbarActions) driveToolbarActions.classList.add("hidden");
      return;
    }

    driveViewer.classList.remove("hidden");
    var targetFile = (driveInfo && driveInfo.expectedFileName) || ((vars.nis !== "-" ? vars.nis : "dokumen") + ".pdf");

    if (driveInfo && driveInfo.isReady && driveInfo.url) {
      if (readyBox) readyBox.classList.remove("hidden");
      if (missingBox) missingBox.classList.add("hidden");

      var filePill = byId(isSkl ? "sklDriveFileName" : "transkripDriveFileName");
      var metaEl = byId(isSkl ? "sklDriveStudentMeta" : "transkripDriveStudentMeta");
      var openBtn = byId(isSkl ? "btnOpenDriveSkl" : "btnOpenDriveTranskrip");
      var openLbl = byId(isSkl ? "btnOpenDriveSklLabel" : "btnOpenDriveTranskripLabel");
      var viewBtn = byId(isSkl ? "btnViewDriveSkl" : "btnViewDriveTranskrip");
      var prevWrap = byId(isSkl ? "sklDrivePreviewWrap" : "transkripDrivePreviewWrap");
      var prevFrame = byId(isSkl ? "sklDrivePreviewFrame" : "transkripDrivePreviewFrame");

      var directDownloadHref = driveInfo.downloadUrl || driveInfo.url;

      if (filePill) filePill.textContent = targetFile;
      if (metaEl) {
        metaEl.textContent = vars.nama_siswa + " • NIS: " + vars.nis + " • " + vars.rombel;
      }
      if (openBtn) {
        openBtn.href = directDownloadHref;
        openBtn.setAttribute("download", targetFile);
      }
      if (openLbl) {
        openLbl.textContent = (isSkl ? "Download PDF SKL (" : "Download PDF Transkrip (") + targetFile + ")";
      }
      if (viewBtn) {
        viewBtn.href = driveInfo.url;
      }
      if (driveToolbarActions && toolbarDownloadBtn) {
        toolbarDownloadBtn.href = directDownloadHref;
        toolbarDownloadBtn.setAttribute("download", targetFile);
        driveToolbarActions.classList.remove("hidden");
      }
      if (prevWrap && prevFrame) {
        if (driveInfo.previewUrl) {
          if (prevFrame.getAttribute("src") !== driveInfo.previewUrl) {
            prevFrame.src = driveInfo.previewUrl;
          }
          prevWrap.classList.remove("hidden");
        } else {
          prevFrame.removeAttribute("src");
          prevWrap.classList.add("hidden");
        }
      }
    } else {
      if (readyBox) readyBox.classList.add("hidden");
      if (missingBox) missingBox.classList.remove("hidden");
      if (driveToolbarActions) driveToolbarActions.classList.add("hidden");
      var missFileEl = byId(isSkl ? "sklDriveMissingFile" : "transkripDriveMissingFile");
      if (missFileEl) missFileEl.textContent = targetFile;
    }
  }

  function renderOfficialDocument(prefix, vars, grades, stats, logoUrls) {
    var pg = state.pengaturan || {};
    var red = pg.template_redaksi || pg.redaksi || {};
    var sklRed = red.skl || {};
    var trRed = red.transkrip || {};
    var aset = pg.aset_grafis || pg.assets || {};
    var cfg = pg.config_cetak || pg.print_config || {};
    var docCfg = prefix === "skl" ? (cfg.skl || cfg) : (cfg.transkrip || cfg);
    var isSkl = prefix === "skl";

    // Prioritaskan tampilan PDF Google Drive secara otomatis jika file link dokumen terkait sudah diunggah admin
    var driveInfo = resolveStudentDriveDocument(prefix);
    var hasDocDrive = hasDriveMapConfiguredForDoc(prefix, pg, cfg, red, aset);
    var rawDocMode = isSkl
      ? firstNonEmptyString([docCfg.mode_dl, pg.mode_download_skl, pg.mode_download, pg.download_mode, red.mode_download], "print_client")
      : firstNonEmptyString([docCfg.mode_dl, pg.mode_download_transkrip, pg.mode_download, pg.download_mode, red.mode_download], "print_client");
    var configuredMode = normalizeDocumentMode(rawDocMode);
    var docMode = (driveInfo.isReady || hasDocDrive)
      ? (configuredMode === "both" ? "both" : "drive")
      : configuredMode;

    if (isSkl) {
      state.sklMode = docMode;
      state.sklDriveInfo = driveInfo;
      renderDriveDocumentPanel("skl", docMode, driveInfo, vars);
    } else {
      state.transkripMode = docMode;
      state.transkripDriveInfo = driveInfo;
      renderDriveDocumentPanel("transkrip", docMode, driveInfo, vars);
    }

    // Ukuran Kertas, Margin & Font
    var paperEl = byId(isSkl ? "sklPaper" : "transkripPaper");
    if (paperEl) {
      var paperSize = String(docCfg.kertas || cfg.ukuran_kertas || "A4").toLowerCase();
      paperEl.classList.remove("paper-a4", "paper-f4", "paper-letter");
      if (paperSize.indexOf("f4") !== -1 || paperSize.indexOf("folio") !== -1) {
        paperEl.classList.add("paper-f4");
      } else if (paperSize.indexOf("letter") !== -1) {
        paperEl.classList.add("paper-letter");
      } else {
        paperEl.classList.add("paper-a4");
      }

      if (docCfg.margin_top || docCfg.margin_right || docCfg.margin_bottom || docCfg.margin_left) {
        var mt = Number(docCfg.margin_top) || 15;
        var mr = Number(docCfg.margin_right) || 18;
        var mb = Number(docCfg.margin_bottom) || 15;
        var ml = Number(docCfg.margin_left) || 18;
        paperEl.style.padding = mt + "mm " + mr + "mm " + mb + "mm " + ml + "mm";
      }
      if (docCfg.font) {
        paperEl.style.fontSize = Number(docCfg.font) + "pt";
      }
    }

    // Kop Surat (Gambar Utuh, Teks + Logo, atau Tanpa Kop)
    var kopWrap = byId(prefix + "KopWrap");
    var tampilKop = docCfg.tampil_kop !== false && sklRed.pakai_kop !== "tanpa_kop";
    if (kopWrap) {
      kopWrap.classList.toggle("hidden", !tampilKop);
    }

    var kopImgUrl = resolveAssetUrl(firstNonEmptyString([aset.kop_sekolah, aset.kop], ""));
    var useImageKop = (sklRed.pakai_kop === "kop_gambar" && Boolean(kopImgUrl)) ||
                      (!sklRed.pakai_kop && Boolean(kopImgUrl));

    var kopImgWrap = byId(prefix + "KopImageWrap");
    var kopImg = byId(prefix + "KopImage");
    var kopStdWrap = byId(prefix + "KopStandardWrap");
    var kopDivider = byId(prefix + "KopDivider");

    if (tampilKop && useImageKop && kopImgWrap && kopImg && kopStdWrap) {
      kopImg.src = kopImgUrl;
      kopImgWrap.classList.remove("hidden");
      kopStdWrap.classList.add("hidden");
      if (kopDivider) kopDivider.classList.add("hidden");
    } else if (tampilKop) {
      if (kopImgWrap) kopImgWrap.classList.add("hidden");
      if (kopStdWrap) kopStdWrap.classList.remove("hidden");
      if (kopDivider) kopDivider.classList.remove("hidden");

      var posisiLogo = docCfg.posisi_logo || "kiri_kanan";
      var leftSlot = byId(prefix + "LogoLeftWrap");
      var rightSlot = byId(prefix + "LogoRightWrap");
      var leftImg = byId(prefix + "LogoDaerah");
      var rightImg = byId(prefix + "LogoSekolah");

      if (leftSlot) leftSlot.classList.toggle("hidden", posisiLogo === "sembunyikan");
      if (rightSlot) rightSlot.classList.toggle("hidden", posisiLogo === "sembunyikan");

      if (leftImg) {
        var leftSrc = posisiLogo === "kiri_saja" ? logoUrls.schoolLogoUrl : (posisiLogo === "kiri_kanan" ? logoUrls.regionLogoUrl : "");
        if (leftSrc) {
          leftImg.src = leftSrc;
          leftImg.classList.remove("hidden");
        } else {
          leftImg.classList.add("hidden");
        }
      }

      if (rightImg) {
        var rightSrc = (posisiLogo === "kanan_saja" || posisiLogo === "kiri_kanan") ? logoUrls.schoolLogoUrl : "";
        if (rightSrc) {
          rightImg.src = rightSrc;
          rightImg.classList.remove("hidden");
        } else {
          rightImg.classList.add("hidden");
        }
      }

      var elInstansi = byId(prefix + "KopInstansi");
      var elSekolah = byId(prefix + "KopSekolah");
      var elAlamat = byId(prefix + "KopAlamat");

      if (sklRed.kop_teks) {
        var resolvedKopTeks = applyVars(sklRed.kop_teks, vars);
        var kopLines = String(resolvedKopTeks).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
        if (kopLines.length >= 3) {
          if (elInstansi) elInstansi.textContent = kopLines.slice(0, kopLines.length - 2).join("\n");
          if (elSekolah) elSekolah.textContent = kopLines[kopLines.length - 2];
          if (elAlamat) elAlamat.textContent = kopLines[kopLines.length - 1];
        } else if (kopLines.length === 2) {
          if (elInstansi) elInstansi.textContent = kopLines[0];
          if (elSekolah) elSekolah.textContent = kopLines[1];
          if (elAlamat) elAlamat.textContent = "";
        } else {
          if (elInstansi) elInstansi.textContent = "";
          if (elSekolah) elSekolah.textContent = kopLines[0] || vars.nama_sekolah;
          if (elAlamat) elAlamat.textContent = "";
        }
      } else {
        if (elInstansi) elInstansi.textContent = firstNonEmptyString([red.kop_instansi, pg.kop_instansi], "PEMERINTAH KABUPATEN / KOTA • DINAS PENDIDIKAN");
        if (elSekolah) elSekolah.textContent = vars.nama_sekolah;
        if (elAlamat) elAlamat.textContent = firstNonEmptyString([red.kop_alamat, pg.kop_alamat, state.sekolah.alamat], "");
      }
    }

    // Judul & Nomor Surat
    var elJudul = byId(prefix + "JudulSurat");
    var elNomor = byId(prefix + "NomorSurat");
    if (elJudul) {
      elJudul.textContent = isSkl
        ? applyVars(firstNonEmptyString([sklRed.judul, red.judul_skl, red.judul_surat], "SURAT KETERANGAN KELULUSAN"), vars)
        : applyVars(firstNonEmptyString([trRed.judul, red.judul_transkrip], "TRANSKRIP NILAI KELULUSAN"), vars);
    }
    if (elNomor) {
      var rawNo = isSkl
        ? firstNonEmptyString([sklRed.nomor, red.nomor_surat_skl, red.nomor_surat], "{{nomor_surat}}")
        : firstNonEmptyString([trRed.nomor, red.nomor_surat_transkrip, red.nomor_surat], "{{nomor_surat_transkrip}}");
      var resolvedNo = applyVars(rawNo, vars);
      elNomor.textContent = resolvedNo ? (/^Nomor/i.test(resolvedNo) ? resolvedNo : "Nomor: " + resolvedNo) : "";
    }

    // Pembuka
    var elPembuka = byId(prefix + "Pembuka");
    if (elPembuka) {
      if (isSkl) {
        var defaultPembukaSkl = "Yang bertanda tangan di bawah ini, Kepala " + vars.nama_sekolah + ", menerangkan bahwa:";
        var p1a = applyVars(firstNonEmptyString([sklRed.p1a, red.paragraf_pembuka_skl, red.paragraf_pembuka], defaultPembukaSkl), vars);
        var p1b = sklRed.p1b ? applyVars(sklRed.p1b, vars) : "";
        elPembuka.innerHTML = [p1a, p1b].filter(Boolean).map(formatRichText).join("<br>");
      } else {
        var defaultPembukaTr = "Yang bertanda tangan di bawah ini, Kepala " + vars.nama_sekolah + ", menerangkan hasil belajar peserta didik berikut:";
        var trP1 = applyVars(firstNonEmptyString([trRed.pembuka, red.paragraf_pembuka_transkrip, red.paragraf_pembuka], defaultPembukaTr), vars);
        elPembuka.innerHTML = formatRichText(trP1);
      }
    }

    // Identitas Siswa
    var idBody = byId(prefix + "IdentityBody");
    if (idBody) {
      var selectedBio = isSkl ? sklRed.bio_fields : trRed.bio_fields;
      var idRows = buildBioRowsList(selectedBio, vars);
      idBody.innerHTML = idRows.map(function (r) {
        return '<tr><td class="col-label">' + escapeHtml(r[0]) + '</td><td class="col-sep">:</td><td class="col-val"><strong>' + escapeHtml(r[1]) + '</strong></td></tr>';
      }).join("");
    }

    // Khusus SKL: Status Keputusan, Isi Surat, dan Opsional Tabel Nilai
    if (isSkl) {
      var statusUpper = vars.status_lulus.toUpperCase();
      var decBox = byId("sklDecisionBox");
      if (decBox) {
        decBox.textContent = statusUpper;
        decBox.classList.toggle("is-tidak", statusUpper.indexOf("TIDAK") !== -1);
      }

      var ketSiswa = byId("sklKeteranganSiswa");
      if (ketSiswa) {
        var statusKet = statusUpper.indexOf("TIDAK") !== -1
          ? firstNonEmptyString([sklRed.kata_tidak], "")
          : firstNonEmptyString([sklRed.kata_lulus], "");
        var cleanKetSkl = sanitizeKeteranganText(vars.keterangan);
        var noteCombined = [cleanKetSkl, statusKet ? applyVars(statusKet, vars) : ""].filter(Boolean).join(" — ");
        if (noteCombined) {
          ketSiswa.textContent = noteCombined;
          ketSiswa.classList.remove("hidden");
        } else {
          ketSiswa.textContent = "";
          ketSiswa.classList.add("hidden");
        }
      }

      var isiEl = byId("sklParagrafIsi");
      if (isiEl) {
        var defaultIsi = "Telah menyelesaikan seluruh program pembelajaran pada " + vars.nama_sekolah + " Tahun Ajaran " + vars.tahun_ajaran + " serta memenuhi kriteria kelulusan yang ditetapkan oleh satuan pendidikan.";
        var p2a = applyVars(firstNonEmptyString([sklRed.p2a, red.paragraf_isi_skl, red.paragraf_isi], defaultIsi), vars);
        var p2b = sklRed.p2b ? applyVars(sklRed.p2b, vars) : "";
        isiEl.innerHTML = [p2a, p2b].filter(Boolean).map(formatRichText).join("<br>");
      }

      var nilaiSec = byId("sklNilaiSection");
      var nilaiBody = byId("sklNilaiBody");
      var nilaiFoot = byId("sklNilaiFoot");
      var nilaiRata = byId("sklNilaiRata");
      var showNilaiDiSkl = firstDefinedBool([
        docCfg.tampil_nilai,
        pg.tampilkan_nilai,
        pg.show_grades,
        red.tampilkan_nilai_skl
      ], false);

      if (nilaiSec && nilaiBody) {
        if (showNilaiDiSkl && grades.length > 0) {
          nilaiBody.innerHTML = grades.map(function (g, i) {
            return '<tr><td class="text-center">' + (i + 1) + '</td><td>' + escapeHtml(g.mapel) + '</td><td class="text-center">' + escapeHtml(formatGradeNumber(g.nilai, 2)) + '</td></tr>';
          }).join("");
          if (nilaiFoot && nilaiRata && stats.count > 0) {
            nilaiRata.innerHTML = "<strong>" + escapeHtml(formatGradeNumber(stats.rawAvg, 2)) + "</strong>";
            nilaiFoot.classList.remove("hidden");
          }
          nilaiSec.classList.remove("hidden");
        } else {
          nilaiSec.classList.add("hidden");
        }
      }
    } else {
      // Khusus Transkrip Nilai
      var trTable = byId("trGradesTable");
      if (trTable && docCfg.font_tabel) {
        trTable.style.fontSize = Number(docCfg.font_tabel) + "pt";
      }

      var decimals = (docCfg.desimal !== undefined && docCfg.desimal !== null) ? Number(docCfg.desimal) : 2;
      var showPredikat = docCfg.tampil_predikat === true || grades.some(function (g) { return Boolean(g.predikat); });
      var showJumlah = docCfg.tampil_jumlah !== false;
      var showRata = docCfg.tampil_rata !== false;

      var thPred = byId("trThPredikat");
      var fp1 = byId("trFootPredikat1");
      var fp2 = byId("trFootPredikat2");
      if (thPred) thPred.classList.toggle("hidden", !showPredikat);
      if (fp1) fp1.classList.toggle("hidden", !showPredikat);
      if (fp2) {
        fp2.classList.toggle("hidden", !showPredikat);
        if (showPredikat && stats.count > 0) {
          fp2.className = "text-center";
          fp2.innerHTML = "<strong>" + escapeHtml(getGradePredicate(stats.rawAvg)) + "</strong>";
        }
      }

      var trBody = byId("trNilaiBody");
      if (trBody) {
        if (grades.length > 0) {
          trBody.innerHTML = grades.map(function (g, i) {
            var formattedVal = formatGradeNumber(g.nilai, decimals);
            var predText = g.predikat || getGradePredicate(g.nilai);
            var predCell = showPredikat ? '<td class="text-center">' + escapeHtml(predText) + '</td>' : "";
            return '<tr><td class="text-center">' + (i + 1) + '</td><td>' + escapeHtml(g.mapel) + '</td><td class="text-center">' + escapeHtml(formattedVal) + '</td>' + predCell + '</tr>';
          }).join("");
        } else {
          trBody.innerHTML = '<tr><td colspan="' + (showPredikat ? 4 : 3) + '" class="text-center">Data nilai belum tersedia.</td></tr>';
        }
      }

      var rowJumlah = byId("trRowJumlah");
      var rowRata = byId("trRowRata");
      var trFoot = byId("trNilaiFoot");
      if (rowJumlah) rowJumlah.classList.toggle("hidden", !showJumlah);
      if (rowRata) rowRata.classList.toggle("hidden", !showRata);
      if (trFoot) trFoot.classList.toggle("hidden", !showJumlah && !showRata);

      var elJumlah = byId("trNilaiJumlah");
      var elRata = byId("trNilaiRata");
      if (elJumlah) {
        elJumlah.innerHTML = "<strong>" + escapeHtml(stats.count > 0 ? formatGradeNumber(stats.rawSum, decimals) : "-") + "</strong>";
      }
      if (elRata) {
        elRata.innerHTML = "<strong>" + escapeHtml(stats.count > 0 ? formatGradeNumber(stats.rawAvg, decimals) : "-") + "</strong>";
      }

      var catatanEl = byId("trCatatanKkm");
      if (catatanEl) {
        var catText = firstNonEmptyString([trRed.catatan_kkm, red.catatan_transkrip, red.catatan_khusus], "");
        if (catText) {
          catatanEl.innerHTML = formatRichText(applyVars(catText, vars));
          catatanEl.classList.remove("hidden");
        } else {
          catatanEl.classList.add("hidden");
        }
      }
    }

    // Penutup
    var elPenutup = byId(prefix + "Penutup");
    if (elPenutup) {
      var defaultPenutup = isSkl
        ? "Demikian surat keterangan kelulusan ini dibuat untuk dapat dipergunakan sebagaimana mestinya."
        : "Demikian transkrip nilai ini diterbitkan sebagai lampiran resmi kelulusan peserta didik.";
      var tplPenutup = isSkl
        ? firstNonEmptyString([sklRed.penutup, red.paragraf_penutup_skl, red.paragraf_penutup], defaultPenutup)
        : firstNonEmptyString([trRed.penutup, red.paragraf_penutup_transkrip, red.paragraf_penutup], defaultPenutup);
      elPenutup.innerHTML = formatRichText(applyVars(tplPenutup, vars));
    }

    // Tanda Tangan & Stempel Kepala Sekolah
    var docRed = isSkl ? sklRed : trRed;
    var kotaDoc = firstNonEmptyString([docRed.kota, vars.kota_surat], "");
    var tglDoc = firstNonEmptyString([docRed.tgl, vars.tanggal_surat], "");
    var jabDoc = firstNonEmptyString([docRed.jabatan_ks, vars.jabatan_ks], "Kepala Sekolah");
    var namaKsDoc = firstNonEmptyString([docRed.nama_ks, vars.nama_ks], "Kepala Sekolah");
    var nipKsDoc = firstNonEmptyString([docRed.nip_ks, vars.nip_ks], "");

    var kotaTgl = [kotaDoc, tglDoc].filter(Boolean).join(", ");
    var elKt = byId(prefix + "KotaTanggal");
    var elJb = byId(prefix + "JabatanKs");
    var elNm = byId(prefix + "NamaKs");
    var elNp = byId(prefix + "NipKs");
    if (elKt) elKt.textContent = kotaTgl;
    if (elJb) elJb.textContent = jabDoc.endsWith(",") ? jabDoc : jabDoc + ",";
    if (elNm) elNm.textContent = namaKsDoc;
    if (elNp) elNp.textContent = nipKsDoc && nipKsDoc !== "-" ? (/^NIP/i.test(nipKsDoc) ? nipKsDoc : "NIP. " + nipKsDoc) : "";

    var ttdWrapper = byId(prefix + "TtdWrapper");
    if (ttdWrapper && docCfg.posisi_ttd) {
      ttdWrapper.classList.remove("align-left", "align-center", "align-right");
      if (docCfg.posisi_ttd === "kiri") ttdWrapper.classList.add("align-left");
      else if (docCfg.posisi_ttd === "tengah") ttdWrapper.classList.add("align-center");
      else ttdWrapper.classList.add("align-right");
    }

    var showStempel = docCfg.stempel !== false && cfg.tampilkan_stempel !== false;
    var stempelUrl = resolveAssetUrl(firstNonEmptyString([aset.stempel, aset.stempel_sekolah], ""));
    var ttdUrl = resolveAssetUrl(firstNonEmptyString([aset.ttd_ks, aset.ttd], ""));
    var elStempel = byId(prefix + "StempelImg");
    var elTtd = byId(prefix + "TtdImg");
    if (elStempel) {
      if (stempelUrl && showStempel) {
        elStempel.src = stempelUrl;
        elStempel.classList.remove("hidden");
      } else {
        elStempel.classList.add("hidden");
      }
    }
    if (elTtd) {
      if (ttdUrl) {
        elTtd.src = ttdUrl;
        elTtd.classList.remove("hidden");
      } else {
        elTtd.classList.add("hidden");
      }
    }
  }

  /* ========================================================================
     5. SIMPAN KARTU PENGUMUMAN & CETAK / UNDUH PDF
     ======================================================================== */
  function loadImageSafeForCanvas(url) {
    return new Promise(function (resolve) {
      if (!url) {
        resolve(null);
        return;
      }
      function loadImgElement(src) {
        return new Promise(function (resImg) {
          var img = new Image();
          if (!/^data:/i.test(src)) {
            img.crossOrigin = "anonymous";
          }
          img.onload = function () {
            resImg(img);
          };
          img.onerror = function () {
            resImg(null);
          };
          img.src = src;
        });
      }
      if (/^data:/i.test(url)) {
        loadImgElement(url).then(resolve);
        return;
      }
      if (typeof fetch === "function") {
        fetch(url, { mode: "cors", credentials: "omit" })
          .then(function (resp) {
            if (!resp.ok) throw new Error("HTTP " + resp.status);
            return resp.blob();
          })
          .then(function (blob) {
            var reader = new FileReader();
            reader.onloadend = function () {
              if (typeof reader.result === "string") {
                loadImgElement(reader.result).then(resolve);
              } else {
                loadImgElement(url).then(resolve);
              }
            };
            reader.onerror = function () {
              loadImgElement(url).then(resolve);
            };
            reader.readAsDataURL(blob);
          })
          .catch(function () {
            loadImgElement(url).then(resolve);
          });
      } else {
        loadImgElement(url).then(resolve);
      }
    });
  }

  function stripHtmlToPlainText(htmlOrText) {
    if (!htmlOrText) return "";
    var tmp = document.createElement("div");
    tmp.innerHTML = String(htmlOrText).replace(/<br\s*\/?>/gi, "\n");
    return (tmp.textContent || tmp.innerText || "").replace(/\r/g, "").trim();
  }

  function wrapCanvasLines(ctx, text, maxWidth) {
    if (!text) return [];
    var paragraphs = String(text).split(/\n/);
    var allLines = [];
    for (var p = 0; p < paragraphs.length; p++) {
      var words = paragraphs[p].trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        if (p < paragraphs.length - 1) allLines.push("");
        continue;
      }
      var line = words[0];
      for (var i = 1; i < words.length; i++) {
        var testLine = line + " " + words[i];
        if (ctx.measureText(testLine).width <= maxWidth) {
          line = testLine;
        } else {
          allLines.push(line);
          line = words[i];
        }
      }
      allLines.push(line);
    }
    return allLines;
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function getCardThemePalette(themeName) {
    var map = {
      "emerald-gold": { start: "#064e3b", mid: "#0f766e", end: "#115e59", accent: "#0f766e" },
      "navy-royal": { start: "#102a4c", mid: "#1e3a8a", end: "#2563eb", accent: "#1e3a8a" },
      "maroon-classic": { start: "#4c0519", mid: "#881337", end: "#9f1239", accent: "#881337" },
      "blue-teal": { start: "#0f2d48", mid: "#154d79", end: "#1c7274", accent: "#154d79" }
    };
    return map[themeName] || map["blue-teal"];
  }

  function saveAnnouncementCardImage() {
    var btn = byId("btnSaveAnnouncement");
    var label = byId("btnSaveAnnouncementLabel");
    var snap = state.cardSnapshot;
    if (!snap) {
      var varsFallback = buildTemplateVars();
      renderAnnouncementCard(varsFallback);
      snap = state.cardSnapshot;
    }

    if (snap && snap.format === "pdf") {
      var prevPrintDoc = document.body.getAttribute("data-print-doc") || "skl";
      document.body.setAttribute("data-print-doc", "pengumuman");
      var restorePrintDoc = function () {
        document.body.setAttribute("data-print-doc", prevPrintDoc);
        window.removeEventListener("afterprint", restorePrintDoc);
      };
      window.addEventListener("afterprint", restorePrintDoc);
      window.print();
      setTimeout(restorePrintDoc, 1500);
      return;
    }

    if (btn) btn.disabled = true;
    if (label) label.textContent = "Menyiapkan Kartu HD...";

    var fontStack = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var palette = getCardThemePalette(snap.theme);
    var isLandscape = snap.orientasi === "landscape";
    var cardW = isLandscape ? 780 : 480;
    var scale = 2.5;

    Promise.all([
      loadImageSafeForCanvas(snap.logoUrl),
      loadImageSafeForCanvas(snap.stempelUrl),
      loadImageSafeForCanvas(snap.ttdUrl)
    ]).then(function (imgs) {
      var logoImg = imgs[0];
      var stempelImg = imgs[1];
      var ttdImg = imgs[2];

      var measureCanvas = document.createElement("canvas");
      measureCanvas.width = 10;
      measureCanvas.height = 10;
      var mCtx = measureCanvas.getContext("2d");

      var headerPadTop = 22;
      var headerPadBottom = 20;
      var headerPadX = 20;
      var headerContentW = cardW - headerPadX * 2;
      var curHeaderY = headerPadTop;
      if (snap.showLogo && logoImg) {
        curHeaderY += 74 + 10;
      }
      mCtx.font = "800 18.88px " + fontStack;
      var judulLines = wrapCanvasLines(mCtx, String(snap.judul || "PENGUMUMAN KELULUSAN").toUpperCase(), headerContentW);
      curHeaderY += judulLines.length * 23.6;

      curHeaderY += 4;
      mCtx.font = "800 15.04px " + fontStack;
      var schoolLines = wrapCanvasLines(mCtx, String(snap.namaSekolah || "").toUpperCase(), headerContentW);
      curHeaderY += schoolLines.length * 19.6;

      curHeaderY += 3;
      mCtx.font = "700 13.28px " + fontStack;
      var taLines = wrapCanvasLines(mCtx, String(snap.tahunAjaran || "").toUpperCase(), headerContentW);
      curHeaderY += taLines.length * 17.5;
      var headerH = Math.ceil(curHeaderY + headerPadBottom);

      var bodyPadTop = 20;
      var bodyPadX = 22;
      var bodyPadBottom = 18;
      var innerBodyW = cardW - bodyPadX * 2;
      var colGap = 20;
      var leftColW = isLandscape ? Math.floor((innerBodyW - colGap) * (1.15 / 2.0)) : innerBodyW;
      var rightColW = isLandscape ? (innerBodyW - colGap - leftColW) : innerBodyW;

      var introPlain = stripHtmlToPlainText(snap.introText);
      mCtx.font = "400 14.08px " + fontStack;
      var introLines = wrapCanvasLines(mCtx, introPlain, leftColW);
      var introH = introLines.length > 0 ? (introLines.length * 21.8 + 14) : 0;

      var bioPadY = 12;
      var bioPadX = 14;
      var bioInnerW = leftColW - bioPadX * 2;
      var bioLabelW = Math.floor(bioInnerW * 0.38);
      var bioSepW = 14;
      var bioValW = bioInnerW - bioLabelW - bioSepW;
      var bioRowsMetrics = (snap.bioRows || []).map(function (row) {
        mCtx.font = "600 13.76px " + fontStack;
        var lLines = wrapCanvasLines(mCtx, row[0], bioLabelW);
        mCtx.font = "700 13.76px " + fontStack;
        var vLines = wrapCanvasLines(mCtx, row[1], bioValW);
        var lineCount = Math.max(lLines.length, vLines.length, 1);
        var rowH = lineCount * 19.5 + 8;
        return { labelLines: lLines, valLines: vLines, height: rowH };
      });
      var bioTotalRowsH = bioRowsMetrics.reduce(function (acc, r) { return acc + r.height; }, 0);
      var bioBoxH = bioPadY * 2 + Math.max(bioTotalRowsH, 24);
      var leftColH = introH + bioBoxH + (isLandscape ? 0 : 16);

      var cleanPillKet = sanitizeKeteranganText(snap.keteranganSiswa);
      mCtx.font = "600 11.52px " + fontStack;
      var pillKetLines = cleanPillKet ? wrapCanvasLines(mCtx, stripHtmlToPlainText(cleanPillKet), Math.min(340, rightColW - 48)) : [];
      var pillBoxH = pillKetLines.length > 0 ? (20 + 25 + 4 + pillKetLines.length * 15.6) : 54;

      var statusSecH = 6 + 20 + 6 + pillBoxH + 10;
      var statusMsgPlain = stripHtmlToPlainText(snap.statusMsg);
      mCtx.font = "400 13.76px " + fontStack;
      var statusMsgLines = wrapCanvasLines(mCtx, statusMsgPlain, rightColW - 8);
      statusSecH += statusMsgLines.length * 20.6 + 14;

      var canvasNoteRows = [];
      var noteLabelW = 84;
      var noteSepW = 12;
      var noteValW = rightColW - 24 - noteLabelW - noteSepW;
      mCtx.font = "400 13.12px " + fontStack;
      var cleanCatatanAdmin = sanitizeKeteranganText(snap.catatanAdmin);
      if (cleanCatatanAdmin) {
        var catLines = wrapCanvasLines(mCtx, stripHtmlToPlainText(cleanCatatanAdmin), noteValW);
        if (catLines.length > 0) {
          canvasNoteRows.push({ label: "Catatan", lines: catLines });
        }
      }
      var extraNoteTotalLines = canvasNoteRows.reduce(function (acc, r) { return acc + r.lines.length; }, 0);
      var extraNoteH = canvasNoteRows.length > 0 ? (12 + 20 + extraNoteTotalLines * 19.2 + (canvasNoteRows.length - 1) * 6) : 0;

      var signH = 0;
      if (snap.showPengesahan) {
        signH = 16 + 13;
        if (snap.kotaTgl) signH += 18;
        if (snap.jabatanKs) signH += 18;
        signH += 66;
        if (snap.namaKs) signH += 18;
        if (snap.nipKs) signH += 17;
      }

      var rightColH = statusSecH + extraNoteH + signH;
      var bodyContentH = isLandscape ? Math.max(leftColH, rightColH) : (leftColH + rightColH);
      var bodyH = Math.ceil(bodyPadTop + bodyContentH + bodyPadBottom);
      var footerH = 40;
      var totalH = headerH + bodyH + footerH;

      var canvas = document.createElement("canvas");
      canvas.width = Math.round(cardW * scale);
      canvas.height = Math.round(totalH * scale);
      var ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);

      drawRoundedRectPath(ctx, 0, 0, cardW, totalH, 20);
      ctx.save();
      ctx.clip();

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cardW, totalH);

      var headerGrad = ctx.createLinearGradient(0, 0, cardW, headerH);
      headerGrad.addColorStop(0, palette.start);
      headerGrad.addColorStop(0.52, palette.mid);
      headerGrad.addColorStop(1, palette.end);
      ctx.fillStyle = headerGrad;
      ctx.fillRect(0, 0, cardW, headerH);

      var y = headerPadTop;
      if (snap.showLogo && logoImg) {
        var badgeSize = 74;
        var badgeX = (cardW - badgeSize) / 2;
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.18)";
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = "rgba(255, 255, 255, 0.97)";
        ctx.beginPath();
        ctx.arc(cardW / 2, y + badgeSize / 2, badgeSize / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        var innerLogoBox = badgeSize - 14;
        var natW = logoImg.naturalWidth || logoImg.width || innerLogoBox;
        var natH = logoImg.naturalHeight || logoImg.height || innerLogoBox;
        var fitRatio = Math.min(innerLogoBox / natW, innerLogoBox / natH);
        var drawLW = natW * fitRatio;
        var drawLH = natH * fitRatio;
        ctx.drawImage(
          logoImg,
          badgeX + (badgeSize - drawLW) / 2,
          y + (badgeSize - drawLH) / 2,
          drawLW,
          drawLH
        );
        y += badgeSize + 10;
      }

      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 18.88px " + fontStack;
      judulLines.forEach(function (line) {
        ctx.fillText(line, cardW / 2, y);
        y += 23.6;
      });

      y += 4;
      ctx.fillStyle = "#fde68a";
      ctx.font = "800 15.04px " + fontStack;
      schoolLines.forEach(function (line) {
        ctx.fillText(line, cardW / 2, y);
        y += 19.6;
      });

      y += 3;
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.font = "700 13.28px " + fontStack;
      taLines.forEach(function (line) {
        ctx.fillText(line, cardW / 2, y);
        y += 17.5;
      });

      var leftX = bodyPadX;
      var leftY = headerH + bodyPadTop;
      var rightX = isLandscape ? (bodyPadX + leftColW + colGap) : bodyPadX;
      var rightY = isLandscape ? (headerH + bodyPadTop) : (leftY + leftColH);

      ctx.textAlign = "left";
      ctx.fillStyle = "#334155";
      ctx.font = "400 14.08px " + fontStack;
      introLines.forEach(function (line) {
        ctx.fillText(line, leftX, leftY);
        leftY += 21.8;
      });
      if (introLines.length > 0) leftY += 14;

      drawRoundedRectPath(ctx, leftX, leftY, leftColW, bioBoxH, 12);
      ctx.fillStyle = "#f8fafc";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#94a3b8";
      ctx.stroke();

      var rowY = leftY + bioPadY;
      bioRowsMetrics.forEach(function (rm) {
        ctx.fillStyle = "#64748b";
        ctx.font = "600 13.76px " + fontStack;
        rm.labelLines.forEach(function (lLine, idx) {
          ctx.fillText(lLine, leftX + bioPadX, rowY + 4 + idx * 19.5);
        });
        ctx.fillText(":", leftX + bioPadX + bioLabelW + 4, rowY + 4);

        ctx.fillStyle = "#0f2238";
        ctx.font = "700 13.76px " + fontStack;
        rm.valLines.forEach(function (vLine, idx) {
          ctx.fillText(vLine, leftX + bioPadX + bioLabelW + bioSepW, rowY + 4 + idx * 19.5);
        });
        rowY += rm.height;
      });

      var rY = rightY + 6;
      var rightCenterX = rightX + rightColW / 2;
      ctx.textAlign = "center";
      ctx.fillStyle = "#64748b";
      ctx.font = "600 13.44px " + fontStack;
      ctx.fillText(snap.statusLabel || "Dinyatakan:", rightCenterX, rY);
      rY += 26;

      var stUpper = String(snap.statusValue || "LULUS").toUpperCase();
      var isTidak = stUpper.indexOf("TIDAK") !== -1;
      var isTunda = stUpper.indexOf("TUNDA") !== -1 || stUpper.indexOf("PENDING") !== -1;
      var pillBg = isTidak ? "#fef2f2" : (isTunda ? "#fffbeb" : "#ecfdf5");
      var pillBorder = isTidak ? "#fca5a5" : (isTunda ? "#fcd34d" : "#86efac");
      var pillText = isTidak ? "#b91c1c" : (isTunda ? "#b45309" : "#15803d");

      ctx.font = "900 21.12px " + fontStack;
      var textW = ctx.measureText(stUpper).width;
      ctx.font = "600 11.52px " + fontStack;
      var maxKetW = pillKetLines.reduce(function (m, l) { return Math.max(m, ctx.measureText(l).width); }, 0);
      var pillW = Math.min(rightColW, Math.max(220, Math.max(textW, maxKetW) + 48));
      var pillH = pillBoxH;
      var pillX = rightCenterX - pillW / 2;

      drawRoundedRectPath(ctx, pillX, rY, pillW, pillH, 12);
      ctx.fillStyle = pillBg;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = pillBorder;
      ctx.stroke();

      ctx.fillStyle = pillText;
      if (pillKetLines.length === 0) {
        ctx.font = "900 21.12px " + fontStack;
        ctx.textBaseline = "middle";
        ctx.fillText(stUpper, rightCenterX, rY + pillH / 2 + 1);
        ctx.textBaseline = "top";
      } else {
        ctx.textBaseline = "top";
        ctx.font = "900 21.12px " + fontStack;
        var pInnerY = rY + 10;
        ctx.fillText(stUpper, rightCenterX, pInnerY);
        pInnerY += 29;
        ctx.font = "600 11.52px " + fontStack;
        pillKetLines.forEach(function (kLine) {
          ctx.fillText(kLine, rightCenterX, pInnerY);
          pInnerY += 15.6;
        });
      }
      rY += pillH + 10;

      ctx.fillStyle = "#334155";
      ctx.font = "400 13.76px " + fontStack;
      statusMsgLines.forEach(function (line) {
        ctx.fillText(line, rightCenterX, rY);
        rY += 20.6;
      });
      rY += 14;

      if (canvasNoteRows.length > 0) {
        rY += 12;
        var noteBoxH = 20 + extraNoteTotalLines * 19.2 + (canvasNoteRows.length - 1) * 6;
        drawRoundedRectPath(ctx, rightX, rY, rightColW, noteBoxH, 10);
        ctx.fillStyle = "#f1f5f9";
        ctx.fill();

        ctx.fillStyle = palette.accent;
        ctx.fillRect(rightX, rY + 2, 3.5, noteBoxH - 4);

        ctx.textAlign = "left";
        var nY = rY + 10;
        canvasNoteRows.forEach(function (nr, rowIdx) {
          if (rowIdx > 0) nY += 6;
          ctx.fillStyle = "#0f2238";
          ctx.font = "700 13.12px " + fontStack;
          ctx.fillText(nr.label, rightX + 12, nY);
          ctx.fillStyle = "#64748b";
          ctx.fillText(":", rightX + 12 + noteLabelW + 3, nY);
          ctx.fillStyle = "#334155";
          ctx.font = "400 13.12px " + fontStack;
          nr.lines.forEach(function (line) {
            ctx.fillText(line, rightX + 12 + noteLabelW + noteSepW, nY);
            nY += 19.2;
          });
        });
        rY += noteBoxH;
      }

      if (snap.showPengesahan) {
        rY += 16;
        ctx.save();
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(rightX, rY);
        ctx.lineTo(rightX + rightColW, rY);
        ctx.stroke();
        ctx.restore();

        rY += 12;
        var signBoxW = Math.min(215, rightColW);
        var signX = rightX + rightColW - signBoxW;
        ctx.textAlign = "left";
        ctx.fillStyle = "#0f2238";
        ctx.font = "400 13.12px " + fontStack;

        if (snap.kotaTgl) {
          ctx.fillText(snap.kotaTgl, signX, rY);
          rY += 18;
        }
        if (snap.jabatanKs) {
          ctx.fillText(snap.jabatanKs, signX, rY);
          rY += 18;
        }

        var mediaTop = rY + 4;
        if (ttdImg) {
          var tW = ttdImg.naturalWidth || ttdImg.width || 145;
          var tH = ttdImg.naturalHeight || ttdImg.height || 54;
          var tRatio = Math.min(145 / tW, 54 / tH);
          var drawTW = tW * tRatio;
          var drawTH = tH * tRatio;
          ctx.drawImage(ttdImg, signX, mediaTop + (58 - drawTH) / 2, drawTW, drawTH);
        }
        if (stempelImg) {
          ctx.save();
          ctx.globalAlpha = 0.88;
          ctx.drawImage(stempelImg, signX - 18, mediaTop - 6, 68, 68);
          ctx.restore();
        }
        rY += 66;

        if (snap.namaKs) {
          ctx.fillStyle = "#0f2238";
          ctx.font = "800 13.12px " + fontStack;
          ctx.fillText(snap.namaKs, signX, rY);
          var nameWidth = ctx.measureText(snap.namaKs).width;
          ctx.fillRect(signX, rY + 15.5, nameWidth, 1.2);
          rY += 18;
        }
        if (snap.nipKs) {
          ctx.fillStyle = "#64748b";
          ctx.font = "400 12.48px " + fontStack;
          ctx.fillText(snap.nipKs, signX, rY);
        }
      }

      var footerY = headerH + bodyH;
      var footerGrad = ctx.createLinearGradient(0, footerY, cardW, totalH);
      footerGrad.addColorStop(0, palette.start);
      footerGrad.addColorStop(0.52, palette.mid);
      footerGrad.addColorStop(1, palette.end);
      ctx.fillStyle = footerGrad;
      ctx.fillRect(0, footerY, cardW, footerH);

      ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
      ctx.font = "600 11.84px " + fontStack;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(snap.footerLeft || "", 18, footerY + footerH / 2);
      ctx.textAlign = "right";
      ctx.fillText(snap.footerRight || "", cardW - 18, footerY + footerH / 2);

      ctx.restore();

      drawRoundedRectPath(ctx, 1, 1, cardW - 2, totalH - 2, 20);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#94a3b8";
      ctx.stroke();

      var ext = snap.format === "png" ? "png" : "jpg";
      var mime = snap.format === "png" ? "image/png" : "image/jpeg";
      var dataUrl = canvas.toDataURL(mime, 0.95);

      var link = document.createElement("a");
      var safeName = (snap.namaSiswa || "siswa").replace(/[^a-zA-Z0-9_-]+/g, "_");
      link.download = "Pengumuman_Kelulusan_" + safeName + "." + ext;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast("Kartu pengumuman berhasil disimpan (" + ext.toUpperCase() + " HD).");
    }).catch(function () {
      showToast("Gagal membuat gambar kartu. Silakan coba cetak halaman.", true);
    }).finally(function () {
      if (btn) btn.disabled = false;
      if (label) label.textContent = "Simpan Pengumuman";
    });
  }

  function printOrDownloadDocument(docType) {
    if (docType === "skl" && !state.sklEnabled) return;
    if (docType === "transkrip" && !state.transkripEnabled) return;
    document.body.setAttribute("data-print-doc", docType);
    window.print();
  }

  /* ========================================================================
     6. KONFETI RINGAN & TEMA GELAP/TERANG & LOGOUT
     ======================================================================== */
  function triggerLightConfetti(status) {
    if (!status || status.toUpperCase().indexOf("LULUS") === -1 || status.toUpperCase().indexOf("TIDAK") !== -1) {
      return;
    }
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    var layer = byId("confettiLayer");
    if (!layer) return;
    layer.innerHTML = "";
    layer.classList.remove("hidden");

    var colors = ["#16a34a", "#2563eb", "#eab308", "#0d9488", "#f97316"];
    for (var i = 0; i < 36; i++) {
      var piece = document.createElement("span");
      piece.className = "pk-confetti-piece";
      piece.style.left = Math.random() * 100 + "vw";
      piece.style.backgroundColor = colors[i % colors.length];
      piece.style.animationDelay = (Math.random() * 0.45).toFixed(2) + "s";
      piece.style.setProperty("--drift", (Math.random() * 80 - 40).toFixed(0) + "px");
      layer.appendChild(piece);
    }

    setTimeout(function () {
      layer.classList.add("hidden");
      layer.innerHTML = "";
    }, 3000);
  }

  function syncThemeUi() {
    var current = document.documentElement.getAttribute("data-theme") || "light";
    var isDark = current === "dark";
    var moon = byId("themeIconMoon");
    var sun = byId("themeIconSun");
    var btnTheme = byId("btnToggleTheme");
    if (moon) moon.classList.toggle("hidden", isDark);
    if (sun) sun.classList.toggle("hidden", !isDark);
    if (btnTheme) {
      var titleText = isDark ? "Ganti ke Tema Terang" : "Ganti ke Tema Gelap";
      btnTheme.setAttribute("title", titleText);
      btnTheme.setAttribute("aria-label", titleText);
    }
  }

  function hideFullscreenExitButton() {
    var btnExitFloat = byId("btnExitFullscreenFloat");
    if (!btnExitFloat) return;
    state.fullscreenControlsVisible = false;
    btnExitFloat.classList.add("is-autohidden");
  }

  function revealFullscreenExitButton(durationMs) {
    var btnExitFloat = byId("btnExitFullscreenFloat");
    if (!btnExitFloat || !state.isFullscreen) return;
    btnExitFloat.classList.remove("hidden");
    state.fullscreenControlsVisible = true;
    void btnExitFloat.offsetWidth;
    btnExitFloat.classList.remove("is-autohidden");
    clearTimeout(state.fullscreenHideTimer);
    var delay = typeof durationMs === "number" ? durationMs : 2800;
    state.fullscreenHideTimer = setTimeout(function () {
      if (state.isFullscreen) {
        hideFullscreenExitButton();
      }
    }, delay);
  }

  function fitAnnouncementCardToViewport() {
    var card = byId("annCardShell");
    if (!card) return;
    if (!state.isFullscreen) {
      card.style.removeProperty("--ann-fs-scale");
      return;
    }

    card.style.setProperty("--ann-fs-scale", "1");
    var cardW = card.offsetWidth || 480;
    var cardH = card.offsetHeight || 640;
    var viewportW = Math.min(window.innerWidth || 360, document.documentElement.clientWidth || window.innerWidth || 360);
    var viewportH = Math.min(window.innerHeight || 640, document.documentElement.clientHeight || window.innerHeight || 640);
    // Sisakan padding atas & bawah yang lega (26px atas + 26px bawah = 52px) agar pojok round & border panel terlihat sempurna
    var availW = Math.max(220, viewportW - 32);
    var availH = Math.max(220, viewportH - 52);

    var scaleW = availW / cardW;
    var scaleH = availH / cardH;
    var scale = Math.min(scaleW, scaleH);
    if (!Number.isFinite(scale) || scale <= 0) scale = 1;
    // Batasi perbesaran berlebih pada layar desktop besar agar tetap proporsional
    scale = Math.min(scale, 1.35);
    card.style.setProperty("--ann-fs-scale", scale.toFixed(4));
  }

  function syncFullscreenUi() {
    var active = Boolean(state.isFullscreen);
    document.documentElement.classList.toggle("is-card-fullscreen", active);
    document.body.classList.toggle("is-card-fullscreen", active);

    var iconExpand = byId("fullscreenIconExpand");
    var iconCompress = byId("fullscreenIconCompress");
    var btnFs = byId("btnToggleFullscreen");
    var btnExitFloat = byId("btnExitFullscreenFloat");

    if (iconExpand) iconExpand.classList.toggle("hidden", active);
    if (iconCompress) iconCompress.classList.toggle("hidden", !active);
    if (btnFs) {
      var label = active ? "Keluar Layar Penuh" : "Layar Penuh Kartu Pengumuman";
      btnFs.setAttribute("title", label);
      btnFs.setAttribute("aria-label", label);
    }

    if (active) {
      revealFullscreenExitButton(2200);
      requestAnimationFrame(fitAnnouncementCardToViewport);
    } else {
      clearTimeout(state.fullscreenHideTimer);
      state.fullscreenControlsVisible = false;
      if (btnExitFloat) {
        btnExitFloat.classList.add("hidden");
        btnExitFloat.classList.remove("is-autohidden");
      }
      var card = byId("annCardShell");
      if (card) card.style.removeProperty("--ann-fs-scale");
    }
  }

  function enterCardFullscreen() {
    if (state.isFullscreen) return;
    if (state.activePage !== "pengumuman") {
      switchStudentPage("pengumuman");
    }
    state.isFullscreen = true;
    syncFullscreenUi();

    // Simpan state history agar tombol Back di HP otomatis keluar dari Full Screen
    try {
      window.history.pushState({ pkCardFullscreen: true }, "");
      state.fullscreenHistoryPushed = true;
    } catch (_) {
      state.fullscreenHistoryPushed = false;
    }

    // Minta Native Fullscreen API bila didukung browser (tetap bekerja tanpa error di iOS)
    try {
      var docEl = document.documentElement;
      if (docEl && docEl.requestFullscreen && !document.fullscreenElement) {
        var p = docEl.requestFullscreen();
        if (p && typeof p.catch === "function") p.catch(function () {});
      }
    } catch (_) {}
  }

  function exitCardFullscreen(fromPopstate) {
    if (!state.isFullscreen) return;
    state.isFullscreen = false;
    syncFullscreenUi();

    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        var p = document.exitFullscreen();
        if (p && typeof p.catch === "function") p.catch(function () {});
      }
    } catch (_) {}

    if (!fromPopstate && state.fullscreenHistoryPushed) {
      state.fullscreenHistoryPushed = false;
      try {
        if (window.history.state && window.history.state.pkCardFullscreen) {
          window.history.back();
        }
      } catch (_) {}
    } else {
      state.fullscreenHistoryPushed = false;
    }
  }

  function toggleCardFullscreen() {
    if (state.isFullscreen) {
      exitCardFullscreen(false);
    } else {
      enterCardFullscreen();
    }
  }

  function bindUiEvents() {
    var btnTheme = byId("btnToggleTheme");
    if (btnTheme) {
      btnTheme.addEventListener("click", function () {
        var cur = document.documentElement.getAttribute("data-theme") || "light";
        var next = cur === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        try {
          localStorage.setItem("pk_student_theme_v1", next);
          localStorage.setItem("pk_theme", next);
        } catch (_) {}
        syncThemeUi();
      });
    }

    var btnFullscreen = byId("btnToggleFullscreen");
    if (btnFullscreen) {
      btnFullscreen.addEventListener("click", toggleCardFullscreen);
    }

    var btnExitFloat = byId("btnExitFullscreenFloat");
    if (btnExitFloat) {
      btnExitFloat.addEventListener("click", function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        exitCardFullscreen(false);
      });
    }

    var lastFsTapTime = 0;
    function handleFullscreenScreenTap(e) {
      if (!state.isFullscreen) return;
      var target = e && e.target;
      if (!target || !target.closest) return;
      if (target.closest("#btnToggleFullscreen") || target.closest("#btnExitFullscreenFloat")) {
        return;
      }
      var now = Date.now();
      if (now - lastFsTapTime < 180) return;
      lastFsTapTime = now;
      revealFullscreenExitButton(2800);
    }

    document.addEventListener("pointerup", handleFullscreenScreenTap);
    document.addEventListener("click", handleFullscreenScreenTap);

    window.addEventListener("popstate", function () {
      if (state.isFullscreen) {
        exitCardFullscreen(true);
      }
    });

    document.addEventListener("fullscreenchange", function () {
      if (!document.fullscreenElement && state.isFullscreen) {
        // Jika pengguna keluar dari native fullscreen lewat gesture sistem, tetap keluar bersih
        exitCardFullscreen(false);
      } else if (state.isFullscreen) {
        requestAnimationFrame(fitAnnouncementCardToViewport);
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e && e.key === "Escape" && state.isFullscreen) {
        exitCardFullscreen(false);
      }
    });

    window.addEventListener("resize", function () {
      if (state.isFullscreen) {
        fitAnnouncementCardToViewport();
      }
    });

    window.addEventListener("orientationchange", function () {
      if (state.isFullscreen) {
        setTimeout(fitAnnouncementCardToViewport, 120);
      }
    });

    ["annLogoImg", "annSignStempel", "annSignTtd"].forEach(function (imgId) {
      var imgEl = byId(imgId);
      if (imgEl) {
        imgEl.addEventListener("load", function () {
          if (state.isFullscreen) {
            fitAnnouncementCardToViewport();
          }
        });
      }
    });

    var btnNavPengumuman = byId("btnNavPengumuman");
    if (btnNavPengumuman) {
      btnNavPengumuman.addEventListener("click", function () {
        switchStudentPage("pengumuman");
      });
    }

    var btnDownloadSkl = byId("btnDownloadSkl");
    if (btnDownloadSkl) {
      btnDownloadSkl.addEventListener("click", function () {
        if (btnDownloadSkl.disabled || !state.sklEnabled) return;
        switchStudentPage("skl");
      });
    }

    var btnDownloadTranskrip = byId("btnDownloadTranskrip");
    if (btnDownloadTranskrip) {
      btnDownloadTranskrip.addEventListener("click", function () {
        if (btnDownloadTranskrip.disabled || !state.transkripEnabled) return;
        switchStudentPage("transkrip");
      });
    }

    var btnBackFromSkl = byId("btnBackFromSkl");
    if (btnBackFromSkl) {
      btnBackFromSkl.addEventListener("click", function () {
        switchStudentPage("pengumuman");
      });
    }

    var btnBackFromTranskrip = byId("btnBackFromTranskrip");
    if (btnBackFromTranskrip) {
      btnBackFromTranskrip.addEventListener("click", function () {
        switchStudentPage("pengumuman");
      });
    }

    var btnBackFromSklDriveMissing = byId("btnBackFromSklDriveMissing");
    if (btnBackFromSklDriveMissing) {
      btnBackFromSklDriveMissing.addEventListener("click", function () {
        switchStudentPage("pengumuman");
      });
    }

    var btnBackFromTranskripDriveMissing = byId("btnBackFromTranskripDriveMissing");
    if (btnBackFromTranskripDriveMissing) {
      btnBackFromTranskripDriveMissing.addEventListener("click", function () {
        switchStudentPage("pengumuman");
      });
    }

    var btnPrintSkl = byId("btnPrintSkl");
    var btnDownloadSklPdf = byId("btnDownloadSklPdf");
    if (btnPrintSkl) {
      btnPrintSkl.addEventListener("click", function () { printOrDownloadDocument("skl"); });
    }
    if (btnDownloadSklPdf) {
      btnDownloadSklPdf.addEventListener("click", function () { printOrDownloadDocument("skl"); });
    }

    var btnPrintTranskrip = byId("btnPrintTranskrip");
    var btnDownloadTranskripPdf = byId("btnDownloadTranskripPdf");
    if (btnPrintTranskrip) {
      btnPrintTranskrip.addEventListener("click", function () { printOrDownloadDocument("transkrip"); });
    }
    if (btnDownloadTranskripPdf) {
      btnDownloadTranskripPdf.addEventListener("click", function () { printOrDownloadDocument("transkrip"); });
    }

    var btnLogout = byId("btnLogout");
    var modal = byId("logoutConfirmModal");
    var btnCancelLogout = byId("btnCancelLogout");
    var btnConfirmLogout = byId("btnConfirmLogout");

    if (btnLogout && modal) {
      btnLogout.addEventListener("click", function () {
        modal.classList.remove("hidden");
      });
    }

    if (btnCancelLogout && modal) {
      btnCancelLogout.addEventListener("click", function () {
        modal.classList.add("hidden");
      });
    }

    if (modal) {
      modal.addEventListener("click", function (e) {
        if (e.target === modal) modal.classList.add("hidden");
      });
    }

    if (btnConfirmLogout) {
      btnConfirmLogout.addEventListener("click", function () {
        var kode = (state.sekolah && (state.sekolah.kode_akses || state.sekolah.access_code)) || "";
        var clearKeys = SESSION_KEYS.concat(["pk_active_session_v1"]);
        clearKeys.forEach(function (k) {
          try { sessionStorage.removeItem(k); } catch (_) {}
          try { localStorage.removeItem(k); } catch (_) {}
        });
        window.location.href = kode ? "index.html?kode=" + encodeURIComponent(kode) : "index.html";
      });
    }

    var btnClosePreview = byId("btnClosePreview");
    if (btnClosePreview) {
      btnClosePreview.addEventListener("click", function () {
        if (window.opener) {
          window.close();
        } else {
          window.location.href = "admin-dashboard.html";
        }
      });
    }

    window.addEventListener("storage", function (e) {
      if (!e || !e.key) return;
      if (SESSION_KEYS.indexOf(e.key) !== -1 || PREVIEW_KEYS.indexOf(e.key) !== -1) {
        var reloaded = loadStoredPayload();
        if (reloaded && reloaded.payload) {
          hydrateState(reloaded.payload, reloaded.isPreview);
          renderAll(false);
        }
      }
    });
  }

  /* ========================================================================
     7. INISIALISASI DATA SESI SISWA / PRATINJAU ADMIN (ANTI-BLANK)
     ======================================================================== */
  function looksLikeStudentPayload(obj) {
    if (!obj || typeof obj !== "object") return false;
    if (obj.siswa || obj.student || obj.data_siswa || obj.sampleStudent) return true;
    if (obj.nama_siswa || obj.status_lulus || obj.nisn || obj.nis) return true;
    if ((obj.pengaturan || obj.docConfig || obj.redaksi) && (obj.sekolah || obj.school)) return true;
    return false;
  }

  function scanStorageForPayload(storageObj) {
    if (!storageObj) return null;
    try {
      for (var i = 0; i < storageObj.length; i++) {
        var key = storageObj.key(i);
        if (!key || key === "pk_active_session_v1") continue;
        var val = storageObj.getItem(key);
        if (!val || val.charAt(0) !== "{") continue;
        try {
          var parsed = JSON.parse(val);
          if (looksLikeStudentPayload(parsed)) {
            return parsed;
          }
        } catch (_) {}
      }
    } catch (_) {}
    return null;
  }

  function loadStoredPayload() {
    var params = new URLSearchParams(window.location.search);
    var isPreview = params.get("preview") === "1";

    if (isPreview) {
      for (var i = 0; i < PREVIEW_KEYS.length; i++) {
        try {
          var rawPrev = sessionStorage.getItem(PREVIEW_KEYS[i]) || localStorage.getItem(PREVIEW_KEYS[i]);
          if (rawPrev) {
            return { payload: JSON.parse(rawPrev), isPreview: true };
          }
        } catch (_) {}
      }
    }

    if (window.NetQueue && typeof window.NetQueue.getCachedStudentResult === "function") {
      try {
        var netCached = window.NetQueue.getCachedStudentResult();
        if (netCached && looksLikeStudentPayload(netCached)) {
          return { payload: netCached, isPreview: isPreview };
        }
      } catch (_) {}
    }

    for (var j = 0; j < SESSION_KEYS.length; j++) {
      try {
        var rawSess = sessionStorage.getItem(SESSION_KEYS[j]) || localStorage.getItem(SESSION_KEYS[j]);
        if (rawSess) {
          var parsedSess = JSON.parse(rawSess);
          if (looksLikeStudentPayload(parsedSess)) {
            return { payload: parsedSess, isPreview: isPreview };
          }
        }
      } catch (_) {}
    }

    var scannedSession = scanStorageForPayload(window.sessionStorage);
    if (scannedSession) {
      return { payload: scannedSession, isPreview: isPreview };
    }

    var scannedLocal = scanStorageForPayload(window.localStorage);
    if (scannedLocal) {
      return { payload: scannedLocal, isPreview: isPreview };
    }

    if (isPreview) {
      return {
        isPreview: true,
        payload: {
          sekolah: { nama_sekolah: "CONTOH SEKOLAH", kode_akses: "DEMO" },
          tahun_ajaran: { nama: "2025/2026" },
          pengaturan: {
            tahun_ajaran: "2025/2026",
            config_cetak: {
              komponen_pengumuman: {
                pengumuman_kelulusan: true,
                download_skl: true,
                download_transkrip: true
              }
            }
          },
          siswa: {
            nama_siswa: "PESERTA DIDIK CONTOH",
            nis: "232410001",
            nisn: "0081234567",
            rombel_nama: "XII IPA 1",
            status_lulus: "LULUS",
            data_nilai: [
              { mapel: "Pendidikan Agama dan Budi Pekerti", nilai: 90 },
              { mapel: "Pendidikan Pancasila", nilai: 88 },
              { mapel: "Bahasa Indonesia", nilai: 89 },
              { mapel: "Matematika", nilai: 87 },
              { mapel: "Bahasa Inggris", nilai: 91 }
            ]
          }
        }
      };
    }

    return null;
  }

  function hydrateState(payload, isPreview) {
    state.session = payload;
    state.isPreview = Boolean(isPreview);

    // Dukung format payload dari admin-dashboard.js (pk_admin_preview_payload)
    if (payload && (payload.sampleStudent || payload.docConfig || payload.redaksi)) {
      var sample = payload.sampleStudent || payload.siswa || {};
      state.siswa = Object.assign({}, sample, {
        data_nilai: sample.data_nilai || sample.grades || sample.nilai || []
      });
      state.sekolah = payload.school || payload.sekolah || {};
      state.tahunAjaran = payload.academicYear || payload.tahun_ajaran || {};
      state.pengaturan = Object.assign({}, payload.pengaturan || {}, {
        aset_grafis: payload.assets || (payload.pengaturan && payload.pengaturan.aset_grafis) || {},
        template_redaksi: payload.redaksi || (payload.pengaturan && payload.pengaturan.template_redaksi) || {},
        config_cetak: payload.docConfig || (payload.pengaturan && payload.pengaturan.config_cetak) || {}
      });
      return;
    }

    // Format payload standar dari index.js / Supabase RPC cek_kelulusan_siswa
    state.siswa = payload.siswa || payload.student || payload.data_siswa || payload;
    state.sekolah = payload.sekolah || payload.school || {};
    state.tahunAjaran = payload.tahun_ajaran || payload.academic_year || {};
    state.pengaturan = payload.pengaturan || payload.settings || payload.pengaturan_pengumuman || {};
  }

  function renderAll(withCelebration) {
    var topbar = byId("topbar");
    var emptyState = byId("emptyState");
    var mainContent = byId("mainContent");
    var fixedFooter = byId("pkFixedFooter");
    var previewBanner = byId("previewBanner");

    if (!state.session) {
      if (emptyState) emptyState.classList.remove("hidden");
      if (topbar) topbar.classList.add("hidden");
      if (mainContent) mainContent.classList.add("hidden");
      if (fixedFooter) fixedFooter.classList.add("hidden");
      return;
    }

    if (emptyState) emptyState.classList.add("hidden");
    if (topbar) topbar.classList.remove("hidden");
    if (mainContent) mainContent.classList.remove("hidden");
    if (fixedFooter) fixedFooter.classList.remove("hidden");
    if (previewBanner) previewBanner.classList.toggle("hidden", !state.isPreview);

    var pg = state.pengaturan || {};
    var red = pg.template_redaksi || pg.redaksi || {};
    var annRed = red.ann || {};
    var cfg = pg.config_cetak || pg.print_config || {};
    var aset = pg.aset_grafis || pg.assets || {};

    // 1. Sinkronisasi Logo dari Admin Dashboard (Header, Kartu Pengumuman, Kop)
    var logoUrls = applySchoolLogos(aset, pg, state.sekolah, annRed.tampil_logo);

    // 2. Variabel Dinamis & Nilai
    var vars = buildTemplateVars();
    var grades = extractGradesArray(state.siswa.data_nilai || state.siswa.grades || state.siswa.nilai);
    var stats = computeGradeStats(grades);

    // 3. Render Ketiga Halaman (termasuk resolusi link Drive SKL & Transkrip per NIS)
    renderAnnouncementCard(vars);
    renderOfficialDocument("skl", vars, grades, stats, logoUrls);
    renderOfficialDocument("transkrip", vars, grades, stats, logoUrls);

    // 4. Evaluasi Status Tombol SKL & Transkrip (Aktif / Disable) & Tampilkan Halaman Default
    evaluateDocumentAccess(pg, red, cfg);

    // 5. Konfeti ringan bila LULUS
    if (withCelebration !== false) {
      triggerLightConfetti(vars.status_lulus);
    }
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;
    window.__PK_PENGUMUMAN_READY__ = true;

    syncThemeUi();
    bindUiEvents();

    var loaded = loadStoredPayload();
    if (loaded && loaded.payload) {
      hydrateState(loaded.payload, loaded.isPreview);
    }
    renderAll(true);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
