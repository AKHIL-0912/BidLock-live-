const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = process.env.PORT || 3000;

// Serve only frontend files (keeps server.js private)
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/style.css', (req, res) => res.sendFile(path.join(__dirname, 'style.css')));
app.get('/script.js', (req, res) => res.sendFile(path.join(__dirname, 'script.js')));

/* =========================================================================
   ROOM-BASED MULTIPLAYER AUCTION ENGINE (1 ROOM PER ITEM NAME)
   ========================================================================= */
const BOT_ROSTER = [
  { id: 'bot-sarah', name: 'Sarah Jenkins', tier: 'Quant Syndicate' },
  { id: 'bot-marcus', name: 'Marcus Vance', tier: 'Institutional Desk' },
  { id: 'bot-elena', name: 'Elena Rostova', tier: 'VIP Collector' },
  { id: 'bot-liam', name: 'Liam Chen', tier: 'Crypto Arbitrage' }
];

// Map of roomKey (lowercase item name) -> room object
const rooms = new Map();

function normalizeRoomKey(itemName) {
  return String(itemName || 'default-lot')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function formatCurrency(num) {
  return `$${Math.round(num).toLocaleString('en-US')}`;
}

function formatTimestampMs() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createRoom(roomKey, payload = {}) {
  const basePrice = Number.isFinite(Number(payload.basePrice)) && Number(payload.basePrice) >= 10
    ? Math.round(Number(payload.basePrice))
    : 2400;
  const minIncrement = Number.isFinite(Number(payload.minIncrement)) && Number(payload.minIncrement) >= 5
    ? Math.round(Number(payload.minIncrement))
    : 10;

  const room = {
    roomKey,
    players: new Map(), // socket.id -> { id, name, tier, bidCount }
    presetKey: String(payload.presetKey || 'chronograph'),
    itemName: String(payload.itemName || 'Chronograph Tourbillon Mk.IV').trim().slice(0, 64),
    itemDesc: String(payload.itemDesc || 'Verified high-concurrency auction lot under atomic escrow.').trim().slice(0, 220),
    basePrice,
    minIncrement,
    customImageUrl: String(payload.customImageUrl || '').trim(),

    concurrencyMode: 'atomic', // 'atomic' | 'unsafe'
    currentBid: basePrice,
    leaderName: 'Opening Reserve',
    leaderId: null,
    occVersion: 1,
    bidCount: 0,
    corruptionCount: 0,

    secondsRemaining: 35,
    totalSeconds: 35,
    timerPaused: false,
    auctionSettled: false,
    autoBiddersEnabled: false,

    feedEvents: [],
    latencyHistory: [
      { ms: 0.41, status: 'ok' },
      { ms: 0.37, status: 'ok' },
      { ms: 0.48, status: 'ok' },
      { ms: 0.39, status: 'ok' }
    ]
  };

  resetRoomRound(room, { keepLot: false });
  rooms.set(roomKey, room);
  return room;
}

function getPublicPlayers(room) {
  return Array.from(room.players.values()).map(({ id, name, tier, bidCount }) => ({
    id, name, tier, bidCount
  }));
}

function pushLatency(room, ms, status) {
  room.latencyHistory.push({ ms: Number(ms.toFixed(2)), status });
  if (room.latencyHistory.length > 14) room.latencyHistory.shift();
}

function addFeedLog(room, entry) {
  const item = { time: formatTimestampMs(), ...entry };
  room.feedEvents.unshift(item);
  if (room.feedEvents.length > 40) room.feedEvents.pop();
  return item;
}

function broadcastRoomState(room, extra = {}) {
  const { players, ...publicState } = room;
  io.to(room.roomKey).emit('state_sync', {
    ...publicState,
    players: getPublicPlayers(room),
    ...extra
  });
}

function resetRoomRound(room, { keepLot = true } = {}) {
  room.currentBid = room.basePrice;
  room.leaderName = 'Opening Reserve';
  room.leaderId = null;
  room.occVersion = 1;
  room.bidCount = 0;
  room.corruptionCount = 0;
  room.secondsRemaining = 35;
  room.totalSeconds = 35;
  room.timerPaused = false;
  room.auctionSettled = false;
  room.feedEvents = [];

  for (const player of room.players.values()) {
    player.bidCount = 0;
  }

  addFeedLog(room, {
    bidder: 'BidLock Engine',
    amount: room.basePrice,
    delta: 0,
    status: 'accepted',
    badgeText: 'LOT OPENED',
    execLog: keepLot
      ? `Room "${room.itemName}" reset · Reserve ${formatCurrency(room.basePrice)}`
      : `New room created for "${room.itemName}" · Waiting for matching bidders`
  });
}

function settleRoomAuction(room) {
  if (room.auctionSettled) return;
  room.auctionSettled = true;
  room.secondsRemaining = 0;

  addFeedLog(room, {
    bidder: room.leaderName,
    amount: room.currentBid,
    delta: 0,
    status: 'accepted',
    badgeText: 'HAMMER SOLD 🏆',
    execLog: `Final settlement locked at OCC v${room.occVersion} · Redlock released`
  });

  broadcastRoomState(room, { eventType: 'settled' });
}

function leaveCurrentRoom(socket) {
  const oldKey = socket.data.roomKey;
  if (!oldKey) return;

  const oldRoom = rooms.get(oldKey);
  socket.leave(oldKey);
  socket.data.roomKey = null;

  if (!oldRoom) return;
  const leaving = oldRoom.players.get(socket.id);
  oldRoom.players.delete(socket.id);

  if (oldRoom.players.size === 0) {
    rooms.delete(oldKey); // Clean up empty room
    return;
  }

  if (leaving) {
    addFeedLog(oldRoom, {
      bidder: leaving.name,
      amount: oldRoom.currentBid,
      delta: 0,
      status: 'conflict',
      badgeText: 'LEFT ROOM',
      execLog: `WebSocket left "${oldRoom.itemName}" · ${oldRoom.players.size} bidder(s) remaining`
    });
    broadcastRoomState(oldRoom);
  }
}

/* =========================================================================
   CORE CONCURRENCY HANDLER (PER ROOM: ATOMIC vs. UNPROTECTED RACE)
   ========================================================================= */
async function processBid(room, { socketId, bidderName, increment, targetBid, expectedVersion, isBurst = false }) {
  if (room.auctionSettled) return { ok: false, reason: 'settled' };

  const startNs = process.hrtime.bigint();
  const safeIncrement = Math.max(room.minIncrement, Number(increment) || room.minIncrement);
  const desiredBid = Number(targetBid) || room.currentBid + safeIncrement;

  // -------------------- MODE 1: ATOMIC (SINGLE-THREADED CAS) --------------------
  if (room.concurrencyMode === 'atomic') {
    const versionMatches = expectedVersion === undefined || Number(expectedVersion) === room.occVersion;
    const priceIsHigher = desiredBid > room.currentBid;
    const elapsedMs = Math.max(0.22, Number(process.hrtime.bigint() - startNs) / 1e6 + 0.25);

    if (!versionMatches || !priceIsHigher) {
      addFeedLog(room, {
        bidder: bidderName,
        amount: desiredBid,
        delta: 0,
        status: 'conflict',
        badgeText: '409 REJECTED',
        execLog: `CAS ${elapsedMs.toFixed(2)}ms · Stale OCC v${expectedVersion ?? '?'} (server v${room.occVersion}) · ${formatCurrency(desiredBid)} blocked`
      });
      pushLatency(room, elapsedMs, 'ok');
      broadcastRoomState(room, { eventType: 'collision_blocked', lastMs: elapsedMs });
      return {
        ok: false,
        reason: 'conflict',
        message: `Outbid! Someone already locked ${formatCurrency(room.currentBid)} (OCC v${room.occVersion}).`
      };
    }

    const prevVer = room.occVersion;
    room.currentBid = desiredBid;
    room.leaderName = bidderName;
    room.leaderId = socketId;
    room.occVersion += 1;
    room.bidCount += 1;

    if (socketId && room.players.has(socketId)) {
      room.players.get(socketId).bidCount += 1;
    }

    if (room.secondsRemaining <= 5 && room.secondsRemaining > 0) {
      room.secondsRemaining += 5;
    }

    addFeedLog(room, {
      bidder: bidderName,
      amount: room.currentBid,
      delta: safeIncrement,
      status: 'accepted',
      badgeText: isBurst ? '0ms WINNER' : 'LUA ATOMIC',
      execLog: `EVAL ${elapsedMs.toFixed(2)}ms · OCC v${prevVer}→v${room.occVersion} (rows=1) · WS fan-out`
    });

    pushLatency(room, elapsedMs, 'ok');
    broadcastRoomState(room, { eventType: 'bid_accepted', lastMs: elapsedMs, actorId: socketId });
    return { ok: true, amount: room.currentBid, version: room.occVersion };
  }

  // -------------------- MODE 2: UNPROTECTED (ASYNC RACE WINDOW) --------------------
  const staleReadPrice = room.currentBid;
  const staleReadVersion = room.occVersion;

  await sleep(120);

  const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
  const someoneAlreadyWrote = room.occVersion !== staleReadVersion || room.currentBid === desiredBid;

  room.currentBid = desiredBid;
  room.bidCount += 1;
  if (socketId && room.players.has(socketId)) {
    room.players.get(socketId).bidCount += 1;
  }

  if (someoneAlreadyWrote) {
    const prevLeader = room.leaderName;
    room.corruptionCount += 1;
    room.leaderName = `${bidderName} (Overwrote ${prevLeader.split(' (')[0]})`;
    room.occVersion += 1;

    addFeedLog(room, {
      bidder: bidderName,
      amount: desiredBid,
      delta: safeIncrement,
      status: 'corruption',
      badgeText: 'OVERWRITE #2',
      execLog: `Read STALE ${formatCurrency(staleReadPrice)} → Double-accepted ${formatCurrency(desiredBid)} (${elapsedMs.toFixed(1)}ms)`
    });

    pushLatency(room, elapsedMs, 'err');
    broadcastRoomState(room, {
      eventType: 'corruption',
      lastMs: elapsedMs,
      corruptionDetail: `Both ${prevLeader.split(' (')[0]} and ${bidderName} read ${formatCurrency(staleReadPrice)} (v${staleReadVersion}) and both committed ${formatCurrency(desiredBid)} without isolation!`
    });
    return {
      ok: false,
      reason: 'corruption',
      message: `STATE CORRUPTION: Duplicate ${formatCurrency(desiredBid)} bid accepted!`
    };
  }

  room.leaderName = bidderName;
  room.leaderId = socketId;
  room.occVersion += 1;

  addFeedLog(room, {
    bidder: bidderName,
    amount: desiredBid,
    delta: safeIncrement,
    status: 'accepted',
    badgeText: 'UNPROTECTED',
    execLog: `RAW WRITE ${elapsedMs.toFixed(1)}ms · Read ${formatCurrency(staleReadPrice)} → Wrote ${formatCurrency(desiredBid)} · NO LOCK`
  });

  pushLatency(room, elapsedMs, 'warn');
  broadcastRoomState(room, { eventType: 'bid_accepted', lastMs: elapsedMs, actorId: socketId });
  return { ok: true, amount: room.currentBid, version: room.occVersion };
}

/* =========================================================================
   SOCKET.IO EVENTS (SCOPED TO EACH ITEM ROOM)
   ========================================================================= */
function getSocketRoom(socket) {
  const key = socket.data.roomKey;
  return key ? rooms.get(key) : null;
}

io.on('connection', (socket) => {
  socket.data.roomKey = null;

  socket.on('launch_arena', (payload = {}) => {
    const cleanName = String(payload.username || 'Bidder').trim().slice(0, 28) || 'Bidder';
    const cleanTier = String(payload.userTier || 'Verified Institutional Bidder').slice(0, 48);
    const roomKey = normalizeRoomKey(payload.itemName);

    // Leave previous room if switching items
    if (socket.data.roomKey && socket.data.roomKey !== roomKey) {
      leaveCurrentRoom(socket);
    }

    let room = rooms.get(roomKey);
    const isNewRoom = !room;

    if (isNewRoom) {
      room = createRoom(roomKey, payload);
    } else if (payload.resetLot && room.players.size <= 1) {
      // Only let the sole player in the room change its lot specs
      if (payload.presetKey) room.presetKey = String(payload.presetKey);
      if (payload.itemName) room.itemName = String(payload.itemName).trim().slice(0, 64);
      if (payload.itemDesc) room.itemDesc = String(payload.itemDesc).trim().slice(0, 220);
      if (Number.isFinite(Number(payload.basePrice)) && Number(payload.basePrice) >= 10) {
        room.basePrice = Math.round(Number(payload.basePrice));
      }
      if (Number.isFinite(Number(payload.minIncrement)) && Number(payload.minIncrement) >= 5) {
        room.minIncrement = Math.round(Number(payload.minIncrement));
      }
      room.customImageUrl = String(payload.customImageUrl || '').trim();
      resetRoomRound(room, { keepLot: false });
    }

    socket.join(roomKey);
    socket.data.roomKey = roomKey;

    room.players.set(socket.id, {
      id: socket.id,
      name: cleanName,
      tier: cleanTier,
      bidCount: room.players.get(socket.id)?.bidCount || 0
    });

    if (!isNewRoom) {
      addFeedLog(room, {
        bidder: cleanName,
        amount: room.currentBid,
        delta: 0,
        status: 'accepted',
        badgeText: 'MATCHED ITEM',
        execLog: `Joined "${room.itemName}" room · Synced at OCC v${room.occVersion}`
      });
    }

    broadcastRoomState(room, { eventType: 'player_joined' });
  });

  socket.on('place_bid', async (payload = {}, ack) => {
    const room = getSocketRoom(socket);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player) return;

    const result = await processBid(room, {
      socketId: socket.id,
      bidderName: player.name,
      increment: payload.increment,
      targetBid: payload.targetBid,
      expectedVersion: payload.expectedVersion
    });

    if (typeof ack === 'function') ack(result);
  });

  socket.on('trigger_burst', async () => {
    const room = getSocketRoom(socket);
    if (!room) return;
    const player = room.players.get(socket.id);
    const step = Math.max(10, room.minIncrement);
    const snapshotBid = room.currentBid;
    const snapshotVer = room.occVersion;
    const targetBid = snapshotBid + step;

    const contenders = [
      { id: socket.id, name: player?.name || 'Alex Mercer' },
      { id: 'bot-marcus', name: 'Marcus Vance' },
      { id: 'bot-elena', name: 'Elena Rostova' }
    ];

    await Promise.all(
      contenders.map((c) =>
        processBid(room, {
          socketId: c.id,
          bidderName: c.name,
          increment: step,
          targetBid,
          expectedVersion: snapshotVer,
          isBurst: true
        })
      )
    );
  });

  socket.on('set_mode', (mode) => {
    const room = getSocketRoom(socket);
    if (!room || (mode !== 'atomic' && mode !== 'unsafe')) return;
    room.concurrencyMode = mode;
    addFeedLog(room, {
      bidder: room.players.get(socket.id)?.name || 'System Engine',
      amount: room.currentBid,
      delta: 0,
      status: mode === 'atomic' ? 'accepted' : 'conflict',
      badgeText: mode === 'atomic' ? 'LOCK ARMED' : 'LOCK BYPASSED',
      execLog: mode === 'atomic'
        ? 'Atomic compare-and-swap enabled · Strict OCC version check active'
        : 'WARNING: Async race window (120ms) exposed · Concurrent overwrites possible'
    });
    broadcastRoomState(room, { eventType: 'mode_changed' });
  });

  socket.on('toggle_pause', () => {
    const room = getSocketRoom(socket);
    if (!room || room.auctionSettled) return;
    room.timerPaused = !room.timerPaused;
    broadcastRoomState(room);
  });

  socket.on('extend_timer', (extraSec = 15) => {
    const room = getSocketRoom(socket);
    if (!room || room.auctionSettled) return;
    const add = Math.max(5, Math.min(120, Number(extraSec) || 15));
    room.secondsRemaining += add;
    room.totalSeconds = Math.max(room.totalSeconds, room.secondsRemaining);
    broadcastRoomState(room);
  });

  socket.on('toggle_bots', () => {
    const room = getSocketRoom(socket);
    if (!room) return;
    room.autoBiddersEnabled = !room.autoBiddersEnabled;
    broadcastRoomState(room);
  });

  socket.on('settle_now', () => {
    const room = getSocketRoom(socket);
    if (room) settleRoomAuction(room);
  });

  socket.on('reset_round', () => {
    const room = getSocketRoom(socket);
    if (!room) return;
    resetRoomRound(room, { keepLot: true });
    broadcastRoomState(room, { eventType: 'round_reset' });
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket);
  });
});

