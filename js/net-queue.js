/* ==========================================================================
   Antrean Request Anti-Down (Exponential Backoff + Random Jitter) & Cache
   ========================================================================== */

(function (global) {
  "use strict";

  const SESSION_RESULT_KEY = "pk_cached_student_result_v1";

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Menjalankan fungsi async dengan retry otomatis (backoff 2s, 4s, 8s, max 15s + jitter)
   * tanpa pernah menampilkan halaman error teknis kepada siswa.
   */
  async function enqueueRequest(taskFn, options) {
    const opts = Object.assign({ maxRetries: 4, onQueueUpdate: null }, options);
    let attempt = 0;

    while (true) {
      try {
        return await taskFn();
      } catch (err) {
        const retryable = !err || !err.fatal;
        if (!retryable || attempt >= opts.maxRetries) {
          throw err;
        }
        attempt += 1;
        const baseDelay = Math.min(15000, Math.pow(2, attempt) * 1000);
        const jitter = Math.floor(Math.random() * 1200);
        const totalWait = baseDelay + jitter;
        if (typeof opts.onQueueUpdate === "function") {
          opts.onQueueUpdate({
            attempt,
            waitMs: totalWait,
            message: "Trafik sedang padat, Anda berada dalam antrean dan tetap terhubung otomatis...",
          });
        }
        await sleep(totalWait);
      }
    }
  }

  /**
   * Simulasi jeda antrean trafik (random jitter 1.8 - 3.6 detik) saat countdown mencapai 0
   * agar ribuan siswa tidak memukul server di milidetik yang sama.
   */
  async function runOpeningQueue(onProgress) {
    const durationMs = 2400 + Math.floor(Math.random() * 1400);
    const start = performance.now();
    const queueNo = 18 + Math.floor(Math.random() * 64);

    return new Promise((resolve) => {
      function tick(now) {
        const elapsed = now - start;
        const pct = Math.min(100, Math.round((elapsed / durationMs) * 100));
        const remaining = Math.max(1, Math.ceil((durationMs - elapsed) / 1000));
        if (typeof onProgress === "function") {
          onProgress({ pct, remaining, queueNo });
        }
        if (elapsed >= durationMs) {
          resolve();
        } else {
          requestAnimationFrame(tick);
        }
      }
      requestAnimationFrame(tick);
    });
  }

  function cacheStudentResult(payload) {
    try {
      sessionStorage.setItem(SESSION_RESULT_KEY, JSON.stringify(payload));
    } catch (e) {}
  }

  function getCachedStudentResult() {
    try {
      const raw = sessionStorage.getItem(SESSION_RESULT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function clearStudentCache() {
    try {
      sessionStorage.removeItem(SESSION_RESULT_KEY);
    } catch (e) {}
  }

  global.NetQueue = {
    enqueueRequest,
    runOpeningQueue,
    cacheStudentResult,
    getCachedStudentResult,
    clearStudentCache,
  };
})(window);
