/* ==========================================================================
   Panel Data Siswa & Rombel: CRUD Rombel, CRUD Siswa & Nilai, Import CSV Client-Side
   ========================================================================== */

(function () {
  "use strict";

  const { loadDB, saveDB, showToast, escapeHTML } = window.AppConfig;
  const { requireRole, navigateTo, logout } = window.AppAuth;

  let session = null;
  let editingSiswaId = null;

  function getScopedData() {
    const db = loadDB();
    const school = db.sekolah.find((s) => s.id === session.sekolah_id);
    const ta = db.tahun_ajaran.find((t) => t.id === session.tahun_ajaran_id) || db.tahun_ajaran[0];
    const rombel = db.rombel.filter(
      (r) => r.sekolah_id === session.sekolah_id && r.tahun_ajaran_id === session.tahun_ajaran_id
    );
    const siswa = db.siswa_kelulusan.filter(
      (s) => s.sekolah_id === session.sekolah_id && s.tahun_ajaran_id === session.tahun_ajaran_id
    );
    return { db, school, ta, rombel, siswa };
  }

  function renderAll() {
    const { school, ta, rombel, siswa } = getScopedData();
    if (!school) {
      logout("index.html");
      return;
    }

    document.getElementById("top-school-name").textContent = school.nama_sekolah;
    document.getElementById("top-school-sub").textContent = `Manajemen Siswa & Rombel • TA ${ta.nama}`;

    renderRombelList(rombel, siswa);
    populateRombelSelects(rombel);
    renderSiswaTable(rombel, siswa);
  }

  function renderRombelList(rombel, siswa) {
    const container = document.getElementById("rombel-list");
    if (!rombel.length) {
      container.innerHTML = `<p style="color:var(--muted);font-size:0.86rem;">Belum ada rombel. Tambahkan rombel di samping.</p>`;
      return;
    }

    container.innerHTML = rombel
      .map((r) => {
        const count = siswa.filter((s) => s.rombel_id === r.id).length;
        return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface-alt);margin-bottom:8px;">
            <div>
              <strong>${escapeHTML(r.nama_rombel)}</strong>
              <span class="badge badge-navy" style="margin-left:6px;">${count} siswa</span><br>
              <small style="color:var(--muted);">${escapeHTML(r.jurusan || "-")}</small>
            </div>
            <button class="btn btn-danger btn-sm" data-del-rombel="${r.id}">Hapus</button>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("[data-del-rombel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const db = loadDB();
        db.rombel = db.rombel.filter((r) => r.id !== btn.dataset.delRombel);
        saveDB(db);
        showToast("Rombel dihapus.");
        renderAll();
      });
    });
  }

  function populateRombelSelects(rombel) {
    const filterSel = document.getElementById("filter-rombel");
    const prevFilter = filterSel.value;
    filterSel.innerHTML =
      `<option value="">Semua Rombel</option>` +
      rombel.map((r) => `<option value="${r.id}">${escapeHTML(r.nama_rombel)}</option>`).join("");
    filterSel.value = prevFilter;

    const modalSel = document.getElementById("sis-rombel");
    modalSel.innerHTML = rombel
      .map((r) => `<option value="${r.id}">${escapeHTML(r.nama_rombel)} — ${escapeHTML(r.jurusan)}</option>`)
      .join("");
  }

  function renderSiswaTable(rombel, siswa) {
    const q = document.getElementById("search-siswa").value.trim().toLowerCase();
    const fRombel = document.getElementById("filter-rombel").value;
    const fStatus = document.getElementById("filter-status").value;

    const filtered = siswa.filter((s) => {
      const okQ =
        !q ||
        s.nama_siswa.toLowerCase().includes(q) ||
        s.nisn.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q);
      const okR = !fRombel || s.rombel_id === fRombel;
      const okS = !fStatus || s.status_lulus === fStatus;
      return okQ && okR && okS;
    });

    const tbody = document.getElementById("siswa-tbody");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:24px;">Tidak ada data siswa.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((s) => {
        const r = rombel.find((x) => x.id === s.rombel_id);
        const isLulus = s.status_lulus === "LULUS";
        return `
          <tr>
            <td>
              <strong>${escapeHTML(s.nama_siswa)}</strong><br>
              <small style="color:var(--muted);">NIS: ${escapeHTML(s.nis)} • NISN: ${escapeHTML(s.nisn)}</small>
            </td>
            <td>${escapeHTML(r ? r.nama_rombel : "-")}</td>
            <td><code>${escapeHTML(s.token_akses)}</code></td>
            <td><span class="badge ${isLulus ? "badge-success" : "badge-danger"}">${escapeHTML(s.status_lulus)}</span></td>
            <td><small>${escapeHTML((s.data_nilai || []).length)} mapel</small></td>
            <td>
              <div class="btn-row">
                <button class="btn btn-accent btn-sm" data-preview-siswa="${s.id}">SKL</button>
                <button class="btn btn-outline btn-sm" data-edit-siswa="${s.id}">Edit</button>
                <button class="btn btn-danger btn-sm" data-del-siswa="${s.id}">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-preview-siswa]").forEach((btn) => {
      btn.addEventListener("click", () => {
        navigateTo(`pengumuman.html?preview_siswa=${encodeURIComponent(btn.dataset.previewSiswa)}`);
      });
    });

    tbody.querySelectorAll("[data-edit-siswa]").forEach((btn) => {
      btn.addEventListener("click", () => openSiswaModal(btn.dataset.editSiswa));
    });

    tbody.querySelectorAll("[data-del-siswa]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const db = loadDB();
        db.siswa_kelulusan = db.siswa_kelulusan.filter((x) => x.id !== btn.dataset.delSiswa);
        saveDB(db);
        showToast("Data siswa dihapus.");
        renderAll();
      });
    });
  }

  function openSiswaModal(siswaId) {
    const { db, rombel } = getScopedData();
    if (!rombel.length) {
      showToast("Tambahkan minimal 1 rombel terlebih dahulu.");
      return;
    }

    editingSiswaId = siswaId || null;
    const modal = document.getElementById("modal-siswa");
    const title = document.getElementById("modal-siswa-title");

    if (editingSiswaId) {
      const s = db.siswa_kelulusan.find((x) => x.id === editingSiswaId);
      title.textContent = "Edit Data Siswa";
      document.getElementById("sis-nama").value = s.nama_siswa;
      document.getElementById("sis-nis").value = s.nis;
      document.getElementById("sis-nisn").value = s.nisn;
      document.getElementById("sis-rombel").value = s.rombel_id;
      document.getElementById("sis-token").value = s.token_akses;
      document.getElementById("sis-status").value = s.status_lulus;
      document.getElementById("sis-ket").value = s.keterangan || "";
      document.getElementById("sis-link").value = s.link_file_pribadi || "";
      document.getElementById("sis-nilai-text").value = (s.data_nilai || [])
        .map((n) => `${n.mapel}:${n.nilai}`)
        .join("\n");
    } else {
      title.textContent = "Tambah Siswa Baru";
      document.getElementById("form-siswa").reset();
      document.getElementById("sis-token").value = "TKN" + Math.floor(100 + Math.random() * 899);
      document.getElementById("sis-nilai-text").value =
        "Bahasa Indonesia:88\nMatematika:86\nBahasa Inggris:90";
    }

    modal.classList.add("open");
  }

  function closeSiswaModal() {
    document.getElementById("modal-siswa").classList.remove("open");
    editingSiswaId = null;
  }

  function parseNilaiText(text) {
    return String(text || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(":");
        return {
          mapel: (parts[0] || "Mata Pelajaran").trim(),
          nilai: Number((parts[1] || "0").trim()) || 0,
        };
      });
  }

  /* ---------- Parsing & Batch Import CSV di Browser ---------- */
  function initCSVImport() {
    document.getElementById("btn-download-csv").addEventListener("click", () => {
      const csv = [
        "nis,nisn,nama_siswa,token_akses,status_lulus,keterangan",
        "26001,0099887701,Nadia Kusuma,LULUS9,LULUS,Lulus dengan Predikat Baik",
        "26002,0099887702,Raka Pratama,LULUS8,LULUS,Lulus dengan Predikat Sangat Baik",
      ].join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "template-siswa-kelulusan.csv";
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById("csv-file-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      const { db, rombel } = getScopedData();
      if (!rombel.length) {
        showToast("Buat minimal 1 rombel terlebih dahulu sebelum import CSV.");
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const lines = String(reader.result || "")
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        if (lines.length < 2) {
          showToast("File CSV kosong atau tidak memiliki baris data.");
          return;
        }

        const defaultRombelId = rombel[0].id;
        let imported = 0;

        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(",").map((c) => c.trim());
          if (cols.length < 4) continue;
          db.siswa_kelulusan.push({
            id: "sis-csv-" + Date.now() + "-" + i,
            sekolah_id: session.sekolah_id,
            tahun_ajaran_id: session.tahun_ajaran_id,
            rombel_id: defaultRombelId,
            nis: cols[0],
            nisn: cols[1],
            nama_siswa: cols[2],
            token_akses: (cols[3] || "TOKEN1").toUpperCase(),
            status_lulus: (cols[4] || "LULUS").toUpperCase(),
            keterangan: cols[5] || "Hasil import CSV",
            link_file_pribadi: "",
            data_nilai: [
              { mapel: "Bahasa Indonesia", nilai: 88 },
              { mapel: "Matematika", nilai: 85 },
              { mapel: "Bahasa Inggris", nilai: 89 },
            ],
          });
          imported += 1;
        }

        saveDB(db);
        document.getElementById("csv-status").textContent =
          `Berhasil memproses & mengimpor ${imported} siswa secara client-side ke rombel ${rombel[0].nama_rombel}.`;
        showToast(`${imported} data siswa berhasil diimpor.`);
        e.target.value = "";
        renderAll();
      };
      reader.readAsText(file);
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    session = requireRole("admin_sekolah");
    if (!session) return;

    document.getElementById("btn-back-dashboard").addEventListener("click", () => navigateTo("admin-dashboard.html"));
    document.getElementById("btn-logout").addEventListener("click", () => logout("index.html"));

    document.getElementById("search-siswa").addEventListener("input", () => {
      const { rombel, siswa } = getScopedData();
      renderSiswaTable(rombel, siswa);
    });
    document.getElementById("filter-rombel").addEventListener("change", () => {
      const { rombel, siswa } = getScopedData();
      renderSiswaTable(rombel, siswa);
    });
    document.getElementById("filter-status").addEventListener("change", () => {
      const { rombel, siswa } = getScopedData();
      renderSiswaTable(rombel, siswa);
    });

    document.getElementById("form-rombel").addEventListener("submit", (e) => {
      e.preventDefault();
      const nama = document.getElementById("rmb-nama").value.trim();
      const jurusan = document.getElementById("rmb-jurusan").value.trim() || "Reguler";
      if (!nama) return;

      const db = loadDB();
      db.rombel.push({
        id: "rmb-" + Date.now(),
        sekolah_id: session.sekolah_id,
        tahun_ajaran_id: session.tahun_ajaran_id,
        nama_rombel: nama,
        jurusan,
      });
      saveDB(db);
      document.getElementById("form-rombel").reset();
      showToast(`Rombel ${nama} ditambahkan.`);
      renderAll();
    });

    document.getElementById("btn-add-siswa").addEventListener("click", () => openSiswaModal(null));
    document.getElementById("btn-close-siswa").addEventListener("click", closeSiswaModal);

    document.getElementById("form-siswa").addEventListener("submit", (e) => {
      e.preventDefault();
      const db = loadDB();
      const payload = {
        id: editingSiswaId || "sis-" + Date.now(),
        sekolah_id: session.sekolah_id,
        tahun_ajaran_id: session.tahun_ajaran_id,
        rombel_id: document.getElementById("sis-rombel").value,
        nis: document.getElementById("sis-nis").value.trim(),
        nisn: document.getElementById("sis-nisn").value.trim(),
        nama_siswa: document.getElementById("sis-nama").value.trim(),
        token_akses: document.getElementById("sis-token").value.trim().toUpperCase(),
        status_lulus: document.getElementById("sis-status").value,
        keterangan: document.getElementById("sis-ket").value.trim(),
        link_file_pribadi: document.getElementById("sis-link").value.trim(),
        data_nilai: parseNilaiText(document.getElementById("sis-nilai-text").value),
      };

      if (editingSiswaId) {
        const idx = db.siswa_kelulusan.findIndex((s) => s.id === editingSiswaId);
        if (idx >= 0) db.siswa_kelulusan[idx] = payload;
        showToast("Data siswa diperbarui.");
      } else {
        db.siswa_kelulusan.push(payload);
        showToast("Siswa baru ditambahkan.");
      }

      saveDB(db);
      closeSiswaModal();
      renderAll();
    });

    initCSVImport();
    renderAll();
  });
})();