/* =========================================================================
   INDEPENDENT TIMERS & AUTO-BIDDERS PER ROOM
   ========================================================================= */
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.players.size === 0 || room.timerPaused || room.auctionSettled) continue;
    if (room.secondsRemaining > 0) {
      room.secondsRemaining -= 1;
      io.to(room.roomKey).emit('timer_tick', {
        secondsRemaining: room.secondsRemaining,
        totalSeconds: room.totalSeconds
      });
      if (room.secondsRemaining === 0) settleRoomAuction(room);
    }
  }
}, 1000);

setInterval(() => {
  for (const room of rooms.values()) {
    if (!room.autoBiddersEnabled || room.timerPaused || room.auctionSettled || room.players.size === 0) continue;

    const bot = BOT_ROSTER[Math.floor(Math.random() * BOT_ROSTER.length)];
    if (room.leaderName === bot.name) continue;

    const incChoices = [room.minIncrement, Math.max(10, room.minIncrement), Math.max(50, room.minIncrement * 2)];
    const step = incChoices[Math.floor(Math.random() * incChoices.length)];

    processBid(room, {
      socketId: bot.id,
      bidderName: bot.name,
      increment: step,
      targetBid: room.currentBid + step,
      expectedVersion: room.occVersion
    });
  }
}, 3600);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 BidLock Multiplayer Server running at: http://localhost:${PORT}`);
  console.log(`   Players choosing the SAME item name join the same live auction room!\n`);
});