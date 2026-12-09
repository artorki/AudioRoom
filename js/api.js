/**
 * لایه ارتباط با بک‌اند Google Apps Script
 * شامل حالت DEMO_MODE مبتنی بر localStorage در صورت خالی بودن GAS_WEB_APP_URL
 */
(function (global) {
  'use strict';

  const CONFIG = global.APP_CONFIG || {};
  const GAS_URL = String(CONFIG.GAS_WEB_APP_URL || '').trim();
  const DEMO_MODE = !GAS_URL;

  const DEMO_STORAGE_PREFIX = 'persian_audio_room_demo_v1_';
  const ROOM_ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const HEARTBEAT_TIMEOUT_MS = CONFIG.HEARTBEAT_TIMEOUT_MS || 30000;
  const MAX_MESSAGES = 150;
  const MAX_MESSAGE_LENGTH = CONFIG.MAX_MESSAGE_LENGTH || 500;

  async function request(action, payload) {
    const body = Object.assign({ action: action }, payload || {});

    if (DEMO_MODE) {
      return handleDemoRequest(action, body);
    }

    try {
      const response = await fetch(GAS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify(body),
        redirect: 'follow'
      });

      if (!response.ok) {
        throw new Error('خطا در ارتباط با سرور (کد ' + response.status + ')');
      }

      const data = await response.json();
      if (!data || data.ok === false) {
        const err = new Error((data && data.error) || 'درخواست با خطا مواجه شد.');
        if (data && data.code) err.code = data.code;
        throw err;
      }
      return data;
    } catch (err) {
      if (err instanceof SyntaxError) {
        throw new Error('پاسخ دریافتی از Google Apps Script معتبر نیست. تنظیمات انتشار Web App را بررسی کنید.');
      }
      throw err;
    }
  }

  const RoomAPI = {
    isDemoMode: function () {
      return DEMO_MODE;
    },

    createRoom: function (params) {
      return request('createRoom', {
        title: params.title,
        hostName: params.hostName,
        hostPeerId: params.hostPeerId || '',
        allowGuestChat: Boolean(params.allowGuestChat)
      });
    },

    joinRoom: function (params) {
      return request('joinRoom', {
        roomId: params.roomId,
        guestName: params.guestName,
        guestPeerId: params.guestPeerId || ''
      });
    },

    getState: function (params) {
      return request('getState', {
        roomId: params.roomId,
        userId: params.userId || '',
        userName: params.userName || '',
        hostKey: params.hostKey || '',
        peerId: params.peerId || ''
      });
    },

    sendMessage: function (params) {
      return request('sendMessage', {
        roomId: params.roomId,
        text: params.text,
        hostKey: params.hostKey || '',
        guestId: params.guestId || ''
      });
    },

    pinMessage: function (params) {
      return request('pinMessage', {
        roomId: params.roomId,
        hostKey: params.hostKey,
        messageId: params.messageId || ''
      });
    },

    raiseHand: function (params) {
      return request('raiseHand', {
        roomId: params.roomId,
        guestId: params.guestId,
        guestPeerId: params.guestPeerId || ''
      });
    },

    lowerHand: function (params) {
      return request('lowerHand', {
        roomId: params.roomId,
        guestId: params.guestId
      });
    },

    approveSpeaker: function (params) {
      return request('approveSpeaker', {
        roomId: params.roomId,
        hostKey: params.hostKey,
        guestId: params.guestId
      });
    },

    revokeSpeaker: function (params) {
      return request('revokeSpeaker', {
        roomId: params.roomId,
        hostKey: params.hostKey || '',
        guestId: params.guestId || ''
      });
    },

    updateHostStatus: function (params) {
      return request('updateHostStatus', {
        roomId: params.roomId,
        hostKey: params.hostKey,
        hostMicOn: params.hostMicOn,
        allowGuestChat: params.allowGuestChat,
        hostPeerId: params.hostPeerId,
        endRoom: params.endRoom
      });
    }
  };

  /* ==========================================================================
     شبیه‌ساز محلی DEMO_MODE با localStorage (منطق یکسان با gas/Code.gs)
     ========================================================================== */

  function demoKey(roomId) {
    return DEMO_STORAGE_PREFIX + roomId;
  }

  function demoLoadRoom(roomId) {
    const raw = global.localStorage.getItem(demoKey(roomId));
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function demoSaveRoom(room) {
    global.localStorage.setItem(demoKey(room.roomId), JSON.stringify(room));
  }

  function sanitizeText(value, maxLen) {
    return String(value || '').trim().replace(/\s+/g, ' ').slice(0, maxLen);
  }

  function normalizeRoomId(value) {
    return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function randomToken(len) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < len; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  function generateDemoRoomId() {
    for (let attempt = 0; attempt < 10; attempt++) {
      let id = '';
      for (let i = 0; i < 6; i++) {
        id += ROOM_ID_CHARS.charAt(Math.floor(Math.random() * ROOM_ID_CHARS.length));
      }
      if (!demoLoadRoom(id)) return id;
    }
    return randomToken(6).toUpperCase();
  }

  function pruneDemoParticipants(room, now) {
    const activeIds = {};
    room.participants = room.participants.filter(function (p) {
      const alive = (now - p.lastSeen) <= HEARTBEAT_TIMEOUT_MS;
      if (alive) activeIds[p.id] = true;
      return alive;
    });
    room.handQueue = room.handQueue.filter(function (item) {
      return Boolean(activeIds[item.guestId]);
    });
    if (room.activeSpeaker && !activeIds[room.activeSpeaker.guestId]) {
      room.activeSpeaker = null;
    }
  }

  function sanitizeDemoState(room, now) {
    const hostOnline = (now - (room.hostLastSeen || 0)) <= HEARTBEAT_TIMEOUT_MS;
    return {
      roomId: room.roomId,
      title: room.title,
      hostName: room.hostName,
      hostUserId: room.hostUserId,
      hostPeerId: room.hostPeerId || '',
      hostMicOn: Boolean(room.hostMicOn && hostOnline && room.status === 'active'),
      hostOnline: hostOnline,
      allowGuestChat: Boolean(room.allowGuestChat),
      status: room.status,
      createdAt: room.createdAt,
      messages: room.messages || [],
      pinnedMessage: room.pinnedMessage || null,
      handQueue: room.handQueue || [],
      activeSpeaker: room.activeSpeaker || null,
      participants: (room.participants || []).map(function (p) {
        return {
          id: p.id,
          name: p.name,
          role: p.role,
          joinedAt: p.joinedAt
        };
      }),
      onlineCount: (room.participants || []).length,
      serverTime: now
    };
  }

  function touchDemoHost(room, now, peerId) {
    room.hostLastSeen = now;
    if (peerId) room.hostPeerId = peerId;
    let host = room.participants.find(function (p) { return p.id === room.hostUserId; });
    if (!host) {
      room.participants.unshift({
        id: room.hostUserId,
        name: room.hostName,
        role: 'host',
        peerId: room.hostPeerId || '',
        joinedAt: room.createdAt,
        lastSeen: now
      });
    } else {
      host.lastSeen = now;
      if (peerId) host.peerId = peerId;
    }
  }

  function touchDemoGuest(room, guestId, now, guestName, peerId) {
    const guest = room.participants.find(function (p) { return p.id === guestId; });
    if (guest) {
      guest.lastSeen = now;
      if (peerId) guest.peerId = peerId;
    } else if (guestName) {
      room.participants.push({
        id: guestId,
        name: guestName,
        role: 'guest',
        peerId: peerId || '',
        joinedAt: now,
        lastSeen: now
      });
    }
  }

  async function handleDemoRequest(action, payload) {
    const now = Date.now();

    if (action === 'createRoom') {
      const title = sanitizeText(payload.title, 100);
      const hostName = sanitizeText(payload.hostName, 60);
      if (!title) throw new Error('لطفاً عنوان جلسه را وارد کنید.');
      if (!hostName) throw new Error('لطفاً نام میزبان را وارد کنید.');

      const roomId = generateDemoRoomId();
      const hostKey = 'hk_' + randomToken(20);
      const hostUserId = 'host_' + randomToken(8);
      const room = {
        roomId: roomId,
        title: title,
        hostName: hostName,
        hostUserId: hostUserId,
        hostPeerId: sanitizeText(payload.hostPeerId || '', 120),
        hostKey: hostKey,
        hostMicOn: false,
        allowGuestChat: Boolean(payload.allowGuestChat),
        status: 'active',
        createdAt: now,
        hostLastSeen: now,
        participants: [{
          id: hostUserId,
          name: hostName,
          role: 'host',
          peerId: sanitizeText(payload.hostPeerId || '', 120),
          joinedAt: now,
          lastSeen: now
        }],
        messages: [],
        pinnedMessage: null,
        handQueue: [],
        activeSpeaker: null
      };
      demoSaveRoom(room);
      return {
        ok: true,
        roomId: roomId,
        hostKey: hostKey,
        userId: hostUserId,
        state: sanitizeDemoState(room, now)
      };
    }

    const roomId = normalizeRoomId(payload.roomId);
    const room = demoLoadRoom(roomId);

    if (action === 'joinRoom') {
      const guestName = sanitizeText(payload.guestName, 60);
      if (!guestName) throw new Error('لطفاً نام خود را وارد کنید.');
      if (!room) throw new Error('جلسه‌ای با این شناسه پیدا نشد. در حالت آزمایشی، جلسه باید در همین مرورگر ساخته شده باشد.');
      if (room.status !== 'active') throw new Error('این جلسه توسط میزبان به پایان رسیده است.');

      pruneDemoParticipants(room, now);
      const guestId = 'guest_' + randomToken(10);
      room.participants.push({
        id: guestId,
        name: guestName,
        role: 'guest',
        peerId: sanitizeText(payload.guestPeerId || '', 120),
        joinedAt: now,
        lastSeen: now
      });
      demoSaveRoom(room);
      return {
        ok: true,
        guestId: guestId,
        userId: guestId,
        state: sanitizeDemoState(room, now)
      };
    }

    if (!room) {
      const err = new Error('جلسه پیدا نشد یا به پایان رسیده است.');
      err.code = 'ROOM_NOT_FOUND';
      throw err;
    }

    if (action === 'getState') {
      const isHost = Boolean(payload.hostKey && payload.hostKey === room.hostKey);
      if (room.status === 'active') {
        if (isHost) {
          touchDemoHost(room, now, sanitizeText(payload.peerId || '', 120));
        } else if (payload.userId) {
          touchDemoGuest(room, payload.userId, now, sanitizeText(payload.userName || '', 60), sanitizeText(payload.peerId || '', 120));
        }
        pruneDemoParticipants(room, now);
        demoSaveRoom(room);
      }
      return { ok: true, state: sanitizeDemoState(room, now) };
    }

    if (action === 'sendMessage') {
      if (room.status !== 'active') throw new Error('این جلسه به پایان رسیده است.');
      const text = sanitizeText(payload.text, MAX_MESSAGE_LENGTH);
      if (!text) throw new Error('متن پیام نمی‌تواند خالی باشد.');

      const isHost = Boolean(payload.hostKey && payload.hostKey === room.hostKey);
      let senderId, senderName, senderRole;
      if (isHost) {
        touchDemoHost(room, now);
        senderId = room.hostUserId;
        senderName = room.hostName;
        senderRole = 'host';
      } else {
        if (!room.allowGuestChat) {
          throw new Error('ارسال پیام در حال حاضر فقط برای میزبان فعال است.');
        }
        const guest = room.participants.find(function (p) { return p.id === payload.guestId; });
        if (!guest) throw new Error('هویت شما در جلسه تایید نشد.');
        guest.lastSeen = now;
        senderId = guest.id;
        senderName = guest.name;
        senderRole = 'guest';
      }

      const msg = {
        id: 'msg_' + now + '_' + randomToken(4),
        senderId: senderId,
        senderName: senderName,
        senderRole: senderRole,
        text: text,
        timestamp: now
      };
      room.messages.push(msg);
      if (room.messages.length > MAX_MESSAGES) {
        room.messages = room.messages.slice(room.messages.length - MAX_MESSAGES);
      }
      pruneDemoParticipants(room, now);
      demoSaveRoom(room);
      return { ok: true, message: msg, state: sanitizeDemoState(room, now) };
    }

    if (action === 'pinMessage') {
      if (room.status !== 'active') throw new Error('جلسه فعال نیست.');
      if (!payload.hostKey || payload.hostKey !== room.hostKey) {
        throw new Error('فقط میزبان می‌تواند پیام را سنجاق کند.');
      }
      touchDemoHost(room, now);
      const msgId = sanitizeText(payload.messageId || '', 80);
      if (!msgId) {
        room.pinnedMessage = null;
      } else {
        const found = (room.messages || []).find(function (m) { return m.id === msgId; });
        if (!found) throw new Error('پیام مورد نظر برای سنجاق کردن پیدا نشد.');
        room.pinnedMessage = {
          id: found.id,
          senderName: found.senderName,
          senderRole: found.senderRole,
          text: found.text,
          timestamp: found.timestamp
        };
      }
      pruneDemoParticipants(room, now);
      demoSaveRoom(room);
      return { ok: true, state: sanitizeDemoState(room, now) };
    }

    if (action === 'raiseHand') {
      if (room.status !== 'active') throw new Error('جلسه فعال نیست.');
      const guest = room.participants.find(function (p) { return p.id === payload.guestId && p.role === 'guest'; });
      if (!guest) throw new Error('کاربر در لیست مهمان‌ها پیدا نشد.');
      guest.lastSeen = now;
      if (payload.guestPeerId) guest.peerId = sanitizeText(payload.guestPeerId, 120);

      if (!(room.activeSpeaker && room.activeSpeaker.guestId === guest.id)) {
        const exists = room.handQueue.find(function (q) { return q.guestId === guest.id; });
        if (!exists) {
          room.handQueue.push({
            guestId: guest.id,
            guestName: guest.name,
            guestPeerId: guest.peerId || '',
            requestedAt: now
          });
        }
      }
      pruneDemoParticipants(room, now);
      demoSaveRoom(room);
      return { ok: true, state: sanitizeDemoState(room, now) };
    }

    if (action === 'lowerHand') {
      const guest = room.participants.find(function (p) { return p.id === payload.guestId; });
      if (guest) guest.lastSeen = now;
      room.handQueue = room.handQueue.filter(function (q) { return q.guestId !== payload.guestId; });
      pruneDemoParticipants(room, now);
      demoSaveRoom(room);
      return { ok: true, state: sanitizeDemoState(room, now) };
    }

    if (action === 'approveSpeaker') {
      if (room.status !== 'active') throw new Error('جلسه فعال نیست.');
      if (!payload.hostKey || payload.hostKey !== room.hostKey) {
        throw new Error('فقط میزبان می‌تواند اجازه صحبت بدهد.');
      }
      touchDemoHost(room, now);
      pruneDemoParticipants(room, now);

      const qItem = room.handQueue.find(function (q) { return q.guestId === payload.guestId; });
      const participant = room.participants.find(function (p) { return p.id === payload.guestId; });
      if (!qItem && !participant) throw new Error('این مهمان دیگر آنلاین نیست.');

      room.activeSpeaker = {
        guestId: payload.guestId,
        guestName: qItem ? qItem.guestName : participant.name,
        guestPeerId: (qItem && qItem.guestPeerId) || (participant && participant.peerId) || '',
        approvedAt: now
      };
      room.handQueue = room.handQueue.filter(function (q) { return q.guestId !== payload.guestId; });
      demoSaveRoom(room);
      return { ok: true, state: sanitizeDemoState(room, now) };
    }

    if (action === 'revokeSpeaker') {
      const isHost = Boolean(payload.hostKey && payload.hostKey === room.hostKey);
      const isSelf = Boolean(room.activeSpeaker && payload.guestId && room.activeSpeaker.guestId === payload.guestId);
      if (!isHost && !isSelf) {
        throw new Error('شما اجازه قطع دسترسی صحبت را ندارید.');
      }
      if (isHost) touchDemoHost(room, now);
      const targetId = room.activeSpeaker ? room.activeSpeaker.guestId : payload.guestId;
      room.activeSpeaker = null;
      if (targetId) {
        room.handQueue = room.handQueue.filter(function (q) { return q.guestId !== targetId; });
      }
      pruneDemoParticipants(room, now);
      demoSaveRoom(room);
      return { ok: true, state: sanitizeDemoState(room, now) };
    }

    if (action === 'updateHostStatus') {
      if (!payload.hostKey || payload.hostKey !== room.hostKey) {
        throw new Error('کلید احراز هویت میزبان نامعتبر است.');
      }
      touchDemoHost(room, now, sanitizeText(payload.hostPeerId || '', 120));
      if (typeof payload.hostMicOn === 'boolean') room.hostMicOn = payload.hostMicOn;
      if (typeof payload.allowGuestChat === 'boolean') room.allowGuestChat = payload.allowGuestChat;
      if (payload.endRoom === true) {
        room.status = 'ended';
        room.hostMicOn = false;
        room.activeSpeaker = null;
        room.handQueue = [];
      } else {
        pruneDemoParticipants(room, now);
      }
      demoSaveRoom(room);
      return { ok: true, state: sanitizeDemoState(room, now) };
    }

    throw new Error('عملیات ناشناخته: ' + action);
  }

  global.RoomAPI = RoomAPI;
})(window);
