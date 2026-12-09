/**
 * ماژول صوتی زنده WebRTC با PeerJS و معماری میکس صدا در سمت میزبان (Host-as-Audio-Mixer)
 * - پخش میکس‌شده (میزبان + مهمان تاییدشده) برای همه شنوندگان
 * - جلوگیری از اکو برای مهمان فعال (Mix-Minus: دریافت فقط صدای میزبان هنگام صحبت)
 * - آنلاک خودکار صدا با کلیک کاربر (سازگار با iOS Safari و Android Chrome)
 * - اعلان‌های صوتی ملایم با Web Audio API (بدون نیاز به MP3) و لرزش ملایم موبایل
 * - پاک‌سازی کامل رویدادها، تایمرها و ترک‌های صوتی برای جلوگیری از نشت حافظه
 */
(function (global) {
  'use strict';

  const CONFIG = global.APP_CONFIG || {};

  function createAudioEngine(callbacks) {
    const cb = callbacks || {};

    const state = {
      role: null, // 'host' | 'guest'
      roomId: null,
      userId: null,
      userName: '',
      peer: null,
      peerId: '',
      connectedHostPeerId: '',
      status: 'idle',
      destroyed: false,
      listenersBound: false,

      // Web Audio API
      audioCtx: null,
      mixerDest: null,
      hostOnlyDest: null,
      keepAliveOsc: null,
      keepAliveGain: null,
      analyser: null,

      // میکروفون میزبان
      hostMicStream: null,
      hostMicSource: null,
      hostMicGain: null,

      // اتصالات سمت میزبان
      listenerCalls: new Map(),
      activeGuestCall: null,
      activeGuestStream: null,
      activeGuestSource: null,
      activeGuestGain: null,
      activeGuestSinkAudio: null,

      // اتصالات سمت مهمان
      listenerCall: null,
      listenerDummyDest: null,
      listenerDummyOsc: null,
      listenerDummyGain: null,
      listenerStream: null,
      remoteAnalyser: null,
      remoteSourceNode: null,

      speakerCall: null,
      guestMicStream: null,
      guestMicSource: null,
      guestMicAnalyser: null,
      isGuestSpeaking: false,

      // عناصر <audio>
      listenerAudioEl: null,
      speakerReturnAudioEl: null,

      // حلقه نمایش سطح صدا و اتصال مجدد
      meterRafId: null,
      reconnectTimer: null,
      reconnectAttempts: 0
    };

    /* ========================================================================
       رویدادهای سطح پنجره (با پاک‌سازی کامل در destroy برای جلوگیری از نشت حافظه)
       ======================================================================== */

    function handleWindowOnline() {
      if (state.destroyed || !state.role) return;
      if (state.status === 'disconnected' || state.status === 'reconnecting' || state.status === 'error') {
        reconnect();
      }
    }

    function handleVisibilityChange() {
      if (state.destroyed || !state.role) return;
      if (document.visibilityState === 'visible') {
        if (state.audioCtx && state.audioCtx.state === 'suspended') {
          state.audioCtx.resume().catch(function () {});
        }
        if (state.peer && !state.peer.destroyed && state.peer.disconnected) {
          try { state.peer.reconnect(); } catch (e) {}
        }
      }
    }

    function bindWindowListeners() {
      if (state.listenersBound) return;
      state.listenersBound = true;
      global.addEventListener('online', handleWindowOnline);
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
    }

    function unbindWindowListeners() {
      if (!state.listenersBound) return;
      state.listenersBound = false;
      global.removeEventListener('online', handleWindowOnline);
      if (typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    }

    /* ========================================================================
       مدیریت وضعیت و اطلاع‌رسانی به رابط کاربری
       ======================================================================== */

    function setStatus(status, message) {
      state.status = status;
      if (typeof cb.onConnectionStateChange === 'function') {
        cb.onConnectionStateChange(status, message || getDefaultStatusText(status));
      }
    }

    function getDefaultStatusText(status) {
      switch (status) {
        case 'connecting':
          return 'در حال اتصال صدا...';
        case 'connected':
          return 'صدا متصل است';
        case 'reconnecting':
          return 'در حال اتصال مجدد...';
        case 'unlock_needed':
          return 'برای شنیدن صدا، دکمه فعال‌سازی صدا را بزنید';
        case 'disconnected':
        case 'error':
          return 'قطع شده - برای اتصال مجدد بزنید';
        default:
          return 'آماده اتصال';
      }
    }

    function emitError(friendlyMessage, rawErr) {
      if (typeof cb.onError === 'function') {
        cb.onError(friendlyMessage, rawErr);
      }
    }

    function emitLevel(levelPercent) {
      if (typeof cb.onAudioLevel === 'function') {
        cb.onAudioLevel(levelPercent);
      }
    }

    /* ========================================================================
       آنلاک صدا و اعلان‌های صوتی ملایم (Web Audio API بدون MP3)
       ======================================================================== */

    function ensureAudioElements() {
      if (!state.listenerAudioEl) {
        state.listenerAudioEl = document.getElementById('remoteListenerAudio') || createHiddenAudio('remoteListenerAudio');
      }
      if (!state.speakerReturnAudioEl) {
        state.speakerReturnAudioEl = document.getElementById('remoteSpeakerReturnAudio') || createHiddenAudio('remoteSpeakerReturnAudio');
      }
      if (!state.activeGuestSinkAudio) {
        state.activeGuestSinkAudio = document.getElementById('hostGuestSinkAudio') || createHiddenAudio('hostGuestSinkAudio');
        state.activeGuestSinkAudio.muted = true;
      }
    }

    function createHiddenAudio(id) {
      const a = document.createElement('audio');
      a.id = id;
      a.autoplay = true;
      a.playsInline = true;
      a.setAttribute('playsinline', '');
      a.setAttribute('webkit-playsinline', '');
      a.style.display = 'none';
      document.body.appendChild(a);
      return a;
    }

    function ensureAudioContext() {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('مرورگر شما از پخش صوتی وب (Web Audio) پشتیبانی نمی‌کند.');
      }
      if (!state.audioCtx) {
        state.audioCtx = new AudioCtx();
      }
      if (state.audioCtx.state === 'suspended') {
        state.audioCtx.resume().catch(function () {});
      }
      return state.audioCtx;
    }

    function unlockAudio() {
      try {
        ensureAudioElements();
        const ctx = ensureAudioContext();

        const buffer = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        if (typeof src.start === 'function') {
          src.start(0);
        }

        [state.listenerAudioEl, state.speakerReturnAudioEl].forEach(function (audioEl) {
          if (!audioEl) return;
          if (!audioEl.srcObject) {
            audioEl.muted = true;
            const p = audioEl.play();
            if (p && typeof p.catch === 'function') p.catch(function () {});
            audioEl.muted = false;
          } else {
            const p2 = audioEl.play();
            if (p2 && typeof p2.then === 'function') {
              p2.then(function () {
                if (state.status === 'unlock_needed') {
                  setStatus('connected', 'صدا متصل است');
                }
              }).catch(function () {});
            }
          }
        });
      } catch (err) {
        // در تلاش بعدی دوباره آنلاک می‌شود
      }
    }

    /**
     * صدای کوتاه و ملایم برای میزبان هنگام بالا رفتن دست یک مهمان
     */
    function playHandRaiseChime() {
      try {
        const ctx = ensureAudioContext();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(554.37, now + 0.09);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.26);
      } catch (err) {}
    }

    /**
     * صدای کوتاه و ملایم + لرزش ملایم برای مهمان هنگام تایید نوبت صحبت
     */
    function playTurnChime() {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([120, 60, 120]);
        }
      } catch (e) {}

      try {
        const ctx = ensureAudioContext();
        const now = ctx.currentTime;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.setValueAtTime(659.25, now + 0.13); // E5

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.34);
      } catch (err) {}
    }

    /* ========================================================================
       راه‌اندازی PeerJS
       ======================================================================== */

    function createPeerInstance(onOpenCallback) {
      if (typeof global.Peer !== 'function') {
        setStatus('error', 'کتابخانه صوتی (PeerJS) بارگذاری نشد. اتصال اینترنت را بررسی کنید.');
        emitError('کتابخانه صوتی (PeerJS) بارگذاری نشد. لطفاً صفحه را رفرش کنید یا اتصال اینترنت را بررسی کنید.');
        return;
      }

      destroyPeerOnly();
      setStatus(state.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

      const rtcConfig = CONFIG.RTC_CONFIG || {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ]
      };

      const peer = new global.Peer({
        debug: 1,
        config: rtcConfig
      });
      state.peer = peer;

      peer.on('open', function (id) {
        if (state.destroyed) return;
        state.peerId = id;
        state.reconnectAttempts = 0;
        if (typeof cb.onPeerReady === 'function') {
          cb.onPeerReady(id);
        }
        if (typeof onOpenCallback === 'function') {
          onOpenCallback(id);
        }
      });

      peer.on('disconnected', function () {
        if (state.destroyed) return;
        setStatus('reconnecting', 'در حال اتصال مجدد...');
        scheduleAutoReconnect();
      });

      peer.on('close', function () {
        if (state.destroyed) return;
        setStatus('disconnected', 'قطع شده - برای اتصال مجدد بزنید');
      });

      peer.on('error', function (err) {
        if (state.destroyed) return;
        const type = err && err.type ? err.type : '';
        if (type === 'peer-unavailable') {
          setStatus('reconnecting', 'در انتظار اتصال میزبان... (در حال تلاش مجدد)');
          scheduleAutoReconnect();
          return;
        }
        if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
          setStatus('reconnecting', 'در حال اتصال مجدد...');
          scheduleAutoReconnect();
          return;
        }
        setStatus('disconnected', 'قطع شده - برای اتصال مجدد بزنید');
      });

      if (state.role === 'host') {
        peer.on('call', handleHostIncomingCall);
      }
    }

    function destroyPeerOnly() {
      if (state.reconnectTimer) {
        global.clearTimeout(state.reconnectTimer);
        state.reconnectTimer = null;
      }
      if (state.listenerCall) {
        try { state.listenerCall.close(); } catch (e) {}
        state.listenerCall = null;
      }
      if (state.speakerCall) {
        try { state.speakerCall.close(); } catch (e) {}
        state.speakerCall = null;
      }
      state.listenerCalls.forEach(function (call) {
        try { call.close(); } catch (e) {}
      });
      state.listenerCalls.clear();
      cleanupHostActiveGuestStream();

      if (state.peer) {
        try { state.peer.destroy(); } catch (e) {}
        state.peer = null;
      }
    }

    function scheduleAutoReconnect() {
      if (state.destroyed || state.reconnectTimer) return;
      state.reconnectAttempts += 1;
      const delay = Math.min(2000 * state.reconnectAttempts, 10000);
      state.reconnectTimer = global.setTimeout(function () {
        state.reconnectTimer = null;
        if (state.destroyed) return;
        if (state.peer && !state.peer.destroyed && state.peer.disconnected) {
          try {
            state.peer.reconnect();
          } catch (e) {
            reconnect();
          }
        } else if (state.role === 'guest' && state.connectedHostPeerId) {
          connectGuestListener(state.connectedHostPeerId);
        } else {
          reconnect();
        }
      }, delay);
    }

    /* ========================================================================
       منطق میزبان (Host-as-Audio-Mixer)
       ======================================================================== */

    function initHost(options) {
      state.role = 'host';
      state.roomId = options.roomId;
      state.userId = options.userId;
      state.userName = options.userName || '';
      state.destroyed = false;

      bindWindowListeners();
      ensureAudioElements();
      setupHostMixer();
      startLevelMeterLoop();

      createPeerInstance(function () {
        setStatus('connected', 'صدا متصل است (میزبان آماده پخش)');
      });
    }

    function setupHostMixer() {
      const ctx = ensureAudioContext();
      if (state.mixerDest) return;

      state.mixerDest = ctx.createMediaStreamDestination();
      state.hostOnlyDest = ctx.createMediaStreamDestination();

      state.analyser = ctx.createAnalyser();
      state.analyser.fftSize = 256;
      state.analyser.smoothingTimeConstant = 0.75;

      const osc = ctx.createOscillator();
      const silentGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 180;
      silentGain.gain.value = 0.00001;
      osc.connect(silentGain);
      silentGain.connect(state.mixerDest);
      silentGain.connect(state.hostOnlyDest);
      osc.start();

      state.keepAliveOsc = osc;
      state.keepAliveGain = silentGain;
    }

    function handleHostIncomingCall(call) {
      if (state.destroyed) return;
      const meta = call.metadata || {};

      if (meta.type === 'speaker') {
        cleanupHostActiveGuestStream();
        state.activeGuestCall = call;
        call.answer(state.hostOnlyDest.stream);

        call.on('stream', function (guestStream) {
          attachGuestStreamToHostMixer(guestStream);
        });

        call.on('close', function () {
          if (state.activeGuestCall === call) {
            cleanupHostActiveGuestStream();
          }
        });

        call.on('error', function () {
          if (state.activeGuestCall === call) {
            cleanupHostActiveGuestStream();
          }
        });
        return;
      }

      state.listenerCalls.set(call.peer, call);
      call.answer(state.mixerDest.stream);

      call.on('close', function () {
        state.listenerCalls.delete(call.peer);
      });
      call.on('error', function () {
        state.listenerCalls.delete(call.peer);
      });
    }

    function attachGuestStreamToHostMixer(guestStream) {
      try {
        const ctx = ensureAudioContext();
        cleanupHostActiveGuestNodesOnly();

        state.activeGuestStream = guestStream;

        ensureAudioElements();
        state.activeGuestSinkAudio.srcObject = guestStream;
        state.activeGuestSinkAudio.muted = true;
        const p = state.activeGuestSinkAudio.play();
        if (p && typeof p.catch === 'function') p.catch(function () {});

        const src = ctx.createMediaStreamSource(guestStream);
        const gain = ctx.createGain();
        gain.gain.value = 1.0;

        src.connect(gain);
        gain.connect(state.mixerDest);
        gain.connect(ctx.destination);
        if (state.analyser) {
          gain.connect(state.analyser);
        }

        state.activeGuestSource = src;
        state.activeGuestGain = gain;
      } catch (err) {
        emitError('خطا در دریافت صدای مهمان در میکسر میزبان.', err);
      }
    }

    function cleanupHostActiveGuestNodesOnly() {
      if (state.activeGuestSource) {
        try { state.activeGuestSource.disconnect(); } catch (e) {}
        state.activeGuestSource = null;
      }
      if (state.activeGuestGain) {
        try { state.activeGuestGain.disconnect(); } catch (e) {}
        state.activeGuestGain = null;
      }
      if (state.activeGuestSinkAudio) {
        state.activeGuestSinkAudio.srcObject = null;
      }
      state.activeGuestStream = null;
    }

    function cleanupHostActiveGuestStream() {
      cleanupHostActiveGuestNodesOnly();
      if (state.activeGuestCall) {
        try { state.activeGuestCall.close(); } catch (e) {}
        state.activeGuestCall = null;
      }
    }

    async function setHostMicEnabled(enabled) {
      if (state.role !== 'host') return false;

      if (!enabled) {
        stopHostMic();
        return true;
      }

      try {
        const ctx = ensureAudioContext();
        setupHostMixer();

        const stream = await requestMicrophoneStream();
        if (state.destroyed) {
          stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
          return false;
        }
        // بازیابی AudioContext پس از پنجره تایید میکروفون در iOS Safari
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        stopHostMic();

        state.hostMicStream = stream;
        const src = ctx.createMediaStreamSource(stream);
        const gain = ctx.createGain();
        gain.gain.value = 1.0;

        src.connect(gain);
        gain.connect(state.mixerDest);
        gain.connect(state.hostOnlyDest);
        if (state.analyser) {
          gain.connect(state.analyser);
        }

        state.hostMicSource = src;
        state.hostMicGain = gain;
        return true;
      } catch (err) {
        const msg = formatMicrophoneError(err);
        emitError(msg, err);
        return false;
      }
    }

    function stopHostMic() {
      if (state.hostMicSource) {
        try { state.hostMicSource.disconnect(); } catch (e) {}
        state.hostMicSource = null;
      }
      if (state.hostMicGain) {
        try { state.hostMicGain.disconnect(); } catch (e) {}
        state.hostMicGain = null;
      }
      if (state.hostMicStream) {
        state.hostMicStream.getTracks().forEach(function (t) {
          try { t.stop(); } catch (e) {}
        });
        state.hostMicStream = null;
      }
    }

    /* ========================================================================
       منطق مهمان (شنونده + نوبت صحبت یک‌بار مصرف)
       ======================================================================== */

    function initGuest(options) {
      state.role = 'guest';
      state.roomId = options.roomId;
      state.userId = options.userId;
      state.userName = options.userName || '';
      state.connectedHostPeerId = options.hostPeerId || '';
      state.destroyed = false;

      bindWindowListeners();
      ensureAudioElements();
      startLevelMeterLoop();

      createPeerInstance(function () {
        if (isValidPeerId(state.connectedHostPeerId)) {
          connectGuestListener(state.connectedHostPeerId);
        } else {
          setStatus('connecting', 'در انتظار آماده شدن صدای میزبان...');
        }
      });
    }

    function updateHostPeerId(newHostPeerId) {
      if (state.role !== 'guest' || state.destroyed) return;
      if (!isValidPeerId(newHostPeerId)) return;

      const changed = state.connectedHostPeerId !== newHostPeerId;
      state.connectedHostPeerId = newHostPeerId;

      if (state.peer && state.peer.open && (changed || !state.listenerCall || !state.listenerCall.open)) {
        connectGuestListener(newHostPeerId);
      }
    }

    function getGuestDummyStream() {
      const ctx = ensureAudioContext();
      if (!state.listenerDummyDest) {
        state.listenerDummyDest = ctx.createMediaStreamDestination();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0;
        osc.connect(gain);
        gain.connect(state.listenerDummyDest);
        osc.start();
        state.listenerDummyOsc = osc;
        state.listenerDummyGain = gain;
      }
      return state.listenerDummyDest.stream;
    }

    function connectGuestListener(hostPeerId) {
      if (!state.peer || !state.peer.open || !isValidPeerId(hostPeerId)) return;

      if (state.listenerCall) {
        try { state.listenerCall.close(); } catch (e) {}
        state.listenerCall = null;
      }

      setStatus(state.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

      try {
        const dummyStream = getGuestDummyStream();
        const call = state.peer.call(hostPeerId, dummyStream, {
          metadata: {
            type: 'listener',
            guestId: state.userId,
            guestName: state.userName
          }
        });

        if (!call) {
          setStatus('disconnected', 'قطع شده - برای اتصال مجدد بزنید');
          return;
        }

        state.listenerCall = call;

        call.on('stream', function (remoteStream) {
          if (state.destroyed) return;
          state.listenerStream = remoteStream;
          attachRemoteStreamToElement(state.listenerAudioEl, remoteStream, !state.isGuestSpeaking);
          attachRemoteAnalyser(remoteStream);
          state.reconnectAttempts = 0;
        });

        call.on('close', function () {
          if (state.destroyed) return;
          if (state.listenerCall === call) {
            setStatus('reconnecting', 'در حال اتصال مجدد...');
            scheduleAutoReconnect();
          }
        });

        call.on('error', function () {
          if (state.destroyed) return;
          if (state.listenerCall === call) {
            setStatus('disconnected', 'قطع شده - برای اتصال مجدد بزنید');
          }
        });
      } catch (err) {
        setStatus('disconnected', 'قطع شده - برای اتصال مجدد بزنید');
      }
    }

    function attachRemoteStreamToElement(audioEl, stream, shouldBeUnmuted) {
      if (!audioEl) return;
      audioEl.srcObject = stream;
      audioEl.muted = !shouldBeUnmuted;

      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(function () {
          setStatus('connected', 'صدا متصل است');
        }).catch(function (err) {
          if (err && err.name === 'NotAllowedError') {
            setStatus('unlock_needed', 'برای شنیدن صدا، دکمه فعال‌سازی صدا را بزنید');
          } else {
            setStatus('disconnected', 'قطع شده - برای اتصال مجدد بزنید');
          }
        });
      } else {
        setStatus('connected', 'صدا متصل است');
      }
    }

    function attachRemoteAnalyser(remoteStream) {
      try {
        const ctx = ensureAudioContext();
        if (state.remoteSourceNode) {
          try { state.remoteSourceNode.disconnect(); } catch (e) {}
        }
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.75;
        const src = ctx.createMediaStreamSource(remoteStream);
        src.connect(analyser);
        state.remoteSourceNode = src;
        state.remoteAnalyser = analyser;
      } catch (e) {
        state.remoteAnalyser = null;
      }
    }

    async function startGuestSpeaking(hostPeerId) {
      if (state.role !== 'guest' || state.destroyed) return { ok: false, error: 'نقش کاربر مهمان نیست.' };
      if (state.isGuestSpeaking && state.guestMicStream) return { ok: true };

      const targetHost = isValidPeerId(hostPeerId) ? hostPeerId : state.connectedHostPeerId;
      if (!state.peer || !state.peer.open || !isValidPeerId(targetHost)) {
        const msg = 'اتصال صوتی با میزبان هنوز برقرار نشده است. روی «اتصال مجدد صدا» بزنید.';
        emitError(msg);
        return { ok: false, error: msg };
      }

      playTurnChime();

      try {
        const micStream = await requestMicrophoneStream();
        if (state.destroyed) {
          micStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
          return { ok: false, error: 'اتاق بسته شده است.' };
        }

        const ctx = ensureAudioContext();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        state.guestMicStream = micStream;
        state.isGuestSpeaking = true;

        try {
          const micSrc = ctx.createMediaStreamSource(micStream);
          const micAnalyser = ctx.createAnalyser();
          micAnalyser.fftSize = 256;
          micAnalyser.smoothingTimeConstant = 0.75;
          micSrc.connect(micAnalyser);
          state.guestMicSource = micSrc;
          state.guestMicAnalyser = micAnalyser;
        } catch (e) {
          state.guestMicAnalyser = null;
        }

        if (state.listenerAudioEl) {
          state.listenerAudioEl.muted = true;
        }

        const speakerCall = state.peer.call(targetHost, micStream, {
          metadata: {
            type: 'speaker',
            guestId: state.userId,
            guestName: state.userName
          }
        });
        state.speakerCall = speakerCall;

        speakerCall.on('stream', function (hostOnlyStream) {
          if (state.destroyed || !state.isGuestSpeaking) return;
          attachRemoteStreamToElement(state.speakerReturnAudioEl, hostOnlyStream, true);
        });

        speakerCall.on('close', function () {
          if (state.speakerCall === speakerCall) {
            stopGuestSpeaking();
          }
        });

        speakerCall.on('error', function () {
          if (state.speakerCall === speakerCall) {
            stopGuestSpeaking();
          }
        });

        return { ok: true };
      } catch (err) {
        stopGuestSpeaking();
        const friendly = formatMicrophoneError(err);
        emitError(friendly, err);
        return { ok: false, error: friendly };
      }
    }

    function stopGuestSpeaking() {
      state.isGuestSpeaking = false;

      if (state.guestMicSource) {
        try { state.guestMicSource.disconnect(); } catch (e) {}
        state.guestMicSource = null;
      }
      state.guestMicAnalyser = null;

      if (state.guestMicStream) {
        state.guestMicStream.getTracks().forEach(function (track) {
          try { track.stop(); } catch (e) {}
        });
        state.guestMicStream = null;
      }

      if (state.speakerCall) {
        try { state.speakerCall.close(); } catch (e) {}
        state.speakerCall = null;
      }

      if (state.speakerReturnAudioEl) {
        state.speakerReturnAudioEl.muted = true;
        state.speakerReturnAudioEl.srcObject = null;
      }

      if (state.listenerAudioEl && state.listenerStream) {
        state.listenerAudioEl.muted = false;
        const p = state.listenerAudioEl.play();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      }
    }

    /* ========================================================================
       درخواست میکروفون و پیام‌های خطای فارسی شفاف
       ======================================================================== */

    async function requestMicrophoneStream() {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        const err = new Error('NO_MEDIA_DEVICES');
        err.name = 'NotSupportedError';
        throw err;
      }
      return navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });
    }

    function formatMicrophoneError(err) {
      const name = err && err.name ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return 'اجازه دسترسی به میکروفون داده نشد. لطفاً روی آیکون قفل کنار آدرس سایت بزنید، دسترسی میکروفون را مجاز کنید و دوباره تلاش کنید.';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return 'میکروفونی روی دستگاه شما شناسایی نشد. لطفاً اتصال میکروفون یا هندزفری را بررسی کنید.';
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        return 'میکروفون توسط برنامه دیگری در حال استفاده است. سایر برنامه‌ها را ببندید و دوباره تلاش کنید.';
      }
      if (name === 'NotSupportedError' || name === 'SecurityError') {
        return 'دسترسی به میکروفون فقط در آدرس امن (HTTPS یا localhost) امکان‌پذیر است.';
      }
      return 'امکان فعال‌سازی میکروفون وجود نداشت. لطفاً تنظیمات مرورگر را بررسی کنید.';
    }

    /* ========================================================================
       محاسبه زنده سطح صدا (Audio Level Meter)
       ======================================================================== */

    function startLevelMeterLoop() {
      stopLevelMeterLoop();
      const dataArray = new Uint8Array(128);

      function tick() {
        if (state.destroyed) return;
        let activeAnalyser = null;

        if (state.role === 'host') {
          activeAnalyser = state.analyser;
        } else if (state.isGuestSpeaking && state.guestMicAnalyser) {
          activeAnalyser = state.guestMicAnalyser;
        } else if (state.remoteAnalyser) {
          activeAnalyser = state.remoteAnalyser;
        }

        let level = 0;
        if (activeAnalyser) {
          try {
            activeAnalyser.getByteTimeDomainData(dataArray);
            let sumSquares = 0;
            for (let i = 0; i < dataArray.length; i++) {
              const normalized = (dataArray[i] - 128) / 128;
              sumSquares += normalized * normalized;
            }
            const rms = Math.sqrt(sumSquares / dataArray.length);
            level = Math.min(100, Math.round(rms * 320));
          } catch (e) {
            level = 0;
          }
        }

        emitLevel(level);
        state.meterRafId = global.requestAnimationFrame(tick);
      }

      state.meterRafId = global.requestAnimationFrame(tick);
    }

    function stopLevelMeterLoop() {
      if (state.meterRafId) {
        global.cancelAnimationFrame(state.meterRafId);
        state.meterRafId = null;
      }
      emitLevel(0);
    }

    /* ========================================================================
       اتصال مجدد و پاک‌سازی کامل (جلوگیری از نشت حافظه)
       ======================================================================== */

    function reconnect() {
      if (state.destroyed) return;
      unlockAudio();
      state.reconnectAttempts = 0;

      if (state.role === 'host') {
        const wasMicOn = Boolean(state.hostMicStream);
        createPeerInstance(function () {
          setStatus('connected', 'صدا متصل است (میزبان آماده پخش)');
          if (wasMicOn) {
            setHostMicEnabled(true);
          }
        });
      } else if (state.role === 'guest') {
        const wasSpeaking = state.isGuestSpeaking;
        if (wasSpeaking) stopGuestSpeaking();
        createPeerInstance(function () {
          if (isValidPeerId(state.connectedHostPeerId)) {
            connectGuestListener(state.connectedHostPeerId);
            if (wasSpeaking) {
              startGuestSpeaking(state.connectedHostPeerId);
            }
          } else {
            setStatus('connecting', 'در انتظار آماده شدن صدای میزبان...');
          }
        });
      }
    }

    function destroy() {
      state.destroyed = true;
      unbindWindowListeners();
      stopLevelMeterLoop();
      stopHostMic();
      stopGuestSpeaking();
      destroyPeerOnly();

      if (state.remoteSourceNode) {
        try { state.remoteSourceNode.disconnect(); } catch (e) {}
        state.remoteSourceNode = null;
      }
      if (state.keepAliveOsc) {
        try { state.keepAliveOsc.stop(); } catch (e) {}
        try { state.keepAliveOsc.disconnect(); } catch (e) {}
        state.keepAliveOsc = null;
      }
      if (state.keepAliveGain) {
        try { state.keepAliveGain.disconnect(); } catch (e) {}
        state.keepAliveGain = null;
      }
      if (state.listenerDummyOsc) {
        try { state.listenerDummyOsc.stop(); } catch (e) {}
        try { state.listenerDummyOsc.disconnect(); } catch (e) {}
        state.listenerDummyOsc = null;
      }
      if (state.listenerDummyGain) {
        try { state.listenerDummyGain.disconnect(); } catch (e) {}
        state.listenerDummyGain = null;
      }
      if (state.listenerAudioEl) {
        state.listenerAudioEl.srcObject = null;
      }
      if (state.speakerReturnAudioEl) {
        state.speakerReturnAudioEl.srcObject = null;
      }
      if (state.audioCtx) {
        try { state.audioCtx.close(); } catch (e) {}
        state.audioCtx = null;
      }
      state.mixerDest = null;
      state.hostOnlyDest = null;
      state.listenerDummyDest = null;
      state.analyser = null;
      state.remoteAnalyser = null;
      state.peerId = '';
      state.connectedHostPeerId = '';
      state.status = 'idle';
    }

    function isValidPeerId(id) {
      return Boolean(id && typeof id === 'string' && id.indexOf('pending-webrtc') === -1 && id.trim().length > 3);
    }

    return {
      unlockAudio: unlockAudio,
      playHandRaiseChime: playHandRaiseChime,
      playTurnChime: playTurnChime,
      initHost: initHost,
      initGuest: initGuest,
      updateHostPeerId: updateHostPeerId,
      setHostMicEnabled: setHostMicEnabled,
      startGuestSpeaking: startGuestSpeaking,
      stopGuestSpeaking: stopGuestSpeaking,
      cleanupHostActiveGuestStream: cleanupHostActiveGuestStream,
      reconnect: reconnect,
      destroy: destroy,
      getPeerId: function () { return state.peerId; },
      getStatus: function () { return state.status; },
      isGuestSpeaking: function () { return state.isGuestSpeaking; }
    };
  }

  global.createAudioEngine = createAudioEngine;
})(window);
