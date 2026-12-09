/**
 * منطق اصلی رابط کاربری اتاق جلسه صوتی زنده (Material Design 3)
 * سازگار با Flutter InAppWebView (?embedded=1, ?name=..., JS Bridge) و مرورگرهای مستقل (PWA)
 */
(function (global) {
  'use strict';

  const CONFIG = global.APP_CONFIG || {};
  const API = global.RoomAPI;
  const SESSION_STORAGE_KEY = 'persian_audio_room_session_v1';
  const FONT_PREF_KEY = 'persian_audio_room_large_text_v1';

  const appState = {
    session: null,
    pendingRejoinSession: null,
    room: null,
    myPeerId: '',
    activeTab: 'chat',
    pollTimer: null,
    isPolling: false,
    lastMessageCount: 0,
    unreadMessages: 0,
    toastTimer: null,
    wasActiveSpeaker: false,
    isStartingGuestMic: false,
    knownHandQueueIds: new Set(),
    hasInitializedQueueSet: false,
    confirmCallback: null,
    isEmbedded: false,
    lastMessagesSig: '',
    lastQueueSig: '',
    lastParticipantsSig: '',
    lastActiveSpeakerSig: ''
  };

  let audioEngine = null;

  const el = {
    demoBanner: document.getElementById('demoBanner'),
    toast: document.getElementById('toast'),

    // صفحه شروع و ورود
    entryView: document.getElementById('entryView'),
    entryHeading: document.getElementById('entryHeading'),
    entrySubheading: document.getElementById('entrySubheading'),
    rejoinSessionBox: document.getElementById('rejoinSessionBox'),
    rejoinSummaryText: document.getElementById('rejoinSummaryText'),
    rejoinBtn: document.getElementById('rejoinBtn'),
    discardSessionBtn: document.getElementById('discardSessionBtn'),

    homeDualForms: document.getElementById('homeDualForms'),
    segGuestBtn: document.getElementById('segGuestBtn'),
    segHostBtn: document.getElementById('segHostBtn'),
    directJoinForm: document.getElementById('directJoinForm'),
    directRoomInput: document.getElementById('directRoomInput'),
    directGuestNameInput: document.getElementById('directGuestNameInput'),
    directJoinBtn: document.getElementById('directJoinBtn'),

    createRoomForm: document.getElementById('createRoomForm'),
    hostNameInput: document.getElementById('hostNameInput'),
    roomTitleInput: document.getElementById('roomTitleInput'),
    allowGuestChatInit: document.getElementById('allowGuestChatInit'),
    createRoomBtn: document.getElementById('createRoomBtn'),

    joinRoomForm: document.getElementById('joinRoomForm'),
    joinRoomCodeDisplay: document.getElementById('joinRoomCodeDisplay'),
    joinRoomTitlePreview: document.getElementById('joinRoomTitlePreview'),
    guestNameInput: document.getElementById('guestNameInput'),
    joinRoomBtn: document.getElementById('joinRoomBtn'),
    entryError: document.getElementById('entryError'),

    // محیط اتاق جلسه
    roomView: document.getElementById('roomView'),
    roomTitleDisplay: document.getElementById('roomTitleDisplay'),
    onlineCountDisplay: document.getElementById('onlineCountDisplay'),
    roomCodeHeader: document.getElementById('roomCodeHeader'),
    copyInviteDesktopBtn: document.getElementById('copyInviteDesktopBtn'),
    openSettingsBtn: document.getElementById('openSettingsBtn'),
    leaveOrEndBtn: document.getElementById('leaveOrEndBtn'),
    leaveOrEndText: document.getElementById('leaveOrEndText'),

    // شیت تنظیمات متریال
    settingsSheetBackdrop: document.getElementById('settingsSheetBackdrop'),
    closeSettingsBtn: document.getElementById('closeSettingsBtn'),
    copyInviteBtn: document.getElementById('copyInviteBtn'),
    toggleFontSizeBtn: document.getElementById('toggleFontSizeBtn'),
    toggleFontSizeText: document.getElementById('toggleFontSizeText'),
    sheetReconnectBtn: document.getElementById('sheetReconnectBtn'),

    // بنر نوبت صحبت مهمان
    turnBanner: document.getElementById('turnBanner'),
    turnBannerTitle: document.getElementById('turnBannerTitle'),
    turnBannerSub: document.getElementById('turnBannerSub'),
    turnRetryMicBtn: document.getElementById('turnRetryMicBtn'),

    // کارت وضعیت صدا و اتصال صوتی
    audioStatusCard: document.getElementById('audioStatusCard'),
    audioStatusSpeaker: document.getElementById('audioStatusSpeaker'),
    audioLevelFill: document.getElementById('audioLevelFill'),
    reconnectAudioBtn: document.getElementById('reconnectAudioBtn'),
    connStatusText: document.getElementById('connStatusText'),

    // تب‌های موبایل و پنل‌ها
    tabChatBtn: document.getElementById('tabChatBtn'),
    tabQueueBtn: document.getElementById('tabQueueBtn'),
    unreadChatBadge: document.getElementById('unreadChatBadge'),
    queueCountBadge: document.getElementById('queueCountBadge'),
    chatPanel: document.getElementById('chatPanel'),
    queuePanel: document.getElementById('queuePanel'),

    // چت و پیام سنجاق‌شده
    hostChatControlBar: document.getElementById('hostChatControlBar'),
    toggleGuestChatCheckbox: document.getElementById('toggleGuestChatCheckbox'),
    pinnedMessageBar: document.getElementById('pinnedMessageBar'),
    pinnedMessageText: document.getElementById('pinnedMessageText'),
    unpinMessageBtn: document.getElementById('unpinMessageBtn'),
    messagesContainer: document.getElementById('messagesContainer'),
    messagesList: document.getElementById('messagesList'),
    chatForm: document.getElementById('chatForm'),
    chatInput: document.getElementById('chatInput'),
    sendMessageBtn: document.getElementById('sendMessageBtn'),
    chatLockedNotice: document.getElementById('chatLockedNotice'),

    // صف صحبت و حاضرین
    activeSpeakerSection: document.getElementById('activeSpeakerSection'),
    activeSpeakerBox: document.getElementById('activeSpeakerBox'),
    queueSectionCount: document.getElementById('queueSectionCount'),
    handQueueList: document.getElementById('handQueueList'),
    participantsSectionCount: document.getElementById('participantsSectionCount'),
    participantsList: document.getElementById('participantsList'),

    // کنترل پایین
    hostMicBtn: document.getElementById('hostMicBtn'),
    hostMicBtnText: document.getElementById('hostMicBtnText'),
    guestActionBtn: document.getElementById('guestActionBtn'),
    guestActionBtnText: document.getElementById('guestActionBtnText'),

    // مودال تایید و پایان جلسه
    confirmOverlay: document.getElementById('confirmOverlay'),
    confirmTitle: document.getElementById('confirmTitle'),
    confirmMessage: document.getElementById('confirmMessage'),
    confirmAcceptBtn: document.getElementById('confirmAcceptBtn'),
    confirmAcceptText: document.getElementById('confirmAcceptText'),
    confirmCancelBtn: document.getElementById('confirmCancelBtn'),

    endedOverlay: document.getElementById('endedOverlay'),
    endedReasonText: document.getElementById('endedReasonText'),
    backHomeBtn: document.getElementById('backHomeBtn')
  };

  /* ==========================================================================
     شروع برنامه
     ========================================================================== */
  function init() {
    if (API.isDemoMode()) {
      el.demoBanner.classList.remove('hidden');
    }

    applyUrlOptions();
    applySavedFontPreference();
    registerServiceWorker();
    initAudioEngineInstance();
    setupMobileViewportHandler();
    bindEvents();

    const roomCodeFromUrl = getRoomIdFromUrl();
    const savedSession = loadSavedSession();

    if (savedSession && (!roomCodeFromUrl || savedSession.roomId === roomCodeFromUrl)) {
      showRejoinScreen(savedSession);
      return;
    }

    if (roomCodeFromUrl) {
      showGuestJoinScreen(roomCodeFromUrl);
    } else {
      showHomeDualScreen();
    }
  }

  function applyUrlOptions() {
    const params = new URLSearchParams(global.location.search);

    if (params.get('embedded') === '1') {
      appState.isEmbedded = true;
      document.documentElement.classList.add('is-embedded');
    }

    const prefillName = (params.get('name') || '').trim().slice(0, 60);
    if (prefillName) {
      if (el.directGuestNameInput && !el.directGuestNameInput.value) el.directGuestNameInput.value = prefillName;
      if (el.guestNameInput && !el.guestNameInput.value) el.guestNameInput.value = prefillName;
      if (el.hostNameInput && !el.hostNameInput.value) el.hostNameInput.value = prefillName;
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const isSecure = global.location.protocol === 'https:' ||
      global.location.hostname === 'localhost' ||
      global.location.hostname === '127.0.0.1';
    if (!isSecure) return;
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  }

  /* ==========================================================================
     پل ارتباطی با فلاتر (Flutter InAppWebView JS Bridge)
     ========================================================================== */
  function hasFlutterBridge() {
    return Boolean(
      global.flutter_inappwebview &&
      typeof global.flutter_inappwebview.callHandler === 'function'
    );
  }

  function notifyFlutterMeetingState(inMeeting) {
    if (!hasFlutterBridge()) return;
    try {
      global.flutter_inappwebview.callHandler('meetingStateChanged', {
        inMeeting: Boolean(inMeeting)
      });
    } catch (e) {}
  }

  function initAudioEngineInstance() {
    if (audioEngine) audioEngine.destroy();
    if (typeof global.createAudioEngine !== 'function') return;

    audioEngine = global.createAudioEngine({
      onPeerReady: function (peerId) {
        appState.myPeerId = peerId;
        if (appState.session && appState.session.role === 'host') {
          API.updateHostStatus({
            roomId: appState.session.roomId,
            hostKey: appState.session.hostKey,
            hostPeerId: peerId
          }).catch(function () {});
        }
      },

      onConnectionStateChange: function (status, text) {
        updateAudioConnectionUI(status, text);
      },

      onAudioLevel: function (levelPercent) {
        if (el.audioLevelFill) {
          el.audioLevelFill.style.width = levelPercent + '%';
        }
      },

      onError: function (friendlyMessage) {
        showToast(friendlyMessage, 'error');
      }
    });
  }

  /* ==========================================================================
     مدیریت دقیق کیبورد موبایل (visualViewport + 100dvh)
     ========================================================================== */
  function setupMobileViewportHandler() {
    function syncViewportHeight() {
      const vv = global.visualViewport;
      if (!vv) return;

      document.documentElement.style.setProperty('--app-height', Math.round(vv.height) + 'px');

      const isMobile = global.innerWidth < 900;
      const isKeyboardLikelyOpen = isMobile && (vv.height < global.innerHeight * 0.78);
      const isChatFocused = document.activeElement === el.chatInput;

      if (el.roomView && !el.roomView.classList.contains('hidden')) {
        el.roomView.classList.toggle('keyboard-open', Boolean(isKeyboardLikelyOpen && isChatFocused));
        if (isKeyboardLikelyOpen && isChatFocused) {
          el.messagesContainer.scrollTop = el.messagesContainer.scrollHeight;
        }
      }
    }

    if (global.visualViewport) {
      global.visualViewport.addEventListener('resize', syncViewportHeight);
      global.visualViewport.addEventListener('scroll', syncViewportHeight);
    }

    el.chatInput.addEventListener('focus', function () {
      if (global.innerWidth < 900) {
        el.roomView.classList.add('keyboard-open');
        global.setTimeout(function () {
          syncViewportHeight();
          el.messagesContainer.scrollTop = el.messagesContainer.scrollHeight;
        }, 120);
      }
    });

    el.chatInput.addEventListener('blur', function () {
      global.setTimeout(function () {
        el.roomView.classList.remove('keyboard-open');
        if (global.visualViewport) {
          document.documentElement.style.setProperty('--app-height', Math.round(global.visualViewport.height) + 'px');
        }
      }, 120);
    });
  }

  /* ==========================================================================
     اتصال رویدادها
     ========================================================================== */
  function bindEvents() {
    el.segGuestBtn.addEventListener('click', function () { setEntryMode('guest'); });
    el.segHostBtn.addEventListener('click', function () { setEntryMode('host'); });

    el.directJoinForm.addEventListener('submit', onDirectJoinSubmit);
    el.createRoomForm.addEventListener('submit', onCreateRoomSubmit);
    el.joinRoomForm.addEventListener('submit', onJoinRoomSubmit);
    el.rejoinBtn.addEventListener('click', onRejoinConfirmClick);
    el.discardSessionBtn.addEventListener('click', onDiscardSavedSessionClick);

    // شیت تنظیمات متریال
    el.openSettingsBtn.addEventListener('click', openSettingsSheet);
    el.closeSettingsBtn.addEventListener('click', closeSettingsSheet);
    el.settingsSheetBackdrop.addEventListener('click', function (e) {
      if (e.target === el.settingsSheetBackdrop) closeSettingsSheet();
    });

    el.toggleFontSizeBtn.addEventListener('click', onToggleFontSize);
    el.copyInviteBtn.addEventListener('click', function () {
      closeSettingsSheet();
      onShareOrCopyInvite();
    });
    el.copyInviteDesktopBtn.addEventListener('click', onShareOrCopyInvite);
    el.sheetReconnectBtn.addEventListener('click', function () {
      closeSettingsSheet();
      onReconnectAudioClick();
    });

    el.leaveOrEndBtn.addEventListener('click', onLeaveOrEndClick);
    el.backHomeBtn.addEventListener('click', goBackHome);

    el.confirmAcceptBtn.addEventListener('click', function () {
      const fn = appState.confirmCallback;
      hideConfirmModal();
      if (typeof fn === 'function') fn();
    });
    el.confirmCancelBtn.addEventListener('click', hideConfirmModal);

    el.reconnectAudioBtn.addEventListener('click', onReconnectAudioClick);
    el.turnRetryMicBtn.addEventListener('click', onRetryGuestMicClick);

    el.tabChatBtn.addEventListener('click', function () { setActiveTab('chat'); });
    el.tabQueueBtn.addEventListener('click', function () { setActiveTab('queue'); });

    el.chatForm.addEventListener('submit', onSendMessageSubmit);
    el.toggleGuestChatCheckbox.addEventListener('change', onToggleGuestChat);
    el.unpinMessageBtn.addEventListener('click', function () { onPinMessage(''); });

    el.messagesList.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-pin-id]');
      if (!btn) return;
      const msgId = btn.getAttribute('data-pin-id');
      const isAlreadyPinned = btn.getAttribute('data-is-pinned') === 'true';
      onPinMessage(isAlreadyPinned ? '' : msgId);
    });

    el.handQueueList.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-approve-id]');
      if (!btn) return;
      onApproveSpeaker(btn.getAttribute('data-approve-id'));
    });

    el.activeSpeakerBox.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-revoke-id]');
      if (!btn) return;
      onRevokeSpeaker(btn.getAttribute('data-revoke-id'));
    });

    el.hostMicBtn.addEventListener('click', onToggleHostMic);
    el.guestActionBtn.addEventListener('click', onGuestMainAction);

    if (API.isDemoMode()) {
      global.addEventListener('storage', function (event) {
        if (appState.session && event.key && event.key.indexOf(appState.session.roomId) !== -1) {
          pollRoomState();
        }
      });
    }

    global.addEventListener('beforeunload', function () {
      notifyFlutterMeetingState(false);
      stopPolling();
      if (audioEngine) audioEngine.destroy();
    });
  }

  function setEntryMode(mode) {
    const isGuest = mode === 'guest';
    el.segGuestBtn.classList.toggle('active', isGuest);
    el.segGuestBtn.setAttribute('aria-selected', isGuest ? 'true' : 'false');
    el.segHostBtn.classList.toggle('active', !isGuest);
    el.segHostBtn.setAttribute('aria-selected', !isGuest ? 'true' : 'false');
    el.directJoinForm.classList.toggle('hidden', !isGuest);
    el.createRoomForm.classList.toggle('hidden', isGuest);
    clearEntryError();
  }

  function openSettingsSheet() {
    el.settingsSheetBackdrop.classList.remove('hidden');
  }

  function closeSettingsSheet() {
    el.settingsSheetBackdrop.classList.add('hidden');
  }

  /* ==========================================================================
     تنظیم سایز متن
     ========================================================================== */
  function applySavedFontPreference() {
    let isLarge = false;
    try {
      isLarge = global.localStorage.getItem(FONT_PREF_KEY) === '1';
    } catch (e) {}
    setLargeTextMode(isLarge, false);
  }

  function onToggleFontSize() {
    const next = !document.documentElement.classList.contains('large-text');
    setLargeTextMode(next, true);
    showToast(next ? 'متن صفحه بزرگ‌تر شد.' : 'اندازه متن به حالت عادی برگشت.', '');
  }

  function setLargeTextMode(isLarge, persist) {
    document.documentElement.classList.toggle('large-text', isLarge);
    if (el.toggleFontSizeBtn) {
      el.toggleFontSizeBtn.setAttribute('aria-pressed', isLarge ? 'true' : 'false');
    }
    if (el.toggleFontSizeText) {
      el.toggleFontSizeText.textContent = isLarge ? 'برگشت به اندازه عادی متن' : 'بزرگ‌تر کردن متن';
    }
    if (persist) {
      try {
        global.localStorage.setItem(FONT_PREF_KEY, isLarge ? '1' : '0');
      } catch (e) {}
    }
  }

  /* ==========================================================================
     صفحه شروع، ورود و بازگشت پس از رفرش
     ========================================================================== */
  function showRejoinScreen(savedSession) {
    appState.pendingRejoinSession = savedSession;
    el.roomView.classList.add('hidden');
    el.entryView.classList.remove('hidden');
    el.rejoinSessionBox.classList.remove('hidden');
    el.homeDualForms.classList.add('hidden');
    el.joinRoomForm.classList.add('hidden');
    el.entryHeading.textContent = 'اتاق جلسه صوتی زنده';
    el.entrySubheading.textContent = 'نشست قبلی شما هنوز ذخیره است.';

    const roleLabel = savedSession.role === 'host' ? 'میزبان' : 'مهمان';
    el.rejoinSummaryText.textContent =
      'ورود مجدد به جلسه ' + savedSession.roomId + ' با نام «' + savedSession.userName + '» (' + roleLabel + ')';
    clearEntryError();
  }

  async function onRejoinConfirmClick() {
    const saved = appState.pendingRejoinSession;
    if (!saved) return;
    clearEntryError();

    if (audioEngine) audioEngine.unlockAudio();

    setButtonLoading(el.rejoinBtn, true, 'در حال بازگشت...');
    try {
      const res = await API.getState({
        roomId: saved.roomId,
        userId: saved.userId,
        userName: saved.userName,
        hostKey: saved.hostKey || ''
      });

      if (!res || !res.state || res.state.status !== 'active') {
        clearSavedSession();
        appState.pendingRejoinSession = null;
        showEntryError('جلسه قبلی به پایان رسیده یا منقضی شده است.');
        showHomeDualScreen();
        return;
      }

      if (saved.role === 'host' && res.state.hostMicOn) {
        const synced = await API.updateHostStatus({
          roomId: saved.roomId,
          hostKey: saved.hostKey,
          hostMicOn: false
        }).catch(function () { return null; });
        if (synced && synced.state) res.state = synced.state;
      }

      appState.session = saved;
      appState.room = res.state;
      appState.pendingRejoinSession = null;
      updateUrlRoomParam(saved.roomId);
      enterRoomView();
      showToast('دوباره به جلسه متصل شدید.', 'success');
    } catch (err) {
      clearSavedSession();
      appState.pendingRejoinSession = null;
      showEntryError(err.message || 'جلسه قبلی دیگر در دسترس نیست.');
      const code = getRoomIdFromUrl();
      if (code) showGuestJoinScreen(code);
      else showHomeDualScreen();
    } finally {
      setButtonLoading(el.rejoinBtn, false, 'بازگشت به جلسه و فعال‌سازی صدا');
    }
  }

  function onDiscardSavedSessionClick() {
    clearSavedSession();
    appState.pendingRejoinSession = null;
    const code = getRoomIdFromUrl();
    if (code) showGuestJoinScreen(code);
    else showHomeDualScreen();
  }

  function showHomeDualScreen() {
    el.roomView.classList.add('hidden');
    el.entryView.classList.remove('hidden');
    el.rejoinSessionBox.classList.add('hidden');
    el.homeDualForms.classList.remove('hidden');
    el.joinRoomForm.classList.add('hidden');
    el.entryHeading.textContent = 'اتاق جلسه صوتی زنده';
    el.entrySubheading.textContent = 'وارد جلسه شوید یا جلسه جدید بسازید';
    setEntryMode('guest');
    clearEntryError();
  }

  function showGuestJoinScreen(roomId) {
    el.roomView.classList.add('hidden');
    el.entryView.classList.remove('hidden');
    el.rejoinSessionBox.classList.add('hidden');
    el.homeDualForms.classList.add('hidden');
    el.joinRoomForm.classList.remove('hidden');
    el.entryHeading.textContent = 'ورود به جلسه صوتی';
    el.entrySubheading.textContent = 'نام خود را بنویسید و دکمه سبز را بزنید.';
    el.joinRoomCodeDisplay.textContent = roomId;
    el.joinRoomTitlePreview.classList.add('hidden');
    clearEntryError();

    API.getState({ roomId: roomId })
      .then(function (res) {
        if (res && res.state && res.state.status === 'active') {
          el.joinRoomTitlePreview.textContent = res.state.title + ' (میزبان: ' + res.state.hostName + ')';
          el.joinRoomTitlePreview.classList.remove('hidden');
        } else if (res && res.state && res.state.status === 'ended') {
          showEntryError('این جلسه توسط میزبان به پایان رسیده است.');
        }
      })
      .catch(function () {});
  }

  function extractRoomCode(rawInput) {
    const text = String(rawInput || '').trim();
    if (!text) return '';
    const paramMatch = text.match(/[?&]room=([A-Za-z0-9]{4,12})/i);
    if (paramMatch && paramMatch[1]) return paramMatch[1].toUpperCase();
    const cleaned = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return (cleaned.length >= 4 && cleaned.length <= 12) ? cleaned : '';
  }

  async function onDirectJoinSubmit(e) {
    e.preventDefault();
    clearEntryError();

    const roomId = extractRoomCode(el.directRoomInput.value);
    const guestName = el.directGuestNameInput.value.trim();

    if (!roomId) {
      showEntryError('لطفاً کد ۶ کاراکتری یا لینک دعوت معتبر را وارد کنید.');
      el.directRoomInput.focus();
      return;
    }
    if (!guestName) {
      showEntryError('لطفاً نام خود را وارد کنید.');
      el.directGuestNameInput.focus();
      return;
    }

    if (audioEngine) audioEngine.unlockAudio();

    setButtonLoading(el.directJoinBtn, true, 'در حال ورود...');
    try {
      const res = await API.joinRoom({
        roomId: roomId,
        guestName: guestName,
        guestPeerId: appState.myPeerId || ''
      });

      appState.session = {
        role: 'guest',
        roomId: roomId,
        userId: res.guestId,
        userName: guestName
      };
      appState.room = res.state;
      saveSession(appState.session);
      updateUrlRoomParam(roomId);
      enterRoomView();
      showToast('خوش آمدید! صدا در حال اتصال است.', 'success');
    } catch (err) {
      showEntryError(err.message || 'خطا در ورود به جلسه.');
    } finally {
      setButtonLoading(el.directJoinBtn, false, 'ورود و فعال‌سازی صدا');
    }
  }

  async function onCreateRoomSubmit(e) {
    e.preventDefault();
    clearEntryError();

    const hostName = el.hostNameInput.value.trim();
    const title = el.roomTitleInput.value.trim();
    const allowGuestChat = el.allowGuestChatInit.checked;

    if (!hostName) {
      showEntryError('لطفاً نام میزبان را وارد کنید.');
      el.hostNameInput.focus();
      return;
    }
    if (!title) {
      showEntryError('لطفاً عنوان جلسه را وارد کنید.');
      el.roomTitleInput.focus();
      return;
    }

    if (audioEngine) audioEngine.unlockAudio();

    setButtonLoading(el.createRoomBtn, true, 'در حال ساخت جلسه...');
    try {
      const res = await API.createRoom({
        hostName: hostName,
        title: title,
        hostPeerId: appState.myPeerId || '',
        allowGuestChat: allowGuestChat
      });

      appState.session = {
        role: 'host',
        roomId: res.roomId,
        userId: res.userId,
        userName: hostName,
        hostKey: res.hostKey
      };
      appState.room = res.state;
      saveSession(appState.session);
      updateUrlRoomParam(res.roomId);
      enterRoomView();
      showToast('جلسه ساخته شد! از «گزینه‌ها» لینک دعوت را بفرستید.', 'success');
    } catch (err) {
      showEntryError(err.message || 'خطا در ساخت جلسه.');
    } finally {
      setButtonLoading(el.createRoomBtn, false, 'ایجاد جلسه جدید');
    }
  }

  async function onJoinRoomSubmit(e) {
    e.preventDefault();
    clearEntryError();

    const roomId = getRoomIdFromUrl() || el.joinRoomCodeDisplay.textContent.trim();
    const guestName = el.guestNameInput.value.trim();

    if (!guestName) {
      showEntryError('لطفاً نام خود را وارد کنید.');
      el.guestNameInput.focus();
      return;
    }

    if (audioEngine) audioEngine.unlockAudio();

    setButtonLoading(el.joinRoomBtn, true, 'در حال ورود...');
    try {
      const res = await API.joinRoom({
        roomId: roomId,
        guestName: guestName,
        guestPeerId: appState.myPeerId || ''
      });

      appState.session = {
        role: 'guest',
        roomId: roomId,
        userId: res.guestId,
        userName: guestName
      };
      appState.room = res.state;
      saveSession(appState.session);
      enterRoomView();
      showToast('خوش آمدید! صدا در حال اتصال است.', 'success');
    } catch (err) {
      showEntryError(err.message || 'خطا در ورود به جلسه.');
    } finally {
      setButtonLoading(el.joinRoomBtn, false, 'ورود و فعال‌سازی صدا');
    }
  }

  /* ==========================================================================
     ورود به محیط اتاق
     ========================================================================== */
  function enterRoomView() {
    el.entryView.classList.add('hidden');
    el.roomView.classList.remove('hidden');
    el.endedOverlay.classList.add('hidden');
    closeSettingsSheet();
    hideTurnBanner();

    notifyFlutterMeetingState(true);

    appState.lastMessagesSig = '';
    appState.lastQueueSig = '';
    appState.lastParticipantsSig = '';
    appState.lastActiveSpeakerSig = '';
    appState.knownHandQueueIds = new Set();
    appState.hasInitializedQueueSet = false;
    appState.wasActiveSpeaker = false;

    const isHost = appState.session.role === 'host';
    el.copyInviteBtn.classList.toggle('hidden', !isHost);
    el.copyInviteDesktopBtn.classList.toggle('hidden', !isHost);
    el.hostChatControlBar.classList.toggle('hidden', !isHost);
    el.unpinMessageBtn.classList.toggle('hidden', !isHost);
    el.hostMicBtn.classList.toggle('hidden', !isHost);
    el.guestActionBtn.classList.toggle('hidden', isHost);
    el.leaveOrEndText.textContent = isHost ? 'پایان' : 'خروج';
    el.roomCodeHeader.textContent = appState.session.roomId;

    setActiveTab('chat');

    if (appState.room) {
      appState.lastMessageCount = (appState.room.messages || []).length;
      (appState.room.handQueue || []).forEach(function (q) {
        appState.knownHandQueueIds.add(q.guestId);
      });
      appState.hasInitializedQueueSet = true;
      renderRoom();
    }

    if (audioEngine) {
      if (isHost) {
        audioEngine.initHost({
          roomId: appState.session.roomId,
          userId: appState.session.userId,
          userName: appState.session.userName
        });
      } else {
        audioEngine.initGuest({
          roomId: appState.session.roomId,
          userId: appState.session.userId,
          userName: appState.session.userName,
          hostPeerId: appState.room ? appState.room.hostPeerId : ''
        });
      }
    }

    startPolling();
  }

  function startPolling() {
    stopPolling();
    pollRoomState();
    const interval = CONFIG.POLL_INTERVAL_MS || 3000;
    appState.pollTimer = global.setInterval(pollRoomState, interval);
  }

  function stopPolling() {
    if (appState.pollTimer) {
      global.clearInterval(appState.pollTimer);
      appState.pollTimer = null;
    }
  }

  async function pollRoomState() {
    if (!appState.session || appState.isPolling) return;
    appState.isPolling = true;
    try {
      const res = await API.getState({
        roomId: appState.session.roomId,
        userId: appState.session.userId,
        userName: appState.session.userName,
        hostKey: appState.session.hostKey || '',
        peerId: appState.myPeerId || ''
      });
      if (res && res.state) handleRoomStateUpdate(res.state);
    } catch (err) {
      if (err && err.code === 'ROOM_NOT_FOUND') {
        showRoomEnded('این جلسه دیگر در دسترس نیست یا منقضی شده است.');
      }
    } finally {
      appState.isPolling = false;
    }
  }

  function handleRoomStateUpdate(newState) {
    const prevCount = appState.lastMessageCount;
    const nextCount = (newState.messages || []).length;

    if (nextCount > prevCount && appState.activeTab !== 'chat' && global.innerWidth < 900) {
      appState.unreadMessages += (nextCount - prevCount);
    }
    appState.lastMessageCount = nextCount;

    if (appState.session && appState.session.role === 'host') {
      const currentIds = new Set();
      let hasNewHand = false;
      (newState.handQueue || []).forEach(function (q) {
        currentIds.add(q.guestId);
        if (appState.hasInitializedQueueSet && !appState.knownHandQueueIds.has(q.guestId)) {
          hasNewHand = true;
        }
      });
      appState.knownHandQueueIds = currentIds;
      appState.hasInitializedQueueSet = true;

      if (hasNewHand && audioEngine) {
        audioEngine.playHandRaiseChime();
        showToast('یک مهمان دست خود را برای صحبت بالا برد.', '');
      }
    }

    appState.room = newState;
    syncAudioWithRoomState(newState);
    renderRoom();

    if (newState.status === 'ended') {
      showRoomEnded('این جلسه توسط میزبان به پایان رسید.');
    }
  }

  function syncAudioWithRoomState(room) {
    if (!audioEngine || !appState.session) return;

    if (appState.session.role === 'host') {
      if (!room.activeSpeaker) audioEngine.cleanupHostActiveGuestStream();
      return;
    }

    if (room.hostPeerId) audioEngine.updateHostPeerId(room.hostPeerId);

    const isMeActiveSpeaker = Boolean(
      room.activeSpeaker && room.activeSpeaker.guestId === appState.session.userId
    );

    if (isMeActiveSpeaker && !appState.wasActiveSpeaker) {
      appState.wasActiveSpeaker = true;
      activateGuestMicrophoneTurn(room.hostPeerId);
    } else if (!isMeActiveSpeaker && appState.wasActiveSpeaker) {
      appState.wasActiveSpeaker = false;
      audioEngine.stopGuestSpeaking();
      hideTurnBanner();
    }
  }

  async function activateGuestMicrophoneTurn(hostPeerId) {
    if (!audioEngine || appState.isStartingGuestMic) return;
    appState.isStartingGuestMic = true;

    showTurnBanner(
      'نوبت شماست! میکروفون در حال فعال شدن است',
      'در صورت نمایش پنجره مرورگر، روی «اجازه دادن» بزنید.',
      false,
      false
    );

    const result = await audioEngine.startGuestSpeaking(hostPeerId);
    appState.isStartingGuestMic = false;

    if (!appState.wasActiveSpeaker) {
      audioEngine.stopGuestSpeaking();
      hideTurnBanner();
      return;
    }

    if (result && result.ok) {
      showTurnBanner(
        'میکروفون شما فعال است — می‌توانید صحبت کنید',
        'پس از پایان، دکمه قرمز پایین را بزنید.',
        false,
        false
      );
    } else {
      showTurnBanner(
        'میکروفون فعال نشد',
        (result && result.error) || 'اجازه دسترسی میکروفون را بررسی کنید و دوباره بزنید.',
        true,
        true
      );
    }
  }

  function onRetryGuestMicClick() {
    if (!appState.room || !appState.wasActiveSpeaker) return;
    activateGuestMicrophoneTurn(appState.room.hostPeerId);
  }

  function onReconnectAudioClick() {
    if (!audioEngine) return;
    audioEngine.unlockAudio();
    if (audioEngine.getStatus() === 'unlock_needed') {
      showToast('صدا فعال شد.', 'success');
      return;
    }
    showToast('در حال اتصال مجدد صدا...', '');
    audioEngine.reconnect();
  }

  function updateAudioConnectionUI(status, text) {
    if (!el.reconnectAudioBtn || !el.connStatusText) return;
    el.reconnectAudioBtn.classList.remove('is-connected', 'is-reconnecting', 'is-disconnected');

    if (status === 'connected') {
      el.reconnectAudioBtn.classList.add('is-connected');
      el.connStatusText.textContent = 'متصل';
    } else if (status === 'connecting' || status === 'reconnecting') {
      el.reconnectAudioBtn.classList.add('is-reconnecting');
      el.connStatusText.textContent = 'در حال اتصال...';
    } else if (status === 'unlock_needed') {
      el.reconnectAudioBtn.classList.add('is-reconnecting');
      el.connStatusText.textContent = 'فعال‌سازی صدا';
    } else {
      el.reconnectAudioBtn.classList.add('is-disconnected');
      el.connStatusText.textContent = 'قطع • اتصال مجدد';
    }
    el.reconnectAudioBtn.setAttribute('aria-label', text || el.connStatusText.textContent);
  }

  function showTurnBanner(title, subtitle, isError, showRetry) {
    el.turnBannerTitle.textContent = title;
    el.turnBannerSub.textContent = subtitle;
    el.turnBanner.classList.toggle('is-error', Boolean(isError));
    el.turnRetryMicBtn.classList.toggle('hidden', !showRetry);
    el.turnBanner.classList.remove('hidden');
  }

  function hideTurnBanner() {
    el.turnBanner.classList.add('hidden');
  }

  /* ==========================================================================
     رندر رابط کاربری اتاق
     ========================================================================== */
  function renderRoom() {
    const room = appState.room;
    const session = appState.session;
    if (!room || !session) return;

    const isHost = session.role === 'host';

    el.roomTitleDisplay.textContent = room.title;
    el.onlineCountDisplay.textContent = toPersianDigits(room.onlineCount || 0) + ' نفر';
    el.roomCodeHeader.textContent = room.roomId;

    renderAudioStatusCard(room);

    const queueLen = (room.handQueue || []).length;
    el.queueCountBadge.textContent = toPersianDigits(queueLen);
    el.queueCountBadge.classList.toggle('is-zero', queueLen === 0);
    el.queueSectionCount.textContent = toPersianDigits(queueLen);
    el.queueSectionCount.classList.toggle('is-zero', queueLen === 0);

    const participantsLen = (room.participants || []).length;
    el.participantsSectionCount.textContent = toPersianDigits(participantsLen);
    el.participantsSectionCount.classList.toggle('is-zero', participantsLen === 0);

    if (appState.unreadMessages > 0 && appState.activeTab !== 'chat') {
      el.unreadChatBadge.textContent = toPersianDigits(appState.unreadMessages);
      el.unreadChatBadge.classList.remove('hidden');
    } else {
      el.unreadChatBadge.classList.add('hidden');
    }

    if (isHost) {
      el.toggleGuestChatCheckbox.checked = Boolean(room.allowGuestChat);
      el.chatForm.classList.remove('hidden');
      el.chatLockedNotice.classList.add('hidden');
    } else {
      const canChat = Boolean(room.allowGuestChat);
      el.chatForm.classList.toggle('hidden', !canChat);
      el.chatLockedNotice.classList.toggle('hidden', canChat);
    }

    renderPinnedMessage(room.pinnedMessage, isHost);
    renderMessages(room.messages || [], session.userId, isHost, room.pinnedMessage);
    renderActiveSpeakerSection(room, isHost);
    renderHandQueue(room.handQueue || [], isHost);
    renderParticipants(room.participants || [], room, session.userId);
    renderBottomControls(room, session);
  }

  function renderAudioStatusCard(room) {
    const speakers = [];
    if (room.hostMicOn) speakers.push(room.hostName + ' (میزبان)');
    if (room.activeSpeaker) speakers.push(room.activeSpeaker.guestName + ' (مهمان)');

    if (speakers.length > 0) {
      el.audioStatusCard.classList.add('is-speaking');
      el.audioStatusSpeaker.textContent = 'در حال صحبت: ' + speakers.join(' و ');
    } else {
      el.audioStatusCard.classList.remove('is-speaking');
      el.audioStatusSpeaker.textContent = 'در حال حاضر کسی صحبت نمی‌کند';
    }
  }

  function renderPinnedMessage(pinned, isHost) {
    if (!pinned || !pinned.text) {
      el.pinnedMessageBar.classList.add('hidden');
      el.pinnedMessageText.textContent = '';
      return;
    }
    el.pinnedMessageText.textContent = pinned.text;
    el.unpinMessageBtn.classList.toggle('hidden', !isHost);
    el.pinnedMessageBar.classList.remove('hidden');
  }

  function renderMessages(messages, myUserId, isHost, pinnedMessage) {
    const pinnedId = pinnedMessage ? pinnedMessage.id : '';
    const lastId = messages.length ? messages[messages.length - 1].id : '';
    const sig = messages.length + '|' + lastId + '|' + pinnedId + '|' + isHost;
    if (sig === appState.lastMessagesSig) return;
    appState.lastMessagesSig = sig;

    const container = el.messagesContainer;
    const shouldStickBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight < 90;

    if (!messages.length) {
      el.messagesList.innerHTML = '<div class="empty-state">هنوز پیامی ارسال نشده است.</div>';
      return;
    }

    el.messagesList.innerHTML = messages.map(function (msg) {
      const isSelf = msg.senderId === myUserId;
      const isHostMsg = msg.senderRole === 'host';
      const isPinned = Boolean(pinnedId && pinnedId === msg.id);
      const classes = ['msg-item'];
      if (isHostMsg) classes.push('is-host');
      if (isSelf) classes.push('is-self');

      const roleBadge = isHostMsg
        ? '<span class="role-tag">میزبان</span>'
        : '<span class="role-tag guest">مهمان</span>';

      const pinActionHtml = (isHost && isHostMsg)
        ? '<div class="msg-footer-actions">' +
            '<button type="button" class="btn-pin' + (isPinned ? ' is-pinned' : '') + '" data-pin-id="' + escapeHtml(msg.id) + '" data-is-pinned="' + (isPinned ? 'true' : 'false') + '">' +
              (isPinned ? 'برداشتن سنجاق' : 'سنجاق در بالا') +
            '</button>' +
          '</div>'
        : '';

      return (
        '<article class="' + classes.join(' ') + '">' +
          '<div class="msg-meta">' +
            '<span class="msg-sender">' + escapeHtml(msg.senderName) + '</span>' +
            roleBadge +
            '<span class="msg-time">' + formatClockTime(msg.timestamp) + '</span>' +
          '</div>' +
          '<p class="msg-text">' + escapeHtml(msg.text) + '</p>' +
          pinActionHtml +
        '</article>'
      );
    }).join('');

    if (shouldStickBottom) {
      container.scrollTop = container.scrollHeight;
    }
  }

  function renderActiveSpeakerSection(room, isHost) {
    const sp = room.activeSpeaker;
    const sig = (sp ? sp.guestId + '|' + sp.guestName : 'none') + '|' + isHost;
    if (sig === appState.lastActiveSpeakerSig) return;
    appState.lastActiveSpeakerSig = sig;

    if (!sp) {
      el.activeSpeakerSection.classList.add('hidden');
      el.activeSpeakerBox.innerHTML = '';
      return;
    }

    el.activeSpeakerSection.classList.remove('hidden');
    const revokeBtnHtml = isHost
      ? '<button type="button" class="btn btn-danger btn-compact" data-revoke-id="' + escapeHtml(sp.guestId) + '">' +
          '<span>پایان نوبت صحبت</span>' +
        '</button>'
      : '';

    el.activeSpeakerBox.innerHTML =
      '<div class="person-info">' +
        '<div>' +
          '<div class="person-name">' + escapeHtml(sp.guestName) + '</div>' +
          '<div class="person-sub">میکروفون این مهمان اکنون باز است</div>' +
        '</div>' +
      '</div>' +
      revokeBtnHtml;
  }

  function renderHandQueue(queue, isHost) {
    const sig = queue.map(function (q) { return q.guestId + ':' + q.requestedAt; }).join(',') + '|' + isHost;
    if (sig === appState.lastQueueSig) return;
    appState.lastQueueSig = sig;

    if (!queue.length) {
      el.handQueueList.innerHTML = '<div class="empty-state">کسی دست خود را بالا نبرده است.</div>';
      return;
    }

    el.handQueueList.innerHTML = queue.map(function (item, idx) {
      const approveBtn = isHost
        ? '<button type="button" class="btn btn-success btn-compact" data-approve-id="' + escapeHtml(item.guestId) + '">' +
            '<span>اجازه صحبت</span>' +
          '</button>'
        : '';

      return (
        '<div class="queue-card">' +
          '<div class="person-info">' +
            '<span class="queue-number">' + toPersianDigits(idx + 1) + '</span>' +
            '<div>' +
              '<div class="person-name">' + escapeHtml(item.guestName) + '</div>' +
              '<div class="person-sub">ساعت ' + formatClockTime(item.requestedAt) + '</div>' +
            '</div>' +
          '</div>' +
          approveBtn +
        '</div>'
      );
    }).join('');
  }

  function renderParticipants(participants, room, myUserId) {
    const activeId = room.activeSpeaker ? room.activeSpeaker.guestId : '';
    const sig = participants.map(function (p) { return p.id + ':' + p.name; }).join(',') + '|' + room.hostMicOn + '|' + activeId;
    if (sig === appState.lastParticipantsSig) return;
    appState.lastParticipantsSig = sig;

    if (!participants.length) {
      el.participantsList.innerHTML = '<div class="empty-state">فردی آنلاین نیست.</div>';
      return;
    }

    el.participantsList.innerHTML = participants.map(function (p) {
      const isMe = p.id === myUserId;
      const isHostP = p.role === 'host';
      const isSpeaking = (isHostP && room.hostMicOn) || (activeId && activeId === p.id);

      const statusText = isSpeaking ? 'در حال صحبت' : 'آنلاین';
      const roleTag = isHostP
        ? '<span class="role-tag">میزبان</span>'
        : '<span class="role-tag guest">مهمان</span>';

      return (
        '<div class="participant-row">' +
          '<div class="person-info">' +
            '<div>' +
              '<div class="person-name">' + escapeHtml(p.name) + (isMe ? ' (شما)' : '') + '</div>' +
              '<div class="person-sub">' + statusText + '</div>' +
            '</div>' +
          '</div>' +
          roleTag +
        '</div>'
      );
    }).join('');
  }

  function renderBottomControls(room, session) {
    if (session.role === 'host') {
      const micOn = Boolean(room.hostMicOn);
      el.hostMicBtn.classList.remove('btn-primary', 'btn-success', 'btn-danger');
      el.hostMicBtn.classList.add(micOn ? 'btn-danger' : 'btn-success');
      el.hostMicBtnText.textContent = micOn
        ? 'خاموش کردن میکروفون (روشن است)'
        : 'روشن کردن میکروفون';
      return;
    }

    const isActiveSpeaker = Boolean(room.activeSpeaker && room.activeSpeaker.guestId === session.userId);
    const queueIndex = (room.handQueue || []).findIndex(function (q) {
      return q.guestId === session.userId;
    });
    const isInQueue = queueIndex !== -1;

    el.guestActionBtn.classList.remove('btn-warning', 'btn-success', 'btn-danger', 'btn-tonal');

    if (isActiveSpeaker) {
      el.guestActionBtn.classList.add('btn-danger');
      el.guestActionBtnText.textContent = 'میکروفون باز است — صحبتم تمام شد';
    } else if (isInQueue) {
      el.guestActionBtn.classList.add('btn-tonal');
      el.guestActionBtnText.textContent = 'نفر ' + toPersianDigits(queueIndex + 1) + ' در صف — لغو درخواست';
    } else {
      el.guestActionBtn.classList.add('btn-warning');
      el.guestActionBtnText.textContent = 'بالا بردن دست (درخواست صحبت)';
    }
  }

  /* ==========================================================================
     اکشن‌های تعاملی کاربر
     ========================================================================== */
  async function onSendMessageSubmit(e) {
    e.preventDefault();
    const text = el.chatInput.value.trim();
    if (!text || !appState.session) return;

    el.sendMessageBtn.disabled = true;
    try {
      const res = await API.sendMessage({
        roomId: appState.session.roomId,
        text: text,
        hostKey: appState.session.hostKey || '',
        guestId: appState.session.role === 'guest' ? appState.session.userId : ''
      });
      el.chatInput.value = '';
      if (res && res.state) handleRoomStateUpdate(res.state);
    } catch (err) {
      showToast(err.message || 'خطا در ارسال پیام', 'error');
    } finally {
      el.sendMessageBtn.disabled = false;
      el.chatInput.focus();
    }
  }

  async function onPinMessage(messageId) {
    if (!appState.session || appState.session.role !== 'host') return;
    try {
      const res = await API.pinMessage({
        roomId: appState.session.roomId,
        hostKey: appState.session.hostKey,
        messageId: messageId
      });
      if (res && res.state) handleRoomStateUpdate(res.state);
      showToast(messageId ? 'پیام در بالای گفتگو سنجاق شد.' : 'سنجاق پیام برداشته شد.', 'success');
    } catch (err) {
      showToast(err.message || 'خطا در سنجاق کردن پیام', 'error');
    }
  }

  async function onToggleGuestChat() {
    if (!appState.session || appState.session.role !== 'host') return;
    const allow = el.toggleGuestChatCheckbox.checked;
    try {
      const res = await API.updateHostStatus({
        roomId: appState.session.roomId,
        hostKey: appState.session.hostKey,
        allowGuestChat: allow
      });
      if (res && res.state) handleRoomStateUpdate(res.state);
      showToast(allow ? 'ارسال پیام برای مهمان‌ها فعال شد.' : 'ارسال پیام فقط به میزبان محدود شد.', 'success');
    } catch (err) {
      el.toggleGuestChatCheckbox.checked = !allow;
      showToast(err.message || 'خطا در تغییر تنظیمات پیام', 'error');
    }
  }

  async function onToggleHostMic() {
    if (!appState.session || appState.session.role !== 'host' || !appState.room) return;
    const nextMicState = !appState.room.hostMicOn;
    el.hostMicBtn.disabled = true;

    try {
      if (audioEngine) {
        const micOk = await audioEngine.setHostMicEnabled(nextMicState);
        if (nextMicState && !micOk) return;
      }

      const res = await API.updateHostStatus({
        roomId: appState.session.roomId,
        hostKey: appState.session.hostKey,
        hostMicOn: nextMicState,
        hostPeerId: appState.myPeerId || undefined
      });
      if (res && res.state) handleRoomStateUpdate(res.state);
    } catch (err) {
      if (nextMicState && audioEngine) audioEngine.setHostMicEnabled(false);
      showToast(err.message || 'خطا در تغییر وضعیت میکروفون', 'error');
    } finally {
      el.hostMicBtn.disabled = false;
    }
  }

  async function onGuestMainAction() {
    if (!appState.session || appState.session.role !== 'guest' || !appState.room) return;
    const session = appState.session;
    const room = appState.room;

    const isActiveSpeaker = Boolean(room.activeSpeaker && room.activeSpeaker.guestId === session.userId);
    const isInQueue = (room.handQueue || []).some(function (q) { return q.guestId === session.userId; });

    el.guestActionBtn.disabled = true;
    try {
      let res;
      if (isActiveSpeaker) {
        appState.wasActiveSpeaker = false;
        if (audioEngine) audioEngine.stopGuestSpeaking();
        hideTurnBanner();

        res = await API.revokeSpeaker({ roomId: session.roomId, guestId: session.userId });
        showToast('صحبت شما به پایان رسید و میکروفون بسته شد.', 'success');
      } else if (isInQueue) {
        res = await API.lowerHand({ roomId: session.roomId, guestId: session.userId });
        showToast('درخواست صحبت لغو شد.', 'success');
      } else {
        res = await API.raiseHand({
          roomId: session.roomId,
          guestId: session.userId,
          guestPeerId: appState.myPeerId || ''
        });
        showToast('دست شما بالا رفت و در صف صحبت قرار گرفتید.', 'success');
      }
      if (res && res.state) handleRoomStateUpdate(res.state);
    } catch (err) {
      showToast(err.message || 'خطا در ثبت درخواست', 'error');
    } finally {
      el.guestActionBtn.disabled = false;
    }
  }

  async function onApproveSpeaker(guestId) {
    if (!appState.session || appState.session.role !== 'host') return;
    try {
      const res = await API.approveSpeaker({
        roomId: appState.session.roomId,
        hostKey: appState.session.hostKey,
        guestId: guestId
      });
      if (res && res.state) handleRoomStateUpdate(res.state);
      showToast('اجازه صحبت برای مهمان فعال شد.', 'success');
    } catch (err) {
      showToast(err.message || 'خطا در تایید گوینده', 'error');
    }
  }

  async function onRevokeSpeaker(guestId) {
    if (!appState.session || appState.session.role !== 'host') return;
    try {
      if (audioEngine) audioEngine.cleanupHostActiveGuestStream();
      const res = await API.revokeSpeaker({
        roomId: appState.session.roomId,
        hostKey: appState.session.hostKey,
        guestId: guestId
      });
      if (res && res.state) handleRoomStateUpdate(res.state);
      showToast('نوبت صحبت مهمان پایان یافت.', 'success');
    } catch (err) {
      showToast(err.message || 'خطا در پایان نوبت صحبت', 'error');
    }
  }

  async function onShareOrCopyInvite() {
    if (!appState.session) return;
    const roomId = appState.session.roomId;
    const url = buildInviteUrl(roomId);
    const title = (appState.room && appState.room.title) || 'جلسه صوتی زنده';
    const text = 'دعوت به جلسه صوتی «' + title + '»\nکد جلسه: ' + roomId + '\nلینک ورود: ' + url;

    if (hasFlutterBridge()) {
      try {
        await global.flutter_inappwebview.callHandler('shareInvite', { roomId: roomId, url: url, text: text });
        return;
      } catch (e) {}
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: title, text: text, url: url });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const successMsg = 'لینک جلسه کپی شد؛ می‌توانید در واتساپ یا تلگرام بفرستید';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        fallbackCopyText(url);
      }
      showToast(successMsg, 'success');
    } catch (err) {
      fallbackCopyText(url);
      showToast(successMsg, 'success');
    }
  }

  function onLeaveOrEndClick() {
    if (!appState.session) return;
    const isHost = appState.session.role === 'host';

    if (isHost) {
      showConfirmModal(
        'پایان دادن به جلسه',
        'آیا مطمئن هستید که می‌خواهید این جلسه را برای همه به پایان برسانید؟',
        'بله، جلسه پایان یابد',
        async function () {
          try {
            await API.updateHostStatus({
              roomId: appState.session.roomId,
              hostKey: appState.session.hostKey,
              endRoom: true
            });
          } catch (err) {}
          goBackHome();
        }
      );
    } else {
      showConfirmModal(
        'خروج از جلسه',
        'آیا می‌خواهید از این جلسه خارج شوید؟',
        'بله، خارج می‌شوم',
        function () { goBackHome(); }
      );
    }
  }

  function showConfirmModal(title, message, acceptLabel, onAccept) {
    el.confirmTitle.textContent = title;
    el.confirmMessage.textContent = message;
    el.confirmAcceptText.textContent = acceptLabel;
    appState.confirmCallback = onAccept;
    el.confirmOverlay.classList.remove('hidden');
  }

  function hideConfirmModal() {
    el.confirmOverlay.classList.add('hidden');
    appState.confirmCallback = null;
  }

  function showRoomEnded(message) {
    notifyFlutterMeetingState(false);
    stopPolling();
    if (audioEngine) audioEngine.destroy();
    clearSavedSession();
    closeSettingsSheet();
    hideTurnBanner();
    hideConfirmModal();
    el.endedReasonText.textContent = message;
    el.endedOverlay.classList.remove('hidden');
  }

  function goBackHome() {
    notifyFlutterMeetingState(false);
    stopPolling();
    if (audioEngine) audioEngine.destroy();
    clearSavedSession();
    appState.session = null;
    appState.pendingRejoinSession = null;
    appState.room = null;
    appState.myPeerId = '';
    appState.wasActiveSpeaker = false;
    appState.unreadMessages = 0;
    appState.lastMessageCount = 0;
    el.roomView.classList.remove('keyboard-open');
    closeSettingsSheet();
    hideTurnBanner();
    hideConfirmModal();
    el.endedOverlay.classList.add('hidden');
    clearUrlRoomParam();
    showHomeDualScreen();
  }

  function setActiveTab(tabName) {
    appState.activeTab = tabName;
    const isChat = tabName === 'chat';

    el.tabChatBtn.classList.toggle('active', isChat);
    el.tabQueueBtn.classList.toggle('active', !isChat);
    el.chatPanel.classList.toggle('mobile-hidden', !isChat);
    el.queuePanel.classList.toggle('mobile-hidden', isChat);

    if (isChat) {
      appState.unreadMessages = 0;
      el.unreadChatBadge.classList.add('hidden');
    }
  }

  /* ==========================================================================
     توابع کمکی
     ========================================================================== */
  function getRoomIdFromUrl() {
    const params = new URLSearchParams(global.location.search);
    const raw = params.get('room');
    return raw ? raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
  }

  function buildInviteUrl(roomId) {
    const url = new URL(global.location.href);
    url.search = '?room=' + encodeURIComponent(roomId);
    url.hash = '';
    return url.toString();
  }

  function updateUrlRoomParam(roomId) {
    try {
      const url = new URL(global.location.href);
      url.searchParams.set('room', roomId);
      global.history.replaceState({}, '', url.toString());
    } catch (e) {}
  }

  function clearUrlRoomParam() {
    try {
      const url = new URL(global.location.href);
      url.searchParams.delete('room');
      global.history.replaceState({}, '', url.toString());
    } catch (e) {}
  }

  function saveSession(session) {
    try { global.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session)); } catch (e) {}
  }

  function loadSavedSession() {
    try {
      const raw = global.sessionStorage.getItem(SESSION_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function clearSavedSession() {
    try { global.sessionStorage.removeItem(SESSION_STORAGE_KEY); } catch (e) {}
  }

  function showEntryError(msg) {
    el.entryError.textContent = msg;
    el.entryError.classList.remove('hidden');
  }

  function clearEntryError() {
    el.entryError.textContent = '';
    el.entryError.classList.add('hidden');
  }

  function setButtonLoading(button, isLoading, labelText) {
    button.disabled = isLoading;
    const span = button.querySelector('span');
    if (span) span.textContent = labelText;
  }

  function showToast(message, type) {
    el.toast.textContent = message;
    el.toast.className = 'toast' + (type ? ' is-' + type : '');
    if (appState.toastTimer) global.clearTimeout(appState.toastTimer);
    appState.toastTimer = global.setTimeout(function () {
      el.toast.classList.add('hidden');
    }, 3600);
  }

  function fallbackCopyText(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    document.body.removeChild(area);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toPersianDigits(num) {
    const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    return String(num).replace(/\d/g, function (d) { return digits[Number(d)]; });
  }

  function formatClockTime(ts) {
    try {
      const d = new Date(ts);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return toPersianDigits(hh + ':' + mm);
    } catch (e) { return ''; }
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
