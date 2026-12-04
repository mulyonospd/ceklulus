/* ==========================================================================
   Kompresor & Resize Gambar Otomatis Sisi Browser (Canvas API)
   Standar: Kop <100KB (max 1200px), Logo/Stempel/TTD <40KB (Transparan)
   ========================================================================== */

(function (global) {
  "use strict";

  const PRESETS = {
    kop: { maxW: 1200, maxH: 360, keepAlpha: false, targetKB: 100 },
    logo_sekolah: { maxW: 240, maxH: 240, keepAlpha: true, targetKB: 40 },
    logo_daerah: { maxW: 240, maxH: 240, keepAlpha: true, targetKB: 40 },
    stempel: { maxW: 260, maxH: 260, keepAlpha: true, targetKB: 40 },
    ttd_ks: { maxW: 320, maxH: 180, keepAlpha: true, targetKB: 40 },
  };

  function estimateDataUrlBytes(dataUrl) {
    const base64 = dataUrl.split(",")[1] || "";
    return Math.round((base64.length * 3) / 4);
  }

  function formatKB(bytes) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("File gambar tidak valid."));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
      reader.readAsDataURL(file);
    });
  }

  async function compressAsset(file, assetType) {
    const preset = PRESETS[assetType] || PRESETS.logo_sekolah;
    const img = await loadImageFromFile(file);

    const ratio = Math.min(1, preset.maxW / img.width, preset.maxH / img.height);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    if (!preset.keepAlpha) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);

    // Gunakan WebP (mendukung transparansi & sangat kecil), fallback JPEG/PNG
    let mime = preset.keepAlpha ? "image/webp" : "image/jpeg";
    let quality = 0.86;
    let dataUrl = canvas.toDataURL(mime, quality);

    if (preset.keepAlpha && !dataUrl.startsWith("data:image/webp")) {
      mime = "image/png";
      dataUrl = canvas.toDataURL(mime);
    } else {
      const maxBytes = preset.targetKB * 1024;
      while (estimateDataUrlBytes(dataUrl) > maxBytes && quality > 0.35) {
        quality -= 0.1;
        dataUrl = canvas.toDataURL(mime, quality);
      }
    }

    return {
      dataUrl,
      width: w,
      height: h,
      originalBytes: file.size,
      compressedBytes: estimateDataUrlBytes(dataUrl),
      originalLabel: formatKB(file.size),
      compressedLabel: formatKB(estimateDataUrlBytes(dataUrl)),
      mime,
    };
  }

  global.ImageCompress = {
    PRESETS,
    compressAsset,
    formatKB,
  };
})(window);
