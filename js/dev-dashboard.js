/**
 * js/dev-dashboard.js
 * Logika Panel Developer:
 * - Autentikasi & guard akses khusus role 'dev'
 * - CRUD akun sekolah (SD/SMP/SMA/SMK) + pembuatan akun admin_sekolah tanpa menimpa sesi dev
 * - CRUD tahun ajaran & aktivasi tahun ajaran berjalan
 * - Integrasi antrean otomatis (NetQueue) untuk ketahanan jaringan
 */

(function () {
  "use strict";

  // State aplikasi
  let daftarSekolah = [];
  let daftarTahunAjaran = [];
  let devUser = null;

  // Helper DOM
  const $ = (id) => document.getElementById(id);

  // Tampilkan notifikasi toast ringan
  let toastTimer = null;
  function showToast(message, type = "info") {
    const el = $("toast");
    if (!el) return;
    el.textContent = message;
    el.className = "toast show" + (type === "error" ? " error" : type === "success" ? " success" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 3500);
  }

  // Wrapper eksekusi request dengan NetQueue jika tersedia
  async function execQuery(fn, label = "memuat data") {
    const banner = $("queueBanner");
    if (window.NetQueue && typeof window.NetQueue.run === "function") {
      return window.NetQueue.run(fn, {
        onRetry: () => {
          if (banner) banner.classList.add("show");
        },
        onSuccess: () => {
          if (banner) banner.classList.remove("show");
        }
      });
    }
    try {
      const res = await fn();
      if (banner) banner.classList.remove("show");
      return res;
    } catch (err) {
      throw err;
    }
  }

  // Ambil instance Supabase client dari config.js
  function getSupabase() {
    if (window.supabaseClient) return window.supabaseClient;
    if (window.sb) return window.sb;
    if (window.SUPABASE_URL && window.SUPABASE_ANON_KEY && window.supabase) {
      window.supabaseClient = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
      return window.supabaseClient;
    }
    throw new Error("Konfigurasi Supabase (js/config.js) belum dimuat.");
  }

  // Buat secondary client tanpa persistSession agar signUp admin sekolah tidak mengganti sesi dev
  function createEphemeralSupabase() {
    const url = window.SUPABASE_URL || (getSupabase().supabaseUrl);
    const key = window.SUPABASE_ANON_KEY || (getSupabase().supabaseKey);
    return window.supabase.createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
  }

  // Escape HTML untuk mencegah XSS pada render tabel
  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // Salin teks ke clipboard
  async function copyToClipboard(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg || "Berhasil disalin ke clipboard.", "success");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      showToast(successMsg || "Berhasil disalin.", "success");
    }
  }

  // Generator Kode Akses Sekolah
  function generateKodeAkses(namaSekolah, jenjang) {
    const clean = (namaSekolah || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    const prefix = clean.slice(0, 6) || (jenjang || "SKL");
    const rand = Math.random().toString(36).substring(2, 5).toUpperCase();
    return `${prefix}${rand}`;
  }

  // Generator Password Acak yang mudah dibaca
  function generatePassword(length = 8) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    let out = "";
    for (let i = 0; i < length; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  // Modal Helpers
  function openModal(id) {
    const el = $(id);
    if (el) el.classList.add("open");
  }
  function closeModal(id) {
    const el = $(id);
    if (el) el.classList.remove("open");
  }

  // =========================================================================
  // 1. GUARD SESI DEVELOPER
  // =========================================================================
  async function verifyDeveloperSession() {
    const sb = getSupabase();

    if (window.AuthGuard && typeof window.AuthGuard.requireRole === "function") {
      const authData = await window.AuthGuard.requireRole("dev", "index.html");
      if (!authData) return false;
      devUser = authData.user || authData;
      $("devEmailDisplay").textContent = devUser.email || "Developer";
      return true;
    }

    const { data: sessionData, error: sessionErr } = await sb.auth.getSession();
    if (sessionErr || !sessionData?.session?.user) {
      window.location.replace("index.html");
      return false;
    }

    const user = sessionData.session.user;
    const { data: profile, error: profErr } = await sb
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profErr || !profile || profile.role !== "dev") {
      await sb.auth.signOut();
      window.location.replace("index.html");
      return false;
    }

    devUser = user;
    $("devEmailDisplay").textContent = user.email || "Developer";
    return true;
  }

  // =========================================================================
  // 2. MUAT & RENDER STATISTIK
  // =========================================================================
  function updateDashboardStats() {
    const total = daftarSekolah.length;
    const aktif = daftarSekolah.filter((s) => s.is_active).length;
    const nonaktif = total - aktif;

    const countByJenjang = { SD: 0, SMP: 0, SMA: 0, SMK: 0 };
    daftarSekolah.forEach((s) => {
      if (countByJenjang[s.jenjang] !== undefined) {
        countByJenjang[s.jenjang]++;
      }
    });

    $("statTotalSekolah").textContent = total;
    $("statJenjangBreakdown").textContent = `SD: ${countByJenjang.SD} • SMP: ${countByJenjang.SMP} • SMA: ${countByJenjang.SMA} • SMK: ${countByJenjang.SMK}`;
    $("statSekolahAktif").textContent = aktif;
    $("statSekolahNonaktif").textContent = `${nonaktif} nonaktif`;

    const taAktif = daftarTahunAjaran.find((t) => t.is_active);
    $("statTaAktif").textContent = taAktif ? taAktif.nama : "Belum diset";
    $("statTotalTa").textContent = `${daftarTahunAjaran.length} tahun ajaran tersimpan`;
  }

  // =========================================================================
  // 3. CRUD SEKOLAH & AKUN ADMIN SEKOLAH
  // =========================================================================
  async function loadSekolah() {
    const sb = getSupabase();
    const { data, error } = await execQuery(() =>
      sb
        .from("sekolah")
        .select("id, npsn, nama_sekolah, jenjang, kode_akses, is_active, created_at")
        .order("created_at", { ascending: false })
    );

    if (error) {
      showToast("Gagal memuat data sekolah: " + error.message, "error");
      return;
    }

    daftarSekolah = data || [];
    renderSekolahTable();
    updateDashboardStats();
  }

  function renderSekolahTable() {
    const tbody = $("tbodySekolah");
    const keyword = ($("searchSekolah").value || "").trim().toLowerCase();
    const jenjangFilter = $("filterJenjang").value;
    const statusFilter = $("filterStatus").value;

    const filtered = daftarSekolah.filter((item) => {
      const matchKeyword =
        !keyword ||
        (item.nama_sekolah || "").toLowerCase().includes(keyword) ||
        (item.npsn || "").toLowerCase().includes(keyword) ||
        (item.kode_akses || "").toLowerCase().includes(keyword);

      const matchJenjang = !jenjangFilter || item.jenjang === jenjangFilter;
      const matchStatus =
        !statusFilter ||
        (statusFilter === "aktif" && item.is_active) ||
        (statusFilter === "nonaktif" && !item.is_active);

      return matchKeyword && matchJenjang && matchStatus;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Tidak ada data sekolah yang sesuai filter.</td></tr>`;
      return;
    }

    const baseUrl = window.location.origin + window.location.pathname.replace(/dev-dashboard\.html$/i, "index.html");

    tbody.innerHTML = filtered
      .map((s) => {
        const jenjangClass = "badge-" + (s.jenjang || "sd").toLowerCase();
        const statusBadge = s.is_active
          ? `<span class="badge badge-active">Aktif</span>`
          : `<span class="badge badge-inactive">Nonaktif</span>`;
        const shareLink = `${baseUrl}?kode=${encodeURIComponent(s.kode_akses)}`;

        return `
          <tr>
            <td>
              <div style="font-weight: 700;">${escapeHtml(s.nama_sekolah)}</div>
              <div style="font-size: 0.8rem; color: var(--text-muted);">NPSN: ${escapeHtml(s.npsn || "-")}</div>
            </td>
            <td><span class="badge ${jenjangClass}">${escapeHtml(s.jenjang)}</span></td>
            <td>
              <span class="code-pill">${escapeHtml(s.kode_akses)}</span>
            </td>
            <td>${statusBadge}</td>
            <td>
              <div class="action-group">
                <button type="button" class="btn btn-sm" data-action="copy-link" data-link="${escapeHtml(shareLink)}" data-kode="${escapeHtml(s.kode_akses)}">
                  Salin Link
                </button>
                <button type="button" class="btn btn-sm" data-action="add-admin" data-id="${s.id}">
                  + Akun Admin
                </button>
                <button type="button" class="btn btn-sm" data-action="edit-sekolah" data-id="${s.id}">
                  Edit
                </button>
                <button type="button" class="btn btn-sm ${s.is_active ? "" : "btn-success"}" data-action="toggle-sekolah" data-id="${s.id}">
                  ${s.is_active ? "Nonaktifkan" : "Aktifkan"}
                </button>
                <button type="button" class="btn btn-danger btn-sm" data-action="delete-sekolah" data-id="${s.id}">
                  Hapus
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // Buat user Auth + row profiles untuk admin_sekolah
  async function registerAdminSekolah(sekolahId, email, password) {
    const sb = getSupabase();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || password.length < 6) {
      throw new Error("Email wajib diisi dan password minimal 6 karakter.");
    }

    // Gunakan client terpisah agar sesi dev saat ini tetap aktif
    const ephemeralSb = createEphemeralSupabase();
    const { data: signUpData, error: signUpErr } = await ephemeralSb.auth.signUp({
      email: cleanEmail,
      password: password,
      options: {
        data: {
          role: "admin_sekolah",
          sekolah_id: sekolahId
        }
      }
    });

    if (signUpErr) {
      throw new Error("Gagal membuat akun Auth: " + signUpErr.message);
    }

    const newUserId = signUpData?.user?.id;
    if (!newUserId) {
      throw new Error("User ID gagal diperoleh dari Supabase Auth.");
    }

    // Simpan mapping role ke tabel profiles menggunakan hak akses Developer
    const { error: profErr } = await execQuery(() =>
      sb.from("profiles").upsert({
        id: newUserId,
        role: "admin_sekolah",
        sekolah_id: sekolahId
      })
    );

    if (profErr) {
      throw new Error("Akun dibuat, namun gagal menyimpan profil role: " + profErr.message);
    }

    return { email: cleanEmail, password };
  }

  // Tampilkan modal kredensial siap salin
  function showCredentialSummary(sekolah, adminCred) {
    const baseUrl = window.location.origin + window.location.pathname.replace(/dev-dashboard\.html$/i, "index.html");
    const linkSiswa = `${baseUrl}?kode=${encodeURIComponent(sekolah.kode_akses)}`;

    let lines = [
      `INFORMASI AKSES PENGUMUMAN KELULUSAN`,
      `Sekolah : ${sekolah.nama_sekolah} (${sekolah.jenjang})`,
      `NPSN : ${sekolah.npsn}`,
      `Kode Akses Sekolah : ${sekolah.kode_akses}`,
      `Tautan Siswa : ${linkSiswa}`
    ];

    if (adminCred) {
      lines.push(
        ``,
        `AKUN OPERATOR / ADMIN SEKOLAH`,
        `Halaman Login : ${baseUrl}`,
        `Email Admin : ${adminCred.email}`,
        `Password Awal : ${adminCred.password}`
      );
    }

    $("credBoxText").textContent = lines.join("\n");
    openModal("modalKredensial");
  }

  // Simpan Tambah/Edit Sekolah
  async function handleSaveSekolah(e) {
    e.preventDefault();
    const sb = getSupabase();
    const btn = $("btnSubmitSekolah");

    const id = $("sekolahId").value.trim();
    const npsn = $("inputNpsn").value.trim();
    const namaSekolah = $("inputNamaSekolah").value.trim();
    const jenjang = $("inputJenjang").value;
    const kodeAkses = $("inputKodeAkses").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    const isActive = $("inputSekolahAktif").checked;

    if (!/^\d{8}$/.test(npsn)) {
      showToast("NPSN harus terdiri dari 8 digit angka.", "error");
      return;
    }
    if (!namaSekolah || !jenjang || !kodeAkses) {
      showToast("Lengkapi seluruh data wajib sekolah.", "error");
      return;
    }

    btn.disabled = true;
    btn.textContent = "Menyimpan...";

    try {
      if (id) {
        // Mode Edit
        const { error } = await execQuery(() =>
          sb
            .from("sekolah")
            .update({
              npsn,
              nama_sekolah: namaSekolah,
              jenjang,
              kode_akses: kodeAkses,
              is_active: isActive
            })
            .eq("id", id)
        );
        if (error) throw error;

        closeModal("modalSekolah");
        showToast("Data sekolah berhasil diperbarui.", "success");
        await loadSekolah();
      } else {
        // Mode Tambah Baru
        const buatAdmin = $("checkBuatAdminSekaligus").checked;
        const adminEmail = $("inputAdminEmail").value.trim();
        const adminPass = $("inputAdminPassword").value;

        if (buatAdmin && (!adminEmail || adminPass.length < 6)) {
          throw new Error("Lengkapi email dan password admin minimal 6 karakter, atau matikan centang pembuatan akun admin.");
        }

        const { data: inserted, error } = await execQuery(() =>
          sb
            .from("sekolah")
            .insert({
              npsn,
              nama_sekolah: namaSekolah,
              jenjang,
              kode_akses: kodeAkses,
              is_active: isActive
            })
            .select()
            .single()
        );
        if (error) throw error;

        let adminCred = null;
        if (buatAdmin && inserted) {
          adminCred = await registerAdminSekolah(inserted.id, adminEmail, adminPass);
        }

        closeModal("modalSekolah");
        showToast("Sekolah baru berhasil ditambahkan.", "success");
        await loadSekolah();
        showCredentialSummary(inserted, adminCred);
      }
    } catch (err) {
      showToast(err.message || "Terjadi kesalahan saat menyimpan sekolah.", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Simpan Data Sekolah";
    }
  }

  // Simpan Akun Admin Tambahan dari Modal Khusus
  async function handleSaveAdminModal(e) {
    e.preventDefault();
    const btn = $("btnSubmitAdminSekolah");
    const sekolahId = $("adminTargetSekolahId").value;
    const email = $("modalInputAdminEmail").value.trim();
    const password = $("modalInputAdminPass").value;
    const sekolah = daftarSekolah.find((s) => s.id === sekolahId);

    if (!sekolah) return;

    btn.disabled = true;
    btn.textContent = "Membuat Akun...";

    try {
      const adminCred = await registerAdminSekolah(sekolahId, email, password);
      closeModal("modalAdminSekolah");
      showToast("Akun admin sekolah berhasil dibuat.", "success");
      showCredentialSummary(sekolah, adminCred);
    } catch (err) {
      showToast(err.message || "Gagal membuat akun admin.", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Buat Akun Admin";
    }
  }

  // Toggle Aktif / Nonaktif Sekolah
  async function toggleStatusSekolah(sekolah) {
    const sb = getSupabase();
    const nextState = !sekolah.is_active;
    const { error } = await execQuery(() =>
      sb.from("sekolah").update({ is_active: nextState }).eq("id", sekolah.id)
    );

    if (error) {
      showToast("Gagal mengubah status sekolah: " + error.message, "error");
      return;
    }

    showToast(`Sekolah ${sekolah.nama_sekolah} kini ${nextState ? "Aktif" : "Nonaktif"}.`, "success");
    await loadSekolah();
  }

  // Hapus Sekolah
  async function deleteSekolah(sekolah) {
    const konfirmasi = window.confirm(
      `Hapus sekolah "${sekolah.nama_sekolah}" (${sekolah.kode_akses})?\nSemua data pengaturan dan siswa terkait sekolah ini dapat ikut terhapus.`
    );
    if (!konfirmasi) return;

    const sb = getSupabase();
    const { error } = await execQuery(() => sb.from("sekolah").delete().eq("id", sekolah.id));

    if (error) {
      showToast("Gagal menghapus sekolah: " + error.message, "error");
      return;
    }

    showToast("Sekolah berhasil dihapus.", "success");
    await loadSekolah();
  }

  // =========================================================================
  // 4. CRUD TAHUN AJARAN
  // =========================================================================
  async function loadTahunAjaran() {
    const sb = getSupabase();
    const { data, error } = await execQuery(() =>
      sb
        .from("tahun_ajaran")
        .select("id, nama, is_active, created_at")
        .order("nama", { ascending: false })
    );

    if (error) {
      showToast("Gagal memuat tahun ajaran: " + error.message, "error");
      return;
    }

    daftarTahunAjaran = data || [];
    renderTahunAjaranTable();
    updateDashboardStats();
  }

  function renderTahunAjaranTable() {
    const tbody = $("tbodyTa");
    if (daftarTahunAjaran.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty-state">Belum ada tahun ajaran. Tambahkan tahun ajaran baru di atas.</td></tr>`;
      return;
    }

    tbody.innerHTML = daftarTahunAjaran
      .map((ta) => {
        const statusBadge = ta.is_active
          ? `<span class="badge badge-active">Aktif Berjalan</span>`
          : `<span class="badge badge-inactive">Arsip / Nonaktif</span>`;
        const tgl = ta.created_at
          ? new Date(ta.created_at).toLocaleDateString("id-ID", {
              day: "2-digit",
              month: "short",
              year: "numeric"
            })
          : "-";

        return `
          <tr>
            <td style="font-weight: 700; font-size: 1rem;">${escapeHtml(ta.nama)}</td>
            <td>${statusBadge}</td>
            <td style="color: var(--text-muted);">${tgl}</td>
            <td>
              <div class="action-group">
                ${
                  ta.is_active
                    ? `<button type="button" class="btn btn-sm" disabled>Sedang Aktif</button>`
                    : `<button type="button" class="btn btn-success btn-sm" data-ta-action="activate" data-id="${ta.id}">Jadikan Aktif</button>`
                }
                <button type="button" class="btn btn-sm" data-ta-action="edit" data-id="${ta.id}">Edit Nama</button>
                <button type="button" class="btn btn-danger btn-sm" data-ta-action="delete" data-id="${ta.id}">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  async function handleTambahTahunAjaran(e) {
    e.preventDefault();
    const sb = getSupabase();
    const btn = $("btnSimpanTa");
    const nama = $("inputNamaTa").value.trim();
    const langsungAktif = $("checkTaLangsungAktif").checked;

    if (!/^\d{4}\/\d{4}$/.test(nama)) {
      showToast("Format tahun ajaran harus YYYY/YYYY, contoh: 2026/2027.", "error");
      return;
    }

    btn.disabled = true;
    btn.textContent = "Menyimpan...";

    try {
      if (langsungAktif) {
        await execQuery(() => sb.from("tahun_ajaran").update({ is_active: false }).neq("id", "00000000-0000-0000-0000-000000000000"));
      }

      const { error } = await execQuery(() =>
        sb.from("tahun_ajaran").insert({
          nama,
          is_active: langsungAktif
        })
      );

      if (error) throw error;

      $("inputNamaTa").value = "";
      showToast(`Tahun ajaran ${nama} berhasil disimpan.`, "success");
      await loadTahunAjaran();
    } catch (err) {
      showToast("Gagal menyimpan tahun ajaran: " + err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "+ Simpan Tahun Ajaran";
    }
  }

  async function activateTahunAjaran(ta) {
    const sb = getSupabase();
    try {
      await execQuery(() => sb.from("tahun_ajaran").update({ is_active: false }).neq("id", ta.id));
      const { error } = await execQuery(() =>
        sb.from("tahun_ajaran").update({ is_active: true }).eq("id", ta.id)
      );
      if (error) throw error;

      showToast(`Tahun ajaran ${ta.nama} sekarang aktif.`, "success");
      await loadTahunAjaran();
    } catch (err) {
      showToast("Gagal mengaktifkan tahun ajaran: " + err.message, "error");
    }
  }

  async function editTahunAjaran(ta) {
    const namaBaru = window.prompt("Ubah nama tahun ajaran (format YYYY/YYYY):", ta.nama);
    if (!namaBaru || namaBaru.trim() === ta.nama) return;

    const clean = namaBaru.trim();
    if (!/^\d{4}\/\d{4}$/.test(clean)) {
      showToast("Format tahun ajaran tidak valid. Gunakan YYYY/YYYY.", "error");
      return;
    }

    const sb = getSupabase();
    const { error } = await execQuery(() =>
      sb.from("tahun_ajaran").update({ nama: clean }).eq("id", ta.id)
    );

    if (error) {
      showToast("Gagal mengubah tahun ajaran: " + error.message, "error");
      return;
    }

    showToast("Nama tahun ajaran diperbarui.", "success");
    await loadTahunAjaran();
  }

  async function deleteTahunAjaran(ta) {
    if (ta.is_active) {
      showToast("Tahun ajaran yang sedang aktif tidak dapat dihapus. Aktifkan tahun lain terlebih dahulu.", "error");
      return;
    }
    const ok = window.confirm(`Hapus tahun ajaran ${ta.nama}?`);
    if (!ok) return;

    const sb = getSupabase();
    const { error } = await execQuery(() => sb.from("tahun_ajaran").delete().eq("id", ta.id));

    if (error) {
      showToast("Gagal menghapus tahun ajaran: " + error.message, "error");
      return;
    }

    showToast("Tahun ajaran dihapus.", "success");
    await loadTahunAjaran();
  }

  // =========================================================================
  // 5. EVENT LISTENERS & INISIALISASI
  // =========================================================================
  function bindEvents() {
    // Tab Navigation
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));

        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        const target = $(btn.dataset.tab);
        if (target) target.classList.add("active");
      });
    });

    // Tutup Modal
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.remove("open");
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      }
    });

    // Logout
    $("btnLogout").addEventListener("click", async () => {
      const sb = getSupabase();
      await sb.auth.signOut();
      window.location.replace("index.html");
    });

    // Filter Sekolah
    $("searchSekolah").addEventListener("input", renderSekolahTable);
    $("filterJenjang").addEventListener("change", renderSekolahTable);
    $("filterStatus").addEventListener("change", renderSekolahTable);

    // Buka Modal Tambah Sekolah
    $("btnTambahSekolah").addEventListener("click", () => {
      $("modalSekolahTitle").textContent = "Tambah Sekolah Baru";
      $("formSekolah").reset();
      $("sekolahId").value = "";
      $("inputSekolahAktif").checked = true;
      $("sectionAkunAdminBaru").style.display = "block";
      $("checkBuatAdminSekaligus").checked = true;
      $("fieldsAdminBaru").style.display = "flex";
      $("inputAdminPassword").value = generatePassword(8);
      openModal("modalSekolah");
    });

    // Toggle fields admin baru
    $("checkBuatAdminSekaligus").addEventListener("change", (e) => {
      $("fieldsAdminBaru").style.display = e.target.checked ? "flex" : "none";
    });

    // Generator Kode & Password
    $("btnGenerateKode").addEventListener("click", () => {
      $("inputKodeAkses").value = generateKodeAkses($("inputNamaSekolah").value, $("inputJenjang").value);
    });
    $("btnGeneratePass").addEventListener("click", () => {
      $("inputAdminPassword").value = generatePassword(8);
    });
    $("btnModalGeneratePass").addEventListener("click", () => {
      $("modalInputAdminPass").value = generatePassword(8);
    });

    // Submit Form Sekolah & Admin
    $("formSekolah").addEventListener("submit", handleSaveSekolah);
    $("formAdminSekolah").addEventListener("submit", handleSaveAdminModal);

    // Delegasi Aksi Tabel Sekolah
    $("tbodySekolah").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;

      const action = btn.dataset.action;
      if (action === "copy-link") {
        copyToClipboard(btn.dataset.link, `Tautan siswa (${btn.dataset.kode}) disalin!`);
        return;
      }

      const sekolah = daftarSekolah.find((s) => s.id === btn.dataset.id);
      if (!sekolah) return;

      if (action === "edit-sekolah") {
        $("modalSekolahTitle").textContent = "Edit Data Sekolah";
        $("sekolahId").value = sekolah.id;
        $("inputNpsn").value = sekolah.npsn || "";
        $("inputNamaSekolah").value = sekolah.nama_sekolah || "";
        $("inputJenjang").value = sekolah.jenjang || "";
        $("inputKodeAkses").value = sekolah.kode_akses || "";
        $("inputSekolahAktif").checked = Boolean(sekolah.is_active);
        $("sectionAkunAdminBaru").style.display = "none";
        openModal("modalSekolah");
      } else if (action === "add-admin") {
        $("formAdminSekolah").reset();
        $("adminTargetSekolahId").value = sekolah.id;
        $("adminTargetSekolahNama").value = `${sekolah.nama_sekolah} (${sekolah.kode_akses})`;
        $("modalInputAdminPass").value = generatePassword(8);
        openModal("modalAdminSekolah");
      } else if (action === "toggle-sekolah") {
        toggleStatusSekolah(sekolah);
      } else if (action === "delete-sekolah") {
        deleteSekolah(sekolah);
      }
    });

    // Salin Kredensial
    $("btnSalinKredensial").addEventListener("click", () => {
      copyToClipboard($("credBoxText").textContent, "Seluruh informasi kredensial disalin!");
    });

    // Form & Delegasi Aksi Tahun Ajaran
    $("formTambahTa").addEventListener("submit", handleTambahTahunAjaran);
    $("tbodyTa").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-ta-action]");
      if (!btn) return;

      const ta = daftarTahunAjaran.find((t) => t.id === btn.dataset.id);
      if (!ta) return;

      const action = btn.dataset.taAction;
      if (action === "activate") activateTahunAjaran(ta);
      else if (action === "edit") editTahunAjaran(ta);
      else if (action === "delete") deleteTahunAjaran(ta);
    });
  }

  // Bootstrap Aplikasi
  document.addEventListener("DOMContentLoaded", async () => {
    bindEvents();
    const ok = await verifyDeveloperSession();
    if (!ok) return;

    await Promise.all([loadSekolah(), loadTahunAjaran()]);
  });
})();
