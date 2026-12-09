/**
 * ============================================================================
 * FILE: js/admin-dashboard.js
 * APLIKASI: Pengumuman Kelulusan Multi-Sekolah & Multi-Tahun Ajaran
 * DESKRIPSI:
 *   Logika terpadu Panel Admin Sekolah (admin-dashboard.html):
 *   1. Validasi sesi & isolasi data sekolah (role: admin_sekolah & mode dev).
 *   2. Dashboard Ringkasan: jam realtime WIB/WITA/WIT, hitung mundur jadwal,
 *      diagram Pie 3D statistik cek lulus, 4 kartu ringkasan, dan log realtime
 *      (lengkap dengan pencarian, paginasi, & sinkronisasi otomatis berkala).
 *   3. Manajemen Kode Akses Sekolah (6 karakter) di desktop & mobile + cooldown.
 *   4. Setting Jadwal buka/tutup (presisi zona waktu WIB/WITA/WIT ke UTC).
 *   5. Editor Redaksi lengkap (Kartu Pengumuman, SKL, Transkrip Nilai) &
 *      upload/kompresi otomatis 5 aset gambar (Kop, Logo Sekolah, Logo Daerah,
 *      Stempel Transparan, TTD Kepala Sekolah).
 *   6. Manajemen Rombel & Siswa: download template Excel/CSV, upload batch,
 *      pencarian, filter rombel, sorting 14 kolom, paginasi, tambah/edit/hapus,
 *      dan aktivasi/nonaktifkan akun siswa.
 *   7. Pengaturan Kertas/Tata Letak Dokumen, link eksternal dinamis, dan
 *      Live Preview realtime untuk 3 dokumen (Kartu Pengumuman, SKL, Transkrip).
 * ============================================================================
 */

