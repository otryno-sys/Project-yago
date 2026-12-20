/**
 * Adapter di piattaforma: Wake Lock, Web Audio, Vibrazione e hook opzionale Android WebView.
 *
 * Risolve BUG-06: memorizza sempre il WakeLockSentinel, lo rilascia a fine/pausa/stop
 * e consente la riacquisizione quando l'app torna visibile (visibilitychange).
 *
 * Nota trasparente: in un browser mobile standard, il timer in background con schermo
 * spento può essere sospeso dal sistema operativo; il bridge opzionale window.YagoNative
 * predispone l'integrazione con la futura app Android.
 */

export function createBrowserPlatform() {
  let wakeLockSentinel = null;
  let audioCtx = null;

  async function acquireWakeLock() {
    if (typeof globalThis.YagoNative?.setKeepScreenOn === 'function') {
      try {
        globalThis.YagoNative.setKeepScreenOn(true);
        return true;
      } catch {
        // fallback Web API
      }
    }

    if (wakeLockSentinel && !wakeLockSentinel.released) {
      return true;
    }

    try {
      const wl = globalThis.navigator?.wakeLock;
      if (!wl || typeof wl.request !== 'function') return false;
      const sentinel = await wl.request('screen');
      wakeLockSentinel = sentinel;
      if (typeof sentinel.addEventListener === 'function') {
        sentinel.addEventListener('release', () => {
          if (wakeLockSentinel === sentinel) {
            wakeLockSentinel = null;
          }
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  async function releaseWakeLock() {
    if (typeof globalThis.YagoNative?.setKeepScreenOn === 'function') {
      try {
        globalThis.YagoNative.setKeepScreenOn(false);
      } catch {
        // ignore
      }
    }

    const sentinel = wakeLockSentinel;
    wakeLockSentinel = null;
    if (sentinel && !sentinel.released && typeof sentinel.release === 'function') {
      try {
        await sentinel.release();
      } catch {
        // ignore
      }
    }
  }

  function unlockAudio() {
    try {
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  function beep(count = 4) {
    try {
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      for (let i = 0; i < count; i++) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.frequency.value = 880;
        gain.gain.value = 0.3;
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(audioCtx.currentTime + i * 0.4);
        osc.stop(audioCtx.currentTime + i * 0.4 + 0.25);
      }
    } catch {
      // ignore
    }
  }

  function vibrate(pattern = [300, 150, 300]) {
    try {
      if (typeof globalThis.navigator?.vibrate === 'function') {
        globalThis.navigator.vibrate(pattern);
      }
    } catch {
      // ignore
    }
  }

  function hasActiveWakeLock() {
    return Boolean(wakeLockSentinel && !wakeLockSentinel.released);
  }

  return {
    acquireWakeLock,
    releaseWakeLock,
    unlockAudio,
    beep,
    vibrate,
    hasActiveWakeLock,
  };
}

/** Platform fittizia per test automatici deterministici. */
export function createFakePlatform() {
  const events = [];
  let wakeLockActive = false;

  return {
    events,
    get wakeLockActive() {
      return wakeLockActive;
    },
    acquireWakeLock() {
      wakeLockActive = true;
      events.push({ type: 'wakeLock:acquire' });
      return Promise.resolve(true);
    },
    releaseWakeLock() {
      wakeLockActive = false;
      events.push({ type: 'wakeLock:release' });
      return Promise.resolve();
    },
    unlockAudio() {
      events.push({ type: 'audio:unlock' });
    },
    beep(count) {
      events.push({ type: 'beep', count });
    },
    vibrate(pattern) {
      events.push({ type: 'vibrate', pattern });
    },
    hasActiveWakeLock() {
      return wakeLockActive;
    },
  };
}
