/* ==========================================================================
   Antrean Request Anti-Down (Adaptive Pacing + Semaphore + Jitter) & Cache
   ========================================================================== */

(function (global) {
  "use strict";

  const SESSION_RESULT_KEY = "pk_cached_student_result_v1";
  const PACE_SLOT_KEY = "pk_net_pace_slot_v1";

  const queueState = {
    maxConcurrent: 2,
    activeCount: 0,
    pendingQueue: [],
    congestionLevel: 0, // 0 (normal) .. 5 (sangat padat)
    lastDecayTs: Date.now(),
    totalCompleted: 0,
    totalRetries: 0
  };

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  }

  function decayCongestionIfIdle() {
    const now = Date.now();
    if (now - queueState.lastDecayTs >= 6000 && queueState.congestionLevel > 0) {
      queueState.congestionLevel = Math.max(0, queueState.congestionLevel - 1);
      queueState.lastDecayTs = now;
    }
  }

  function reportCongestion(weight) {
    const inc = Number(weight) || 1;
    queueState.congestionLevel = Math.min(5, queueState.congestionLevel + inc);
    queueState.lastDecayTs = Date.now();
    queueState.totalRetries += 1;
  }

  function reportSuccess(latencyMs) {
    queueState.totalCompleted += 1;
    if (latencyMs > 2100) {
      queueState.congestionLevel = Math.min(5, queueState.congestionLevel + 1);
    } else if (latencyMs < 750 && queueState.congestionLevel > 0) {
      queueState.congestionLevel = Math.max(0, queueState.congestionLevel - 1);
    }
    queueState.lastDecayTs = Date.now();
  }

  function isTransientTrafficError(errOrRes) {
    if (!errOrRes) return false;
    const status = Number(errOrRes.status || errOrRes.code || 0);
    if ([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 524].includes(status)) {
      return true;
    }
    const rawMsg = String(
      errOrRes.message ||
        errOrRes.error_description ||
        errOrRes.details ||
        errOrRes.hint ||
        errOrRes.code ||
        ""
    ).toLowerCase();

    if (!rawMsg) return false;
    return (
      rawMsg.includes("429") ||
      rawMsg.includes("too many") ||
      rawMsg.includes("rate limit") ||
      rawMsg.includes("timeout") ||
      rawMsg.includes("timed out") ||
      rawMsg.includes("failed to fetch") ||
      rawMsg.includes("networkerror") ||
      rawMsg.includes("network request failed") ||
      rawMsg.includes("load failed") ||
      rawMsg.includes("abort") ||
      rawMsg.includes("502") ||
      rawMsg.includes("503") ||
      rawMsg.includes("504") ||
      rawMsg.includes("57014") ||
      rawMsg.includes("53300") ||
      rawMsg.includes("connection") ||
      rawMsg.includes("econnreset") ||
      rawMsg.includes("temporarily unavailable")
    );
  }

  /* Pacing antar-tab agar siswa yang membuka banyak tab tidak menembak bersamaan */
  async function acquireCrossTabSlot() {
    decayCongestionIfIdle();
    const minGapMs = 260 + queueState.congestionLevel * 240 + Math.floor(Math.random() * 320);
    try {
      const now = Date.now();
      const prevSlot = Number(localStorage.getItem(PACE_SLOT_KEY) || "0");
      const targetSlot = Math.max(now, prevSlot + minGapMs);
      const cappedSlot = Math.min(targetSlot, now + 3800);
      localStorage.setItem(PACE_SLOT_KEY, String(cappedSlot));
      const waitMs = cappedSlot - now;
      if (waitMs > 15) {
        await sleep(waitMs);
      }
    } catch (_) {
      await sleep(140 + Math.floor(Math.random() * 260));
    }
  }

  function withTimeout(promise, timeoutMs) {
    if (!timeoutMs || timeoutMs <= 0) return promise;
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          const err = new Error("QUEUE_TIMEOUT");
          err.code = "408";
          reject(err);
        }
      }, timeoutMs);

      Promise.resolve(promise).then(
        (val) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(val);
          }
        },
        (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        }
      );
    });
  }

  function pumpQueue() {
    while (queueState.activeCount < queueState.maxConcurrent && queueState.pendingQueue.length > 0) {
      const task = queueState.pendingQueue.shift();
      queueState.activeCount += 1;

      (async () => {
        const startTs = Date.now();
        try {
          await acquireCrossTabSlot();
          const result = await withTimeout(task.fn(), task.timeoutMs || 8500);
          const latency = Date.now() - startTs;
          if (result && result.error && isTransientTrafficError(result.error)) {
            reportCongestion(1);
          } else {
            reportSuccess(latency);
          }
          task.resolve(result);
        } catch (err) {
          if (isTransientTrafficError(err)) {
            reportCongestion(1);
          }
          task.reject(err);
        } finally {
          queueState.activeCount = Math.max(0, queueState.activeCount - 1);
          pumpQueue();
        }
      })();
    }
  }

  function enqueue(fn, options) {
    const opts = options || {};
    return new Promise((resolve, reject) => {
      queueState.pendingQueue.push({
        fn,
        timeoutMs: opts.timeoutMs || 8500,
        resolve,
        reject
      });
      pumpQueue();
    });
  }

  function run(fn, options) {
    return enqueue(fn, options);
  }

  /**
   * Menghitung estimasi durasi progress bar (ms) berdasarkan kanal, antrean aktif,
   * kepadatan server, deteksi detik lonjakan (0..15 tiap menit), dan putaran ulang.
   */
  function getWaveDurationMs(channel, wave) {
    decayCongestionIfIdle();
    const w = Math.max(1, Number(wave) || 1);
    const secOfMin = new Date().getSeconds();
    const isMinuteSpike = secOfMin <= 15;

    const baseByChannel = {
      school: 1450,
      student_login: 1950,
      countdown_gate: 1850,
      cached_fast: 780
    };

    const base = baseByChannel[channel] || 1550;
    const queuePenalty = (queueState.activeCount + queueState.pendingQueue.length) * 440;
    const congestionPenalty = queueState.congestionLevel * 680;
    const spikePenalty = isMinuteSpike && channel !== "cached_fast" ? 620 : 0;
    const waveMultiplier = w === 1 ? 1 : Math.min(3.5, 1 + (w - 1) * 0.65);
    const jitter = Math.floor(Math.random() * (channel === "cached_fast" ? 340 : 1050));

    const total = Math.round(
      (base + queuePenalty + congestionPenalty + spikePenalty) * waveMultiplier + jitter
    );
    return Math.min(13000, Math.max(650, total));
  }

  function getQueueStats() {
    decayCongestionIfIdle();
    return {
      activeCount: queueState.activeCount,
      pendingCount: queueState.pendingQueue.length,
      congestionLevel: queueState.congestionLevel,
      totalCompleted: queueState.totalCompleted,
      totalRetries: queueState.totalRetries
    };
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
        const res = await enqueue(taskFn, { timeoutMs: opts.timeoutMs || 8500 });
        if (res && res.error && isTransientTrafficError(res.error)) {
          throw res.error;
        }
        return res;
      } catch (err) {
        const retryable = isTransientTrafficError(err) || (!err || !err.fatal);
        if (!retryable || attempt >= opts.maxRetries) {
          throw err;
        }
        attempt += 1;
        reportCongestion(1);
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
   * Simulasi jeda antrean trafik (random jitter) saat countdown mencapai 0
   * agar ribuan siswa tidak memukul server di milidetik yang sama.
   */
  async function runOpeningQueue(onProgress) {
    const durationMs = getWaveDurationMs("countdown_gate", 1);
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
    enqueue,
    run,
    getWaveDurationMs,
    getQueueStats,
    reportCongestion,
    reportSuccess,
    isTransientTrafficError,
    enqueueRequest,
    runOpeningQueue,
    cacheStudentResult,
    getCachedStudentResult,
    clearStudentCache,
  };
})(window);