(function () {
  'use strict';

  // ==========================================================================
  // 1. KONSTANTA & KONFIGURASI DEFAULT
  // ==========================================================================

  const THEME_STORAGE_KEY = 'pk_admin_theme';
  const CODE_COOLDOWN_MS = 5 * 60 * 1000; // Jeda keamanan 5 menit antar perubahan kode akses
  const DASHBOARD_AUTO_REFRESH_MS = 20 * 1000; // Sinkronisasi log realtime setiap 20 detik

  const TZ_OFFSETS = {
    WIB: '+07:00',
    WITA: '+08:00',
    WIT: '+09:00'
  };

  const TZ_IANA = {
    WIB: 'Asia/Jakarta',
    WITA: 'Asia/Makassar',
    WIT: 'Asia/Jayapura'
  };

  const PAPER_SIZES = {
    A4: { label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297 },
    F4: { label: 'F4 / Folio (215 × 330 mm)', widthMm: 215, heightMm: 330 },
    Letter: { label: 'Letter (216 × 279 mm)', widthMm: 216, heightMm: 279 }
  };

  const ASSET_PRESETS = {
    kop: {
      label: 'Kop Sekolah',
      maxWidth: 1200,
      maxHeight: 360,
      maxKB: 100,
      preserveAlpha: false,
      mimeType: 'image/webp',
      defaultInfo: 'Belum ada gambar kop.'
    },
    logo_sekolah: {
      label: 'Logo Sekolah',
      maxWidth: 240,
      maxHeight: 240,
      maxKB: 40,
      preserveAlpha: true,
      mimeType: 'image/png',
      defaultInfo: 'Default memakai ikon topi wisuda.'
    },
    logo_daerah: {
      label: 'Logo Kab / Prov / Dinas',
      maxWidth: 240,
      maxHeight: 240,
      maxKB: 40,
      preserveAlpha: true,
      mimeType: 'image/png',
      defaultInfo: 'Opsional untuk kop 2 logo.'
    },
    stempel: {
      label: 'Stempel Sekolah',
      maxWidth: 260,
      maxHeight: 260,
      maxKB: 40,
      preserveAlpha: true,
      mimeType: 'image/png',
      defaultInfo: 'Gunakan PNG transparan.'
    },
    ttd_ks: {
      label: 'TTD Kepala Sekolah',
      maxWidth: 320,
      maxHeight: 180,
      maxKB: 40,
      preserveAlpha: true,
      mimeType: 'image/png',
      defaultInfo: 'Gunakan PNG transparan.'
    }
  };

  const TAB_META = {
    'tab-dashboard': {
      title: 'Dashboard Ringkasan',
      sub: 'Pemantauan pengumuman kelulusan realtime.'
    },
    'tab-jadwal': {
      title: 'Setting Jadwal Pengumuman',
      sub: 'Atur tanggal, jam buka/tutup, zona waktu, dan tautan portal siswa.'
    },
    'tab-redaksi': {
      title: 'Redaksi & Logo Sekolah',
      sub: 'Kustomisasi kartu pengumuman, redaksi SKL, transkrip nilai, dan aset gambar.'
    },
    'tab-siswa': {
      title: 'Rombel & Data Siswa',
      sub: 'Kelola rombel, impor template Excel/CSV, status kelulusan, dan akun siswa.'
    },
    'tab-dokumen': {
      title: 'Pengaturan Dokumen & Pratinjau',
      sub: 'Atur ukuran kertas, margin, tata letak cetak, link unduhan, dan live preview.'
    }
  };

  function createDefaultAssets() {
    return {
      kop: { url: '', width: 0, height: 0, size_kb: 0 },
      logo_sekolah: { url: '', width: 0, height: 0, size_kb: 0 },
      logo_daerah: { url: '', width: 0, height: 0, size_kb: 0 },
      stempel: { url: '', width: 0, height: 0, size_kb: 0 },
      ttd_ks: { url: '', width: 0, height: 0, size_kb: 0 }
    };
  }

  function createDefaultRedaksi(school) {
    const namaSekolah = (school && (school.name || school.nama_sekolah)) || 'SMA NEGERI 1 NUSANTARA';
    const jenjang = ((school && school.jenjang) || 'SMA').toUpperCase();
    const dinas =
      jenjang === 'SMA' || jenjang === 'SMK'
        ? 'PEMERINTAH PROVINSI\nDINAS PENDIDIKAN DAN KEBUDAYAAN'
        : 'PEMERINTAH KABUPATEN / KOTA\nDINAS PENDIDIKAN DAN KEBUDAYAAN';

    const tglDefault = formatIndoLongDate(new Date(), 'WIB');

    return {
      ann: {
        judul: 'PENGUMUMAN KELULUSAN',
        label_dinyatakan: 'Dinyatakan:',
        paragraf_awal:
          'Berdasarkan hasil rapat pleno dewan guru {{nama_sekolah}} tentang penetapan kelulusan peserta didik Tahun Ajaran {{tahun_ajaran}}, dengan ini menerangkan bahwa:',
        bio_fields: ['nama', 'nis_nisn', 'ttl', 'rombel'],
        kata_lulus:
          'Selamat! Anda dinyatakan LULUS. Silakan mengunduh Surat Keterangan Kelulusan (SKL) dan Transkrip Nilai melalui tombol di bawah ini.',
        kata_tidak:
          'Tetap semangat. Silakan menghubungi pihak sekolah / wali kelas untuk informasi tindak lanjut.',
        tampil_ket: false,
        ket_tambahan: '',
        tampil_logo: true,
        tampil_pengesahan: true,
        tampil_kota_tgl: true,
        tampil_jabatan: true,
        tampil_ttd: true,
        tampil_stempel: true,
        tampil_nama_ks: true,
        tampil_nip_ks: true,
        nama_ks: 'Drs. H. Ahmad Fauzi, M.Pd.',
        nip_ks: '19720514 199802 1 002',
        jabatan_ks: 'Kepala Sekolah',
        kota: 'Kota Pendidikan',
        tgl: tglDefault,
        tampil_btn_skl: true,
        tampil_btn_transkrip: true,
        tampil_btn_custom: false,
        custom_btn_label: 'Download Berkas Kelulusan',
        custom_btn_url: ''
      },
      skl: {
        pakai_kop: 'kop_teks_logo',
        judul: 'SURAT KETERANGAN KELULUSAN',
        kop_teks: `${dinas}\n${namaSekolah.toUpperCase()}\nAlamat: Jl. Pendidikan No. 1, Telp. (021) 555-0123`,
        nomor: '421.3/105/{{tahun_ajaran}}',
        p1a: 'Yang bertanda tangan di bawah ini Kepala {{nama_sekolah}} menerangkan bahwa:',
        p1b: 'Berdasarkan kriteria kelulusan peserta didik Tahun Ajaran {{tahun_ajaran}}, dengan ini menyatakan data peserta didik berikut:',
        bio_fields: ['nama', 'nis', 'nisn', 'rombel', 'jurusan', 'status_lulus'],
        p2a: 'Dinyatakan {{status_lulus}} dari satuan pendidikan pada Tahun Ajaran {{tahun_ajaran}}.',
        p2b: 'Surat Keterangan Kelulusan ini berlaku sementara sampai diterbitkannya Ijazah asli.',
        penutup: 'Demikian surat keterangan ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',
        kata_lulus: 'SELAMAT! Anda dinyatakan LULUS. Teruslah berkarya dan raih cita-cita terbaik.',
        kata_tidak:
          'Tetap semangat. Silakan menghubungi wali kelas atau bagian kurikulum sekolah untuk informasi tindak lanjut.',
        nama_ks: 'Drs. H. Ahmad Fauzi, M.Pd.',
        nip_ks: '19720514 199802 1 002',
        jabatan_ks: 'Kepala Sekolah',
        kota: 'Kota Pendidikan',
        tgl: tglDefault
      },
      transkrip: {
        judul: 'TRANSKRIP NILAI KELULUSAN',
        nomor: '421.3/TRN/{{tahun_ajaran}}',
        pembuka:
          'Yang bertanda tangan di bawah ini, {{jabatan_ks}} {{nama_sekolah}}, menerangkan daftar nilai hasil belajar peserta didik Tahun Ajaran {{tahun_ajaran}} sebagai berikut:',
        bio_fields: ['nama', 'nis', 'nisn', 'ttl', 'rombel', 'jurusan'],
        catatan_kkm: 'Kriteria Ketuntasan Minimal (KKM) satuan pendidikan adalah 75,00.',
        penutup: 'Demikian transkrip nilai ini diterbitkan sebagai lampiran resmi kelulusan peserta didik.',
        nama_ks: 'Drs. H. Ahmad Fauzi, M.Pd.',
        nip_ks: '19720514 199802 1 002',
        jabatan_ks: 'Kepala Sekolah',
        kota: 'Kota Pendidikan',
        tgl: tglDefault
      }
    };
  }

  function createDefaultDocConfig() {
    return {
      komponen_pengumuman: {
        pengumuman_kelulusan: true,
        download_skl: true,
        download_transkrip: true
      },
      drive_links: {
        skl: {},
        transkrip: {},
        skl_file_name: '',
        skl_updated_at: '',
        transkrip_file_name: '',
        transkrip_updated_at: '',
        file_name: '',
        updated_at: ''
      },
      ann: {
        orientasi: 'portrait',
        tema: 'blue-teal',
        format: 'jpg'
      },
      skl: {
        kertas: 'A4',
        font: 11.5,
        margin_top: 15,
        margin_bottom: 15,
        margin_left: 18,
        margin_right: 18,
        posisi_logo: 'kiri_kanan',
        posisi_ttd: 'kanan',
        tampil_kop: true,
        stempel: true,
        tampil_nilai: false,
        mode_dl: 'print_client',
        link_umum: '',
        extra_links: []
      },
      transkrip: {
        kertas: 'A4',
        font: 11,
        font_tabel: 9.5,
        desimal: 2,
        margin_top: 14,
        margin_bottom: 14,
        margin_left: 16,
        margin_right: 16,
        posisi_logo: 'kiri_kanan',
        posisi_ttd: 'kanan',
        tampil_kop: true,
        stempel: true,
        tampil_jumlah: true,
        tampil_rata: true,
        tampil_predikat: false
      }
    };
  }

  // ==========================================================================
  // 2. STATE APLIKASI TERPUSAT
  // ==========================================================================

  const state = {
    sb: null,
    session: null,
    school: null,
    academicYear: null,
    settingRow: null,
    rombels: [],
    students: [],
    dbSchema: {
      schoolTable: 'schools',
      taTable: 'academic_years',
      settingTable: 'announcement_settings',
      rombelTable: 'rombels',
      studentTable: 'students',
      schoolCol: 'school_id',
      taCol: 'academic_year_id',
      rombelNameCol: 'name',
      studentNameCol: 'nama',
      passwordCol: 'password',
      gradesCol: 'grades'
    },
    lastLoadDiagnostic: '',
    driveValidationReport: null,
    isSaving: false,
    isRefreshingCheckLog: false,
    lastFocusedEditorEl: null,
    clockTimerId: null,
    codeCooldownTimerId: null,
    autoRefreshTimerId: null,
    activeTab: 'tab-dashboard',
    // State tabel log realtime cek kelulusan
    checkLogSearchQuery: '',
    checkLogPageSize: 10,
    checkLogCurrentPage: 1,
    // State tabel siswa
    siswaFilterRombel: '',
    siswaSearchQuery: '',
    siswaSortCol: 'no',
    siswaSortDir: 'asc',
    siswaPageSize: 20,
    siswaCurrentPage: 1,
    selectedStudentIds: new Set(),
    // State konfigurasi
    jadwal: {
      tgl_buka: '',
      jam_buka: '',
      zona: 'WIB',
      tgl_tutup: '',
      jam_tutup: ''
    },
    assets: createDefaultAssets(),
    redaksi: createDefaultRedaksi(null),
    docConfig: createDefaultDocConfig()
  };

  // ==========================================================================
  // 3. UTILITAS UMUM, KEAMANAN HTML, ZONA WAKTU & SUPABASE HELPER
  // ==========================================================================

  function getSb() {
    if (state.sb) return state.sb;
    if (window.AppConfig && typeof window.AppConfig.getSupabaseClient === 'function') {
      state.sb = window.AppConfig.getSupabaseClient();
    } else if (window.supabaseClient) {
      state.sb = window.supabaseClient;
    } else if (window.sb) {
      state.sb = window.sb;
    }
    if (!state.sb) {
      throw new Error('Koneksi Supabase belum siap. Muat ulang halaman.');
    }
    return state.sb;
  }

  async function runQueued(taskFn, label = 'Memproses') {
    if (window.NetQueue && typeof window.NetQueue.run === 'function') {
      return window.NetQueue.run(taskFn, { label });
    }
    if (window.NetQueue && typeof window.NetQueue.enqueue === 'function') {
      return window.NetQueue.enqueue(taskFn, { label });
    }
    return taskFn();
  }

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, type = 'info') {
    if (window.AppConfig && typeof window.AppConfig.showToast === 'function') {
      window.AppConfig.showToast(message);
      return;
    }
    let el = document.getElementById('app-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'app-toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.dataset.type = type;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function $(id) {
    return document.getElementById(id);
  }

  function setText(id, val) {
    const el = $(id);
    if (el) el.textContent = val ?? '';
  }

  function setVal(id, val) {
    const el = $(id);
    if (el) el.value = val ?? '';
  }

  function getVal(id) {
    const el = $(id);
    return el ? el.value : '';
  }

  function setChecked(id, flag) {
    const el = $(id);
    if (el) el.checked = Boolean(flag);
  }

  function isChecked(id) {
    const el = $(id);
    return el ? Boolean(el.checked) : false;
  }

  function mergeDeep(target, source) {
    const out = Array.isArray(target) ? [...target] : { ...target };
    if (!source || typeof source !== 'object') return out;
    Object.keys(source).forEach((key) => {
      const srcVal = source[key];
      const tgtVal = out[key];
      if (
        srcVal &&
        typeof srcVal === 'object' &&
        !Array.isArray(srcVal) &&
        tgtVal &&
        typeof tgtVal === 'object' &&
        !Array.isArray(tgtVal)
      ) {
        out[key] = mergeDeep(tgtVal, srcVal);
      } else if (srcVal !== undefined && srcVal !== null) {
        out[key] = srcVal;
      }
    });
    return out;
  }

  function formatIndoLongDate(dateObj, tz) {
    const timeZone = TZ_IANA[tz] || 'Asia/Jakarta';
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone
      }).format(dateObj);
    } catch (_) {
      return dateObj.toISOString().slice(0, 10);
    }
  }

  function formatIndoFullDateWithDay(dateObj, tz) {
    const timeZone = TZ_IANA[tz] || 'Asia/Jakarta';
    try {
      const parts = new Intl.DateTimeFormat('id-ID', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        timeZone
      }).formatToParts(dateObj);
      const getPart = (t) => (parts.find((p) => p.type === t) || {}).value || '';
      const weekday = getPart('weekday');
      const day = getPart('day');
      const month = getPart('month');
      const year = getPart('year');
      if (weekday && day && month && year) {
        return `${weekday}, ${day} ${month} ${year}`;
      }
      return new Intl.DateTimeFormat('id-ID', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        timeZone
      }).format(dateObj);
    } catch (_) {
      return dateObj.toDateString();
    }
  }

  function formatIndoTimeOnly(dateObj, tz) {
    const timeZone = TZ_IANA[tz] || 'Asia/Jakarta';
    try {
      const parts = new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        timeZone
      }).formatToParts(dateObj);
      const hh = ((parts.find((p) => p.type === 'hour') || {}).value || '00').padStart(2, '0');
      const mm = ((parts.find((p) => p.type === 'minute') || {}).value || '00').padStart(2, '0');
      const ss = ((parts.find((p) => p.type === 'second') || {}).value || '00').padStart(2, '0');
      return `${hh}:${mm}:${ss}`;
    } catch (_) {
      return dateObj.toTimeString().slice(0, 8);
    }
  }

  function formatIndoScheduleSummary(dateStr, timeStr, tz) {
    if (!dateStr || !timeStr) return '-';
    const iso = buildIsoFromDateTimeZone(dateStr, timeStr, tz);
    if (!iso) return '-';
    const d = new Date(iso);
    const timeZone = TZ_IANA[tz] || 'Asia/Jakarta';
    try {
      const formattedDate = new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone
      }).format(d);
      return `${formattedDate}, ${timeStr} ${tz || 'WIB'}`;
    } catch (_) {
      return `${dateStr}, ${timeStr} ${tz || 'WIB'}`;
    }
  }

  function formatIndoTimestampLog(isoStr, tz) {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '-';
    const zone = tz || state.jadwal.zona || 'WIB';
    const timeZone = TZ_IANA[zone] || 'Asia/Jakarta';
    try {
      const datePart = new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone
      }).format(d);
      const timePart = formatIndoTimeOnly(d, zone);
      return `${datePart}, ${timePart} ${zone}`;
    } catch (_) {
      return `${d.toLocaleString('id-ID')} ${zone}`;
    }
  }

  function formatCheckTimestampShort(isoStr, tz) {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '-';
    const zone = tz || state.jadwal.zona || 'WIB';
    const timeZone = TZ_IANA[zone] || 'Asia/Jakarta';
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone
      }).formatToParts(d);
      const getP = (t) => (parts.find((p) => p.type === t) || {}).value || '';
      const dd = getP('day').padStart(2, '0');
      const mm = getP('month').padStart(2, '0');
      const yyyy = getP('year');
      let hh = getP('hour');
      if (hh === '24') hh = '00';
      hh = hh.padStart(2, '0');
      const min = getP('minute').padStart(2, '0');
      if (dd && mm && yyyy && hh && min) {
        return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
      }
    } catch (_) {}
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function buildIsoFromDateTimeZone(dateStr, timeStr, tz) {
    if (!dateStr || !timeStr) return null;
    const offset = TZ_OFFSETS[tz] || '+07:00';
    const cleanTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
    const d = new Date(`${dateStr}T${cleanTime}${offset}`);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString();
  }

  function splitIsoToDateTimeZone(isoStr, tz) {
    if (!isoStr) return { date: '', time: '' };
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return { date: '', time: '' };
    const timeZone = TZ_IANA[tz] || 'Asia/Jakarta';
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone
      }).formatToParts(d);
      const getP = (t) => (parts.find((p) => p.type === t) || {}).value || '';
      const yyyy = getP('year');
      const mm = getP('month');
      const dd = getP('day');
      let hh = getP('hour');
      if (hh === '24') hh = '00';
      const min = getP('minute');
      return {
        date: yyyy && mm && dd ? `${yyyy}-${mm}-${dd}` : '',
        time: hh && min ? `${hh.padStart(2, '0')}:${min.padStart(2, '0')}` : ''
      };
    } catch (_) {
      return {
        date: d.toISOString().slice(0, 10),
        time: d.toISOString().slice(11, 16)
      };
    }
  }

  function generateRandomCode(len = 6) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  function isValidHttpUrl(str) {
    if (!str) return false;
    try {
      const u = new URL(str);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (_) {
      return false;
    }
  }

  // ==========================================================================
  // 4. TEMA TAMPILAN (LIGHT / DARK)
  // ==========================================================================

  function applyTheme(theme) {
    const normalized = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', normalized);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch (_) {}

    document.querySelectorAll('.theme-pill-btn').forEach((btn) => {
      const isMatch = btn.getAttribute('data-set-theme') === normalized;
      btn.classList.toggle('active', isMatch);
    });

    const mobBtn = $('btn-mob-theme');
    if (mobBtn) {
      mobBtn.innerHTML =
        normalized === 'dark'
          ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg>'
          : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    }

    drawPie3D();
  }

  function initTheme() {
    let saved = 'light';
    try {
      saved = localStorage.getItem(THEME_STORAGE_KEY) || 'light';
    } catch (_) {}
    applyTheme(saved);

    document.querySelectorAll('.theme-pill-btn[data-set-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(btn.getAttribute('data-set-theme'));
      });
    });

    const mobThemeBtn = $('btn-mob-theme');
    if (mobThemeBtn) {
      mobThemeBtn.addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme');
        applyTheme(cur === 'dark' ? 'light' : 'dark');
      });
    }
  }

  // ==========================================================================
  // 5. VALIDASI SESI & PEMUATAN DATA SEKOLAH + TAHUN AJARAN
  // ==========================================================================

  function readLocalSession() {
    if (window.AppAuth && typeof window.AppAuth.getSession === 'function') {
      const s = window.AppAuth.getSession();
      if (s) return s;
    }
    const keys = ['pk_active_session_v1', 'pk_session', 'admin_session'];
    for (let i = 0; i < keys.length; i += 1) {
      try {
        const raw = sessionStorage.getItem(keys[i]) || localStorage.getItem(keys[i]);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (_) {}
    }
    return null;
  }

  async function resolveSessionAndSchool() {
    const sb = getSb();
    let sess = readLocalSession();

    if (!sess) {
      try {
        const { data } = await sb.auth.getSession();
        if (data && data.session && data.session.user) {
          const { data: prof } = await sb
            .from('profiles')
            .select('*')
            .eq('id', data.session.user.id)
            .maybeSingle();
          if (prof) {
            sess = {
              role: prof.role,
              user_id: data.session.user.id,
              email: data.session.user.email,
              school_id: prof.school_id || prof.sekolah_id
            };
          }
        }
      } catch (_) {}
    }

    if (!sess || (sess.role !== 'admin_sekolah' && sess.role !== 'dev')) {
      window.location.href = 'index.html';
      return false;
    }

    state.session = sess;

    const params = new URLSearchParams(window.location.search);
    const paramSchoolId = params.get('school_id') || params.get('sekolah_id');
    const targetSchoolId =
      (sess.role === 'dev' && paramSchoolId) ||
      sess.school_id ||
      sess.sekolah_id ||
      sessionStorage.getItem('dev_selected_school_id');

    if (!targetSchoolId) {
      toast('ID Sekolah tidak ditemukan pada sesi login.', 'error');
      window.location.href = sess.role === 'dev' ? 'dev-dashboard.html' : 'index.html';
      return false;
    }

    if (sess.role === 'dev') {
      const backBtn = $('btn-back-dev');
      if (backBtn) {
        backBtn.classList.remove('hidden');
        backBtn.addEventListener('click', () => {
          window.location.href = 'dev-dashboard.html';
        });
      }
    }

    let schoolRow = null;
    let schoolErr = null;
    for (const tbl of ['schools', 'sekolah']) {
      const res = await runQueued(
        () => sb.from(tbl).select('*').eq('id', targetSchoolId).maybeSingle(),
        'Memuat profil sekolah'
      );
      if (!res.error && res.data) {
        schoolRow = res.data;
        state.dbSchema.schoolTable = tbl;
        break;
      }
      schoolErr = res.error;
    }

    if (!schoolRow) {
      throw new Error(
        schoolErr?.message
          ? `Data sekolah tidak ditemukan (${schoolErr.message}).`
          : 'Data sekolah tidak ditemukan di database.'
      );
    }

    state.school = schoolRow;

    let taRow = null;
    const paramTaId = params.get('ta') || params.get('academic_year_id') || params.get('tahun_ajaran_id');
    let taList = [];

    for (const taTbl of ['academic_years', 'tahun_ajaran']) {
      const resTa = await runQueued(
        () => sb.from(taTbl).select('*'),
        'Memuat tahun ajaran'
      );
      if (!resTa.error && Array.isArray(resTa.data)) {
        taList = resTa.data;
        state.dbSchema.taTable = taTbl;
        break;
      }
    }

    if (taList.length > 0) {
      const sortedTa = taList.slice().sort((a, b) => {
        const actA = a.is_active ? 1 : 0;
        const actB = b.is_active ? 1 : 0;
        if (actA !== actB) return actB - actA;
        return Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0);
      });

      const schoolSpecific = sortedTa.filter(
        (t) =>
          String(t.school_id || '') === String(targetSchoolId) ||
          String(t.sekolah_id || '') === String(targetSchoolId)
      );
      const pool =
        schoolSpecific.length > 0
          ? schoolSpecific
          : sortedTa.filter((t) => !t.school_id && !t.sekolah_id);
      const finalPool = pool.length > 0 ? pool : sortedTa;

      if (paramTaId) {
        taRow = finalPool.find((t) => String(t.id) === String(paramTaId)) || null;
      }
      if (!taRow) {
        taRow = finalPool.find((t) => t.is_active) || finalPool[0];
      }
    }

    state.academicYear = taRow || { id: null, name: '2026/2027', is_active: true };
    state.redaksi = createDefaultRedaksi(state.school);

    renderShellIdentity();
    return true;
  }

  function getSchoolName() {
    if (!state.school) return 'Admin Sekolah';
    return state.school.name || state.school.nama_sekolah || 'Admin Sekolah';
  }

  function getSchoolCode() {
    if (!state.school) return '------';
    return String(state.school.access_code || state.school.kode_akses || '------').toUpperCase();
  }

  function getAcademicYearName() {
    if (!state.academicYear) return '2026/2027';
    return state.academicYear.name || state.academicYear.nama || state.academicYear.year_label || '2026/2027';
  }

  function renderShellIdentity() {
    const schoolName = getSchoolName();
    const code = getSchoolCode();
    const taName = getAcademicYearName();
    const npsn = state.school?.npsn || '';

    setText('sidebar-school-name', schoolName);
    setText('mob-school-name', schoolName);
    setText('sidebar-ta-text', `TA ${taName}`);
    setText('mob-ta-badge', `TA ${taName} • Kode ${code}`);
    setText('sidebar-code-display', code);

    setText('modal-dev-school', npsn ? `${schoolName} (NPSN: ${npsn})` : schoolName);
    setText('modal-dev-ta', `TA ${taName}`);
    setText('modal-dev-code', code);

    const adminName =
      state.session?.name ||
      state.session?.admin_name ||
      (state.session?.role === 'dev' ? 'Developer Mode' : 'Admin Sekolah');
    const initials = adminName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || 'AS';

    setText('sidebar-admin-avatar', initials);
    setText('sidebar-admin-name', adminName);
    setText(
      'sidebar-admin-sub',
      state.session?.role === 'dev'
        ? 'Akses Developer'
        : npsn
        ? `NPSN ${npsn}`
        : 'Administrator'
    );

    updatePortalDirectUrl();
    renderShellLogos();
    updateCodeCooldownUI();
  }

  function updatePortalDirectUrl() {
    const code = getSchoolCode();
    try {
      const url = new URL('index.html', window.location.href);
      if (code && code !== '------') {
        url.searchParams.set('kode', code);
      }
      setVal('portal-direct-url', url.href);
    } catch (_) {
      setVal('portal-direct-url', `index.html?kode=${code}`);
    }
  }

  function renderShellLogos() {
    const logoUrl = state.assets?.logo_sekolah?.url || '';
    const deskCircle = $('sidebar-logo-circle');
    const mobBox = $('mob-logo-box');

    if (deskCircle) {
      if (logoUrl) {
        deskCircle.innerHTML = `<img src="${esc(logoUrl)}" alt="Logo ${esc(getSchoolName())}">`;
      } else {
        deskCircle.innerHTML = `<svg width="84" height="84" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>`;
      }
    }

    if (mobBox) {
      if (logoUrl) {
        mobBox.innerHTML = `<img src="${esc(logoUrl)}" alt="Logo" style="width:100%;height:100%;object-fit:contain;border-radius:50%;">`;
      } else {
        mobBox.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>`;
      }
    }
  }

  // ==========================================================================
  // 6. MANAJEMEN KODE AKSES SEKOLAH (6 KARAKTER + COOLDOWN)
  // ==========================================================================

  function getLastCodeChangeTs() {
    if (!state.school) return 0;
    const dbTs = state.school.access_code_updated_at || state.school.kode_updated_at;
    if (dbTs) {
      const parsed = Date.parse(dbTs);
      if (!Number.isNaN(parsed)) return parsed;
    }
    try {
      const localTs = localStorage.getItem(`pk_code_cd_${state.school.id}`);
      return localTs ? parseInt(localTs, 10) || 0 : 0;
    } catch (_) {
      return 0;
    }
  }

  function updateCodeCooldownUI() {
    const editBtn = $('btn-edit-code');
    const cdBox = $('sidebar-code-cooldown');
    if (!editBtn || !cdBox) return;

    if (state.session?.role === 'dev') {
      editBtn.disabled = false;
      cdBox.classList.add('hidden');
      return;
    }

    const lastTs = getLastCodeChangeTs();
    const remain = lastTs + CODE_COOLDOWN_MS - Date.now();

    if (remain > 0) {
      editBtn.disabled = true;
      const mins = Math.floor(remain / 60000);
      const secs = Math.floor((remain % 60000) / 1000);
      cdBox.textContent = `Jeda ubah kode: ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      cdBox.classList.remove('hidden');

      if (!state.codeCooldownTimerId) {
        state.codeCooldownTimerId = setInterval(() => {
          updateCodeCooldownUI();
        }, 1000);
      }
    } else {
      editBtn.disabled = false;
      cdBox.classList.add('hidden');
      if (state.codeCooldownTimerId) {
        clearInterval(state.codeCooldownTimerId);
        state.codeCooldownTimerId = null;
      }
    }
  }

  async function saveNewAccessCode(rawCode) {
    const code = String(rawCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    if (!/^[A-Z0-9]{6}$/.test(code)) {
      toast('Kode akses harus tepat 6 karakter huruf kapital atau angka.', 'warning');
      return false;
    }

    if (code === getSchoolCode()) {
      toast('Kode akses baru sama dengan kode saat ini.', 'info');
      return false;
    }

    const sb = getSb();
    const saveBtn = $('btn-save-code');
    if (saveBtn) saveBtn.disabled = true;

    try {
      const colName = Object.prototype.hasOwnProperty.call(state.school, 'access_code')
        ? 'access_code'
        : 'kode_akses';

      const { data: existing } = await runQueued(
        () =>
          sb
            .from('schools')
            .select('id')
            .eq(colName, code)
            .neq('id', state.school.id)
            .maybeSingle(),
        'Memeriksa ketersediaan kode akses'
      );

      if (existing) {
        toast('Kode akses sudah digunakan sekolah lain. Pilih kombinasi lain.', 'error');
        return false;
      }

      const nowIso = new Date().toISOString();
      const updatePayload = { [colName]: code };
      if (Object.prototype.hasOwnProperty.call(state.school, 'access_code_updated_at')) {
        updatePayload.access_code_updated_at = nowIso;
      }

      const { error } = await runQueued(
        () => sb.from('schools').update(updatePayload).eq('id', state.school.id),
        'Menyimpan kode akses baru'
      );

      if (error) {
        throw new Error(error.message);
      }

      state.school[colName] = code;
      if (Object.prototype.hasOwnProperty.call(state.school, 'access_code_updated_at')) {
        state.school.access_code_updated_at = nowIso;
      }
      try {
        localStorage.setItem(`pk_code_cd_${state.school.id}`, String(Date.now()));
      } catch (_) {}

      renderShellIdentity();
      toast(`Kode akses sekolah berhasil diperbarui menjadi ${code}.`, 'success');
      return true;
    } catch (err) {
      toast(`Gagal menyimpan kode akses: ${err.message}`, 'error');
      return false;
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  // ==========================================================================
  // 7. PEMUATAN PENGATURAN PENGUMUMAN, ROMBEL, & SISWA DARI SUPABASE
  // ==========================================================================

  function isSchemaMismatchError(err) {
    if (!err) return false;
    const code = String(err.code || '');
    const msg = String(err.message || '').toLowerCase();
    return (
      code === '42P01' ||
      code === '42703' ||
      code === 'PGRST204' ||
      code === 'PGRST205' ||
      msg.includes('does not exist') ||
      msg.includes('schema cache') ||
      msg.includes('could not find the')
    );
  }

  async function queryAdaptiveTable(sb, tableCandidates, schoolId, taId, label) {
    const schoolCols = ['school_id', 'sekolah_id'];
    const taCols = ['academic_year_id', 'tahun_ajaran_id'];
    let lastError = null;

    for (const tbl of tableCandidates) {
      for (const sCol of schoolCols) {
        if (taId) {
          for (const tCol of taCols) {
            const res = await runQueued(
              () => sb.from(tbl).select('*').eq(sCol, schoolId).eq(tCol, taId),
              label
            );
            if (!res.error) {
              const rows = Array.isArray(res.data) ? res.data : [];
              if (rows.length > 0) {
                return {
                  table: tbl,
                  schoolCol: sCol,
                  taCol: tCol,
                  rows,
                  error: null,
                  usedYearFallback: false
                };
              }
              const resAllYear = await runQueued(
                () => sb.from(tbl).select('*').eq(sCol, schoolId),
                label
              );
              if (!resAllYear.error && Array.isArray(resAllYear.data) && resAllYear.data.length > 0) {
                return {
                  table: tbl,
                  schoolCol: sCol,
                  taCol: tCol,
                  rows: resAllYear.data,
                  error: null,
                  usedYearFallback: true
                };
              }
              return {
                table: tbl,
                schoolCol: sCol,
                taCol: tCol,
                rows: [],
                error: null,
                usedYearFallback: false
              };
            }
            lastError = res.error;
            if (!isSchemaMismatchError(res.error)) {
              return {
                table: tbl,
                schoolCol: sCol,
                taCol: tCol,
                rows: [],
                error: res.error,
                usedYearFallback: false
              };
            }
          }
        }

        const resSchoolOnly = await runQueued(
          () => sb.from(tbl).select('*').eq(sCol, schoolId),
          label
        );
        if (!resSchoolOnly.error) {
          const rows = Array.isArray(resSchoolOnly.data) ? resSchoolOnly.data : [];
          const detectedTaCol =
            rows[0] && Object.prototype.hasOwnProperty.call(rows[0], 'tahun_ajaran_id')
              ? 'tahun_ajaran_id'
              : 'academic_year_id';
          return {
            table: tbl,
            schoolCol: sCol,
            taCol: detectedTaCol,
            rows,
            error: null,
            usedYearFallback: false
          };
        }
        lastError = resSchoolOnly.error;
        if (!isSchemaMismatchError(resSchoolOnly.error)) {
          return {
            table: tbl,
            schoolCol: sCol,
            taCol: sCol === 'sekolah_id' ? 'tahun_ajaran_id' : 'academic_year_id',
            rows: [],
            error: resSchoolOnly.error,
            usedYearFallback: false
          };
        }
      }
    }

    return {
      table: tableCandidates[0],
      schoolCol: 'school_id',
      taCol: 'academic_year_id',
      rows: [],
      error: lastError,
      usedYearFallback: false
    };
  }

  function extractCheckedAtTimestamp(row) {
    if (!row || typeof row !== 'object') return null;
    return (
      row.checked_at ||
      row.last_checked_at ||
      row.waktu_cek ||
      row.terakhir_cek ||
      null
    );
  }

  function normalizeStudentRecords(rawStudents, rombelMap) {
    return rawStudents
      .map((s) => {
        const rb =
          s.rombel_id !== null && s.rombel_id !== undefined
            ? rombelMap.get(String(s.rombel_id))
            : null;
        const rombelName =
          (rb && (rb.name || rb.nama_rombel)) || s.rombel_name || s.nama_rombel || s.rombel || '-';
        const jurusanName = (rb && rb.jurusan) || s.jurusan || '-';
        return {
          ...s,
          _rombel_name: rombelName,
          _jurusan_name: jurusanName,
          _nama: s.nama || s.nama_siswa || s.name || '',
          _nis: String(s.nis || ''),
          _nisn: String(s.nisn || ''),
          _tempat_lahir: s.tempat_lahir || '',
          _tanggal_lahir: formatBirthDateDisplay(s.tanggal_lahir),
          _alamat: s.alamat || '',
          _nama_ortu: s.nama_ortu || '',
          _password: s.password || s.token_akses || '',
          _status_lulus: normalizeGraduationStatus(s.status_lulus),
          _keterangan: s.keterangan || '',
          _is_active: s.is_active !== false,
          _checked_at: extractCheckedAtTimestamp(s),
          _grades: s.grades || s.data_nilai || {}
        };
      })
      .sort((a, b) => a._nama.localeCompare(b._nama, 'id', { sensitivity: 'base' }));
  }

  async function loadAllDashboardData(showFeedback = false) {
    const sb = getSb();
    const schoolId = state.school.id;
    const taId = state.academicYear?.id;
    state.lastLoadDiagnostic = '';

    try {
      const [setRes, rombelRes, stuRes] = await Promise.all([
        queryAdaptiveTable(
          sb,
          ['announcement_settings', 'pengaturan_pengumuman'],
          schoolId,
          taId,
          'Memuat pengaturan pengumuman'
        ),
        queryAdaptiveTable(
          sb,
          ['rombels', 'rombel'],
          schoolId,
          taId,
          'Memuat data rombel'
        ),
        queryAdaptiveTable(
          sb,
          ['students', 'siswa_kelulusan'],
          schoolId,
          taId,
          'Memuat data siswa'
        )
      ]);

      state.dbSchema.settingTable = setRes.table;
      state.dbSchema.rombelTable = rombelRes.table;
      state.dbSchema.studentTable = stuRes.table;
      state.dbSchema.schoolCol = stuRes.schoolCol || rombelRes.schoolCol || 'school_id';
      state.dbSchema.taCol = stuRes.taCol || rombelRes.taCol || 'academic_year_id';

      if (!setRes.error && setRes.rows.length > 0) {
        state.settingRow = setRes.rows[0];
        hydrateSettingsFromRow(setRes.rows[0]);
      } else {
        state.settingRow = null;
        hydrateDefaultSettings();
      }

      const rawRombels = Array.isArray(rombelRes.rows) ? rombelRes.rows : [];
      if (rawRombels.length > 0) {
        state.dbSchema.rombelNameCol = Object.prototype.hasOwnProperty.call(rawRombels[0], 'nama_rombel')
          ? 'nama_rombel'
          : 'name';
      } else if (rombelRes.table === 'rombel') {
        state.dbSchema.rombelNameCol = 'nama_rombel';
      }

      state.rombels = rawRombels.slice().sort((a, b) => {
        const na = String(a.name || a.nama_rombel || '');
        const nb = String(b.name || b.nama_rombel || '');
        return na.localeCompare(nb, 'id', { numeric: true, sensitivity: 'base' });
      });

      const rombelMap = new Map();
      state.rombels.forEach((r) => {
        rombelMap.set(String(r.id), r);
      });

      let rawStudents = Array.isArray(stuRes.rows) ? stuRes.rows : [];

      if (
        rawStudents.length === 0 &&
        !stuRes.error &&
        window.AppConfig &&
        typeof window.AppConfig.loadDB === 'function'
      ) {
        const localDb = window.AppConfig.loadDB();
        const localList = localDb?.students || localDb?.siswa_kelulusan || [];
        const scopedLocal = localList.filter(
          (item) =>
            String(item.school_id || item.sekolah_id || '') === String(schoolId)
        );
        if (scopedLocal.length > 0) {
          rawStudents = scopedLocal;
        }
      }

      if (rawStudents.length > 0) {
        const sampleRow = rawStudents[0];
        if (Object.prototype.hasOwnProperty.call(sampleRow, 'nama_siswa')) {
          state.dbSchema.studentNameCol = 'nama_siswa';
        } else if (Object.prototype.hasOwnProperty.call(sampleRow, 'name')) {
          state.dbSchema.studentNameCol = 'name';
        } else {
          state.dbSchema.studentNameCol = 'nama';
        }

        state.dbSchema.passwordCol = Object.prototype.hasOwnProperty.call(sampleRow, 'token_akses')
          ? 'token_akses'
          : 'password';
        state.dbSchema.gradesCol = Object.prototype.hasOwnProperty.call(sampleRow, 'data_nilai')
          ? 'data_nilai'
          : 'grades';
      } else if (stuRes.table === 'siswa_kelulusan') {
        state.dbSchema.studentNameCol = 'nama_siswa';
        state.dbSchema.passwordCol = 'token_akses';
        state.dbSchema.gradesCol = 'data_nilai';
      }

      if (stuRes.error) {
        console.warn('[admin-dashboard] Student query error:', stuRes.error);
        state.lastLoadDiagnostic = `Gagal membaca tabel "${stuRes.table}" dari Supabase: ${stuRes.error.message}. Periksa kebijakan RLS (Row Level Security) atau struktur kolom di Supabase.`;
        toast(state.lastLoadDiagnostic, 'error');
      }

      state.students = normalizeStudentRecords(rawStudents, rombelMap);

      populateAllSettingForms();
      renderShellLogos();
      renderAllAssetPreviews();
      renderDashboardSummary();
      renderRombelFilterOptions();
      renderStudentsTable();
      renderAllLivePreviews();

      if (showFeedback && !stuRes.error) {
        toast(`Data diperbarui (${state.students.length} siswa dimuat).`, 'success');
      }
    } catch (err) {
      console.error('[admin-dashboard] loadAllDashboardData error:', err);
      state.lastLoadDiagnostic = err.message || 'Gagal memuat data dari database.';
      toast(`Gagal memuat data: ${err.message}`, 'error');
    }
  }

  /**
   * Sinkronisasi ringan khusus status cek kelulusan siswa secara berkala di latar belakang
   * tanpa mengganggu formulir pengaturan yang sedang diedit admin.
   */
  async function refreshStudentCheckStatusesSilently() {
    if (state.isRefreshingCheckLog || state.isSaving || !state.school?.id) return;
    state.isRefreshingCheckLog = true;

    try {
      const sb = getSb();
      const schoolId = state.school.id;
      const taId = state.academicYear?.id;
      const stuRes = await queryAdaptiveTable(
        sb,
        [state.dbSchema.studentTable || 'students', 'students', 'siswa_kelulusan'],
        schoolId,
        taId,
        'Sinkronisasi log cek kelulusan'
      );

      if (stuRes.error || !Array.isArray(stuRes.rows)) return;

      const rombelMap = new Map();
      state.rombels.forEach((r) => rombelMap.set(String(r.id), r));
      const updatedList = normalizeStudentRecords(stuRes.rows, rombelMap);

      // Hanya perbarui DOM jika ada perubahan pada jumlah siswa atau timestamp checked_at
      const prevSig = state.students
        .filter((s) => Boolean(s._checked_at))
        .map((s) => `${s.id}:${s._checked_at}`)
        .join('|');
      const nextSig = updatedList
        .filter((s) => Boolean(s._checked_at))
        .map((s) => `${s.id}:${s._checked_at}`)
        .join('|');

      if (prevSig !== nextSig || state.students.length !== updatedList.length) {
        state.students = updatedList;
        renderDashboardSummary();
        if (state.activeTab === 'tab-siswa') {
          renderStudentsTable();
        }
      }
    } catch (_) {
      // Abaikan error jaringan latar belakang
    } finally {
      state.isRefreshingCheckLog = false;
    }
  }

  function startDashboardAutoRefresh() {
    if (state.autoRefreshTimerId) clearInterval(state.autoRefreshTimerId);
    state.autoRefreshTimerId = setInterval(() => {
      if (!document.hidden && state.activeTab === 'tab-dashboard') {
        refreshStudentCheckStatusesSilently();
      }
    }, DASHBOARD_AUTO_REFRESH_MS);
  }

  function normalizeGraduationStatus(raw) {
    const up = String(raw || 'LULUS').trim().toUpperCase();
    if (up.includes('TIDAK')) return 'TIDAK LULUS';
    if (up.includes('TUNDA')) return 'DITUNDA';
    return 'LULUS';
  }

  function formatBirthDateDisplay(raw) {
    if (!raw) return '';
    const str = String(raw).trim();
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) return str;
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }
    return str;
  }

  function hydrateDefaultSettings() {
    state.jadwal = {
      tgl_buka: '',
      jam_buka: '',
      zona: 'WIB',
      tgl_tutup: '',
      jam_tutup: ''
    };
    state.assets = createDefaultAssets();
    state.redaksi = createDefaultRedaksi(state.school);
    state.docConfig = createDefaultDocConfig();
  }

  function hydrateSettingsFromRow(row) {
    const zona = row.timezone || row.zona_waktu || 'WIB';
    const openIso = row.open_at || row.waktu_buka || null;
    const closeIso = row.close_at || row.waktu_tutup || null;
    const openParts = splitIsoToDateTimeZone(openIso, zona);
    const closeParts = splitIsoToDateTimeZone(closeIso, zona);

    state.jadwal = {
      tgl_buka: openParts.date,
      jam_buka: openParts.time,
      zona,
      tgl_tutup: closeParts.date,
      jam_tutup: closeParts.time
    };

    const rawAssets = row.assets || row.aset_grafis || {};
    state.assets = mergeDeep(createDefaultAssets(), rawAssets);

    const rawRedaksi = row.redaksi || row.template_redaksi || {};
    state.redaksi = mergeDeep(createDefaultRedaksi(state.school), rawRedaksi);

    const rawDocCfg = row.print_config || row.config_cetak || {};
    state.docConfig = mergeDeep(createDefaultDocConfig(), rawDocCfg);

    if (typeof row.show_grades === 'boolean') {
      state.docConfig.skl.tampil_nilai = row.show_grades;
    } else if (typeof row.tampilkan_nilai === 'boolean') {
      state.docConfig.skl.tampil_nilai = row.tampilkan_nilai;
    }

    if (row.download_mode || row.mode_download) {
      state.docConfig.skl.mode_dl = row.download_mode || row.mode_download;
    }

    if (row.external_link !== undefined || row.link_download_umum !== undefined) {
      state.docConfig.skl.link_umum = row.external_link || row.link_download_umum || '';
    }

    if (Array.isArray(row.extra_links)) {
      state.docConfig.skl.extra_links = row.extra_links;
    }

    const rawKomp = rawDocCfg.komponen_pengumuman || row.komponen_pengumuman || {};
    state.docConfig.komponen_pengumuman = {
      pengumuman_kelulusan: true,
      download_skl: rawKomp.download_skl !== false,
      download_transkrip: rawKomp.download_transkrip !== false
    };

    const rawDriveLinks = rawDocCfg.drive_links || row.drive_links || {};
    const loadedSklMap =
      rawDriveLinks && typeof rawDriveLinks.skl === 'object' && !Array.isArray(rawDriveLinks.skl)
        ? { ...rawDriveLinks.skl }
        : {};
    const loadedTrMap =
      rawDriveLinks &&
      typeof rawDriveLinks.transkrip === 'object' &&
      !Array.isArray(rawDriveLinks.transkrip)
        ? { ...rawDriveLinks.transkrip }
        : {};
    const legacyFileName = String(rawDriveLinks.file_name || '');
    const legacyUpdatedAt = String(rawDriveLinks.updated_at || '');
    state.docConfig.drive_links = {
      skl: loadedSklMap,
      transkrip: loadedTrMap,
      skl_file_name: String(
        rawDriveLinks.skl_file_name || (Object.keys(loadedSklMap).length > 0 ? legacyFileName : '')
      ),
      skl_updated_at: String(
        rawDriveLinks.skl_updated_at || (Object.keys(loadedSklMap).length > 0 ? legacyUpdatedAt : '')
      ),
      transkrip_file_name: String(
        rawDriveLinks.transkrip_file_name || (Object.keys(loadedTrMap).length > 0 ? legacyFileName : '')
      ),
      transkrip_updated_at: String(
        rawDriveLinks.transkrip_updated_at || (Object.keys(loadedTrMap).length > 0 ? legacyUpdatedAt : '')
      ),
      file_name: legacyFileName,
      updated_at: legacyUpdatedAt
    };
    state.driveValidationReport = {
      skl: { sheetWarnings: [], rowIssues: [] },
      transkrip: { sheetWarnings: [], rowIssues: [] }
    };
  }

  function syncKomponenPengumumanUi() {
    const komp = state.docConfig.komponen_pengumuman || {
      pengumuman_kelulusan: true,
      download_skl: true,
      download_transkrip: true
    };
    komp.pengumuman_kelulusan = true;

    const chkAnn = $('cfg-komp-pengumuman');
    if (chkAnn) {
      chkAnn.checked = true;
      chkAnn.disabled = true;
    }

    const chkSkl = $('cfg-komp-skl');
    const panelSkl = $('panel-komp-skl');
    const statusSkl = $('status-komp-skl');
    const isSklOn = komp.download_skl !== false;
    if (chkSkl) chkSkl.checked = isSklOn;
    if (panelSkl) {
      panelSkl.classList.toggle('is-on', isSklOn);
      panelSkl.classList.toggle('is-off', !isSklOn);
    }
    if (statusSkl) {
      statusSkl.textContent = isSklOn ? 'ON — Aktif di Siswa' : 'OFF — Nonaktif di Siswa';
    }

    const chkTr = $('cfg-komp-transkrip');
    const panelTr = $('panel-komp-transkrip');
    const statusTr = $('status-komp-transkrip');
    const isTrOn = komp.download_transkrip !== false;
    if (chkTr) chkTr.checked = isTrOn;
    if (panelTr) {
      panelTr.classList.toggle('is-on', isTrOn);
      panelTr.classList.toggle('is-off', !isTrOn);
    }
    if (statusTr) {
      statusTr.textContent = isTrOn ? 'ON — Aktif di Siswa' : 'OFF — Nonaktif di Siswa';
    }
    if (typeof renderDriveLinksStatusUi === 'function') {
      renderDriveLinksStatusUi();
    }
  }

  function readKomponenPengumumanFromForm() {
    const chkSkl = $('cfg-komp-skl');
    const chkTr = $('cfg-komp-transkrip');
    state.docConfig.komponen_pengumuman = {
      pengumuman_kelulusan: true,
      download_skl: chkSkl ? Boolean(chkSkl.checked) : true,
      download_transkrip: chkTr ? Boolean(chkTr.checked) : true
    };
    syncKomponenPengumumanUi();
  }

  function populateAllSettingForms() {
    setVal('cfg-tgl-buka', state.jadwal.tgl_buka);
    setVal('cfg-jam-buka', state.jadwal.jam_buka);
    setVal('cfg-zona', state.jadwal.zona);
    setVal('cfg-tgl-tutup', state.jadwal.tgl_tutup);
    setVal('cfg-jam-tutup', state.jadwal.jam_tutup);
    syncKomponenPengumumanUi();

    const ann = state.redaksi.ann;
    setVal('red-ann-judul', ann.judul);
    setVal('red-ann-label-dinyatakan', ann.label_dinyatakan);
    setVal('red-ann-paragraf-awal', ann.paragraf_awal);
    document.querySelectorAll('.ann-bio-chk').forEach((chk) => {
      chk.checked = Array.isArray(ann.bio_fields) && ann.bio_fields.includes(chk.value);
    });
    setVal('red-ann-kata-lulus', ann.kata_lulus);
    setVal('red-ann-kata-tidak', ann.kata_tidak);
    setChecked('red-ann-tampil-ket', ann.tampil_ket);
    setVal('red-ann-ket-tambahan', ann.ket_tambahan);
    setChecked('red-ann-tampil-logo', ann.tampil_logo);
    setChecked('red-ann-tampil-pengesahan', ann.tampil_pengesahan);
    setChecked('red-ann-tampil-kota-tgl', ann.tampil_kota_tgl);
    setChecked('red-ann-tampil-jabatan', ann.tampil_jabatan);
    setChecked('red-ann-tampil-ttd', ann.tampil_ttd);
    setChecked('red-ann-tampil-stempel', ann.tampil_stempel);
    setChecked('red-ann-tampil-nama-ks', ann.tampil_nama_ks);
    setChecked('red-ann-tampil-nip-ks', ann.tampil_nip_ks);
    setVal('red-ann-nama-ks', ann.nama_ks);
    setVal('red-ann-nip-ks', ann.nip_ks);
    setVal('red-ann-jabatan-ks', ann.jabatan_ks);
    setVal('red-ann-kota', ann.kota);
    setVal('red-ann-tgl', ann.tgl);
    setChecked('red-ann-tampil-btn-skl', ann.tampil_btn_skl);
    setChecked('red-ann-tampil-btn-transkrip', ann.tampil_btn_transkrip);
    setChecked('red-ann-tampil-btn-custom', ann.tampil_btn_custom);
    setVal('red-ann-custom-btn-label', ann.custom_btn_label);
    setVal('red-ann-custom-btn-url', ann.custom_btn_url);

    const skl = state.redaksi.skl;
    setVal('red-pakai-kop', skl.pakai_kop);
    setVal('red-judul', skl.judul);
    setVal('red-kop-teks', skl.kop_teks);
    setVal('red-nomor', skl.nomor);
    setVal('red-p1a', skl.p1a);
    setVal('red-p1b', skl.p1b);
    document.querySelectorAll('.bio-field-chk').forEach((chk) => {
      chk.checked = Array.isArray(skl.bio_fields) && skl.bio_fields.includes(chk.value);
    });
    setChecked('cfg-tampil-nilai', state.docConfig.skl.tampil_nilai);
    setVal('red-p2a', skl.p2a);
    setVal('red-p2b', skl.p2b);
    setVal('red-penutup', skl.penutup);
    setVal('red-kata-lulus', skl.kata_lulus);
    setVal('red-kata-tidak', skl.kata_tidak);
    setVal('red-nama-ks', skl.nama_ks);
    setVal('red-nip-ks', skl.nip_ks);
    setVal('red-jabatan-ks', skl.jabatan_ks);
    setVal('red-kota', skl.kota);
    setVal('red-tgl', skl.tgl);

    const tr = state.redaksi.transkrip;
    setVal('red-tr-judul', tr.judul);
    setVal('red-tr-nomor', tr.nomor);
    setVal('red-tr-pembuka', tr.pembuka);
    document.querySelectorAll('.tr-bio-chk').forEach((chk) => {
      chk.checked = Array.isArray(tr.bio_fields) && tr.bio_fields.includes(chk.value);
    });
    setVal('red-tr-catatan-kkm', tr.catatan_kkm);
    setVal('red-tr-penutup', tr.penutup);
    setVal('red-tr-nama-ks', tr.nama_ks);
    setVal('red-tr-nip-ks', tr.nip_ks);
    setVal('red-tr-jabatan-ks', tr.jabatan_ks);
    setVal('red-tr-kota', tr.kota);
    setVal('red-tr-tgl', tr.tgl);

    const docAnn = state.docConfig.ann;
    setVal('doc-ann-orientasi', docAnn.orientasi);
    setVal('doc-ann-tema', docAnn.tema);
    setVal('doc-ann-format', docAnn.format);

    const docSkl = state.docConfig.skl;
    setVal('prt-kertas', docSkl.kertas);
    setVal('prt-font', docSkl.font);
    setVal('cfg-mode-dl', docSkl.mode_dl);
    setVal('prt-margin-top', docSkl.margin_top);
    setVal('prt-margin-bottom', docSkl.margin_bottom);
    setVal('prt-margin-left', docSkl.margin_left);
    setVal('prt-margin-right', docSkl.margin_right);
    setVal('prt-posisi-logo', docSkl.posisi_logo);
    setVal('prt-posisi-ttd', docSkl.posisi_ttd);
    setChecked('prt-tampil-kop', docSkl.tampil_kop);
    setChecked('prt-stempel', docSkl.stempel);
    setVal('cfg-link-umum', docSkl.link_umum);
    renderExtraLinksEditor();

    const docTr = state.docConfig.transkrip;
    setVal('doc-tr-kertas', docTr.kertas);
    setVal('doc-tr-font', docTr.font);
    setVal('doc-tr-font-tabel', docTr.font_tabel);
    setVal('doc-tr-desimal', String(docTr.desimal));
    setVal('doc-tr-margin-top', docTr.margin_top);
    setVal('doc-tr-margin-bottom', docTr.margin_bottom);
    setVal('doc-tr-margin-left', docTr.margin_left);
    setVal('doc-tr-margin-right', docTr.margin_right);
    setVal('doc-tr-posisi-logo', docTr.posisi_logo);
    setVal('doc-tr-posisi-ttd', docTr.posisi_ttd);
    setChecked('doc-tr-tampil-kop', docTr.tampil_kop);
    setChecked('doc-tr-stempel', docTr.stempel);
    setChecked('doc-tr-tampil-jumlah', docTr.tampil_jumlah);
    setChecked('doc-tr-tampil-rata', docTr.tampil_rata);
    setChecked('doc-tr-tampil-predikat', docTr.tampil_predikat);
  }

  // ==========================================================================
  // 8. RENDER DASHBOARD RINGKASAN (CLOCK, COUNTDOWN, PIE 3D, STATS, LOG)
  // ==========================================================================

  function startRealtimeClockAndCountdown() {
    if (state.clockTimerId) clearInterval(state.clockTimerId);

    const tick = () => {
      const tz = state.jadwal.zona || 'WIB';
      const now = new Date();

      setText('dash-now-date', formatIndoFullDateWithDay(now, tz));
      setText('dash-now-time', formatIndoTimeOnly(now, tz));
      setText('dash-now-tz', tz);

      updateDashboardCountdown(now);
    };

    tick();
    state.clockTimerId = setInterval(tick, 1000);
  }

  function updateDashboardCountdown(nowDate) {
    const { tgl_buka, jam_buka, zona, tgl_tutup, jam_tutup } = state.jadwal;
    const bukaSummary = formatIndoScheduleSummary(tgl_buka, jam_buka, zona);
    const tutupSummary = formatIndoScheduleSummary(tgl_tutup, jam_tutup, zona);

    setText('dash-sched-buka', bukaSummary);
    setText('dash-sched-tutup', tutupSummary);

    const openIso = buildIsoFromDateTimeZone(tgl_buka, jam_buka, zona);
    const closeIso = buildIsoFromDateTimeZone(tgl_tutup, jam_tutup, zona);
    const openMs = openIso ? Date.parse(openIso) : null;
    const closeMs = closeIso ? Date.parse(closeIso) : null;
    const nowMs = nowDate.getTime();

    const statusLbl = $('dash-cd-status-label');
    const badgeEl = $('dash-cd-badge');

    let targetMs = null;

    if (!openMs) {
      if (statusLbl) statusLbl.textContent = 'Jadwal Pengumuman Belum Diatur';
      if (badgeEl) {
        badgeEl.className = 'badge badge-warning';
        badgeEl.textContent = 'Belum Diatur';
      }
      renderCountdownDigits(0);
      return;
    }

    if (nowMs < openMs) {
      targetMs = openMs;
      if (statusLbl) statusLbl.textContent = 'Waktu Mundur Menuju Pengumuman Dibuka';
      if (badgeEl) {
        badgeEl.className = 'badge badge-teal';
        badgeEl.textContent = 'Terjadwal';
      }
    } else if (closeMs && nowMs >= closeMs) {
      if (statusLbl) statusLbl.textContent = 'Periode Pengumuman Telah Ditutup';
      if (badgeEl) {
        badgeEl.className = 'badge badge-muted';
        badgeEl.textContent = 'Ditutup';
      }
      renderCountdownDigits(0);
      return;
    } else if (closeMs && nowMs < closeMs) {
      targetMs = closeMs;
      if (statusLbl) statusLbl.textContent = 'Pengumuman Dibuka — Hitung Mundur Penutupan';
      if (badgeEl) {
        badgeEl.className = 'badge badge-success';
        badgeEl.textContent = 'Sedang Dibuka';
      }
    } else {
      if (statusLbl) statusLbl.textContent = 'Pengumuman Kelulusan Sedang Dibuka';
      if (badgeEl) {
        badgeEl.className = 'badge badge-success';
        badgeEl.textContent = 'Sedang Dibuka';
      }
      renderCountdownDigits(0);
      return;
    }

    const diff = Math.max(0, targetMs - nowMs);
    renderCountdownDigits(diff);
  }

  function renderCountdownDigits(diffMs) {
    const totalSecs = Math.floor(diffMs / 1000);
    const days = Math.floor(totalSecs / 86400);
    const hours = Math.floor((totalSecs % 86400) / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;

    setText('cd-days', String(days).padStart(2, '0'));
    setText('cd-hours', String(hours).padStart(2, '0'));
    setText('cd-mins', String(mins).padStart(2, '0'));
    setText('cd-secs', String(secs).padStart(2, '0'));
  }

  function renderDashboardSummary() {
    const activeStudents = state.students.filter((s) => s._is_active);
    const totalActive = activeStudents.length;
    const lulusCount = activeStudents.filter((s) => s._status_lulus === 'LULUS').length;
    const tidakCount = activeStudents.filter((s) => s._status_lulus !== 'LULUS').length;

    const rombelNames = new Set(state.rombels.map((r) => (r.name || r.nama_rombel || '').trim()).filter(Boolean));
    state.students.forEach((s) => {
      if (s._rombel_name && s._rombel_name !== '-') rombelNames.add(s._rombel_name);
    });

    setText('st-siswa', totalActive.toLocaleString('id-ID'));
    setText('st-lulus', lulusCount.toLocaleString('id-ID'));
    setText('st-tidak', tidakCount.toLocaleString('id-ID'));
    setText('st-rombel', rombelNames.size.toLocaleString('id-ID'));

    const checkedStudents = activeStudents.filter((s) => Boolean(s._checked_at));
    const checkedCount = checkedStudents.length;
    const uncheckedCount = Math.max(0, totalActive - checkedCount);
    const checkedPct = totalActive > 0 ? Math.round((checkedCount / totalActive) * 100) : 0;
    const uncheckedPct = totalActive > 0 ? Math.max(0, 100 - checkedPct) : 0;

    setText('pie-checked-count', checkedCount.toLocaleString('id-ID'));
    setText('pie-checked-pct', `${checkedPct}%`);
    setText('pie-unchecked-count', uncheckedCount.toLocaleString('id-ID'));
    setText('pie-unchecked-pct', `${uncheckedPct}%`);

    drawPie3D(checkedCount, uncheckedCount);
    renderCheckLogTable(checkedStudents);
  }

  function drawPie3D(checkedVal, uncheckedVal) {
    const canvas = $('pie3d-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (checkedVal === undefined || uncheckedVal === undefined) {
      const activeStudents = state.students.filter((s) => s._is_active);
      checkedVal = activeStudents.filter((s) => Boolean(s._checked_at)).length;
      uncheckedVal = Math.max(0, activeStudents.length - checkedVal);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = 320;
    const cssH = 205;
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const cx = cssW / 2;
    const cy = 92;
    const rx = 108;
    const ry = 62;
    const depth = 22;

    const total = checkedVal + uncheckedVal;

    const shadowGrad = ctx.createRadialGradient(cx, cy + depth + 12, 12, cx, cy + depth + 12, rx + 14);
    shadowGrad.addColorStop(0, isDark ? 'rgba(0,0,0,0.55)' : 'rgba(15,23,42,0.18)');
    shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy + depth + 12, rx + 12, ry * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();

    if (total === 0) {
      for (let z = depth; z >= 1; z -= 1) {
        ctx.fillStyle = isDark ? '#25354d' : '#cbd5e1';
        ctx.beginPath();
        ctx.ellipse(cx, cy + z, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = isDark ? '#334866' : '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
      ctx.font = '700 13px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Belum Ada Data Siswa', cx, cy);
      ctx.restore();
      return;
    }

    const slices = [
      {
        value: checkedVal,
        topColor: '#248678',
        topHighlight: '#34b3a0',
        sideColor: '#16594f',
        label: `${Math.round((checkedVal / total) * 100)}%`
      },
      {
        value: uncheckedVal,
        topColor: '#eab32e',
        topHighlight: '#facc15',
        sideColor: '#b58312',
        label: `${Math.max(0, 100 - Math.round((checkedVal / total) * 100))}%`
      }
    ].filter((s) => s.value > 0);

    let startAngle = -Math.PI * 0.72;
    const computedSlices = slices.map((s) => {
      const sweep = (s.value / total) * Math.PI * 2;
      const item = { ...s, start: startAngle, end: startAngle + sweep };
      startAngle += sweep;
      return item;
    });

    for (let z = depth; z >= 1; z -= 1) {
      computedSlices.forEach((sl) => {
        ctx.fillStyle = sl.sideColor;
        ctx.beginPath();
        ctx.moveTo(cx, cy + z);
        ctx.ellipse(cx, cy + z, rx, ry, 0, sl.start, sl.end);
        ctx.closePath();
        ctx.fill();
      });
    }

    computedSlices.forEach((sl) => {
      const grad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
      grad.addColorStop(0, sl.topHighlight);
      grad.addColorStop(1, sl.topColor);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.ellipse(cx, cy, rx, ry, 0, sl.start, sl.end);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = isDark ? 'rgba(15,23,42,0.5)' : 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (sl.value / total >= 0.08) {
        const midAngle = (sl.start + sl.end) / 2;
        const lx = cx + Math.cos(midAngle) * (rx * 0.56);
        const ly = cy + Math.sin(midAngle) * (ry * 0.56);

        ctx.fillStyle = '#ffffff';
        ctx.font = '800 13px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 4;
        ctx.fillText(sl.label, lx, ly);
        ctx.shadowBlur = 0;
      }
    });

    ctx.restore();
  }

  function updateCheckLogPagerUI(totalFiltered, totalPages) {
    const pagerEl = document.querySelector('.log-rt-pager');
    const indEl =
      $('check-log-page-indicator') ||
      (pagerEl && pagerEl.querySelector('.log-rt-page-ind'));
    if (indEl) {
      indEl.textContent = `${state.checkLogCurrentPage}/${totalPages}`;
    }

    if (pagerEl) {
      const btns = pagerEl.querySelectorAll('button');
      if (btns[0]) {
        btns[0].disabled = state.checkLogCurrentPage <= 1 || totalFiltered === 0;
      }
      if (btns[1]) {
        btns[1].disabled = state.checkLogCurrentPage >= totalPages || totalFiltered === 0;
      }
    }
  }

  function renderCheckLogTable(checkedStudentsInput) {
    const tbody = $('tbody-check-log');
    if (!tbody) return;

    const baseChecked = Array.isArray(checkedStudentsInput)
      ? checkedStudentsInput
      : state.students.filter((s) => s._is_active && Boolean(s._checked_at));

    const sortedAll = baseChecked
      .slice()
      .sort((a, b) => Date.parse(b._checked_at || 0) - Date.parse(a._checked_at || 0));

    setText('check-log-count-badge', `${sortedAll.length} Tercatat`);

    const q = state.checkLogSearchQuery.trim().toLowerCase();
    const filtered = q
      ? sortedAll.filter(
          (s) =>
            s._nama.toLowerCase().includes(q) ||
            s._rombel_name.toLowerCase().includes(q) ||
            s._nis.toLowerCase().includes(q) ||
            s._nisn.toLowerCase().includes(q) ||
            s._status_lulus.toLowerCase().includes(q)
        )
      : sortedAll;

    const totalFiltered = filtered.length;
    const pageSize = Math.max(1, Number(state.checkLogPageSize) || 10);
    const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));

    if (state.checkLogCurrentPage > totalPages) state.checkLogCurrentPage = totalPages;
    if (state.checkLogCurrentPage < 1) state.checkLogCurrentPage = 1;

    updateCheckLogPagerUI(totalFiltered, totalPages);

    if (totalFiltered === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align:center;color:var(--muted);padding:20px;">
            ${
              sortedAll.length === 0
                ? 'Belum ada siswa yang tercatat mengecek kelulusan.'
                : 'Tidak ada riwayat cek kelulusan yang cocok dengan kata kunci pencarian.'
            }
          </td>
        </tr>
      `;
      return;
    }

    const startIdx = (state.checkLogCurrentPage - 1) * pageSize;
    const pageRows = filtered.slice(startIdx, startIdx + pageSize);

    // Catatan: admin-dashboard.html memiliki observer yang memetakan urutan awal
    // [Kelas, Nama Siswa, NIS, Status, Tanggal & Jam] menjadi [Nama (sticky kiri), Kelas, NIS, Status, Tanggal & Jam]
    const frag = document.createDocumentFragment();
    pageRows.forEach((s) => {
      const tr = document.createElement('tr');
      const statusBadge =
        s._status_lulus === 'LULUS'
          ? '<span class="badge badge-success">LULUS</span>'
          : s._status_lulus === 'DITUNDA'
          ? '<span class="badge badge-warning">DITUNDA</span>'
          : '<span class="badge badge-danger">TIDAK LULUS</span>';

      tr.innerHTML = `
        <td>${esc(s._rombel_name)}</td>
        <td>${esc(s._nama)}</td>
        <td>${esc(s._nis)}</td>
        <td>${statusBadge}</td>
        <td>${esc(formatIndoTimestampLog(s._checked_at, state.jadwal.zona))}</td>
      `;
      frag.appendChild(tr);
    });

    tbody.innerHTML = '';
    tbody.appendChild(frag);
  }

  // ==========================================================================
  // 9. SIMPAN PENGATURAN KE SUPABASE (JADWAL, REDAKSI & LOGO, DOKUMEN)
  // ==========================================================================

  function collectRedaksiAndDocFromDOM() {
    const annBio = Array.from(document.querySelectorAll('.ann-bio-chk:checked')).map((c) => c.value);
    state.redaksi.ann = {
      judul: getVal('red-ann-judul').trim() || 'PENGUMUMAN KELULUSAN',
      label_dinyatakan: getVal('red-ann-label-dinyatakan').trim() || 'Dinyatakan:',
      paragraf_awal: getVal('red-ann-paragraf-awal'),
      bio_fields: annBio,
      kata_lulus: getVal('red-ann-kata-lulus'),
      kata_tidak: getVal('red-ann-kata-tidak'),
      tampil_ket: isChecked('red-ann-tampil-ket'),
      ket_tambahan: getVal('red-ann-ket-tambahan'),
      tampil_logo: isChecked('red-ann-tampil-logo'),
      tampil_pengesahan: isChecked('red-ann-tampil-pengesahan'),
      tampil_kota_tgl: isChecked('red-ann-tampil-kota-tgl'),
      tampil_jabatan: isChecked('red-ann-tampil-jabatan'),
      tampil_ttd: isChecked('red-ann-tampil-ttd'),
      tampil_stempel: isChecked('red-ann-tampil-stempel'),
      tampil_nama_ks: isChecked('red-ann-tampil-nama-ks'),
      tampil_nip_ks: isChecked('red-ann-tampil-nip-ks'),
      nama_ks: getVal('red-ann-nama-ks'),
      nip_ks: getVal('red-ann-nip-ks'),
      jabatan_ks: getVal('red-ann-jabatan-ks'),
      kota: getVal('red-ann-kota'),
      tgl: getVal('red-ann-tgl'),
      tampil_btn_skl: isChecked('red-ann-tampil-btn-skl'),
      tampil_btn_transkrip: isChecked('red-ann-tampil-btn-transkrip'),
      tampil_btn_custom: isChecked('red-ann-tampil-btn-custom'),
      custom_btn_label: getVal('red-ann-custom-btn-label'),
      custom_btn_url: getVal('red-ann-custom-btn-url').trim()
    };

    const sklBio = Array.from(document.querySelectorAll('.bio-field-chk:checked')).map((c) => c.value);
    state.redaksi.skl = {
      pakai_kop: getVal('red-pakai-kop') || 'kop_teks_logo',
      judul: getVal('red-judul').trim() || 'SURAT KETERANGAN KELULUSAN',
      kop_teks: getVal('red-kop-teks'),
      nomor: getVal('red-nomor'),
      p1a: getVal('red-p1a'),
      p1b: getVal('red-p1b'),
      bio_fields: sklBio,
      p2a: getVal('red-p2a'),
      p2b: getVal('red-p2b'),
      penutup: getVal('red-penutup'),
      kata_lulus: getVal('red-kata-lulus'),
      kata_tidak: getVal('red-kata-tidak'),
      nama_ks: getVal('red-nama-ks'),
      nip_ks: getVal('red-nip-ks'),
      jabatan_ks: getVal('red-jabatan-ks'),
      kota: getVal('red-kota'),
      tgl: getVal('red-tgl')
    };

    const trBio = Array.from(document.querySelectorAll('.tr-bio-chk:checked')).map((c) => c.value);
    state.redaksi.transkrip = {
      judul: getVal('red-tr-judul').trim() || 'TRANSKRIP NILAI KELULUSAN',
      nomor: getVal('red-tr-nomor'),
      pembuka: getVal('red-tr-pembuka'),
      bio_fields: trBio,
      catatan_kkm: getVal('red-tr-catatan-kkm'),
      penutup: getVal('red-tr-penutup'),
      nama_ks: getVal('red-tr-nama-ks'),
      nip_ks: getVal('red-tr-nip-ks'),
      jabatan_ks: getVal('red-tr-jabatan-ks'),
      kota: getVal('red-tr-kota'),
      tgl: getVal('red-tr-tgl')
    };

    state.docConfig.ann = {
      orientasi: getVal('doc-ann-orientasi') || 'portrait',
      tema: getVal('doc-ann-tema') || 'blue-teal',
      format: getVal('doc-ann-format') || 'jpg'
    };

    const extraLinks = [];
    document.querySelectorAll('#ext-links-container .ext-link-row').forEach((rowEl) => {
      const label = rowEl.querySelector('.ext-link-label')?.value.trim() || '';
      const url = rowEl.querySelector('.ext-link-url')?.value.trim() || '';
      if (label || url) {
        extraLinks.push({ label, url });
      }
    });

    state.docConfig.skl = {
      kertas: getVal('prt-kertas') || 'A4',
      font: parseFloat(getVal('prt-font')) || 11.5,
      margin_top: parseFloat(getVal('prt-margin-top')) || 15,
      margin_bottom: parseFloat(getVal('prt-margin-bottom')) || 15,
      margin_left: parseFloat(getVal('prt-margin-left')) || 18,
      margin_right: parseFloat(getVal('prt-margin-right')) || 18,
      posisi_logo: getVal('prt-posisi-logo') || 'kiri_kanan',
      posisi_ttd: getVal('prt-posisi-ttd') || 'kanan',
      tampil_kop: isChecked('prt-tampil-kop'),
      stempel: isChecked('prt-stempel'),
      tampil_nilai: isChecked('cfg-tampil-nilai'),
      mode_dl: getVal('cfg-mode-dl') || 'print_client',
      link_umum: getVal('cfg-link-umum').trim(),
      extra_links: extraLinks
    };

    state.docConfig.transkrip = {
      kertas: getVal('doc-tr-kertas') || 'A4',
      font: parseFloat(getVal('doc-tr-font')) || 11,
      font_tabel: parseFloat(getVal('doc-tr-font-tabel')) || 9.5,
      desimal: parseInt(getVal('doc-tr-desimal'), 10) || 0,
      margin_top: parseFloat(getVal('doc-tr-margin-top')) || 14,
      margin_bottom: parseFloat(getVal('doc-tr-margin-bottom')) || 14,
      margin_left: parseFloat(getVal('doc-tr-margin-left')) || 16,
      margin_right: parseFloat(getVal('doc-tr-margin-right')) || 16,
      posisi_logo: getVal('doc-tr-posisi-logo') || 'kiri_kanan',
      posisi_ttd: getVal('doc-tr-posisi-ttd') || 'kanan',
      tampil_kop: isChecked('doc-tr-tampil-kop'),
      stempel: isChecked('doc-tr-stempel'),
      tampil_jumlah: isChecked('doc-tr-tampil-jumlah'),
      tampil_rata: isChecked('doc-tr-tampil-rata'),
      tampil_predikat: isChecked('doc-tr-tampil-predikat')
    };
  }

  async function upsertAnnouncementSettings(triggerBtn, successMessage) {
    if (state.isSaving) return;
    collectRedaksiAndDocFromDOM();

    const tglBuka = getVal('cfg-tgl-buka');
    const jamBuka = getVal('cfg-jam-buka');
    const zona = getVal('cfg-zona') || 'WIB';
    const tglTutup = getVal('cfg-tgl-tutup');
    const jamTutup = getVal('cfg-jam-tutup');

    if ((tglBuka && !jamBuka) || (!tglBuka && jamBuka)) {
      toast('Lengkapi baik Tanggal Buka maupun Waktu Buka pengumuman.', 'warning');
      return;
    }
    if ((tglTutup && !jamTutup) || (!tglTutup && jamTutup)) {
      toast('Lengkapi baik Tanggal Tutup maupun Waktu Tutup pengumuman.', 'warning');
      return;
    }

    const openIso = buildIsoFromDateTimeZone(tglBuka, jamBuka, zona);
    const closeIso = buildIsoFromDateTimeZone(tglTutup, jamTutup, zona);

    if (openIso && closeIso && Date.parse(closeIso) <= Date.parse(openIso)) {
      toast('Waktu tutup pengumuman harus lebih akhir daripada waktu buka.', 'warning');
      return;
    }

    state.jadwal = { tgl_buka: tglBuka, jam_buka: jamBuka, zona, tgl_tutup: tglTutup, jam_tutup: jamTutup };
    readKomponenPengumumanFromForm();

    const sb = getSb();
    state.isSaving = true;
    const origText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = 'Menyimpan...';
    }

    try {
      const schoolId = state.school.id;
      const taId = state.academicYear?.id;

      const existingKeys = state.settingRow ? Object.keys(state.settingRow) : [];
      const useEnglishCols =
        existingKeys.length === 0 ||
        existingKeys.includes('open_at') ||
        existingKeys.includes('redaksi');

      const payload = useEnglishCols
        ? {
            school_id: schoolId,
            academic_year_id: taId,
            open_at: openIso,
            close_at: closeIso,
            timezone: zona,
            show_grades: Boolean(state.docConfig.skl.tampil_nilai),
            download_mode: state.docConfig.skl.mode_dl,
            external_link: state.docConfig.skl.link_umum || null,
            extra_links: state.docConfig.skl.extra_links || [],
            assets: state.assets,
            redaksi: state.redaksi,
            print_config: state.docConfig
          }
        : {
            sekolah_id: schoolId,
            tahun_ajaran_id: taId,
            waktu_buka: openIso,
            waktu_tutup: closeIso,
            zona_waktu: zona,
            tampilkan_nilai: Boolean(state.docConfig.skl.tampil_nilai),
            mode_download: state.docConfig.skl.mode_dl,
            link_download_umum: state.docConfig.skl.link_umum || null,
            aset_grafis: state.assets,
            template_redaksi: state.redaksi,
            config_cetak: state.docConfig
          };

      let savedData = null;

      if (state.settingRow && state.settingRow.id) {
        const { data, error } = await runQueued(
          () =>
            sb
              .from('announcement_settings')
              .update(payload)
              .eq('id', state.settingRow.id)
              .select('*')
              .single(),
          'Memperbarui pengaturan pengumuman'
        );
        if (error) throw new Error(error.message);
        savedData = data;
      } else {
        const conflictCols = useEnglishCols
          ? 'school_id,academic_year_id'
          : 'sekolah_id,tahun_ajaran_id';
        const { data, error } = await runQueued(
          () =>
            sb
              .from('announcement_settings')
              .upsert(payload, { onConflict: conflictCols })
              .select('*')
              .single(),
          'Menyimpan pengaturan pengumuman'
        );
        if (error) throw new Error(error.message);
        savedData = data;
      }

      if (savedData) {
        state.settingRow = savedData;
      }

      updateDashboardCountdown(new Date());
      renderAllLivePreviews();
      toast(successMessage, 'success');
    } catch (err) {
      console.error('[admin-dashboard] save error:', err);
      toast(`Gagal menyimpan: ${err.message}`, 'error');
    } finally {
      state.isSaving = false;
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origText;
      }
    }
  }

  // ==========================================================================
  // 10. UPLOAD & KOMPRESI OTOMATIS 5 ASET GAMBAR SEKOLAH
  // ==========================================================================

  function renderAllAssetPreviews() {
    Object.keys(ASSET_PRESETS).forEach((key) => {
      renderSingleAssetPreview(key);
    });
  }

  function renderSingleAssetPreview(key, meta = null) {
    const preset = ASSET_PRESETS[key];
    const asset = state.assets[key] || { url: '', width: 0, height: 0, size_kb: 0 };
    const imgEl = $(`preview-${key}`);
    const infoEl = $(`info-${key}`);

    const hasUrl = Boolean(asset.url);
    if (imgEl) {
      imgEl.src = hasUrl ? asset.url : '';
      imgEl.classList.toggle('hidden', !hasUrl);
    }

    if (infoEl) {
      if (!hasUrl) {
        infoEl.textContent = preset.defaultInfo;
      } else if (meta) {
        const savedPct =
          meta.originalKB > 0
            ? Math.max(0, Math.round(((meta.originalKB - meta.compressedKB) / meta.originalKB) * 100))
            : 0;
        infoEl.textContent = `Terkompresi: ${meta.originalKB} KB → ${meta.compressedKB} KB (hemat ${savedPct}%)`;
      } else if (asset.size_kb) {
        infoEl.textContent = `Tersimpan (${asset.size_kb} KB • ${asset.width}×${asset.height}px)`;
      } else {
        infoEl.textContent = 'Gambar terpasang.';
      }
    }
  }

  async function compressImageInBrowser(file, key) {
    const preset = ASSET_PRESETS[key];
    if (!file || !file.type.startsWith('image/')) {
      throw new Error('File harus berupa gambar (PNG, JPG, WebP, atau SVG).');
    }

    const originalKB = +(file.size / 1024).toFixed(1);

    if (window.ImageCompress && typeof window.ImageCompress.compress === 'function') {
      const res = await window.ImageCompress.compress(file, {
        maxWidth: preset.maxWidth,
        maxHeight: preset.maxHeight,
        maxKB: preset.maxKB,
        preserveAlpha: preset.preserveAlpha,
        mimeType: preset.mimeType
      });
      return {
        ...res,
        originalKB,
        compressedKB: +(res.blob.size / 1024).toFixed(1)
      };
    }

    const img = await new Promise((resolve, reject) => {
      const objUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(objUrl);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error('File gambar tidak dapat dibaca.'));
      };
      image.src = objUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const ratio = Math.min(preset.maxWidth / natW, preset.maxHeight / natH, 1);
    const targetW = Math.max(1, Math.round(natW * ratio));
    const targetH = Math.max(1, Math.round(natH * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');

    if (!preset.preserveAlpha) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    } else {
      ctx.clearRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime = 'image/webp';
    let quality = 0.86;
    let blob = await new Promise((r) => canvas.toBlob(r, outMime, quality));

    while (blob && blob.size / 1024 > preset.maxKB && quality > 0.32) {
      quality -= 0.08;
      blob = await new Promise((r) => canvas.toBlob(r, outMime, quality));
    }

    if (blob && blob.size / 1024 > preset.maxKB) {
      canvas.width = Math.max(1, Math.round(targetW * 0.82));
      canvas.height = Math.max(1, Math.round(targetH * 0.82));
      const ctx2 = canvas.getContext('2d');
      if (!preset.preserveAlpha) {
        ctx2.fillStyle = '#ffffff';
        ctx2.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
      blob = await new Promise((r) => canvas.toBlob(r, outMime, 0.72));
    }

    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Gagal membaca hasil kompresi gambar.'));
      reader.readAsDataURL(blob);
    });

    return {
      blob,
      dataUrl,
      width: canvas.width,
      height: canvas.height,
      mimeType: blob.type || outMime,
      originalKB,
      compressedKB: +(blob.size / 1024).toFixed(1)
    };
  }

  async function uploadOrEncodeAsset(key, compressed) {
    const sb = getSb();
    const schoolId = state.school.id;
    const ext = compressed.mimeType === 'image/png' ? 'png' : 'webp';
    const path = `${schoolId}/${key}_${Date.now()}.${ext}`;

    for (const bucketName of ['school-assets', 'aset-sekolah']) {
      try {
        const { error } = await sb.storage.from(bucketName).upload(path, compressed.blob, {
          contentType: compressed.mimeType,
          cacheControl: '31536000',
          upsert: true
        });
        if (!error) {
          const { data } = sb.storage.from(bucketName).getPublicUrl(path);
          if (data && data.publicUrl) return data.publicUrl;
        }
      } catch (_) {}
    }

    return compressed.dataUrl;
  }

  async function handleAssetUpload(key, file) {
    const infoEl = $(`info-${key}`);
    if (infoEl) infoEl.textContent = 'Mengompresi gambar di browser...';

    try {
      const compressed = await compressImageInBrowser(file, key);
      if (infoEl) infoEl.textContent = 'Menyiapkan pratinjau...';
      const finalUrl = await uploadOrEncodeAsset(key, compressed);

      state.assets[key] = {
        url: finalUrl,
        width: compressed.width,
        height: compressed.height,
        size_kb: compressed.compressedKB
      };

      renderSingleAssetPreview(key, compressed);
      if (key === 'logo_sekolah') {
        renderShellLogos();
      }
      renderAllLivePreviews();
      toast(`${ASSET_PRESETS[key].label} berhasil dikompresi (${compressed.compressedKB} KB). Klik Simpan untuk menerapkan.`, 'success');
    } catch (err) {
      renderSingleAssetPreview(key);
      toast(err.message || 'Gagal mengunggah gambar.', 'error');
    }
  }

  function handleClearAsset(key) {
    state.assets[key] = { url: '', width: 0, height: 0, size_kb: 0 };
    const inputEl = document.querySelector(`[data-asset-input="${key}"]`);
    if (inputEl) inputEl.value = '';
    renderSingleAssetPreview(key);
    if (key === 'logo_sekolah') {
      renderShellLogos();
    }
    renderAllLivePreviews();
  }

  // ==========================================================================
  // 11. EDITOR LINK EKSTERNAL DINAMIS (TAB DOKUMEN)
  // ==========================================================================

  function renderExtraLinksEditor() {
    const container = $('ext-links-container');
    if (!container) return;

    const links = Array.isArray(state.docConfig.skl.extra_links)
      ? state.docConfig.skl.extra_links
      : [];

    container.innerHTML = '';
    if (links.length === 0) {
      container.innerHTML =
        '<div style="font-size:0.8rem;color:var(--muted);">Belum ada link tambahan. Klik "+ Tambah Link" jika ingin menambahkan tautan Google Drive / cloud tambahan.</div>';
      return;
    }

    links.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'ext-link-row';
      row.style.cssText = 'display:grid;grid-template-columns:1fr 1.5fr auto;gap:8px;margin-bottom:8px;align-items:center;';
      row.innerHTML = `
        <input type="text" class="input ext-link-label" placeholder="Label Link ${idx + 1} (mis. Unduh SKL Kelas XII)" value="${esc(item.label || '')}">
        <input type="url" class="input ext-link-url" placeholder="https://drive.google.com/..." value="${esc(item.url || '')}">
        <button type="button" class="btn btn-outline btn-xs" data-del-ext-link="${idx}" title="Hapus link">✕</button>
      `;
      container.appendChild(row);
    });

    container.querySelectorAll('[data-del-ext-link]').forEach((btn) => {
      btn.addEventListener('click', () => {
        collectRedaksiAndDocFromDOM();
        const idx = parseInt(btn.getAttribute('data-del-ext-link'), 10);
        state.docConfig.skl.extra_links.splice(idx, 1);
        renderExtraLinksEditor();
      });
    });
  }

  // ==========================================================================
  // 12. LIVE PREVIEW 3 DOKUMEN (KARTU PENGUMUMAN, SKL, TRANSKRIP NILAI)
  // ==========================================================================

  function getSamplePreviewData() {
    const jenjang = ((state.school && state.school.jenjang) || 'SMA').toUpperCase();
    const mapelByJenjang = {
      SD: [
        { mapel: 'Pendidikan Agama dan Budi Pekerti', nilai: 89.5 },
        { mapel: 'Pendidikan Pancasila', nilai: 88.0 },
        { mapel: 'Bahasa Indonesia', nilai: 91.25 },
        { mapel: 'Matematika', nilai: 87.5 },
        { mapel: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', nilai: 89.0 }
      ],
      SMP: [
        { mapel: 'Pendidikan Agama dan Budi Pekerti', nilai: 90.0 },
        { mapel: 'Pendidikan Pancasila', nilai: 88.5 },
        { mapel: 'Bahasa Indonesia', nilai: 91.0 },
        { mapel: 'Matematika', nilai: 87.75 },
        { mapel: 'Ilmu Pengetahuan Alam (IPA)', nilai: 89.25 },
        { mapel: 'Bahasa Inggris', nilai: 88.5 }
      ],
      SMA: [
        { mapel: 'Pendidikan Agama dan Budi Pekerti', nilai: 91.0 },
        { mapel: 'Bahasa Indonesia', nilai: 90.5 },
        { mapel: 'Matematika', nilai: 88.75 },
        { mapel: 'Bahasa Inggris', nilai: 89.25 },
        { mapel: 'Fisika', nilai: 87.5 },
        { mapel: 'Kimia', nilai: 88.0 }
      ],
      SMK: [
        { mapel: 'Pendidikan Agama dan Budi Pekerti', nilai: 90.5 },
        { mapel: 'Bahasa Indonesia', nilai: 89.0 },
        { mapel: 'Matematika', nilai: 87.5 },
        { mapel: 'Bahasa Inggris', nilai: 88.5 },
        { mapel: 'Konsentrasi Keahlian', nilai: 92.25 }
      ]
    };

    const rombelSample =
      jenjang === 'SD' ? 'VI-A' : jenjang === 'SMP' ? 'IX-A' : jenjang === 'SMK' ? 'XII TKJ 1' : 'XII MIPA 1';
    const jurusanSample =
      jenjang === 'SMK' ? 'Teknik Komputer dan Jaringan' : jenjang === 'SMA' ? 'MIPA' : '-';

    const firstStu = state.students.find((s) => s._is_active) || null;
    const skl = state.redaksi.skl;

    return {
      nama_siswa: firstStu ? firstStu._nama : 'ANANDA PUTRI PRATAMA',
      nis: firstStu ? firstStu._nis : '232410042',
      nisn: firstStu && firstStu._nisn ? firstStu._nisn : '0084519273',
      tempat_lahir: firstStu && firstStu._tempat_lahir ? firstStu._tempat_lahir : 'Jakarta',
      tanggal_lahir: firstStu && firstStu._tanggal_lahir ? firstStu._tanggal_lahir : '15/08/2008',
      ttl: `${firstStu && firstStu._tempat_lahir ? firstStu._tempat_lahir : 'Jakarta'}, ${
        firstStu && firstStu._tanggal_lahir ? firstStu._tanggal_lahir : '15/08/2008'
      }`,
      rombel: firstStu ? firstStu._rombel_name : rombelSample,
      jurusan: firstStu && firstStu._jurusan_name !== '-' ? firstStu._jurusan_name : jurusanSample,
      alamat: firstStu && firstStu._alamat ? firstStu._alamat : 'Jl. Merdeka No. 12, Kota Pendidikan',
      nama_ortu: firstStu && firstStu._nama_ortu ? firstStu._nama_ortu : 'Budi Santoso',
      status_lulus: firstStu ? firstStu._status_lulus : 'LULUS',
      keterangan:
        firstStu && firstStu._keterangan
          ? firstStu._keterangan
          : 'Memenuhi seluruh kriteria kelulusan satuan pendidikan.',
      nama_sekolah: getSchoolName(),
      tahun_ajaran: getAcademicYearName(),
      nama_ks: skl.nama_ks || 'Kepala Sekolah',
      nip_ks: skl.nip_ks || '-',
      jabatan_ks: skl.jabatan_ks || 'Kepala Sekolah',
      grades: mapelByJenjang[jenjang] || mapelByJenjang.SMA
    };
  }

  function applyVars(rawText, sample, extraVars = {}) {
    if (!rawText) return '';
    const dict = { ...sample, ...extraVars };
    return String(rawText).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => {
      if (Object.prototype.hasOwnProperty.call(dict, k)) {
        return esc(dict[k]);
      }
      return `{{${esc(k)}}}`;
    });
  }

  function renderAllLivePreviews() {
    collectRedaksiAndDocFromDOM();
    const sample = getSamplePreviewData();
    renderAnnouncementCardPreview(sample);
    renderSklPreview(sample);
    renderTranskripPreview(sample);
  }

  function renderAnnouncementCardPreview(sample) {
    const card = $('doc-live-preview-ann');
    if (!card) return;

    const ann = state.redaksi.ann;
    const cfg = state.docConfig.ann;
    const logoUrl =
      state.assets.logo_sekolah?.url ||
      (window.AppConfig && window.AppConfig.SVG_LOGO_SEKOLAH) ||
      '';
    const stempelUrl = state.assets.stempel?.url || '';
    const ttdUrl = state.assets.ttd_ks?.url || '';

    card.classList.toggle('is-landscape', cfg.orientasi === 'landscape');
    card.setAttribute('data-ann-theme', cfg.tema || 'blue-teal');

    const bioRows = [];
    const fields = ann.bio_fields || [];
    if (fields.includes('nama')) bioRows.push(['Nama Lengkap', sample.nama_siswa]);
    if (fields.includes('nis_nisn')) bioRows.push(['NIS / NISN', `${sample.nis} / ${sample.nisn}`]);
    if (fields.includes('nis')) bioRows.push(['NIS', sample.nis]);
    if (fields.includes('nisn')) bioRows.push(['NISN', sample.nisn]);
    if (fields.includes('ttl')) bioRows.push(['Tempat, Tgl Lahir', sample.ttl]);
    if (fields.includes('rombel')) bioRows.push(['Kelas / Rombel', sample.rombel]);
    if (fields.includes('jurusan')) bioRows.push(['Jurusan', sample.jurusan]);
    if (fields.includes('nama_ortu')) bioRows.push(['Nama Orang Tua', sample.nama_ortu]);

    const bioTableHtml =
      bioRows.length > 0
        ? `<div class="ann-live-bio-box">
            <table style="width:100%;border-collapse:collapse;">
              ${bioRows
                .map(
                  ([lbl, val]) => `
                <tr>
                  <td style="padding:3px 0;color:#475569;width:128px;">${esc(lbl)}</td>
                  <td style="padding:3px 4px;width:10px;">:</td>
                  <td style="padding:3px 0;font-weight:700;color:#0f172a;">${esc(val)}</td>
                </tr>`
                )
                .join('')}
            </table>
          </div>`
        : '';

    const isLulus = sample.status_lulus === 'LULUS';
    const pillStyle = isLulus
      ? 'background:#ecfdf5;color:#15803d;border-color:#86efac;'
      : 'background:#fef2f2;color:#b91c1c;border-color:#fecaca;';

    const statusMsg = isLulus
      ? applyVars(ann.kata_lulus, sample)
      : applyVars(ann.kata_tidak, sample);

    const ketHtml =
      ann.tampil_ket && ann.ket_tambahan
        ? `<div style="margin-top:10px;padding:8px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;font-size:0.78rem;color:#92400e;text-align:left;">
            <strong>Catatan:</strong> ${applyVars(ann.ket_tambahan, sample)}
          </div>`
        : '';

    let pengesahanHtml = '';
    if (ann.tampil_pengesahan) {
      const kotaTgl = ann.tampil_kota_tgl ? `${esc(ann.kota)}, ${esc(ann.tgl)}` : '';
      const jabatan = ann.tampil_jabatan ? `${esc(ann.jabatan_ks)},` : '';
      const stempelHtml =
        ann.tampil_stempel && stempelUrl
          ? `<img src="${esc(stempelUrl)}" alt="Stempel" style="position:absolute;left:50%;top:50%;transform:translate(-72%,-50%);width:68px;opacity:0.85;pointer-events:none;">`
          : '';
      const ttdHtml =
        ann.tampil_ttd && ttdUrl
          ? `<img src="${esc(ttdUrl)}" alt="TTD" style="position:relative;max-height:46px;max-width:110px;object-fit:contain;">`
          : '<div style="height:40px;"></div>';
      const namaKs = ann.tampil_nama_ks
        ? `<div style="font-weight:800;text-decoration:underline;font-size:0.82rem;">${esc(ann.nama_ks)}</div>`
        : '';
      const nipKs =
        ann.tampil_nip_ks && ann.nip_ks
          ? `<div style="font-size:0.74rem;color:#475569;">NIP. ${esc(ann.nip_ks)}</div>`
          : '';

      pengesahanHtml = `
        <div style="margin-top:14px;display:flex;justify-content:flex-end;">
          <div style="text-align:left;min-width:185px;font-size:0.78rem;color:#0f172a;">
            ${kotaTgl ? `<div>${kotaTgl}</div>` : ''}
            ${jabatan ? `<div>${jabatan}</div>` : ''}
            <div style="position:relative;height:50px;display:flex;align-items:center;justify-content:center;margin:2px 0;">
              ${stempelHtml}
              ${ttdHtml}
            </div>
            ${namaKs}
            ${nipKs}
          </div>
        </div>
      `;
    }

    const actionBtns = [];
    if (ann.tampil_btn_skl) {
      actionBtns.push(
        `<span style="display:inline-block;padding:6px 12px;border-radius:8px;background:#154c79;color:#fff;font-size:0.75rem;font-weight:700;">Download SKL</span>`
      );
    }
    if (ann.tampil_btn_transkrip) {
      actionBtns.push(
        `<span style="display:inline-block;padding:6px 12px;border-radius:8px;background:#1d7874;color:#fff;font-size:0.75rem;font-weight:700;">Transkrip Nilai</span>`
      );
    }
    if (ann.tampil_btn_custom) {
      actionBtns.push(
        `<span style="display:inline-block;padding:6px 12px;border-radius:8px;background:#0f766e;color:#fff;font-size:0.75rem;font-weight:700;">${esc(
          ann.custom_btn_label || 'Download Berkas'
        )}</span>`
      );
    }

    card.innerHTML = `
      <div class="ann-live-header">
        ${
          ann.tampil_logo && logoUrl
            ? `<div class="ann-live-logo-circle"><img src="${esc(logoUrl)}" alt="Logo"></div>`
            : ''
        }
        <div style="font-size:1.05rem;font-weight:900;letter-spacing:0.04em;text-transform:uppercase;">${esc(
          ann.judul
        )}</div>
        <div style="font-size:0.84rem;font-weight:700;opacity:0.95;margin-top:2px;">${esc(
          sample.nama_sekolah
        )}</div>
        <div style="font-size:0.74rem;opacity:0.85;margin-top:1px;">Tahun Ajaran ${esc(
          sample.tahun_ajaran
        )}</div>
      </div>

      <div class="ann-live-body">
        <div>
          <p style="margin:0;font-size:0.82rem;line-height:1.5;color:#334155;">${applyVars(
            ann.paragraf_awal,
            sample
          )}</p>
          ${bioTableHtml}
        </div>

        <div class="ann-live-status-box">
          <div style="font-size:0.8rem;font-weight:700;color:#475569;">${esc(
            ann.label_dinyatakan
          )}</div>
          <div class="ann-live-pill" style="${pillStyle}">${esc(sample.status_lulus)}</div>
          <p style="margin:0;font-size:0.8rem;line-height:1.48;color:#334155;">${statusMsg}</p>
          ${ketHtml}
          ${pengesahanHtml}
        </div>
      </div>

      ${
        actionBtns.length > 0
          ? `<div style="padding:10px 18px 14px;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;border-top:1px solid #e2e8f0;background:#f8fafc;">${actionBtns.join(
              ''
            )}</div>`
          : ''
      }

      <div class="ann-live-footer">
        <span>${esc(sample.nama_sekolah)}</span>
        <span>Simpan: .${esc((cfg.format || 'jpg').toUpperCase())}</span>
      </div>
    `;
  }

  function buildKopSuratHtml(modeKop, posisiLogo, tampilKop, kopTeks) {
    if (!tampilKop || modeKop === 'tanpa_kop') return '';

    const kopUrl = state.assets.kop?.url || '';
    const logoSekolah = state.assets.logo_sekolah?.url || '';
    const logoDaerah = state.assets.logo_daerah?.url || '';

    if (modeKop === 'kop_gambar' && kopUrl) {
      return `
        <div style="text-align:center;border-bottom:2px solid #0f172a;padding-bottom:6px;margin-bottom:12px;">
          <img src="${esc(kopUrl)}" alt="Kop Sekolah" style="max-width:100%;max-height:130px;object-fit:contain;">
        </div>
      `;
    }

    const lines = String(kopTeks || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const textBlock = lines
      .map((line, idx) => {
        if (idx === lines.length - 2 && lines.length >= 3) {
          return `<div style="font-size:1.18em;font-weight:800;letter-spacing:0.02em;">${esc(line)}</div>`;
        }
        if (idx === lines.length - 1 && lines.length >= 2) {
          return `<div style="font-size:0.8em;color:#334155;">${esc(line)}</div>`;
        }
        return `<div style="font-size:0.95em;font-weight:700;">${esc(line)}</div>`;
      })
      .join('');

    let leftHtml = '';
    let rightHtml = '';

    if (posisiLogo === 'kiri_kanan') {
      leftHtml = logoDaerah
        ? `<img src="${esc(logoDaerah)}" alt="Logo Daerah" style="max-width:64px;max-height:64px;object-fit:contain;">`
        : '';
      rightHtml = logoSekolah
        ? `<img src="${esc(logoSekolah)}" alt="Logo Sekolah" style="max-width:64px;max-height:64px;object-fit:contain;">`
        : '';
    } else if (posisiLogo === 'kiri_saja') {
      leftHtml = logoSekolah
        ? `<img src="${esc(logoSekolah)}" alt="Logo Sekolah" style="max-width:64px;max-height:64px;object-fit:contain;">`
        : '';
    } else if (posisiLogo === 'kanan_saja') {
      rightHtml = logoSekolah
        ? `<img src="${esc(logoSekolah)}" alt="Logo Sekolah" style="max-width:64px;max-height:64px;object-fit:contain;">`
        : '';
    }

    const cols =
      posisiLogo === 'sembunyikan' ? '1fr' : '68px 1fr 68px';

    return `
      <div style="display:grid;grid-template-columns:${cols};align-items:center;gap:8px;border-bottom:3px double #0f172a;padding-bottom:8px;margin-bottom:12px;">
        ${posisiLogo !== 'sembunyikan' ? `<div style="text-align:center;">${leftHtml}</div>` : ''}
        <div style="text-align:center;line-height:1.32;">${textBlock}</div>
        ${posisiLogo !== 'sembunyikan' ? `<div style="text-align:center;">${rightHtml}</div>` : ''}
      </div>
    `;
  }

  function buildSignatureBlockHtml({ kota, tgl, jabatan, namaKs, nipKs, posisiTtd, showStempel }) {
    const alignMap = {
      kanan: 'flex-end',
      tengah: 'center',
      kiri: 'flex-start'
    };
    const justify = alignMap[posisiTtd] || 'flex-end';
    const stempelUrl = state.assets.stempel?.url || '';
    const ttdUrl = state.assets.ttd_ks?.url || '';

    return `
      <div style="display:flex;justify-content:${justify};margin-top:18px;">
        <div style="width:235px;text-align:left;line-height:1.35;">
          <div>${esc(kota)}, ${esc(tgl)}</div>
          <div>${esc(jabatan)},</div>
          <div style="position:relative;height:68px;display:flex;align-items:center;justify-content:center;margin:4px 0;">
            ${
              showStempel && stempelUrl
                ? `<img src="${esc(stempelUrl)}" alt="Stempel" style="position:absolute;left:50%;top:50%;transform:translate(-76%,-50%);width:86px;opacity:0.84;pointer-events:none;">`
                : ''
            }
            ${
              ttdUrl
                ? `<img src="${esc(ttdUrl)}" alt="TTD KS" style="position:relative;max-width:125px;max-height:62px;object-fit:contain;">`
                : '<div style="height:54px;"></div>'
            }
          </div>
          <div style="font-weight:700;text-decoration:underline;">${esc(namaKs)}</div>
          ${nipKs ? `<div>NIP. ${esc(nipKs)}</div>` : ''}
        </div>
      </div>
    `;
  }

  function buildBioTableHtml(selectedFields, sample) {
    const labelMap = {
      nama: ['Nama Peserta Didik', sample.nama_siswa, true],
      nis: ['Nomor Induk Siswa (NIS)', sample.nis, false],
      nisn: ['NISN', sample.nisn, false],
      ttl: ['Tempat, Tanggal Lahir', sample.ttl, false],
      rombel: ['Kelas / Rombel', sample.rombel, false],
      jurusan: ['Kompetensi / Jurusan', sample.jurusan, false],
      nama_ortu: ['Nama Orang Tua / Wali', sample.nama_ortu, false],
      alamat: ['Alamat', sample.alamat, false],
      status_lulus: ['Status Kelulusan', sample.status_lulus, true]
    };

    const rows = (selectedFields || [])
      .map((key) => labelMap[key])
      .filter(Boolean);

    if (rows.length === 0) return '';

    return `
      <table style="width:100%;margin:8px 0 10px 14px;border-collapse:collapse;">
        ${rows
          .map(
            ([lbl, val, bold]) => `
          <tr>
            <td style="width:185px;padding:2px 0;vertical-align:top;">${esc(lbl)}</td>
            <td style="width:14px;padding:2px 0;vertical-align:top;">:</td>
            <td style="padding:2px 0;${bold ? 'font-weight:700;' : ''}">${esc(val)}</td>
          </tr>`
          )
          .join('')}
      </table>
    `;
  }

  function renderSklPreview(sample) {
    const sheet = $('doc-live-preview-sheet');
    if (!sheet) return;

    const skl = state.redaksi.skl;
    const cfg = state.docConfig.skl;
    const paper = PAPER_SIZES[cfg.kertas] || PAPER_SIZES.A4;

    sheet.style.width = '100%';
    sheet.style.maxWidth = `${paper.widthMm}mm`;
    sheet.style.minHeight = `${Math.round(paper.heightMm * 0.85)}mm`;
    sheet.style.padding = `${cfg.margin_top}mm ${cfg.margin_right}mm ${cfg.margin_bottom}mm ${cfg.margin_left}mm`;
    sheet.style.fontSize = `${cfg.font}pt`;
    sheet.style.fontFamily = "'Times New Roman', Times, serif";
    sheet.style.lineHeight = '1.45';
    sheet.style.background = '#ffffff';
    sheet.style.color = '#0f172a';
    sheet.style.boxSizing = 'border-box';

    const kopHtml = buildKopSuratHtml(skl.pakai_kop, cfg.posisi_logo, cfg.tampil_kop, skl.kop_teks);
    const bioHtml = buildBioTableHtml(skl.bio_fields, sample);

    let gradesHtml = '';
    if (cfg.tampil_nilai) {
      gradesHtml = `
        <table style="width:100%;border-collapse:collapse;margin:10px 0;font-size:0.92em;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="border:1px solid #0f172a;padding:4px 6px;width:36px;">No</th>
              <th style="border:1px solid #0f172a;padding:4px 8px;text-align:left;">Mata Pelajaran</th>
              <th style="border:1px solid #0f172a;padding:4px 8px;width:85px;">Nilai</th>
            </tr>
          </thead>
          <tbody>
            ${sample.grades
              .map(
                (g, i) => `
              <tr>
                <td style="border:1px solid #0f172a;padding:3px 6px;text-align:center;">${i + 1}</td>
                <td style="border:1px solid #0f172a;padding:3px 8px;">${esc(g.mapel)}</td>
                <td style="border:1px solid #0f172a;padding:3px 8px;text-align:center;font-weight:700;">${g.nilai.toFixed(
                  2
                )}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      `;
    }

    const sigHtml = buildSignatureBlockHtml({
      kota: skl.kota,
      tgl: skl.tgl,
      jabatan: skl.jabatan_ks,
      namaKs: skl.nama_ks,
      nipKs: skl.nip_ks,
      posisiTtd: cfg.posisi_ttd,
      showStempel: cfg.stempel
    });

    sheet.innerHTML = `
      ${kopHtml}
      <div style="text-align:center;margin:8px 0 12px;">
        <div style="font-size:1.15em;font-weight:700;text-decoration:underline;">${esc(skl.judul)}</div>
        ${skl.nomor ? `<div style="margin-top:2px;">Nomor: ${applyVars(skl.nomor, sample)}</div>` : ''}
      </div>
      ${skl.p1a ? `<p style="margin:0 0 6px;text-align:justify;">${applyVars(skl.p1a, sample)}</p>` : ''}
      ${skl.p1b ? `<p style="margin:0 0 6px;text-align:justify;">${applyVars(skl.p1b, sample)}</p>` : ''}
      ${bioHtml}
      ${skl.p2a ? `<p style="margin:6px 0;text-align:justify;">${applyVars(skl.p2a, sample)}</p>` : ''}
      ${gradesHtml}
      ${skl.p2b ? `<p style="margin:6px 0;text-align:justify;">${applyVars(skl.p2b, sample)}</p>` : ''}
      ${skl.penutup ? `<p style="margin:8px 0 0;text-align:justify;">${applyVars(skl.penutup, sample)}</p>` : ''}
      ${sigHtml}
    `;
  }

  function formatGradeNumber(val, decimals) {
    const num = Number(val) || 0;
    return num.toFixed(decimals).replace('.', ',');
  }

  function getGradePredicate(val) {
    const n = Number(val) || 0;
    if (n >= 90) return 'A';
    if (n >= 80) return 'B';
    if (n >= 70) return 'C';
    return 'D';
  }

  function renderTranskripPreview(sample) {
    const sheet = $('doc-live-preview-transkrip');
    if (!sheet) return;

    const tr = state.redaksi.transkrip;
    const skl = state.redaksi.skl;
    const cfg = state.docConfig.transkrip;
    const paper = PAPER_SIZES[cfg.kertas] || PAPER_SIZES.A4;
    const decimals = Number.isFinite(cfg.desimal) ? cfg.desimal : 2;

    sheet.style.width = '100%';
    sheet.style.maxWidth = `${paper.widthMm}mm`;
    sheet.style.minHeight = `${Math.round(paper.heightMm * 0.85)}mm`;
    sheet.style.padding = `${cfg.margin_top}mm ${cfg.margin_right}mm ${cfg.margin_bottom}mm ${cfg.margin_left}mm`;
    sheet.style.fontSize = `${cfg.font}pt`;
    sheet.style.fontFamily = "'Times New Roman', Times, serif";
    sheet.style.lineHeight = '1.42';
    sheet.style.background = '#ffffff';
    sheet.style.color = '#0f172a';
    sheet.style.boxSizing = 'border-box';

    const kopHtml = buildKopSuratHtml(skl.pakai_kop, cfg.posisi_logo, cfg.tampil_kop, skl.kop_teks);
    const bioHtml = buildBioTableHtml(tr.bio_fields, sample);

    const grades = sample.grades || [];
    const sumVal = grades.reduce((acc, item) => acc + (Number(item.nilai) || 0), 0);
    const avgVal = grades.length > 0 ? sumVal / grades.length : 0;

    const bodyRows = grades
      .map(
        (g, idx) => `
      <tr>
        <td style="border:1px solid #0f172a;padding:4px 6px;text-align:center;">${idx + 1}</td>
        <td style="border:1px solid #0f172a;padding:4px 8px;">${esc(g.mapel)}</td>
        <td style="border:1px solid #0f172a;padding:4px 8px;text-align:center;font-weight:700;">${formatGradeNumber(
          g.nilai,
          decimals
        )}</td>
        ${
          cfg.tampil_predikat
            ? `<td style="border:1px solid #0f172a;padding:4px 8px;text-align:center;font-weight:700;">${getGradePredicate(
                g.nilai
              )}</td>`
            : ''
        }
      </tr>`
      )
      .join('');

    const summaryRows = [];
    if (cfg.tampil_jumlah) {
      summaryRows.push(`
        <tr style="background:#f8fafc;font-weight:700;">
          <td colspan="2" style="border:1px solid #0f172a;padding:4px 8px;text-align:right;">Jumlah Nilai</td>
          <td style="border:1px solid #0f172a;padding:4px 8px;text-align:center;">${formatGradeNumber(
            sumVal,
            decimals
          )}</td>
          ${cfg.tampil_predikat ? '<td style="border:1px solid #0f172a;padding:4px 8px;text-align:center;">-</td>' : ''}
        </tr>
      `);
    }
    if (cfg.tampil_rata) {
      summaryRows.push(`
        <tr style="background:#f1f5f9;font-weight:700;">
          <td colspan="2" style="border:1px solid #0f172a;padding:4px 8px;text-align:right;">Rata-Rata Nilai</td>
          <td style="border:1px solid #0f172a;padding:4px 8px;text-align:center;">${formatGradeNumber(
            avgVal,
            decimals
          )}</td>
          ${
            cfg.tampil_predikat
              ? `<td style="border:1px solid #0f172a;padding:4px 8px;text-align:center;">${getGradePredicate(
                  avgVal
                )}</td>`
              : ''
          }
        </tr>
      `);
    }

    const sigHtml = buildSignatureBlockHtml({
      kota: tr.kota,
      tgl: tr.tgl,
      jabatan: tr.jabatan_ks,
      namaKs: tr.nama_ks,
      nipKs: tr.nip_ks,
      posisiTtd: cfg.posisi_ttd,
      showStempel: cfg.stempel
    });

    sheet.innerHTML = `
      ${kopHtml}
      <div style="text-align:center;margin:8px 0 12px;">
        <div style="font-size:1.15em;font-weight:700;text-decoration:underline;">${esc(tr.judul)}</div>
        ${tr.nomor ? `<div style="margin-top:2px;">Nomor: ${applyVars(tr.nomor, sample)}</div>` : ''}
      </div>
      ${
        tr.pembuka
          ? `<p style="margin:0 0 6px;text-align:justify;">${applyVars(tr.pembuka, sample, {
              jabatan_ks: tr.jabatan_ks
            })}</p>`
          : ''
      }
      ${bioHtml}
      <table style="width:100%;border-collapse:collapse;margin:10px 0;font-size:${cfg.font_tabel}pt;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="border:1px solid #0f172a;padding:5px 6px;width:36px;">No</th>
            <th style="border:1px solid #0f172a;padding:5px 8px;text-align:left;">Mata Pelajaran</th>
            <th style="border:1px solid #0f172a;padding:5px 8px;width:90px;">Nilai Akhir</th>
            ${
              cfg.tampil_predikat
                ? '<th style="border:1px solid #0f172a;padding:5px 8px;width:72px;">Predikat</th>'
                : ''
            }
          </tr>
        </thead>
        <tbody>
          ${bodyRows}
          ${summaryRows.join('')}
        </tbody>
      </table>
      ${
        tr.catatan_kkm
          ? `<p style="margin:6px 0;font-size:0.9em;font-style:italic;">${applyVars(tr.catatan_kkm, sample)}</p>`
          : ''
      }
      ${tr.penutup ? `<p style="margin:8px 0 0;text-align:justify;">${applyVars(tr.penutup, sample)}</p>` : ''}
      ${sigHtml}
    `;
  }

  // ==========================================================================
  // 13. MANAJEMEN ROMBEL & DATA SISWA (TAB 4)
  // ==========================================================================

  function renderRombelFilterOptions() {
    const selectEl = $('select-rombel-filter');
    if (!selectEl) return;

    const counts = new Map();
    state.students.forEach((s) => {
      const rb = s._rombel_name || '-';
      counts.set(rb, (counts.get(rb) || 0) + 1);
    });

    const rombelNames = new Set(
      state.rombels.map((r) => (r.name || r.nama_rombel || '').trim()).filter(Boolean)
    );
    counts.forEach((_, key) => {
      if (key !== '-') rombelNames.add(key);
    });

    const sortedRombels = Array.from(rombelNames).sort((a, b) =>
      a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
    );

    const prevVal = state.siswaFilterRombel;
    selectEl.innerHTML = '';

    const optAll = document.createElement('option');
    optAll.value = '';
    optAll.textContent = `Semua Rombel (${state.students.length} Siswa)`;
    selectEl.appendChild(optAll);

    const optSearch = document.createElement('option');
    optSearch.value = '__SEARCH__';
    optSearch.textContent = '🔍 Cari Siswa (Nama / NIS / NISN / Alamat)...';
    selectEl.appendChild(optSearch);

    sortedRombels.forEach((rbName) => {
      const opt = document.createElement('option');
      opt.value = rbName;
      opt.textContent = `${rbName} (${counts.get(rbName) || 0} siswa)`;
      selectEl.appendChild(opt);
    });

    if (prevVal && Array.from(selectEl.options).some((o) => o.value === prevVal)) {
      selectEl.value = prevVal;
    } else {
      selectEl.value = '';
      state.siswaFilterRombel = '';
    }
  }

  function getFilteredAndSortedStudents() {
    let list = state.students.slice();

    if (state.siswaFilterRombel && state.siswaFilterRombel !== '__SEARCH__') {
      list = list.filter((s) => s._rombel_name === state.siswaFilterRombel);
    }

    const q = state.siswaSearchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (s) =>
          s._nama.toLowerCase().includes(q) ||
          s._nis.toLowerCase().includes(q) ||
          s._nisn.toLowerCase().includes(q) ||
          s._rombel_name.toLowerCase().includes(q) ||
          s._jurusan_name.toLowerCase().includes(q) ||
          s._tempat_lahir.toLowerCase().includes(q) ||
          s._alamat.toLowerCase().includes(q) ||
          s._nama_ortu.toLowerCase().includes(q)
      );
    }

    const col = state.siswaSortCol;
    const factor = state.siswaSortDir === 'asc' ? 1 : -1;

    if (col && col !== 'no') {
      list.sort((a, b) => {
        if (col === 'aktif') {
          return ((a._is_active ? 1 : 0) - (b._is_active ? 1 : 0)) * factor;
        }
        if (col === 'waktu_cek') {
          const tA = a._checked_at ? Date.parse(a._checked_at) || 0 : -1;
          const tB = b._checked_at ? Date.parse(b._checked_at) || 0 : -1;
          if (tA === tB) {
            return a._nama.localeCompare(b._nama, 'id', { sensitivity: 'base' });
          }
          return (tA - tB) * factor;
        }
        const fieldMap = {
          nama: '_nama',
          rombel: '_rombel_name',
          jurusan: '_jurusan_name',
          nis: '_nis',
          nisn: '_nisn',
          tempat_lahir: '_tempat_lahir',
          tanggal_lahir: '_tanggal_lahir',
          alamat: '_alamat',
          ortu: '_nama_ortu',
          password: '_password',
          status: '_status_lulus',
          keterangan: '_keterangan'
        };
        const prop = fieldMap[col] || '_nama';
        return String(a[prop] || '').localeCompare(String(b[prop] || ''), 'id', {
          numeric: true,
          sensitivity: 'base'
        }) * factor;
      });
    } else if (col === 'no' && state.siswaSortDir === 'desc') {
      list.reverse();
    }

    return list;
  }

  function renderStudentsTable() {
    const totalAll = state.students.length;
    const activeList = state.students.filter((s) => s._is_active);
    const lulusAll = activeList.filter((s) => s._status_lulus === 'LULUS').length;
    const tidakAll = activeList.filter((s) => s._status_lulus !== 'LULUS').length;
    const nonAktifAll = state.students.filter((s) => !s._is_active).length;

    const rombelSet = new Set(
      state.rombels.map((r) => (r.name || r.nama_rombel || '').trim()).filter(Boolean)
    );
    state.students.forEach((s) => {
      if (s._rombel_name && s._rombel_name !== '-') rombelSet.add(s._rombel_name);
    });

    setText('stu-stat-total', totalAll.toLocaleString('id-ID'));
    setText('stu-stat-lulus', lulusAll.toLocaleString('id-ID'));
    setText('stu-stat-tidak', tidakAll.toLocaleString('id-ID'));
    setText('stu-stat-rombel', rombelSet.size.toLocaleString('id-ID'));
    setText('stu-stat-nonaktif', nonAktifAll.toLocaleString('id-ID'));

    const validIds = new Set(state.students.map((s) => String(s.id)));
    Array.from(state.selectedStudentIds).forEach((id) => {
      if (!validIds.has(id)) state.selectedStudentIds.delete(id);
    });

    const filtered = getFilteredAndSortedStudents();
    const totalFiltered = filtered.length;
    const pageSize = state.siswaPageSize === 'ALL' ? Math.max(1, totalFiltered) : Number(state.siswaPageSize) || 20;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));

    if (state.siswaCurrentPage > totalPages) state.siswaCurrentPage = totalPages;
    if (state.siswaCurrentPage < 1) state.siswaCurrentPage = 1;

    const startIdx = (state.siswaCurrentPage - 1) * pageSize;
    const pageRows = state.siswaPageSize === 'ALL' ? filtered : filtered.slice(startIdx, startIdx + pageSize);

    const tbody = $('tbody-siswa');
    if (!tbody) return;

    if (pageRows.length === 0) {
      const emptyMsg =
        totalAll === 0
          ? state.lastLoadDiagnostic
            ? esc(state.lastLoadDiagnostic)
            : 'Belum ada data siswa pada tahun ajaran aktif.'
          : 'Tidak ada data siswa yang cocok dengan filter atau pencarian.';
      tbody.innerHTML = `
        <tr>
          <td colspan="16" style="text-align:center;color:${
            state.lastLoadDiagnostic && totalAll === 0 ? 'var(--danger, #dc2626)' : 'var(--muted)'
          };padding:24px;">
            ${emptyMsg}
          </td>
        </tr>
      `;
    } else {
      const frag = document.createDocumentFragment();
      pageRows.forEach((s, idx) => {
        const tr = document.createElement('tr');
        if (!s._is_active) tr.classList.add('stu-row-inactive');

        const rowNum = startIdx + idx + 1;
        const checkedAttr = state.selectedStudentIds.has(String(s.id)) ? 'checked' : '';

        const statusLulusBadge =
          s._status_lulus === 'LULUS'
            ? '<span class="badge badge-success">LULUS</span>'
            : s._status_lulus === 'DITUNDA'
            ? '<span class="badge badge-warning">DITUNDA</span>'
            : '<span class="badge badge-danger">TIDAK LULUS</span>';

        const activeBadge = s._is_active
          ? '<span class="badge badge-teal">Aktif</span>'
          : '<span class="badge-muted">Non-Aktif</span>';

        const toggleBtnClass = s._is_active ? 'btn-warn-soft' : 'btn-success-soft';
        const toggleBtnLabel = s._is_active ? 'Nonaktifkan' : 'Aktifkan';
        const waktuCekFormatted = formatCheckTimestampShort(s._checked_at, state.jadwal.zona);
        const waktuCekCellHtml = s._checked_at
          ? `<span class="tabular" style="font-weight:600;color:var(--text);">${esc(waktuCekFormatted)}</span>`
          : `<span style="color:var(--muted);">-</span>`;

        tr.innerHTML = `
          <td class="col-no">
            <span class="td-no-wrap">
              <input type="checkbox" class="stu-row-chk" data-stu-id="${esc(s.id)}" ${checkedAttr}>
              <span>${rowNum}</span>
            </span>
          </td>
          <td class="col-nama sticky-nama-col" style="font-weight:700;">${esc(s._nama)}</td>
          <td>${esc(s._rombel_name)}</td>
          <td><span class="cell-clamp-2">${esc(s._jurusan_name)}</span></td>
          <td class="tabular">${esc(s._nis)}</td>
          <td class="tabular">${esc(s._nisn || '-')}</td>
          <td>${esc(s._tempat_lahir || '-')}</td>
          <td class="tabular">${esc(s._tanggal_lahir || '-')}</td>
          <td><span class="cell-clamp-2">${esc(s._alamat || '-')}</span></td>
          <td>${esc(s._nama_ortu || '-')}</td>
          <td><span class="stu-pass-pill">${esc(s._password)}</span></td>
          <td>${statusLulusBadge}</td>
          <td><span class="cell-clamp-2">${esc(s._keterangan || '-')}</span></td>
          <td>${activeBadge}</td>
          <td>${waktuCekCellHtml}</td>
          <td>
            <div style="display:inline-flex;align-items:center;gap:4px;">
              <button type="button" class="btn btn-outline btn-xs" data-edit-stu="${esc(s.id)}">Edit</button>
              <button type="button" class="btn btn-xs ${toggleBtnClass}" data-toggle-active="${esc(s.id)}">${toggleBtnLabel}</button>
            </div>
          </td>
        `;
        frag.appendChild(tr);
      });

      tbody.innerHTML = '';
      tbody.appendChild(frag);
    }

    const summaryEl = $('siswa-table-summary');
    if (summaryEl) {
      summaryEl.innerHTML = `<span class="lbl-desktop">Menampilkan </span>${pageRows.length} dari ${totalFiltered} Siswa`;
    }
    setText('siswa-page-indicator', `Hal ${state.siswaCurrentPage} / ${totalPages}`);

    const prevBtn = $('btn-prev-page');
    const nextBtn = $('btn-next-page');
    if (prevBtn) prevBtn.disabled = state.siswaCurrentPage <= 1 || totalFiltered === 0;
    if (nextBtn) nextBtn.disabled = state.siswaCurrentPage >= totalPages || totalFiltered === 0;

    syncSelectionControlsUI(pageRows);
    updateStudentSortHeadersUI();
  }

  function syncSelectionControlsUI(currentPageRows = null) {
    const count = state.selectedStudentIds.size;
    const delBtn = $('btn-delete-selected');
    if (delBtn) {
      delBtn.disabled = count === 0;
      delBtn.textContent = `Hapus (${count})`;
    }

    const editSelBtn = $('btn-edit-selected');
    if (editSelBtn) {
      editSelBtn.classList.toggle('hidden', count !== 1);
    }

    const chkAll = $('chk-header-all');
    if (chkAll && currentPageRows) {
      chkAll.checked =
        currentPageRows.length > 0 &&
        currentPageRows.every((s) => state.selectedStudentIds.has(String(s.id)));
    }
  }

  function updateStudentSortHeadersUI() {
    document.querySelectorAll('#table-siswa-master thead th.sortable-th').forEach((th) => {
      const col = th.getAttribute('data-sort-col');
      const ind = th.querySelector('.sort-ind');
      if (col === state.siswaSortCol) {
        th.classList.add('sort-active');
        if (ind) ind.textContent = state.siswaSortDir === 'asc' ? '▲' : '▼';
      } else {
        th.classList.remove('sort-active');
        if (ind) ind.textContent = '⇅';
      }
    });
  }

  async function toggleStudentActiveStatus(studentId) {
    const stu = state.students.find((s) => String(s.id) === String(studentId));
    if (!stu) return;

    const nextActive = !stu._is_active;
    const sb = getSb();

    try {
      const stuTable = state.dbSchema.studentTable || 'students';
      const { error } = await runQueued(
        () => sb.from(stuTable).update({ is_active: nextActive }).eq('id', stu.id),
        'Mengubah status akun siswa'
      );
      if (error) throw new Error(error.message);

      stu.is_active = nextActive;
      stu._is_active = nextActive;
      renderDashboardSummary();
      renderStudentsTable();
      renderDriveLinksStatusUi();
      toast(
        `Akun ${stu._nama} berhasil ${nextActive ? 'diaktifkan kembali' : 'dinonaktifkan'}.`,
        'success'
      );
    } catch (err) {
      toast(`Gagal mengubah status siswa: ${err.message}`, 'error');
    }
  }

  async function deleteSelectedStudents() {
    const ids = Array.from(state.selectedStudentIds);
    if (ids.length === 0) return;

    if (
      !window.confirm(
        `Yakin ingin menghapus permanen ${ids.length} data siswa terpilih? Tindakan ini tidak dapat dibatalkan.`
      )
    ) {
      return;
    }

    const sb = getSb();
    const stuTable = state.dbSchema.studentTable || 'students';
    const delBtn = $('btn-delete-selected');
    if (delBtn) delBtn.disabled = true;

    try {
      const BATCH = 100;
      for (let i = 0; i < ids.length; i += BATCH) {
        const chunk = ids.slice(i, i + BATCH);
        const { error } = await runQueued(
          () => sb.from(stuTable).delete().in('id', chunk),
          'Menghapus data siswa terpilih'
        );
        if (error) throw new Error(error.message);
      }

      const deletedSet = new Set(ids);
      state.students = state.students.filter((s) => !deletedSet.has(String(s.id)));
      state.selectedStudentIds.clear();

      renderDashboardSummary();
      renderRombelFilterOptions();
      renderStudentsTable();
      renderDriveLinksStatusUi();
      toast(`${ids.length} data siswa berhasil dihapus.`, 'success');
    } catch (err) {
      toast(`Gagal menghapus siswa: ${err.message}`, 'error');
    } finally {
      syncSelectionControlsUI();
    }
  }


  // ==========================================================================
  // 13B. EKSPOR DATA SISWA KE EXCEL (.XLSX) DENGAN POPUP FILTER CEKLIST
  // ==========================================================================

  function renderExportChecklistGroup(containerId, groupKey, items) {
    const container = $(containerId);
    if (!container) return;

    if (!items || items.length === 0) {
      container.innerHTML = `<span style="font-size:0.78rem;color:var(--muted);">Tidak ada data tersedia.</span>`;
      return;
    }

    container.innerHTML = items
      .map(
        (item) => `
        <label class="export-chk-chip">
          <input type="checkbox" class="export-filter-chk" data-export-group="${esc(groupKey)}" value="${esc(item.value)}" checked>
          <span>${esc(item.label)}</span>
          <span class="export-chk-count">(${item.count})</span>
        </label>
      `
      )
      .join('');
  }

  function getSelectedExportFilterSets() {
    const groups = {
      rombel: new Set(),
      jurusan: new Set(),
      status: new Set(),
      aktif: new Set(),
      cek: new Set()
    };

    document.querySelectorAll('#export-siswa-modal .export-filter-chk:checked').forEach((cb) => {
      const grp = cb.getAttribute('data-export-group');
      if (grp && groups[grp]) {
        groups[grp].add(cb.value);
      }
    });

    return groups;
  }

  function getMatchingStudentsForExport() {
    const sets = getSelectedExportFilterSets();
    if (
      sets.rombel.size === 0 ||
      sets.jurusan.size === 0 ||
      sets.status.size === 0 ||
      sets.aktif.size === 0 ||
      sets.cek.size === 0
    ) {
      return [];
    }

    return state.students.filter((s) => {
      const rb = (s._rombel_name || '-').trim() || '-';
      const jr = (s._jurusan_name || '-').trim() || '-';
      const st = s._status_lulus || 'LULUS';
      const ak = s._is_active ? 'AKTIF' : 'NONAKTIF';
      const ck = s._checked_at ? 'SUDAH' : 'BELUM';

      return (
        sets.rombel.has(rb) &&
        sets.jurusan.has(jr) &&
        sets.status.has(st) &&
        sets.aktif.has(ak) &&
        sets.cek.has(ck)
      );
    });
  }

  function updateExportPreviewCount() {
    const total = state.students.length;
    const matched = getMatchingStudentsForExport().length;
    setText('export-match-count', matched.toLocaleString('id-ID'));
    setText('export-total-count', total.toLocaleString('id-ID'));

    const banner = $('export-summary-banner');
    if (banner) {
      banner.classList.toggle('is-empty', matched === 0);
    }

    const confirmBtn = $('btn-confirm-export-siswa');
    if (confirmBtn) {
      confirmBtn.disabled = matched === 0;
    }
  }

  function openExportSiswaModal() {
    const modal = $('export-siswa-modal');
    if (!modal) return;

    if (!state.students || state.students.length === 0) {
      toast('Belum ada data siswa untuk diekspor.', 'warning');
      return;
    }

    const rombelCounts = new Map();
    const jurusanCounts = new Map();
    const statusCounts = { LULUS: 0, 'TIDAK LULUS': 0, DITUNDA: 0 };
    const aktifCounts = { AKTIF: 0, NONAKTIF: 0 };
    const cekCounts = { SUDAH: 0, BELUM: 0 };

    state.rombels.forEach((r) => {
      const name = (r.name || r.nama_rombel || '').trim();
      if (name && !rombelCounts.has(name)) rombelCounts.set(name, 0);
      const jur = (r.jurusan || '').trim();
      if (jur && jur !== '-' && !jurusanCounts.has(jur)) jurusanCounts.set(jur, 0);
    });

    state.students.forEach((s) => {
      const rb = (s._rombel_name || '-').trim() || '-';
      rombelCounts.set(rb, (rombelCounts.get(rb) || 0) + 1);

      const jr = (s._jurusan_name || '-').trim() || '-';
      jurusanCounts.set(jr, (jurusanCounts.get(jr) || 0) + 1);

      const st = s._status_lulus || 'LULUS';
      statusCounts[st] = (statusCounts[st] || 0) + 1;

      if (s._is_active) aktifCounts.AKTIF += 1;
      else aktifCounts.NONAKTIF += 1;

      if (s._checked_at) cekCounts.SUDAH += 1;
      else cekCounts.BELUM += 1;
    });

    const rombelItems = Array.from(rombelCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'id', { numeric: true, sensitivity: 'base' }))
      .map(([val, count]) => ({
        value: val,
        label: val === '-' ? 'Tanpa Rombel (-)' : val,
        count
      }));

    const jurusanItems = Array.from(jurusanCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'id', { numeric: true, sensitivity: 'base' }))
      .map(([val, count]) => ({
        value: val,
        label: val === '-' ? 'Tanpa Jurusan (-)' : val,
        count
      }));

    const statusItems = [
      { value: 'LULUS', label: 'LULUS', count: statusCounts.LULUS || 0 },
      { value: 'TIDAK LULUS', label: 'TIDAK LULUS', count: statusCounts['TIDAK LULUS'] || 0 },
      { value: 'DITUNDA', label: 'DITUNDA', count: statusCounts.DITUNDA || 0 }
    ];

    const aktifItems = [
      { value: 'AKTIF', label: 'Aktif', count: aktifCounts.AKTIF || 0 },
      { value: 'NONAKTIF', label: 'Non-Aktif', count: aktifCounts.NONAKTIF || 0 }
    ];

    const cekItems = [
      { value: 'SUDAH', label: 'Sudah Cek', count: cekCounts.SUDAH || 0 },
      { value: 'BELUM', label: 'Belum Cek', count: cekCounts.BELUM || 0 }
    ];

    renderExportChecklistGroup('export-filter-rombel-list', 'rombel', rombelItems);
    renderExportChecklistGroup('export-filter-jurusan-list', 'jurusan', jurusanItems);
    renderExportChecklistGroup('export-filter-status-list', 'status', statusItems);
    renderExportChecklistGroup('export-filter-aktif-list', 'aktif', aktifItems);
    renderExportChecklistGroup('export-filter-cek-list', 'cek', cekItems);

    updateExportPreviewCount();
    modal.classList.add('open', 'is-visible');
  }

  function closeExportSiswaModal() {
    const modal = $('export-siswa-modal');
    if (modal) modal.classList.remove('open', 'is-visible');
  }

  async function executeExportSiswaXlsx() {
    const matchedStudents = getMatchingStudentsForExport();
    if (matchedStudents.length === 0) {
      toast('Tidak ada data siswa yang cocok dengan filter ceklist.', 'warning');
      return;
    }

    const confirmBtn = $('btn-confirm-export-siswa');
    const origHtml = confirmBtn ? confirmBtn.innerHTML : '';
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Menyiapkan Excel...';
    }

    try {
      const XLSX = await ensureSheetJS();
      const includeGrades = isChecked('export-include-grades');

      // Urutkan berdasarkan Rombel lalu Nama Siswa agar rapi di file Excel
      const sorted = matchedStudents.slice().sort((a, b) => {
        const cmpRb = String(a._rombel_name || '').localeCompare(String(b._rombel_name || ''), 'id', {
          numeric: true,
          sensitivity: 'base'
        });
        if (cmpRb !== 0) return cmpRb;
        return String(a._nama || '').localeCompare(String(b._nama || ''), 'id', {
          sensitivity: 'base'
        });
      });

      const gradeKeys = [];
      if (includeGrades) {
        const seenKeys = new Set();
        sorted.forEach((s) => {
          const g = s._grades;
          if (g && typeof g === 'object' && !Array.isArray(g)) {
            Object.keys(g).forEach((k) => {
              const cleanKey = String(k || '').trim();
              if (cleanKey && !seenKeys.has(cleanKey)) {
                seenKeys.add(cleanKey);
                gradeKeys.push(cleanKey);
              }
            });
          }
        });
      }

      const baseHeaders = [
        'No',
        'Nama Siswa',
        'Rombel',
        'Jurusan',
        'NIS',
        'NISN',
        'Tempat Lahir',
        'Tanggal Lahir',
        'Alamat',
        'Nama Ortu',
        'Password',
        'Kelulusan',
        'Keterangan',
        'Status',
        'Waktu Cek'
      ];
      const allHeaders = includeGrades ? baseHeaders.concat(gradeKeys) : baseHeaders;

      const rowsAoa = sorted.map((s, idx) => {
        const row = [
          idx + 1,
          s._nama || '',
          s._rombel_name || '-',
          s._jurusan_name || '-',
          s._nis || '',
          s._nisn || '-',
          s._tempat_lahir || '-',
          s._tanggal_lahir || '-',
          s._alamat || '-',
          s._nama_ortu || '-',
          s._password || '',
          s._status_lulus || 'LULUS',
          s._keterangan || '-',
          s._is_active ? 'Aktif' : 'Non-Aktif',
          formatCheckTimestampShort(s._checked_at, state.jadwal.zona)
        ];

        if (includeGrades && gradeKeys.length > 0) {
          const gObj = s._grades && typeof s._grades === 'object' ? s._grades : {};
          gradeKeys.forEach((k) => {
            const val = gObj[k];
            row.push(val !== undefined && val !== null && val !== '' ? val : '-');
          });
        }

        return row;
      });

      const ws = XLSX.utils.aoa_to_sheet([allHeaders, ...rowsAoa]);
      ws['!cols'] = allHeaders.map((h, colIdx) => {
        if (colIdx === 0) return { wch: 6 };
        if (colIdx === 1) return { wch: 28 };
        if (colIdx === 8) return { wch: 30 };
        if (colIdx === 12) return { wch: 26 };
        if (colIdx === 14) return { wch: 19 };
        return { wch: Math.max(String(h).length + 5, 14) };
      });

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');

      const schoolCode = getSchoolCode();
      const taClean = getAcademicYearName().replace(/[^a-zA-Z0-9_-]/g, '_');
      const nowStamp = formatCheckTimestampShort(new Date().toISOString(), state.jadwal.zona)
        .replace(/[/: ]/g, '-');
      const fileName = `Data_Siswa_${schoolCode}_${taClean}_${nowStamp}.xlsx`;

      XLSX.writeFile(wb, fileName);
      closeExportSiswaModal();
      toast(`Berhasil mengekspor ${sorted.length} data siswa ke ${fileName}.`, 'success');
    } catch (err) {
      toast(`Gagal mengekspor Excel: ${err.message}`, 'error');
    } finally {
      if (confirmBtn) {
        confirmBtn.innerHTML = origHtml;
        updateExportPreviewCount();
      }
    }
  }

  // ==========================================================================
  // 14. MODAL EDIT / TAMBAH DATA SISWA
  // ==========================================================================

  function openStudentModal(studentId = null) {
    const modal = $('student-modal');
    const errBox = $('stu-modal-error');
    if (!modal) return;

    if (errBox) {
      errBox.classList.add('hidden');
      errBox.textContent = '';
    }

    const stu = studentId ? state.students.find((s) => String(s.id) === String(studentId)) : null;

    setText('stu-modal-title', stu ? `Edit Data Siswa — ${stu._nama}` : 'Tambah Data Siswa Baru');
    setVal('stu-edit-id', stu ? stu.id : '');
    setVal('stu-rombel', stu ? stu._rombel_name : '');
    setVal('stu-jurusan', stu && stu._jurusan_name !== '-' ? stu._jurusan_name : '');
    setVal('stu-nis', stu ? stu._nis : '');
    setVal('stu-nisn', stu ? stu._nisn : '');
    setVal('stu-nama', stu ? stu._nama : '');
    setVal('stu-tempat-lahir', stu ? stu._tempat_lahir : '');
    setVal('stu-tanggal-lahir', stu ? stu._tanggal_lahir : '');
    setVal('stu-ortu', stu ? stu._nama_ortu : '');
    setVal('stu-password', stu ? stu._password : '');
    setVal('stu-status', stu ? stu._status_lulus : 'LULUS');
    setVal('stu-active', stu ? (stu._is_active ? 'true' : 'false') : 'true');
    setVal('stu-alamat', stu ? stu._alamat : '');
    setVal('stu-ket', stu ? stu._keterangan : '');

    modal.classList.add('open', 'is-visible');
  }

  function closeStudentModal() {
    const modal = $('student-modal');
    if (modal) modal.classList.remove('open', 'is-visible');
  }

  async function ensureRombelRecord(rombelName, jurusanName) {
    const cleanName = String(rombelName || '').trim();
    const cleanJurusan = String(jurusanName || '').trim();
    if (!cleanName) return null;

    const existing = state.rombels.find(
      (r) => (r.name || r.nama_rombel || '').trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (existing) return existing.id;

    const sb = getSb();
    const rbTable = state.dbSchema.rombelTable || 'rombels';
    const sCol = state.dbSchema.schoolCol || 'school_id';
    const tCol = state.dbSchema.taCol || 'academic_year_id';
    const nameCol = state.dbSchema.rombelNameCol || (rbTable === 'rombel' ? 'nama_rombel' : 'name');

    const payload = {
      [sCol]: state.school.id,
      [tCol]: state.academicYear?.id || null,
      [nameCol]: cleanName,
      jurusan: cleanJurusan || null
    };

    let { data, error } = await runQueued(
      () => sb.from(rbTable).insert(payload).select('*').single(),
      'Membuat rombel baru'
    );

    if (error && isSchemaMismatchError(error)) {
      const altNameCol = nameCol === 'name' ? 'nama_rombel' : 'name';
      const altPayload = {
        [sCol]: state.school.id,
        [tCol]: state.academicYear?.id || null,
        [altNameCol]: cleanName,
        jurusan: cleanJurusan || null
      };
      const retry = await runQueued(
        () => sb.from(rbTable).insert(altPayload).select('*').single(),
        'Membuat rombel baru'
      );
      data = retry.data;
      error = retry.error;
      if (!error) state.dbSchema.rombelNameCol = altNameCol;
    }

    if (error) {
      throw new Error(`Gagal membuat rombel "${cleanName}": ${error.message}`);
    }

    if (data) {
      state.rombels.push(data);
      return data.id;
    }
    return null;
  }

  async function saveStudentFromModal() {
    const errBox = $('stu-modal-error');
    const showModalErr = (msg) => {
      if (errBox) {
        errBox.textContent = msg;
        errBox.classList.remove('hidden');
      } else {
        toast(msg, 'warning');
      }
    };

    const editId = getVal('stu-edit-id').trim();
    const rombelName = getVal('stu-rombel').trim();
    const jurusanName = getVal('stu-jurusan').trim();
    const nis = getVal('stu-nis').trim().replace(/\D/g, '');
    const nisn = getVal('stu-nisn').trim().replace(/\D/g, '');
    const nama = getVal('stu-nama').trim();
    const tempatLahir = getVal('stu-tempat-lahir').trim();
    const tanggalLahir = getVal('stu-tanggal-lahir').trim();
    const namaOrtu = getVal('stu-ortu').trim();
    let password = getVal('stu-password').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const statusLulus = normalizeGraduationStatus(getVal('stu-status'));
    const isActive = getVal('stu-active') !== 'false';
    const alamat = getVal('stu-alamat').trim();
    const keterangan = getVal('stu-ket').trim();

    if (!rombelName) return showModalErr('Nama Rombel / Kelas wajib diisi.');
    if (!/^\d{2,10}$/.test(nis)) return showModalErr('NIS wajib berupa 2–10 digit angka.');
    if (nisn && !/^\d{10}$/.test(nisn)) return showModalErr('NISN harus tepat 10 digit angka (atau kosongkan).');
    if (nama.length < 3) return showModalErr('Nama lengkap siswa minimal 3 karakter.');
    if (namaOrtu.length < 3) return showModalErr('Nama Orang Tua / Wali minimal 3 karakter.');
    if (tanggalLahir && !/^\d{2}\/\d{2}\/\d{4}$/.test(tanggalLahir)) {
      return showModalErr('Format Tanggal Lahir harus DD/MM/YYYY (contoh: 15/08/2008).');
    }

    if (!password) {
      password = generateRandomCode(6);
    } else if (!/^[A-Z0-9]{3,10}$/.test(password)) {
      return showModalErr('Password siswa harus 3–10 karakter huruf atau angka.');
    }

    const dupNis = state.students.find((s) => s._nis === nis && String(s.id) !== editId);
    if (dupNis) {
      return showModalErr(`NIS ${nis} sudah terdaftar atas nama ${dupNis._nama}.`);
    }

    const saveBtn = $('btn-save-student');
    if (saveBtn) saveBtn.disabled = true;

    try {
      const rombelId = await ensureRombelRecord(rombelName, jurusanName);
      const sb = getSb();
      const stuTable = state.dbSchema.studentTable || 'students';
      const sCol = state.dbSchema.schoolCol || 'school_id';
      const tCol = state.dbSchema.taCol || 'academic_year_id';
      const nCol = state.dbSchema.studentNameCol || (stuTable === 'siswa_kelulusan' ? 'nama_siswa' : 'nama');
      const pCol = state.dbSchema.passwordCol || (stuTable === 'siswa_kelulusan' ? 'token_akses' : 'password');

      const payload = {
        [sCol]: state.school.id,
        [tCol]: state.academicYear?.id || null,
        rombel_id: rombelId,
        nis,
        nisn: nisn || null,
        [nCol]: nama,
        tempat_lahir: tempatLahir || null,
        tanggal_lahir: tanggalLahir || null,
        alamat: alamat || null,
        nama_ortu: namaOrtu,
        [pCol]: password,
        status_lulus: statusLulus,
        keterangan: keterangan || null,
        is_active: isActive
      };

      if (editId) {
        const { error } = await runQueued(
          () => sb.from(stuTable).update(payload).eq('id', editId),
          'Memperbarui data siswa'
        );
        if (error) throw new Error(error.message);
        toast(`Data siswa ${nama} berhasil diperbarui.`, 'success');
      } else {
        const { error } = await runQueued(
          () => sb.from(stuTable).insert(payload),
          'Menambahkan siswa baru'
        );
        if (error) throw new Error(error.message);
        toast(`Siswa baru ${nama} berhasil ditambahkan.`, 'success');
      }

      closeStudentModal();
      await loadAllDashboardData(false);
    } catch (err) {
      showModalErr(err.message || 'Gagal menyimpan data siswa.');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  // ==========================================================================
  // 15. DOWNLOAD TEMPLATE & BATCH UPLOAD EXCEL / CSV CLIENT-SIDE
  // ==========================================================================

  async function ensureSheetJS() {
    if (window.XLSX) return window.XLSX;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Gagal memuat pustaka pembaca Excel (SheetJS).'));
      document.head.appendChild(script);
    });
    return window.XLSX;
  }

  async function downloadStudentTemplate() {
    const jenjang = ((state.school && state.school.jenjang) || 'SMA').toUpperCase();
    const sampleRombel =
      jenjang === 'SD' ? 'VI-A' : jenjang === 'SMP' ? 'IX-A' : jenjang === 'SMK' ? 'XII TKJ 1' : 'XII MIPA 1';
    const sampleJurusan =
      jenjang === 'SMK' ? 'Teknik Komputer dan Jaringan' : jenjang === 'SMA' ? 'MIPA' : '';

    const headers = [
      'Rombel',
      'Jurusan',
      'NIS',
      'NISN',
      'Nama_Siswa',
      'Tempat_Lahir',
      'Tanggal_Lahir',
      'Alamat',
      'Nama_Ortu',
      'Password',
      'Status_Lulus',
      'Keterangan',
      'Status_Aktif',
      'Nilai_Pendidikan_Agama',
      'Nilai_Bahasa_Indonesia',
      'Nilai_Matematika',
      'Nilai_Bahasa_Inggris'
    ];

    const sampleRows = [
      [
        sampleRombel,
        sampleJurusan,
        '2026001',
        '0081234561',
        'Ahmad Budi Santoso',
        'Jakarta',
        '14/05/2008',
        'Jl. Merdeka No. 10',
        'Hendra Santoso',
        'ABC123',
        'LULUS',
        'Lulus dengan predikat Baik',
        'AKTIF',
        90,
        88,
        86,
        89
      ],
      [
        sampleRombel,
        sampleJurusan,
        '2026002',
        '0081234562',
        'Siti Aminah Putri',
        'Bandung',
        '22/09/2008',
        'Jl. Melati No. 5',
        'Slamet Riyadi',
        '',
        'LULUS',
        '',
        'AKTIF',
        92,
        91,
        89,
        90
      ]
    ];

    try {
      const XLSX = await ensureSheetJS();
      const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
      ws['!cols'] = headers.map((h) => ({ wch: Math.max(h.length + 4, 15) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Template_Siswa');
      XLSX.writeFile(wb, `Template_Kelulusan_${jenjang}_${getSchoolCode()}.xlsx`);
      toast('Template Excel (.xlsx) berhasil diunduh.', 'success');
    } catch (_) {
      const csvLines = [headers, ...sampleRows]
        .map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\r\n');
      const blob = new Blob(['\uFEFF' + csvLines], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Template_Kelulusan_${jenjang}_${getSchoolCode()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Template CSV berhasil diunduh.', 'success');
    }
  }

  function parseCsvText(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const firstLine = clean.split(/\r?\n/)[0] || '';
    const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';

    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i += 1) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
        if (ch === '\r') i += 1;
        row.push(field.trim());
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
    }

    if (rows.length < 2) return [];
    const headers = rows[0];
    return rows.slice(1).map((r) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = r[idx] !== undefined ? r[idx] : '';
      });
      return obj;
    });
  }

  function setUploadAlert(html, type = 'info') {
    const box = $('upload-progress-alert');
    if (!box) return;
    box.className = `alert alert-${type} upload-validation-box`;
    box.innerHTML = html;
    box.classList.remove('hidden');
  }

  async function handleUploadStudentFile(file) {
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();

    setUploadAlert(`Membaca file <strong>${esc(file.name)}</strong> di browser...`, 'info');

    try {
      let rawRecords = [];

      if (ext === 'csv') {
        const text = await file.text();
        rawRecords = parseCsvText(text);
      } else {
        const XLSX = await ensureSheetJS();
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        rawRecords = XLSX.utils.sheet_to_json(firstSheet, { defval: '', raw: false });
      }

      if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
        setUploadAlert('File kosong atau tidak memiliki baris data siswa.', 'error');
        return;
      }

      const pickCol = (row, candidates) => {
        const keys = Object.keys(row);
        for (const cand of candidates) {
          const found = keys.find((k) => k.trim().toLowerCase().replace(/\s+/g, '_') === cand);
          if (found !== undefined && String(row[found]).trim() !== '') {
            return String(row[found]).trim();
          }
        }
        return '';
      };

      const validRows = [];
      const errors = [];
      const seenNis = new Set();

      rawRecords.forEach((row, index) => {
        const excelLine = index + 2;
        const rombel = pickCol(row, ['rombel', 'kelas', 'nama_rombel']);
        const jurusan = pickCol(row, ['jurusan', 'peminatan', 'kompetensi_keahlian']);
        const nis = pickCol(row, ['nis', 'nomor_induk']).replace(/\D/g, '');
        const nisn = pickCol(row, ['nisn']).replace(/\D/g, '');
        const nama = pickCol(row, ['nama_siswa', 'nama', 'nama_lengkap']);
        const tempatLahir = pickCol(row, ['tempat_lahir', 'tmp_lahir']);
        const tanggalLahir = formatBirthDateDisplay(pickCol(row, ['tanggal_lahir', 'tgl_lahir']));
        const alamat = pickCol(row, ['alamat']);
        const namaOrtu = pickCol(row, ['nama_ortu', 'orang_tua', 'nama_orang_tua', 'wali']);
        let password = pickCol(row, ['password', 'token', 'token_akses'])
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '');
        const statusRaw = pickCol(row, ['status_lulus', 'status_kelulusan', 'kelulusan']) || 'LULUS';
        const keterangan = pickCol(row, ['keterangan', 'catatan']);
        const aktifRaw = pickCol(row, ['status_aktif', 'aktif', 'is_active']).toUpperCase();

        if (!rombel || !nis || !nama) {
          errors.push(`Baris ${excelLine}: Rombel, NIS, dan Nama Siswa wajib diisi.`);
          return;
        }
        if (seenNis.has(nis)) {
          errors.push(`Baris ${excelLine}: Duplikat NIS (${nis}) di dalam file.`);
          return;
        }
        seenNis.add(nis);

        if (!password) password = generateRandomCode(6);
        const isActive =
          aktifRaw === 'NON-AKTIF' || aktifRaw === 'NONAKTIF' || aktifRaw === 'FALSE' || aktifRaw === '0'
            ? false
            : true;

        const grades = {};
        Object.keys(row).forEach((colKey) => {
          const cleanKey = colKey.trim();
          if (/^(nilai|mapel)[_\s-]/i.test(cleanKey)) {
            const subjectName = cleanKey
              .replace(/^(nilai|mapel)[_\s-]+/i, '')
              .replace(/_/g, ' ')
              .trim();
            const numVal = parseFloat(String(row[colKey]).replace(',', '.'));
            if (subjectName && !Number.isNaN(numVal)) {
              grades[subjectName] = numVal;
            }
          }
        });

        validRows.push({
          rombel,
          jurusan,
          nis,
          nisn: nisn || null,
          nama,
          tempat_lahir: tempatLahir || null,
          tanggal_lahir: tanggalLahir || null,
          alamat: alamat || null,
          nama_ortu: namaOrtu || '-',
          password,
          status_lulus: normalizeGraduationStatus(statusRaw),
          keterangan: keterangan || null,
          is_active: isActive,
          grades
        });
      });

      if (validRows.length === 0) {
        setUploadAlert(
          `Tidak ada baris valid untuk diunggah.<ul>${errors
            .slice(0, 15)
            .map((e) => `<li>${esc(e)}</li>`)
            .join('')}</ul>`,
          'error'
        );
        return;
      }

      setUploadAlert(`Menyiapkan rombel dan mengunggah <strong>${validRows.length}</strong> data siswa...`, 'info');

      const uniqueRombelMap = new Map();
      validRows.forEach((r) => {
        const key = r.rombel.toLowerCase();
        if (!uniqueRombelMap.has(key)) {
          uniqueRombelMap.set(key, { name: r.rombel, jurusan: r.jurusan });
        }
      });

      const rombelIdLookup = new Map();
      for (const [key, info] of uniqueRombelMap.entries()) {
        const rbId = await ensureRombelRecord(info.name, info.jurusan);
        rombelIdLookup.set(key, rbId);
      }

      const existingByNis = new Map();
      state.students.forEach((s) => {
        if (s._nis) existingByNis.set(s._nis, s.id);
      });

      const sb = getSb();
      const stuTable = state.dbSchema.studentTable || 'students';
      const sCol = state.dbSchema.schoolCol || 'school_id';
      const tCol = state.dbSchema.taCol || 'academic_year_id';
      const nCol = state.dbSchema.studentNameCol || (stuTable === 'siswa_kelulusan' ? 'nama_siswa' : 'nama');
      const pCol = state.dbSchema.passwordCol || (stuTable === 'siswa_kelulusan' ? 'token_akses' : 'password');
      const gCol = state.dbSchema.gradesCol || (stuTable === 'siswa_kelulusan' ? 'data_nilai' : 'grades');

      const BATCH_SIZE = 100;
      let processed = 0;

      for (let i = 0; i < validRows.length; i += BATCH_SIZE) {
        const chunk = validRows.slice(i, i + BATCH_SIZE);
        const toInsert = [];
        const toUpdate = [];

        chunk.forEach((item) => {
          const baseRecord = {
            [sCol]: state.school.id,
            [tCol]: state.academicYear?.id || null,
            rombel_id: rombelIdLookup.get(item.rombel.toLowerCase()) || null,
            nis: item.nis,
            nisn: item.nisn,
            [nCol]: item.nama,
            tempat_lahir: item.tempat_lahir,
            tanggal_lahir: item.tanggal_lahir,
            alamat: item.alamat,
            nama_ortu: item.nama_ortu,
            [pCol]: item.password,
            status_lulus: item.status_lulus,
            keterangan: item.keterangan,
            is_active: item.is_active,
            [gCol]: item.grades
          };

          const existingId = existingByNis.get(item.nis);
          if (existingId) {
            toUpdate.push({ id: existingId, ...baseRecord });
          } else {
            toInsert.push(baseRecord);
          }
        });

        if (toInsert.length > 0) {
          const { error: insErr } = await runQueued(
            () => sb.from(stuTable).insert(toInsert),
            `Mengunggah batch siswa (${i + 1}–${i + chunk.length})`
          );
          if (insErr) throw new Error(insErr.message);
        }

        if (toUpdate.length > 0) {
          const { error: updErr } = await runQueued(
            () => sb.from(stuTable).upsert(toUpdate, { onConflict: 'id' }),
            `Memperbarui batch siswa (${i + 1}–${i + chunk.length})`
          );
          if (updErr) throw new Error(updErr.message);
        }

        processed += chunk.length;
        setUploadAlert(
          `Mengunggah data siswa: <strong>${processed} / ${validRows.length}</strong> baris selesai...`,
          'info'
        );
      }

      await loadAllDashboardData(false);

      if (errors.length > 0) {
        setUploadAlert(
          `Berhasil menyimpan <strong>${validRows.length}</strong> data siswa (${errors.length} baris dilewati):<ul>${errors
            .slice(0, 12)
            .map((e) => `<li>${esc(e)}</li>`)
            .join('')}</ul>`,
          'info'
        );
      } else {
        setUploadAlert(
          `Sukses! Sebanyak <strong>${validRows.length}</strong> data siswa dan rombel berhasil disimpan.`,
          'success'
        );
      }
    } catch (err) {
      console.error('[admin-dashboard] upload error:', err);
      setUploadAlert(`Gagal mengunggah file: ${esc(err.message)}`, 'error');
    }
  }

  // ==========================================================================
  // 15B. UPLOAD & VALIDASI LINK GOOGLE DRIVE SKL & TRANSKRIP (.XLSX TERPISAH)
  //      Format Excel hasil Google Apps Script: No | Nama File ({NIS}.pdf) | Link Google Drive
  // ==========================================================================

  function ensureDriveLinksState() {
    if (!state.docConfig) {
      state.docConfig = createDefaultDocConfig();
    }
    if (!state.docConfig.drive_links || typeof state.docConfig.drive_links !== 'object') {
      state.docConfig.drive_links = {
        skl: {},
        transkrip: {},
        skl_file_name: '',
        skl_updated_at: '',
        transkrip_file_name: '',
        transkrip_updated_at: '',
        file_name: '',
        updated_at: ''
      };
    }
    if (!state.docConfig.drive_links.skl || typeof state.docConfig.drive_links.skl !== 'object') {
      state.docConfig.drive_links.skl = {};
    }
    if (
      !state.docConfig.drive_links.transkrip ||
      typeof state.docConfig.drive_links.transkrip !== 'object'
    ) {
      state.docConfig.drive_links.transkrip = {};
    }
    return state.docConfig.drive_links;
  }

  function ensureDriveValidationReport() {
    if (
      !state.driveValidationReport ||
      typeof state.driveValidationReport !== 'object' ||
      !state.driveValidationReport.skl ||
      !state.driveValidationReport.transkrip
    ) {
      state.driveValidationReport = {
        skl: { sheetWarnings: [], rowIssues: [] },
        transkrip: { sheetWarnings: [], rowIssues: [] }
      };
    }
    return state.driveValidationReport;
  }

  function getActiveStudentsForDriveLinks() {
    return (Array.isArray(state.students) ? state.students : [])
      .filter((s) => s._is_active !== false && String(s._nis || '').trim() !== '')
      .slice()
      .sort((a, b) => {
        const rbCmp = String(a._rombel_name || '').localeCompare(String(b._rombel_name || ''), 'id', {
          numeric: true,
          sensitivity: 'base'
        });
        if (rbCmp !== 0) return rbCmp;
        return String(a._nama || '').localeCompare(String(b._nama || ''), 'id', {
          sensitivity: 'base'
        });
      });
  }

  function evaluateDriveLinksCompleteness() {
    const driveLinks = ensureDriveLinksState();
    const activeStudents = getActiveStudentsForDriveLinks();
    const komp = state.docConfig?.komponen_pengumuman || {
      download_skl: true,
      download_transkrip: true
    };

    const sklMissing = [];
    const trMissing = [];
    let sklValidCount = 0;
    let trValidCount = 0;

    activeStudents.forEach((stu) => {
      const nis = String(stu._nis || '').trim();
      const nama = String(stu._nama || '-').trim();
      const rombel = String(stu._rombel_name || '-').trim();

      const sklUrl = String(driveLinks.skl[nis] || '').trim();
      if (sklUrl && isValidHttpUrl(sklUrl)) {
        sklValidCount += 1;
      } else {
        sklMissing.push({
          nis,
          nama,
          rombel,
          expectedFile: `${nis}.pdf`,
          reason: sklUrl ? 'Format URL tidak valid' : 'Link SKL belum tersedia'
        });
      }

      const trUrl = String(driveLinks.transkrip[nis] || '').trim();
      if (trUrl && isValidHttpUrl(trUrl)) {
        trValidCount += 1;
      } else {
        trMissing.push({
          nis,
          nama,
          rombel,
          expectedFile: `${nis}.pdf`,
          reason: trUrl ? 'Format URL tidak valid' : 'Link Transkrip belum tersedia'
        });
      }
    });

    return {
      totalActive: activeStudents.length,
      isSklEnabled: komp.download_skl !== false,
      isTrEnabled: komp.download_transkrip !== false,
      sklValidCount,
      sklMissing,
      trValidCount,
      trMissing,
      sklFileName: driveLinks.skl_file_name || '',
      sklUpdatedAt: driveLinks.skl_updated_at || '',
      trFileName: driveLinks.transkrip_file_name || '',
      trUpdatedAt: driveLinks.transkrip_updated_at || ''
    };
  }

  function renderDriveLinksStatusUi() {
    const box = $('jadwal-drive-xlsx-box');
    if (!box) return;

    const stats = evaluateDriveLinksCompleteness();
    const report = ensureDriveValidationReport();
    const zona = getVal('cfg-zona') || state.jadwal?.zona || 'WIB';

    // 1. Kartu SKL
    const cardSkl = $('drive-stat-card-skl');
    const badgeSkl = $('drive-badge-skl');
    const metaSkl = $('drive-meta-skl');
    const fileMetaSkl = $('drive-file-meta-skl');
    const resetSklBtn = $('btn-reset-drive-skl');
    const hasSklData =
      stats.sklValidCount > 0 ||
      Boolean(stats.sklFileName) ||
      Boolean(stats.sklUpdatedAt);

    if (resetSklBtn) {
      resetSklBtn.classList.toggle('hidden', !hasSklData);
    }

    if (fileMetaSkl) {
      if (stats.sklFileName || stats.sklUpdatedAt) {
        const formattedTime = stats.sklUpdatedAt ? formatIndoTimestampLog(stats.sklUpdatedAt, zona) : '-';
        fileMetaSkl.innerHTML = `File terakhir: <strong>${esc(stats.sklFileName || 'Link_SKL.xlsx')}</strong> &bull; Diperbarui: <strong>${esc(formattedTime)}</strong>`;
      } else {
        fileMetaSkl.innerHTML = 'Belum ada file <code>.xlsx</code> link SKL yang diunggah.';
      }
    }

    if (cardSkl && badgeSkl && metaSkl) {
      cardSkl.classList.toggle('is-disabled', !stats.isSklEnabled);
      badgeSkl.textContent = `${stats.sklValidCount} / ${stats.totalActive} Terisi`;
      badgeSkl.classList.remove('is-warn', 'is-off');
      if (!stats.isSklEnabled) {
        badgeSkl.classList.add('is-off');
        metaSkl.textContent = `Toggle Download SKL sedang OFF (${stats.sklMissing.length} belum terisi).`;
      } else if (stats.totalActive === 0) {
        badgeSkl.classList.add('is-off');
        metaSkl.textContent = 'Belum ada siswa aktif dengan NIS.';
      } else if (stats.sklMissing.length === 0) {
        metaSkl.textContent = 'Lengkap! Seluruh siswa aktif sudah memiliki link SKL.';
      } else {
        badgeSkl.classList.add('is-warn');
        metaSkl.textContent = `${stats.sklMissing.length} dari ${stats.totalActive} siswa aktif belum memiliki link SKL.`;
      }
    }

    // 2. Kartu Transkrip
    const cardTr = $('drive-stat-card-transkrip');
    const badgeTr = $('drive-badge-transkrip');
    const metaTr = $('drive-meta-transkrip');
    const fileMetaTr = $('drive-file-meta-transkrip');
    const resetTrBtn = $('btn-reset-drive-transkrip');
    const hasTrData =
      stats.trValidCount > 0 ||
      Boolean(stats.trFileName) ||
      Boolean(stats.trUpdatedAt);

    if (resetTrBtn) {
      resetTrBtn.classList.toggle('hidden', !hasTrData);
    }

    if (fileMetaTr) {
      if (stats.trFileName || stats.trUpdatedAt) {
        const formattedTime = stats.trUpdatedAt ? formatIndoTimestampLog(stats.trUpdatedAt, zona) : '-';
        fileMetaTr.innerHTML = `File terakhir: <strong>${esc(stats.trFileName || 'Link_Transkrip.xlsx')}</strong> &bull; Diperbarui: <strong>${esc(formattedTime)}</strong>`;
      } else {
        fileMetaTr.innerHTML = 'Belum ada file <code>.xlsx</code> link Transkrip yang diunggah.';
      }
    }

    if (cardTr && badgeTr && metaTr) {
      cardTr.classList.toggle('is-disabled', !stats.isTrEnabled);
      badgeTr.textContent = `${stats.trValidCount} / ${stats.totalActive} Terisi`;
      badgeTr.classList.remove('is-warn', 'is-off');
      if (!stats.isTrEnabled) {
        badgeTr.classList.add('is-off');
        metaTr.textContent = `Toggle Download Transkrip sedang OFF (${stats.trMissing.length} belum terisi).`;
      } else if (stats.totalActive === 0) {
        badgeTr.classList.add('is-off');
        metaTr.textContent = 'Belum ada siswa aktif dengan NIS.';
      } else if (stats.trMissing.length === 0) {
        metaTr.textContent = 'Lengkap! Seluruh siswa aktif sudah memiliki link Transkrip.';
      } else {
        badgeTr.classList.add('is-warn');
        metaTr.textContent = `${stats.trMissing.length} dari ${stats.totalActive} siswa aktif belum memiliki link Transkrip.`;
      }
    }

    // 3. Kotak Notifikasi Validasi & Daftar Siswa yang Belum Ada Link
    const valBox = $('drive-xlsx-validation-box');
    if (!valBox) return;

    valBox.classList.remove('is-success', 'is-warning', 'is-error');

    if (stats.totalActive === 0) {
      valBox.innerHTML =
        'Belum ada data siswa aktif dengan <strong>NIS</strong> pada tahun ajaran ini. Silakan unggah data siswa terlebih dahulu di menu <strong>Data Siswa</strong> sebelum mengunggah file Excel link.';
      return;
    }

    const sheetWarnings = [
      ...(report.skl?.sheetWarnings || []).map((w) => ({ sheet: 'SKL', message: w })),
      ...(report.transkrip?.sheetWarnings || []).map((w) => ({ sheet: 'Transkrip', message: w }))
    ];
    const rowIssues = [
      ...(report.skl?.rowIssues || []),
      ...(report.transkrip?.rowIssues || [])
    ];
    const sklNeedAttention = stats.isSklEnabled ? stats.sklMissing : [];
    const trNeedAttention = stats.isTrEnabled ? stats.trMissing : [];

    const totalIssues =
      rowIssues.length +
      sheetWarnings.length +
      sklNeedAttention.length +
      trNeedAttention.length;

    if (totalIssues === 0) {
      valBox.classList.add('is-success');
      valBox.innerHTML = `
        <strong>Validasi Link Lengkap:</strong> Semua <strong>${stats.totalActive}</strong> siswa aktif telah memiliki tautan Google Drive yang valid sesuai format <code>{NIS}.pdf</code> pada komponen yang aktif.
      `;
      return;
    }

    valBox.classList.add(
      sheetWarnings.length > 0 && stats.sklValidCount === 0 && stats.trValidCount === 0
        ? 'is-error'
        : 'is-warning'
    );

    const summaryParts = [];
    if (stats.isSklEnabled && sklNeedAttention.length > 0) {
      summaryParts.push(`<strong>${sklNeedAttention.length} siswa</strong> belum memiliki link <strong>SKL</strong>`);
    }
    if (stats.isTrEnabled && trNeedAttention.length > 0) {
      summaryParts.push(`<strong>${trNeedAttention.length} siswa</strong> belum memiliki link <strong>Transkrip</strong>`);
    }
    if (rowIssues.length > 0) {
      summaryParts.push(`<strong>${rowIssues.length} baris</strong> gagal validasi format <code>{NIS}.pdf</code> / URL`);
    }
    if (sheetWarnings.length > 0) {
      summaryParts.push(sheetWarnings.map((w) => `[${esc(w.sheet)}] ${esc(w.message)}`).join('; '));
    }

    const detailItems = [];
    sheetWarnings.forEach((w) => {
      detailItems.push(`<li><strong>[${esc(w.sheet)} — Struktur]</strong> ${esc(w.message)}</li>`);
    });
    rowIssues.forEach((issue) => {
      detailItems.push(`<li><strong>[${esc(issue.sheet)}]</strong> ${esc(issue.message)}</li>`);
    });
    sklNeedAttention.forEach((item) => {
      detailItems.push(
        `<li><strong>[SKL Kosong]</strong> NIS <code>${esc(item.nis)}</code> — ${esc(item.nama)} (${esc(item.rombel)}) &bull; File: <code>${esc(item.expectedFile)}</code></li>`
      );
    });
    trNeedAttention.forEach((item) => {
      detailItems.push(
        `<li><strong>[Transkrip Kosong]</strong> NIS <code>${esc(item.nis)}</code> — ${esc(item.nama)} (${esc(item.rombel)}) &bull; File: <code>${esc(item.expectedFile)}</code></li>`
      );
    });

    valBox.innerHTML = `
      <div>
        <strong>Peringatan Kelengkapan Link:</strong> ${summaryParts.join(' &bull; ')}.
      </div>
      <details class="jadwal-drive-missing-details">
        <summary>Lihat rincian daftar siswa &amp; baris yang perlu dilengkapi (${detailItems.length} item)</summary>
        <ul class="jadwal-drive-missing-list">
          ${detailItems.join('')}
        </ul>
      </details>
    `;
  }

  function findWorkbookSheetByName(wb, targetName) {
    if (!wb || !Array.isArray(wb.SheetNames)) return null;
    const normTarget = String(targetName || '').trim().toLowerCase();
    const matchedName = wb.SheetNames.find(
      (name) => String(name || '').trim().toLowerCase() === normTarget
    );
    return matchedName ? wb.Sheets[matchedName] : null;
  }

  function normalizeExcelHeaderKey(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '');
  }

  function extractNisFromDriveFileName(rawFileName) {
    const cleanPath = String(rawFileName || '').trim();
    const cleanFileName = cleanPath.split(/[\/]/).pop().trim();
    const match = cleanFileName.match(/^(.+?)\.pdf$/i);
    if (!match) {
      return { validFormat: false, baseName: '', cleanFileName };
    }
    return {
      validFormat: true,
      baseName: String(match[1] || '').trim(),
      cleanFileName
    };
  }

  function parseDriveLinksWorksheetRows(XLSX, ws) {
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
    if (!Array.isArray(aoa) || aoa.length === 0) {
      return { rows: [], headerFound: false };
    }

    const fileHeaderKeys = new Set([
      'namafile',
      'filename',
      'file',
      'namaberkas',
      'berkas',
      'judulfile'
    ]);
    const linkHeaderKeys = new Set([
      'linkgoogledrive',
      'linkdrive',
      'googledrive',
      'urlgoogledrive',
      'urldrive',
      'link',
      'url',
      'tautan',
      'linkfile'
    ]);
    const nisHeaderKeys = new Set(['nis']);

    let headerRowIdx = -1;
    let fileColIdx = -1;
    let linkColIdx = -1;
    let nisColIdx = -1;

    const scanLimit = Math.min(aoa.length, 8);
    for (let r = 0; r < scanLimit; r += 1) {
      const row = Array.isArray(aoa[r]) ? aoa[r] : [];
      let fIdx = -1;
      let lIdx = -1;
      let nIdx = -1;

      row.forEach((cell, cIdx) => {
        const key = normalizeExcelHeaderKey(cell);
        if (!key) return;
        if (fIdx === -1 && fileHeaderKeys.has(key)) fIdx = cIdx;
        if (lIdx === -1 && linkHeaderKeys.has(key)) lIdx = cIdx;
        if (nIdx === -1 && nisHeaderKeys.has(key)) nIdx = cIdx;
      });

      if (lIdx !== -1 && (fIdx !== -1 || nIdx !== -1)) {
        headerRowIdx = r;
        fileColIdx = fIdx;
        linkColIdx = lIdx;
        nisColIdx = nIdx;
        break;
      }
    }

    const parsedRows = [];
    if (headerRowIdx !== -1) {
      for (let r = headerRowIdx + 1; r < aoa.length; r += 1) {
        const row = Array.isArray(aoa[r]) ? aoa[r] : [];
        const namaFile = fileColIdx !== -1 ? String(row[fileColIdx] || '').trim() : '';
        const linkDrive = linkColIdx !== -1 ? String(row[linkColIdx] || '').trim() : '';
        const nisCell = nisColIdx !== -1 ? String(row[nisColIdx] || '').trim() : '';
        if (!namaFile && !linkDrive && !nisCell) continue;
        parsedRows.push({
          excelRowNum: r + 1,
          namaFile,
          linkDrive,
          nisCell
        });
      }
      return { rows: parsedRows, headerFound: true };
    }

    // Fallback posisi kolom standar Apps Script tanpa header: [No, Nama File, Link Google Drive] atau [Nama File, Link Google Drive]
    for (let r = 0; r < aoa.length; r += 1) {
      const row = Array.isArray(aoa[r]) ? aoa[r].map((c) => String(c || '').trim()) : [];
      if (row.every((c) => !c)) continue;

      const linkPos = row.findIndex((c) => /^https?:\/\//i.test(c));
      const pdfPos = row.findIndex((c) => /\.pdf$/i.test(c));
      if (linkPos === -1 && pdfPos === -1) continue;

      parsedRows.push({
        excelRowNum: r + 1,
        namaFile: pdfPos !== -1 ? row[pdfPos] : (row[1] || row[0] || ''),
        linkDrive: linkPos !== -1 ? row[linkPos] : (row[2] || ''),
        nisCell: ''
      });
    }

    return { rows: parsedRows, headerFound: parsedRows.length > 0 };
  }

  async function handleUploadSingleDriveXlsx(docType, file) {
    if (!file) return;
    const isSkl = docType === 'skl';
    const docLabel = isSkl ? 'SKL' : 'Transkrip';

    const lowerName = String(file.name || '').toLowerCase();
    if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.xls')) {
      toast('Format file tidak didukung. Pilih file Excel (.xlsx atau .xls).', 'error');
      return;
    }

    try {
      const XLSX = await ensureSheetJS();
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });

      if (!wb || !Array.isArray(wb.SheetNames) || wb.SheetNames.length === 0) {
        toast(`File Excel ${docLabel} kosong atau tidak memiliki sheet.`, 'error');
        return;
      }

      // Prioritaskan sheet yang namanya cocok (SKL/Transkrip), jika tidak ada pakai sheet pertama hasil ekspor Apps Script
      const ws =
        findWorkbookSheetByName(wb, docLabel) ||
        wb.Sheets[wb.SheetNames[0]];

      const parsed = parseDriveLinksWorksheetRows(XLSX, ws);
      const report = ensureDriveValidationReport();

      if (!parsed.headerFound && parsed.rows.length === 0) {
        report[docType] = {
          sheetWarnings: [
            `Kolom "Nama File" dan "Link Google Drive" tidak ditemukan pada file "${file.name}". Pastikan urutan kolom: No, Nama File ({NIS}.pdf), Link Google Drive.`
          ],
          rowIssues: []
        };
        renderDriveLinksStatusUi();
        toast(`Kolom Nama File / Link Google Drive tidak ditemukan di file ${docLabel}.`, 'error');
        return;
      }

      const activeStudents = getActiveStudentsForDriveLinks();
      const activeByNis = new Map();
      const activeByTrimZero = new Map();
      const trimZeroCounts = new Map();

      activeStudents.forEach((stu) => {
        const nis = String(stu._nis || '').trim();
        if (!nis) return;
        activeByNis.set(nis, stu);
        const trimmed = nis.replace(/^0+/, '');
        if (trimmed) {
          trimZeroCounts.set(trimmed, (trimZeroCounts.get(trimmed) || 0) + 1);
          activeByTrimZero.set(trimmed, stu);
        }
      });

      const nextDocMap = {};
      const sheetWarnings = [];
      const rowIssues = [];

      parsed.rows.forEach((item) => {
        const { excelRowNum, namaFile, linkDrive, nisCell } = item;

        let candidateNis = '';
        let displayRef = namaFile || nisCell || '-';

        if (namaFile) {
          const fileInfo = extractNisFromDriveFileName(namaFile);
          if (!fileInfo.validFormat || !fileInfo.baseName) {
            rowIssues.push({
              sheet: docLabel,
              message: `Baris ${excelRowNum}: Nama File "${namaFile}" tidak berformat {NIS}.pdf.`
            });
            return;
          }
          candidateNis = fileInfo.baseName;
          displayRef = fileInfo.cleanFileName;
        } else if (nisCell) {
          candidateNis = nisCell;
          displayRef = `${nisCell}.pdf`;
        } else {
          rowIssues.push({
            sheet: docLabel,
            message: `Baris ${excelRowNum}: Kolom Nama File kosong.`
          });
          return;
        }

        // Cocokkan NIS persis terlebih dahulu, lalu fallback toleran nol di depan jika unik
        let matchedStudent = activeByNis.get(candidateNis) || null;
        if (!matchedStudent) {
          const trimmedCand = candidateNis.replace(/^0+/, '');
          if (trimmedCand && trimZeroCounts.get(trimmedCand) === 1) {
            matchedStudent = activeByTrimZero.get(trimmedCand) || null;
          }
        }

        if (!matchedStudent) {
          rowIssues.push({
            sheet: docLabel,
            message: `Baris ${excelRowNum}: File "${displayRef}" (NIS "${candidateNis}") tidak cocok dengan NIS siswa aktif.`
          });
          return;
        }

        const canonicalNis = String(matchedStudent._nis || '').trim();

        if (!linkDrive) {
          rowIssues.push({
            sheet: docLabel,
            message: `Baris ${excelRowNum} (${displayRef} — ${matchedStudent._nama}): Kolom Link Google Drive kosong.`
          });
          return;
        }

        if (!isValidHttpUrl(linkDrive)) {
          rowIssues.push({
            sheet: docLabel,
            message: `Baris ${excelRowNum} (${displayRef} — ${matchedStudent._nama}): Tautan "${linkDrive}" bukan URL http/https yang valid.`
          });
          return;
        }

        nextDocMap[canonicalNis] = linkDrive;
      });

      const currentDrive = ensureDriveLinksState();
      const nowIso = new Date().toISOString();

      if (isSkl) {
        currentDrive.skl = nextDocMap;
        currentDrive.skl_file_name = String(file.name || '');
        currentDrive.skl_updated_at = nowIso;
      } else {
        currentDrive.transkrip = nextDocMap;
        currentDrive.transkrip_file_name = String(file.name || '');
        currentDrive.transkrip_updated_at = nowIso;
      }

      report[docType] = {
        sheetWarnings,
        rowIssues
      };

      renderDriveLinksStatusUi();

      const stats = evaluateDriveLinksCompleteness();
      const validCount = isSkl ? stats.sklValidCount : stats.trValidCount;
      const missingCount = isSkl ? stats.sklMissing.length : stats.trMissing.length;

      const tglBuka = getVal('cfg-tgl-buka');
      const jamBuka = getVal('cfg-jam-buka');
      const tglTutup = getVal('cfg-tgl-tutup');
      const jamTutup = getVal('cfg-jam-tutup');
      const scheduleHalfFilled =
        (Boolean(tglBuka) !== Boolean(jamBuka)) || (Boolean(tglTutup) !== Boolean(jamTutup));

      if (!scheduleHalfFilled && state.school && state.school.id) {
        const msg =
          missingCount > 0 || rowIssues.length > 0
            ? `Excel ${docLabel} diproses & disimpan (${validCount} dari ${stats.totalActive} siswa aktif cocok; ${missingCount} belum terisi).`
            : `Sukses! Seluruh ${validCount} link Google Drive ${docLabel} valid dan tersimpan.`;
        await upsertAnnouncementSettings(null, msg);
      } else {
        toast(
          `Excel ${docLabel} berhasil dibaca (${validCount} dari ${stats.totalActive} siswa aktif cocok). Klik Simpan Jadwal Pengumuman untuk menyimpan ke server.`,
          missingCount > 0 ? 'warning' : 'success'
        );
      }
    } catch (err) {
      console.error(`[admin-dashboard] handleUploadSingleDriveXlsx(${docType}) error:`, err);
      toast(`Gagal memproses file Excel ${docLabel}: ${err.message}`, 'error');
    }
  }

  async function handleResetDriveLinksByType(docType) {
    const isSkl = docType === 'skl';
    const docLabel = isSkl ? 'SKL' : 'Transkrip';

    if (
      !window.confirm(
        `Reset seluruh tautan Google Drive ${docLabel} yang telah diunggah? Anda dapat mengunggah ulang file .xlsx ${docLabel} kapan saja.`
      )
    ) {
      return;
    }

    const currentDrive = ensureDriveLinksState();
    const report = ensureDriveValidationReport();

    if (isSkl) {
      currentDrive.skl = {};
      currentDrive.skl_file_name = '';
      currentDrive.skl_updated_at = '';
    } else {
      currentDrive.transkrip = {};
      currentDrive.transkrip_file_name = '';
      currentDrive.transkrip_updated_at = '';
    }
    if (
      Object.keys(currentDrive.skl).length === 0 &&
      Object.keys(currentDrive.transkrip).length === 0
    ) {
      currentDrive.file_name = '';
      currentDrive.updated_at = '';
    }
    report[docType] = { sheetWarnings: [], rowIssues: [] };

    renderDriveLinksStatusUi();

    const tglBuka = getVal('cfg-tgl-buka');
    const jamBuka = getVal('cfg-jam-buka');
    const tglTutup = getVal('cfg-tgl-tutup');
    const jamTutup = getVal('cfg-jam-tutup');
    const scheduleHalfFilled =
      (Boolean(tglBuka) !== Boolean(jamBuka)) || (Boolean(tglTutup) !== Boolean(jamTutup));

    if (!scheduleHalfFilled && state.school && state.school.id) {
      await upsertAnnouncementSettings(null, `Daftar link Google Drive ${docLabel} berhasil direset.`);
    } else {
      toast(`Daftar link ${docLabel} direset. Klik Simpan Jadwal untuk memperbarui server.`, 'info');
    }
  }

  // ==========================================================================
  // 16. NAVIGASI TAB, SUB-TAB, & EVENT BINDING
  // ==========================================================================

  function switchMainTab(targetTabId) {
    if (!targetTabId || !$(targetTabId)) return;
    state.activeTab = targetTabId;

    document.querySelectorAll('.admin-tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== targetTabId);
    });

    document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-nav-tab') === targetTabId);
    });

    const meta = TAB_META[targetTabId];
    if (meta) {
      setText('desk-page-title', meta.title);
      setText('desk-page-sub', meta.sub);
    }

    if (targetTabId === 'tab-dashboard') {
      requestAnimationFrame(() => drawPie3D());
      refreshStudentCheckStatusesSilently();
    } else if (targetTabId === 'tab-dokumen') {
      renderAllLivePreviews();
    }
  }

  function bindAllEvents() {
    document.querySelectorAll('[data-nav-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchMainTab(btn.getAttribute('data-nav-tab'));
      });
    });

    // Pencarian & Paginasi Log Realtime Siswa Terakhir Mengecek Kelulusan
    const logSearchInput =
      $('search-check-log') || document.querySelector('.log-rt-search-input');
    if (logSearchInput) {
      logSearchInput.addEventListener('input', () => {
        state.checkLogSearchQuery = logSearchInput.value;
        state.checkLogCurrentPage = 1;
        renderCheckLogTable();
      });
    }

    const logPager = document.querySelector('.log-rt-pager');
    if (logPager) {
      const pagerBtns = logPager.querySelectorAll('button');
      if (pagerBtns[0]) {
        pagerBtns[0].addEventListener('click', () => {
          if (state.checkLogCurrentPage > 1) {
            state.checkLogCurrentPage -= 1;
            renderCheckLogTable();
          }
        });
      }
      if (pagerBtns[1]) {
        pagerBtns[1].addEventListener('click', () => {
          state.checkLogCurrentPage += 1;
          renderCheckLogTable();
        });
      }
    }

    // Sinkronisasi otomatis saat tab browser kembali aktif
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.activeTab === 'tab-dashboard') {
        refreshStudentCheckStatusesSilently();
      }
    });

    // Modal Info Tahun Ajaran / Developer
    const btnContactDev = $('btn-contact-dev');
    const devModal = $('dev-info-modal');
    const btnCloseDevModal = $('btn-close-dev-modal');
    if (btnContactDev && devModal) {
      btnContactDev.addEventListener('click', () => {
        devModal.classList.add('open', 'is-visible');
      });
    }
    if (btnCloseDevModal && devModal) {
      btnCloseDevModal.addEventListener('click', () => {
        devModal.classList.remove('open', 'is-visible');
      });
    }
    if (devModal) {
      devModal.addEventListener('click', (e) => {
        if (e.target === devModal) devModal.classList.remove('open', 'is-visible');
      });
    }

    // Manajemen Kode Akses Sekolah (Desktop)
    const btnCopyCode = $('btn-copy-code');
    if (btnCopyCode) {
      btnCopyCode.addEventListener('click', async () => {
        const code = getSchoolCode();
        if (!code || code === '------') return;
        try {
          await navigator.clipboard.writeText(code);
          toast(`Kode akses ${code} berhasil disalin.`, 'success');
        } catch (_) {
          toast('Gagal menyalin otomatis. Salin kode secara manual.', 'warning');
        }
      });
    }

    const btnEditCode = $('btn-edit-code');
    const codeForm = $('sidebar-code-edit-form');
    const inputNewCode = $('input-new-code');
    const btnSaveCode = $('btn-save-code');
    const btnCancelCode = $('btn-cancel-code');

    if (btnEditCode && codeForm) {
      btnEditCode.addEventListener('click', () => {
        if (btnEditCode.disabled) return;
        codeForm.classList.remove('hidden');
        if (inputNewCode) {
          inputNewCode.value = '';
          inputNewCode.focus();
        }
      });
    }

    if (inputNewCode) {
      inputNewCode.addEventListener('input', () => {
        inputNewCode.value = inputNewCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      });
    }

    if (btnCancelCode && codeForm) {
      btnCancelCode.addEventListener('click', () => {
        codeForm.classList.add('hidden');
      });
    }

    if (btnSaveCode && codeForm) {
      btnSaveCode.addEventListener('click', async () => {
        const ok = await saveNewAccessCode(inputNewCode ? inputNewCode.value : '');
        if (ok) {
          codeForm.classList.add('hidden');
        }
      });
    }

    const handleLogoutExec = async () => {
      try {
        if (window.AppAuth && typeof window.AppAuth.logout === 'function') {
          window.AppAuth.logout();
        }
      } catch (_) {}
      try {
        sessionStorage.removeItem('pk_active_session_v1');
        localStorage.removeItem('pk_active_session_v1');
      } catch (_) {}
      try {
        const sb = getSb();
        if (sb && sb.auth) await sb.auth.signOut();
      } catch (_) {}
      window.location.href = 'index.html';
    };

    const btnLogout = $('btn-logout');
    const btnMobLogout = $('btn-mob-logout');
    if (btnLogout) btnLogout.addEventListener('click', handleLogoutExec);
    if (btnMobLogout) btnMobLogout.addEventListener('click', handleLogoutExec);

    const btnRefreshDash = $('btn-refresh-dashboard');
    if (btnRefreshDash) {
      btnRefreshDash.addEventListener('click', () => loadAllDashboardData(true));
    }

    // Tab 2: Setting Jadwal
    const btnCopyPortalUrl = $('btn-copy-portal-url');
    if (btnCopyPortalUrl) {
      btnCopyPortalUrl.addEventListener('click', async () => {
        const url = getVal('portal-direct-url');
        if (!url) return;
        try {
          await navigator.clipboard.writeText(url);
          toast('Link portal siswa berhasil disalin ke clipboard.', 'success');
        } catch (_) {
          toast('Gagal menyalin otomatis. Silakan salin link secara manual.', 'warning');
        }
      });
    }

    ['cfg-komp-skl', 'cfg-komp-transkrip'].forEach((id) => {
      const el = $(id);
      if (el) {
        el.addEventListener('change', () => {
          readKomponenPengumumanFromForm();
        });
      }
    });

    const inputUploadDriveSkl = $('input-upload-drive-skl');
    if (inputUploadDriveSkl) {
      inputUploadDriveSkl.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) {
          await handleUploadSingleDriveXlsx('skl', file);
        }
        e.target.value = '';
      });
    }

    const inputUploadDriveTranskrip = $('input-upload-drive-transkrip');
    if (inputUploadDriveTranskrip) {
      inputUploadDriveTranskrip.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) {
          await handleUploadSingleDriveXlsx('transkrip', file);
        }
        e.target.value = '';
      });
    }

    const btnResetDriveSkl = $('btn-reset-drive-skl');
    if (btnResetDriveSkl) {
      btnResetDriveSkl.addEventListener('click', () => handleResetDriveLinksByType('skl'));
    }

    const btnResetDriveTranskrip = $('btn-reset-drive-transkrip');
    if (btnResetDriveTranskrip) {
      btnResetDriveTranskrip.addEventListener('click', () => handleResetDriveLinksByType('transkrip'));
    }

    const btnSaveJadwal = $('btn-save-jadwal');
    if (btnSaveJadwal) {
      btnSaveJadwal.addEventListener('click', () =>
        upsertAnnouncementSettings(btnSaveJadwal, 'Jadwal pengumuman berhasil disimpan.')
      );
    }

    // Tab 3: Sub-tab Redaksi & Logo
    document.querySelectorAll('[data-redaksi-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-redaksi-sub');
        document.querySelectorAll('[data-redaksi-sub]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        document.querySelectorAll('.redaksi-sub-panel').forEach((panel) => {
          panel.classList.toggle('hidden', panel.id !== target);
        });
        const varBar = $('redaksi-varchips-bar');
        if (varBar) {
          varBar.classList.toggle('hidden', target === 'sub-redaksi-aset');
        }
      });
    });

    const tabRedaksi = $('tab-redaksi');
    if (tabRedaksi) {
      tabRedaksi.addEventListener('focusin', (e) => {
        if (e.target && (e.target.matches('input[type="text"]') || e.target.matches('textarea'))) {
          state.lastFocusedEditorEl = e.target;
        }
      });

      tabRedaksi.addEventListener('input', renderAllLivePreviews);
      tabRedaksi.addEventListener('change', renderAllLivePreviews);
    }

    document.querySelectorAll('[data-insert-var]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const token = chip.getAttribute('data-insert-var') || '';
        const target = state.lastFocusedEditorEl || $('red-ann-paragraf-awal');
        if (!target || !token) return;
        const start = target.selectionStart ?? target.value.length;
        const end = target.selectionEnd ?? target.value.length;
        target.value = target.value.slice(0, start) + token + target.value.slice(end);
        target.focus();
        target.setSelectionRange(start + token.length, start + token.length);
        renderAllLivePreviews();
      });
    });

    document.querySelectorAll('[data-asset-input]').forEach((inputEl) => {
      inputEl.addEventListener('change', (e) => {
        const key = inputEl.getAttribute('data-asset-input');
        const file = e.target.files && e.target.files[0];
        if (key && file) handleAssetUpload(key, file);
      });
    });

    document.querySelectorAll('[data-clear-asset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-clear-asset');
        if (key) handleClearAsset(key);
      });
    });

    const btnSaveRedaksi = $('btn-save-redaksi');
    if (btnSaveRedaksi) {
      btnSaveRedaksi.addEventListener('click', () =>
        upsertAnnouncementSettings(btnSaveRedaksi, 'Redaksi pengumuman, SKL, transkrip, dan logo berhasil disimpan.')
      );
    }

    // Tab 4: Manajemen Rombel & Siswa
    const btnDownloadTpl = $('btn-download-template');
    if (btnDownloadTpl) {
      btnDownloadTpl.addEventListener('click', downloadStudentTemplate);
    }

    const inputUploadTpl = $('input-upload-template');
    if (inputUploadTpl) {
      inputUploadTpl.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) {
          handleUploadStudentFile(file).finally(() => {
            inputUploadTpl.value = '';
          });
        }
      });
    }

    const selectRombel = $('select-rombel-filter');
    const searchBoxWrap = $('siswa-search-box-wrap');
    const searchInput = $('search-siswa-input');
    const btnCloseSearch = $('btn-close-siswa-search');

    if (selectRombel) {
      selectRombel.addEventListener('change', () => {
        const val = selectRombel.value;
        if (val === '__SEARCH__') {
          selectRombel.classList.add('hidden');
          if (searchBoxWrap) searchBoxWrap.classList.remove('hidden');
          state.siswaFilterRombel = '';
          if (searchInput) searchInput.focus();
        } else {
          state.siswaFilterRombel = val;
        }
        state.siswaCurrentPage = 1;
        renderStudentsTable();
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        state.siswaSearchQuery = searchInput.value;
        state.siswaCurrentPage = 1;
        renderStudentsTable();
      });
    }

    if (btnCloseSearch) {
      btnCloseSearch.addEventListener('click', () => {
        state.siswaSearchQuery = '';
        state.siswaFilterRombel = '';
        if (searchInput) searchInput.value = '';
        if (searchBoxWrap) searchBoxWrap.classList.add('hidden');
        if (selectRombel) {
          selectRombel.classList.remove('hidden');
          selectRombel.value = '';
        }
        state.siswaCurrentPage = 1;
        renderStudentsTable();
      });
    }

    const selectPageSize = $('select-page-size');
    if (selectPageSize) {
      selectPageSize.addEventListener('change', () => {
        state.siswaPageSize = selectPageSize.value === 'ALL' ? 'ALL' : parseInt(selectPageSize.value, 10) || 20;
        state.siswaCurrentPage = 1;
        renderStudentsTable();
      });
    }

    const btnPrevPage = $('btn-prev-page');
    const btnNextPage = $('btn-next-page');
    if (btnPrevPage) {
      btnPrevPage.addEventListener('click', () => {
        if (state.siswaCurrentPage > 1) {
          state.siswaCurrentPage -= 1;
          renderStudentsTable();
        }
      });
    }
    if (btnNextPage) {
      btnNextPage.addEventListener('click', () => {
        state.siswaCurrentPage += 1;
        renderStudentsTable();
      });
    }

    const btnRefreshSiswa = $('btn-refresh-siswa');
    if (btnRefreshSiswa) {
      btnRefreshSiswa.addEventListener('click', () => loadAllDashboardData(true));
    }

    const btnDeleteSelected = $('btn-delete-selected');
    if (btnDeleteSelected) {
      btnDeleteSelected.addEventListener('click', deleteSelectedStudents);
    }

    const tableSiswa = $('table-siswa-master');
    if (tableSiswa) {
      tableSiswa.addEventListener('change', (e) => {
        if (e.target && e.target.id === 'chk-header-all') {
          const checked = e.target.checked;
          document.querySelectorAll('#tbody-siswa .stu-row-chk').forEach((cb) => {
            cb.checked = checked;
            const id = cb.getAttribute('data-stu-id');
            if (id) {
              if (checked) state.selectedStudentIds.add(id);
              else state.selectedStudentIds.delete(id);
            }
          });
          syncSelectionControlsUI();
        } else if (e.target && e.target.classList.contains('stu-row-chk')) {
          const id = e.target.getAttribute('data-stu-id');
          if (id) {
            if (e.target.checked) state.selectedStudentIds.add(id);
            else state.selectedStudentIds.delete(id);
          }
          syncSelectionControlsUI();
        }
      });

      tableSiswa.addEventListener('click', (e) => {
        const editBtn = e.target.closest('[data-edit-stu]');
        if (editBtn) {
          openStudentModal(editBtn.getAttribute('data-edit-stu'));
          return;
        }

        const toggleBtn = e.target.closest('[data-toggle-active]');
        if (toggleBtn) {
          toggleStudentActiveStatus(toggleBtn.getAttribute('data-toggle-active'));
          return;
        }

        const sortTh = e.target.closest('thead th.sortable-th[data-sort-col]');
        if (sortTh && !e.target.matches('input[type="checkbox"]')) {
          const col = sortTh.getAttribute('data-sort-col');
          if (state.siswaSortCol === col) {
            state.siswaSortDir = state.siswaSortDir === 'asc' ? 'desc' : 'asc';
          } else {
            state.siswaSortCol = col;
            state.siswaSortDir = 'asc';
          }
          state.siswaCurrentPage = 1;
          renderStudentsTable();
        }
      });
    }

    const btnCancelStudent = $('btn-cancel-student');
    const btnSaveStudent = $('btn-save-student');
    const stuModal = $('student-modal');
    if (btnCancelStudent) btnCancelStudent.addEventListener('click', closeStudentModal);
    if (btnSaveStudent) btnSaveStudent.addEventListener('click', saveStudentFromModal);
    if (stuModal) {
      stuModal.addEventListener('click', (e) => {
        if (e.target === stuModal) closeStudentModal();
      });
    }

    // Modal Ekspor Excel (.xlsx) Data Siswa
    const btnOpenExportSiswa = $('btn-export-siswa-xlsx');
    const exportModal = $('export-siswa-modal');
    const btnCloseExportModal = $('btn-close-export-modal');
    const btnCancelExportSiswa = $('btn-cancel-export-siswa');
    const btnConfirmExportSiswa = $('btn-confirm-export-siswa');
    const btnExportResetAll = $('btn-export-reset-all');

    if (btnOpenExportSiswa) {
      btnOpenExportSiswa.addEventListener('click', openExportSiswaModal);
    }
    if (btnCloseExportModal) {
      btnCloseExportModal.addEventListener('click', closeExportSiswaModal);
    }
    if (btnCancelExportSiswa) {
      btnCancelExportSiswa.addEventListener('click', closeExportSiswaModal);
    }
    if (btnConfirmExportSiswa) {
      btnConfirmExportSiswa.addEventListener('click', executeExportSiswaXlsx);
    }
    if (btnExportResetAll && exportModal) {
      btnExportResetAll.addEventListener('click', () => {
        exportModal.querySelectorAll('.export-filter-chk').forEach((cb) => {
          cb.checked = true;
        });
        updateExportPreviewCount();
      });
    }
    if (exportModal) {
      exportModal.addEventListener('change', (e) => {
        if (e.target && e.target.classList.contains('export-filter-chk')) {
          updateExportPreviewCount();
        }
      });
      exportModal.addEventListener('click', (e) => {
        if (e.target === exportModal) {
          closeExportSiswaModal();
          return;
        }
        const toggleBtn = e.target.closest('[data-export-toggle]');
        if (toggleBtn) {
          const group = toggleBtn.getAttribute('data-export-toggle');
          const mode = toggleBtn.getAttribute('data-mode');
          const checkedState = mode === 'all';
          exportModal
            .querySelectorAll(`.export-filter-chk[data-export-group="${group}"]`)
            .forEach((cb) => {
              cb.checked = checkedState;
            });
          updateExportPreviewCount();
        }
      });
    }


    // Tab 5: Sub-tab Pengaturan Dokumen & Live Preview
    document.querySelectorAll('[data-dokumen-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-dokumen-sub');
        document.querySelectorAll('[data-dokumen-sub]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        document.querySelectorAll('.dokumen-sub-panel').forEach((panel) => {
          panel.classList.toggle('hidden', panel.id !== target);
        });
      });
    });

    document.querySelectorAll('[data-preview-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const docKey = btn.getAttribute('data-preview-doc');
        document.querySelectorAll('[data-preview-doc]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        const paneMap = {
          pengumuman: 'preview-pane-pengumuman',
          skl: 'preview-pane-skl',
          transkrip: 'preview-pane-transkrip'
        };
        const targetPane = paneMap[docKey];
        document.querySelectorAll('.preview-doc-pane').forEach((pane) => {
          pane.classList.toggle('hidden', pane.id !== targetPane);
        });
      });
    });

    const btnAddExtLink = $('btn-add-ext-link');
    if (btnAddExtLink) {
      btnAddExtLink.addEventListener('click', () => {
        collectRedaksiAndDocFromDOM();
        if (!Array.isArray(state.docConfig.skl.extra_links)) {
          state.docConfig.skl.extra_links = [];
        }
        state.docConfig.skl.extra_links.push({ label: '', url: '' });
        renderExtraLinksEditor();
      });
    }

    const tabDokumen = $('tab-dokumen');
    if (tabDokumen) {
      tabDokumen.addEventListener('input', renderAllLivePreviews);
      tabDokumen.addEventListener('change', renderAllLivePreviews);
    }

    const btnSaveDokumen = $('btn-save-dokumen');
    if (btnSaveDokumen) {
      btnSaveDokumen.addEventListener('click', () =>
        upsertAnnouncementSettings(btnSaveDokumen, 'Pengaturan dokumen & pratinjau berhasil disimpan.')
      );
    }

    const btnOpenFullPreview = $('btn-open-full-preview');
    if (btnOpenFullPreview) {
      btnOpenFullPreview.addEventListener('click', () => {
        collectRedaksiAndDocFromDOM();
        const sample = getSamplePreviewData();
        try {
          sessionStorage.setItem(
            'pk_admin_preview_payload',
            JSON.stringify({
              school: state.school,
              academicYear: state.academicYear,
              assets: state.assets,
              redaksi: state.redaksi,
              docConfig: state.docConfig,
              sampleStudent: sample
            })
          );
        } catch (_) {}
        window.open('pengumuman.html?preview=1', '_blank', 'noopener');
      });
    }

    window.addEventListener('resize', () => {
      if (state.activeTab === 'tab-dashboard') {
        drawPie3D();
      }
    });
  }

  // ==========================================================================
  // 17. BOOTSTRAP INISIALISASI APLIKASI
  // ==========================================================================

  async function initAdminDashboard() {
    initTheme();
    bindAllEvents();

    try {
      const ok = await resolveSessionAndSchool();
      if (!ok) return;

      startRealtimeClockAndCountdown();
      await loadAllDashboardData(false);
      startDashboardAutoRefresh();
    } catch (err) {
      console.error('[admin-dashboard] init error:', err);
      toast(err.message || 'Gagal memuat dashboard admin sekolah.', 'error');
    } finally {
      document.body.classList.add('page-ready');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdminDashboard);
  } else {
    initAdminDashboard();
  }
})();
