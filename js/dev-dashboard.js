/* ==========================================================================
   Panel Developer: CRUD Sekolah (SD/SMP/SMA/SMK) & Manajemen Tahun Ajaran
   ========================================================================== */

(function () {
  "use strict";

  const { loadDB, saveDB, showToast, escapeHTML, getActiveTahunAjaran } = window.AppConfig;
  const { requireRole, setSession, navigateTo, logout } = window.AppAuth;

  let editingSchoolId = null;

  function random6Code(prefix) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = (prefix || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
    while (out.length < 6) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function renderAll() {
    const db = loadDB();
    const activeTA = getActiveTahunAjaran(db);

    // Stats
    document.getElementById("stat-total-sekolah").textContent = db.sekolah.length;
    document.getElementById("stat-aktif-sekolah").textContent = db.sekolah.filter((s) => s.is_active).length;
    document.getElementById("stat-ta-aktif").textContent = activeTA ? activeTA.nama : "-";
    document.getElementById("stat-total-siswa").textContent = db.siswa_kelulusan.length;

    renderTahunAjaran(db);
    renderSekolahTable(db);
  }

  function renderTahunAjaran(db) {
    const tbody = document.getElementById("ta-tbody");
    tbody.innerHTML = db.tahun_ajaran
      .map(
        (ta) => `
        <tr>
          <td><strong>${escapeHTML(ta.nama)}</strong></td>
          <td>${ta.is_active ? '<span class="badge badge-success">Aktif</span>' : '<span class="badge badge-navy">Arsip</span>'}</td>
          <td>
            <div class="btn-row">
              ${
                ta.is_active
                  ? ""
                  : `<button class="btn btn-outline btn-sm" data-activate-ta="${ta.id}">Jadikan Aktif</button>`
              }
              <button class="btn btn-danger btn-sm" data-del-ta="${ta.id}" ${db.tahun_ajaran.length <= 1 ? "disabled" : ""}>Hapus</button>
            </div>
          </td>
        </tr>`
      )
      .join("");

    tbody.querySelectorAll("[data-activate-ta]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fresh = loadDB();
        fresh.tahun_ajaran.forEach((t) => {
          t.is_active = t.id === btn.dataset.activateTa;
        });
        saveDB(fresh);
        showToast("Tahun Ajaran aktif berhasil diperbarui.");
        renderAll();
      });
    });

    tbody.querySelectorAll("[data-del-ta]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fresh = loadDB();
        if (fresh.tahun_ajaran.length <= 1) return;
        fresh.tahun_ajaran = fresh.tahun_ajaran.filter((t) => t.id !== btn.dataset.delTa);
        if (!fresh.tahun_ajaran.some((t) => t.is_active)) {
          fresh.tahun_ajaran[0].is_active = true;
        }
        saveDB(fresh);
        showToast("Tahun Ajaran dihapus.");
        renderAll();
      });
    });
  }

  function renderSekolahTable(db) {
    const filterJenjang = document.getElementById("filter-jenjang").value;
    const search = document.getElementById("search-sekolah").value.trim().toLowerCase();

    const list = db.sekolah.filter((s) => {
      const okJenjang = !filterJenjang || s.jenjang === filterJenjang;
      const okSearch =
        !search ||
        s.nama_sekolah.toLowerCase().includes(search) ||
        s.kode_akses.toLowerCase().includes(search) ||
        s.npsn.toLowerCase().includes(search);
      return okJenjang && okSearch;
    });

    const tbody = document.getElementById("sekolah-tbody");
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:24px;">Tidak ada sekolah yang cocok.</td></tr>`;
      return;
    }

    tbody.innerHTML = list
      .map(
        (s) => `
        <tr>
          <td>
            <strong>${escapeHTML(s.nama_sekolah)}</strong><br>
            <small style="color:var(--muted);">NPSN: ${escapeHTML(s.npsn)}</small>
          </td>
          <td><span class="badge badge-gold">${escapeHTML(s.jenjang)}</span></td>
          <td><code style="font-weight:800;font-size:0.92rem;color:var(--primary);">${escapeHTML(s.kode_akses)}</code></td>
          <td>
            <small>User: <strong>${escapeHTML(s.admin_username)}</strong><br>Pass: ${escapeHTML(s.admin_password)}</small>
          </td>
          <td>${s.is_active ? '<span class="badge badge-success">Aktif</span>' : '<span class="badge badge-danger">Nonaktif</span>'}</td>
          <td>
            <div class="btn-row">
              <button class="btn btn-outline btn-sm" data-open-portal="${s.kode_akses}">Uji Portal</button>
              <button class="btn btn-accent btn-sm" data-impersonate="${s.id}">Buka Admin</button>
              <button class="btn btn-outline btn-sm" data-edit-school="${s.id}">Edit</button>
              <button class="btn btn-danger btn-sm" data-del-school="${s.id}">Hapus</button>
            </div>
          </td>
        </tr>`
      )
      .join("");

    tbody.querySelectorAll("[data-open-portal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        navigateTo(`index.html?kode=${encodeURIComponent(btn.dataset.openPortal)}`);
      });
    });

    tbody.querySelectorAll("[data-impersonate]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fresh = loadDB();
        const school = fresh.sekolah.find((x) => x.id === btn.dataset.impersonate);
        const ta = getActiveTahunAjaran(fresh);
        if (!school) return;
        setSession({
          role: "admin_sekolah",
          sekolah_id: school.id,
          tahun_ajaran_id: ta.id,
          nama: `Admin ${school.nama_sekolah} (Mode Dev)`,
          from_dev: true,
        });
        navigateTo("admin-dashboard.html");
      });
    });

    tbody.querySelectorAll("[data-edit-school]").forEach((btn) => {
      btn.addEventListener("click", () => openSchoolModal(btn.dataset.editSchool));
    });

    tbody.querySelectorAll("[data-del-school]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fresh = loadDB();
        fresh.sekolah = fresh.sekolah.filter((x) => x.id !== btn.dataset.delSchool);
        saveDB(fresh);
        showToast("Data sekolah dihapus.");
        renderAll();
      });
    });
  }

  function openSchoolModal(schoolId) {
    const db = loadDB();
    editingSchoolId = schoolId || null;
    const modal = document.getElementById("modal-sekolah");
    const title = document.getElementById("modal-sekolah-title");

    if (editingSchoolId) {
      const s = db.sekolah.find((x) => x.id === editingSchoolId);
      title.textContent = "Edit Akun Sekolah";
      document.getElementById("sch-nama").value = s.nama_sekolah;
      document.getElementById("sch-npsn").value = s.npsn;
      document.getElementById("sch-jenjang").value = s.jenjang;
      document.getElementById("sch-kode").value = s.kode_akses;
      document.getElementById("sch-alamat").value = s.alamat || "";
      document.getElementById("sch-admin-user").value = s.admin_username;
      document.getElementById("sch-admin-pass").value = s.admin_password;
      document.getElementById("sch-aktif").checked = Boolean(s.is_active);
    } else {
      title.textContent = "Tambah Sekolah Baru";
      document.getElementById("form-sekolah").reset();
      document.getElementById("sch-kode").value = random6Code("SMA");
      document.getElementById("sch-aktif").checked = true;
    }

    modal.classList.add("open");
  }

  function closeSchoolModal() {
    document.getElementById("modal-sekolah").classList.remove("open");
    editingSchoolId = null;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const session = requireRole("dev");
    if (!session) return;

    document.getElementById("btn-back-home").addEventListener("click", () => navigateTo("index.html"));
    document.getElementById("btn-logout").addEventListener("click", () => logout("index.html"));

    document.getElementById("filter-jenjang").addEventListener("change", () => renderSekolahTable(loadDB()));
    document.getElementById("search-sekolah").addEventListener("input", () => renderSekolahTable(loadDB()));

    document.getElementById("btn-add-sekolah").addEventListener("click", () => openSchoolModal(null));
    document.getElementById("btn-close-modal").addEventListener("click", closeSchoolModal);

    document.getElementById("btn-gen-code").addEventListener("click", () => {
      const jenjang = document.getElementById("sch-jenjang").value;
      document.getElementById("sch-kode").value = random6Code(jenjang);
    });

    document.getElementById("form-ta").addEventListener("submit", (e) => {
      e.preventDefault();
      const nama = document.getElementById("ta-nama-input").value.trim();
      if (!nama) return;
      const db = loadDB();
      const id = "ta-" + Date.now();
      db.tahun_ajaran.unshift({ id, nama, is_active: false, created_at: new Date().toISOString() });
      saveDB(db);
      document.getElementById("ta-nama-input").value = "";
      showToast(`Tahun Ajaran ${nama} ditambahkan.`);
      renderAll();
    });

    document.getElementById("form-sekolah").addEventListener("submit", (e) => {
      e.preventDefault();
      const kode = document
        .getElementById("sch-kode")
        .value.trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");

      if (kode.length !== 6) {
        showToast("Kode akses sekolah wajib tepat 6 karakter huruf kapital/angka.");
        return;
      }

      const db = loadDB();
      const duplicate = db.sekolah.find((s) => s.kode_akses === kode && s.id !== editingSchoolId);
      if (duplicate) {
        showToast(`Kode akses ${kode} sudah digunakan sekolah lain.`);
        return;
      }

      const payload = {
        id: editingSchoolId || "sch-" + Date.now(),
        nama_sekolah: document.getElementById("sch-nama").value.trim(),
        npsn: document.getElementById("sch-npsn").value.trim(),
        jenjang: document.getElementById("sch-jenjang").value,
        kode_akses: kode,
        alamat: document.getElementById("sch-alamat").value.trim(),
        admin_username: document.getElementById("sch-admin-user").value.trim(),
        admin_password: document.getElementById("sch-admin-pass").value,
        is_active: document.getElementById("sch-aktif").checked,
      };

      if (editingSchoolId) {
        const idx = db.sekolah.findIndex((s) => s.id === editingSchoolId);
        if (idx >= 0) db.sekolah[idx] = payload;
        showToast("Data sekolah berhasil diperbarui.");
      } else {
        db.sekolah.push(payload);
        showToast("Sekolah baru berhasil ditambahkan.");
      }

      saveDB(db);
      closeSchoolModal();
      renderAll();
    });

    renderAll();
  });
})();
