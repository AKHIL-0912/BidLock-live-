 /* =========================================================================
   BIDLOCK MULTIPLAYER CLIENT (SOCKET.IO)
   ========================================================================= */
const socket = io();

const LOT_PRESETS = {
  chronograph: {
    name: `Chronograph Tourbillon Mk.IV`,
    desc: `Grade-5 titanium perpetual calendar chronograph with sapphire exhibition caseback, COSC chronometer certificate, and insured vault custody.`,
    basePrice: 2400,
    minIncrement: 10,
    paletteKey: `chronograph`
  },
  compute: {
    name: `H100 NVLink Compute Cluster`,
    desc: `8x SXM5 GPU high-density training node with 400Gbps InfiniBand fabric, liquid-cooled manifold, and 12-month colocation SLA.`,
    basePrice: 14500,
    minIncrement: 100,
    paletteKey: `compute`
  },
  camera: {
    name: `1959 Heritage Rangefinder M3`,
    desc: `Single-stroke brass body in original chrome finish paired with 50mm f/1.4 Summilux optics and archival collector provenance.`,
    basePrice: 1850,
    minIncrement: 25,
    paletteKey: `camera`
  },
  vault: {
    name: `Genesis Crypto Hardware Vault`,
    desc: `Air-gapped multi-signature HSM cold-storage unit forged in anodised billet aluminium with FIPS 140-3 tamper-evident seals.`,
    basePrice: 950,
    minIncrement: 10,
    paletteKey: `vault`
  }
};

const appState = {
  launched: false,
  editMode: false,
  setupStep: 1,
  username: `Alex Mercer`,
  userTier: `Verified Institutional Bidder`,
  presetKey: `chronograph`,
  itemName: LOT_PRESETS.chronograph.name,
  itemDesc: LOT_PRESETS.chronograph.desc,
  basePrice: LOT_PRESETS.chronograph.basePrice,
  minIncrement: LOT_PRESETS.chronograph.minIncrement,
  customImageUrl: ``,
  uploadedObjectUrl: ``,

  concurrencyMode: `atomic`,
  currentBid: LOT_PRESETS.chronograph.basePrice,
  leaderName: `Opening Reserve`,
  occVersion: 1,
  bidCount: 0,
  userBidCount: 0,
  corruptionCount: 0,
  corruptionDetail: ``,
  secondsRemaining: 35,
  totalSeconds: 35,
  timerPaused: false,
  auctionSettled: false,
  autoBiddersEnabled: false,
  feedFilter: `all`,
  archBriefVisible: true,

  players: [],
  feedEvents: [],
  latencyHistory: [
    { ms: 0.41, status: `ok` },
    { ms: 0.37, status: `ok` },
    { ms: 0.48, status: `ok` },
    { ms: 0.39, status: `ok` }
  ]
};

let confettiAnimId = null;

/* =========================================================================
   SOCKET.IO REAL-TIME SYNC
   ========================================================================= */
socket.on(`state_sync`, (serverState) => {
  const prevBid = appState.currentBid;
  const wasSettled = appState.auctionSettled;

  appState.presetKey = serverState.presetKey;
  appState.itemName = serverState.itemName;
  appState.itemDesc = serverState.itemDesc;
  appState.basePrice = serverState.basePrice;
  appState.minIncrement = serverState.minIncrement;
  appState.customImageUrl = serverState.customImageUrl || ``;

  appState.concurrencyMode = serverState.concurrencyMode;
  appState.currentBid = serverState.currentBid;
  appState.leaderName = serverState.leaderName;
  appState.occVersion = serverState.occVersion;
  appState.bidCount = serverState.bidCount;
  appState.corruptionCount = serverState.corruptionCount;
  appState.secondsRemaining = serverState.secondsRemaining;
  appState.totalSeconds = serverState.totalSeconds;
  appState.timerPaused = serverState.timerPaused;
  appState.auctionSettled = serverState.auctionSettled;
  appState.autoBiddersEnabled = serverState.autoBiddersEnabled;

  appState.players = Array.isArray(serverState.players) ? serverState.players : [];
  appState.feedEvents = Array.isArray(serverState.feedEvents) ? serverState.feedEvents : [];
  appState.latencyHistory = Array.isArray(serverState.latencyHistory) ? serverState.latencyHistory : appState.latencyHistory;

  const me = appState.players.find((p) => p.id === socket.id);
  appState.userBidCount = me ? me.bidCount : 0;

  if (serverState.corruptionDetail) {
    appState.corruptionDetail = serverState.corruptionDetail;
    const detailEl = document.getElementById(`corruption-detail`);
    if (detailEl) detailEl.textContent = serverState.corruptionDetail;
  }

  if (serverState.lastMs) {
    const msEl = document.getElementById(`pipeline-last-ms`);
    if (msEl) msEl.textContent = `${Number(serverState.lastMs).toFixed(2)}ms Server · Live WS`;
  }

  if (appState.launched) {
    renderDashboardStaticFields();
    renderDashboardMetrics();
    renderPlayersRoster();
    renderActivityFeed();
    renderLatencyChart();

    if (serverState.currentBid !== prevBid) {
      const bidEl = document.getElementById(`display-current-bid`);
      if (bidEl) {
        bidEl.classList.add(`bump`);
        setTimeout(() => bidEl.classList.remove(`bump`), 180);
      }
      tapGavelVisualOnly();
    }

    if (serverState.eventType === `collision_blocked`) {
      flashPipeline(true);
    } else if (serverState.eventType === `corruption`) {
      flashPipeline(true);
      const fb = document.getElementById(`bid-feedback-line`);
      if (fb) {
        fb.style.color = `var(--error)`;
        fb.textContent = `STATE CORRUPTION: Duplicate ${formatCurrency(appState.currentBid)} bid accepted!`;
      }
    } else if (serverState.eventType === `bid_accepted`) {
      flashPipeline(false);
    }

    if (serverState.auctionSettled && !wasSettled) {
      showWinnerUI();
    } else if (!serverState.auctionSettled && wasSettled) {
      hideWinnerUI();
    }
  }
});

socket.on(`timer_tick`, ({ secondsRemaining, totalSeconds }) => {
  appState.secondsRemaining = secondsRemaining;
  appState.totalSeconds = totalSeconds;
  if (appState.launched) updateTimerDisplay();
});

/* =========================================================================
   BESPOKE SVG LOT ARTWORK
   ========================================================================= */
function buildPresetSvg(presetKey) {
  if (presetKey === `compute`) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" aria-hidden="true">
      <defs>
        <linearGradient id="bgC" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#070e22"/><stop offset="100%" stop-color="#15234d"/></linearGradient>
        <linearGradient id="chipC" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#00f5d4"/><stop offset="100%" stop-color="#8b5cf6"/></linearGradient>
      </defs>
      <rect width="640" height="400" fill="url(#bgC)"/>
      <g stroke="#223366" stroke-width="1" opacity="0.45">
        <line x1="0" y1="80" x2="640" y2="80"/><line x1="0" y1="160" x2="640" y2="160"/><line x1="0" y1="240" x2="640" y2="240"/><line x1="0" y1="320" x2="640" y2="320"/>
        <line x1="128" y1="0" x2="128" y2="400"/><line x1="256" y1="0" x2="256" y2="400"/><line x1="384" y1="0" x2="384" y2="400"/><line x1="512" y1="0" x2="512" y2="400"/>
      </g>
      <rect x="170" y="95" width="300" height="210" rx="18" fill="#0d1530" stroke="#00f5d4" stroke-width="2.5"/>
      <rect x="215" y="130" width="210" height="140" rx="12" fill="#132048" stroke="#fbbf24" stroke-width="2"/>
      <rect x="255" y="158" width="130" height="84" rx="8" fill="url(#chipC)" opacity="0.28" stroke="#00f5d4" stroke-width="2"/>
      <circle cx="320" cy="200" r="24" fill="#070913" stroke="#fbbf24" stroke-width="3"/>
      <path d="M130 140 h40 M130 200 h40 M130 260 h40 M470 140 h40 M470 200 h40 M470 260 h40" stroke="#00f5d4" stroke-width="3" stroke-linecap="round"/>
    </svg>`;
  }
  if (presetKey === `camera`) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" aria-hidden="true">
      <defs>
        <linearGradient id="bgCam" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#090d1f"/><stop offset="100%" stop-color="#1e2444"/></linearGradient>
        <radialGradient id="lensG" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#00f5d4" stop-opacity="0.6"/><stop offset="65%" stop-color="#0c152e"/><stop offset="100%" stop-color="#fbbf24"/></radialGradient>
      </defs>
      <rect width="640" height="400" fill="url(#bgCam)"/>
      <rect x="145" y="115" width="350" height="190" rx="22" fill="#141c35" stroke="#94a3b8" stroke-width="3"/>
      <rect x="145" y="115" width="350" height="44" rx="14" fill="#253052" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="190" y="92" width="54" height="24" rx="6" fill="#fbbf24"/>
      <rect x="415" y="96" width="36" height="19" rx="5" fill="#00f5d4"/>
      <circle cx="330" cy="222" r="76" fill="#0a0e1d" stroke="#fbbf24" stroke-width="4"/>
      <circle cx="330" cy="222" r="56" fill="url(#lensG)" stroke="#00f5d4" stroke-width="2"/>
      <circle cx="312" cy="204" r="13" fill="#ffffff" opacity="0.32"/>
      <rect x="176" y="182" width="44" height="28" rx="6" fill="#070913" stroke="#8b5cf6" stroke-width="2"/>
    </svg>`;
  }
  if (presetKey === `vault`) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" aria-hidden="true">
      <defs>
        <linearGradient id="bgV" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#050b18"/><stop offset="100%" stop-color="#172047"/></linearGradient>
      </defs>
      <rect width="640" height="400" fill="url(#bgV)"/>
      <rect x="190" y="75" width="260" height="250" rx="28" fill="#101a36" stroke="#00f5d4" stroke-width="3"/>
      <rect x="218" y="103" width="204" height="194" rx="18" fill="#091024" stroke="#8b5cf6" stroke-width="2"/>
      <circle cx="320" cy="200" r="64" fill="#122142" stroke="#fbbf24" stroke-width="4"/>
      <text x="320" y="216" text-anchor="middle" fill="#fbbf24" font-family="JetBrains Mono, monospace" font-size="48" font-weight="700">₿</text>
      <path d="M320 136 v18 M320 246 v18 M256 200 h18 M366 200 h18" stroke="#00f5d4" stroke-width="4" stroke-linecap="round"/>
    </svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" aria-hidden="true">
    <defs>
      <linearGradient id="bgW" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#060a1c"/><stop offset="100%" stop-color="#1a224a"/></linearGradient>
      <radialGradient id="dialW" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#1a264d"/><stop offset="100%" stop-color="#0a1024"/></radialGradient>
    </defs>
    <rect width="640" height="400" fill="url(#bgW)"/>
    <rect x="275" y="25" width="90" height="350" rx="18" fill="#121a33" stroke="#3b4b75" stroke-width="2"/>
    <circle cx="320" cy="200" r="118" fill="#182347" stroke="#fbbf24" stroke-width="5"/>
    <circle cx="320" cy="200" r="98" fill="url(#dialW)" stroke="#00f5d4" stroke-width="2"/>
    <circle cx="320" cy="148" r="22" fill="none" stroke="#c4b5fd" stroke-width="2"/>
    <circle cx="272" cy="222" r="22" fill="none" stroke="#00f5d4" stroke-width="2"/>
    <circle cx="368" cy="222" r="22" fill="none" stroke="#10b981" stroke-width="2"/>
    <line x1="320" y1="200" x2="320" y2="122" stroke="#fbbf24" stroke-width="4" stroke-linecap="round"/>
    <line x1="320" y1="200" x2="380" y2="225" stroke="#f8fafc" stroke-width="3" stroke-linecap="round"/>
    <circle cx="320" cy="200" r="7" fill="#fbbf24"/>
  </svg>`;
}

/* =========================================================================
   ANIMATED BACKGROUND
   ========================================================================= */
function initDriftingBackground() {
  const container = document.getElementById(`ambient-backdrop`);
  if (!container) return;
  container.innerHTML = ``;

  const symbols = [
    { char: `🔒`, color: `#00f5d4`, pill: false },
    { char: `$`, color: `#34d399`, pill: false },
    { char: `₿`, color: `#fbbf24`, pill: false },
    { char: `Ξ`, color: `#a78bfa`, pill: false },
    { char: `🔐`, color: `#00f5d4`, pill: false },
    { char: `◎`, color: `#38bdf8`, pill: false },
    { char: `₮`, color: `#10b981`, pill: false },
    { char: `💎`, color: `#c4b5fd`, pill: false },
    { char: `🔨`, color: `#fbbf24`, pill: false },
    { char: `🪙`, color: `#fde047`, pill: false },
    { char: `⚡`, color: `#00f5d4`, pill: false },
    { char: `◈`, color: `#8b5cf6`, pill: false },
    { char: `🛡`, color: `#34d399`, pill: false },
    { char: `USD`, color: `#34d399`, pill: true },
    { char: `BTC`, color: `#fbbf24`, pill: true },
    { char: `ETH`, color: `#a78bfa`, pill: true },
    { char: `LOCK`, color: `#00f5d4`, pill: true }
  ];

  for (let i = 0; i < 34; i++) {
    const g = symbols[i % symbols.length];
    const el = document.createElement(`span`);
    el.className = g.pill ? `drift-symbol drift-pill` : `drift-symbol`;
    el.textContent = g.char;

    const leftPct = (i * 3.1 + (i % 4) * 5.2) % 97;
    const dur = 16 + (i % 8) * 3.2;
    const delay = -1 * ((i * 2.1) % 24);
    const size = 1.1 + (i % 5) * 0.34;
    const sway = (i % 2 === 0 ? 1 : -1) * (18 + (i % 6) * 8);
    const rot = (i % 2 === 0 ? 1 : -1) * (8 + (i % 5) * 5);

    el.style.setProperty(`--drift-x`, `${leftPct}%`);
    el.style.setProperty(`--drift-dur`, `${dur}s`);
    el.style.setProperty(`--drift-delay`, `${delay}s`);
    el.style.setProperty(`--drift-size`, `${size}rem`);
    el.style.setProperty(`--drift-color`, g.color);
    el.style.setProperty(`--drift-sway`, `${sway}px`);
    el.style.setProperty(`--drift-rot`, `${rot}deg`);
    el.style.setProperty(`--drift-blur`, i % 6 === 0 ? `1.5px` : `0px`);
    el.style.setProperty(`--drift-opacity`, i % 3 === 0 ? `0.34` : `0.2`);
    container.appendChild(el);
  }
}

/* =========================================================================
   ENTRY SCREEN & 2-STEP SETUP
   ========================================================================= */
function selectHandlePreset(handle) {
  const input = document.getElementById(`input-username`);
  if (input) input.value = handle;
  const err = document.getElementById(`step1-error`);
  if (err) err.textContent = ``;
}

function goToSetupStep(step) {
  const s1 = document.getElementById(`entry-step-1`);
  const s2 = document.getElementById(`entry-step-2`);
  const ind1 = document.getElementById(`step-indicator-1`);
  const ind2 = document.getElementById(`step-indicator-2`);
  const err1 = document.getElementById(`step1-error`);

  if (step === 2) {
    const nameEl = document.getElementById(`input-username`);
    const nameVal = nameEl ? nameEl.value.trim() : ``;
    if (nameVal.length < 2) {
      if (err1) err1.textContent = `Please enter a bidder username (at least 2 characters).`;
      if (nameEl) nameEl.focus();
      return;
    }
    if (err1) err1.textContent = ``;
    appState.username = nameVal;
    const tierEl = document.getElementById(`input-tier`);
    if (tierEl) appState.userTier = tierEl.value;
  }

  appState.setupStep = step;
  if (s1) s1.classList.toggle(`hidden`, step !== 1);
  if (s2) s2.classList.toggle(`hidden`, step !== 2);
  if (ind1) {
    ind1.classList.toggle(`is-active`, step === 1);
    ind1.classList.toggle(`is-done`, step === 2);
  }
  if (ind2) ind2.classList.toggle(`is-active`, step === 2);
  renderPreviewThumbnail();
}

function applyLotPreset(presetKey, btnEl) {
  const preset = LOT_PRESETS[presetKey];
  if (!preset) return;
  appState.presetKey = presetKey;
  appState.customImageUrl = ``;
  appState.uploadedObjectUrl = ``;

  document.getElementById(`input-item-name`).value = preset.name;
  document.getElementById(`input-item-desc`).value = preset.desc;
  document.getElementById(`input-base-price`).value = String(preset.basePrice);
  document.getElementById(`input-min-increment`).value = String(preset.minIncrement);
  document.getElementById(`input-image-url`).value = ``;

  document.querySelectorAll(`.preset-card`).forEach((card) => {
    card.classList.toggle(`is-selected`, card === btnEl);
  });
  renderPreviewThumbnail();
}

function handleImageUrlInput(val) {
  appState.customImageUrl = val.trim();
  renderPreviewThumbnail();
}

function handleImageFileUpload(inputEl) {
  if (!inputEl || !inputEl.files || !inputEl.files[0]) return;
  if (appState.uploadedObjectUrl) URL.revokeObjectURL(appState.uploadedObjectUrl);
  appState.uploadedObjectUrl = URL.createObjectURL(inputEl.files[0]);
  renderPreviewThumbnail();
}

function renderItemVisualInto(containerEl) {
  if (!containerEl) return;
  const src = appState.uploadedObjectUrl || appState.customImageUrl;
  if (src) {
    containerEl.innerHTML = ``;
    const img = document.createElement(`img`);
    img.src = src;
    img.alt = appState.itemName || `Auction Lot Preview`;
    img.onerror = () => { containerEl.innerHTML = buildPresetSvg(appState.presetKey); };
    containerEl.appendChild(img);
  } else {
    containerEl.innerHTML = buildPresetSvg(appState.presetKey);
  }
}

function renderPreviewThumbnail() {
  renderItemVisualInto(document.getElementById(`entry-image-preview`));
}

function launchArena() {
  const itemName = document.getElementById(`input-item-name`).value.trim();
  const itemDesc = document.getElementById(`input-item-desc`).value.trim();
  const basePrice = Number(document.getElementById(`input-base-price`).value);
  const minInc = Number(document.getElementById(`input-min-increment`).value);
  const err2 = document.getElementById(`step2-error`);

  if (itemName.length < 2) {
    err2.textContent = `Please provide an Item Name before launching.`;
    return;
  }
  if (!Number.isFinite(basePrice) || basePrice < 10) {
    err2.textContent = `Base Price must be at least $10.`;
    return;
  }
  if (!Number.isFinite(minInc) || minInc < 5) {
    err2.textContent = `Minimum Increment must be at least $5.`;
    return;
  }
  err2.textContent = ``;

  appState.launched = true;
  document.getElementById(`entry-screen`)?.classList.add(`hidden`);
  document.getElementById(`arena-dashboard`)?.classList.remove(`hidden`);

  socket.emit(`launch_arena`, {
    username: appState.username,
    userTier: appState.userTier,
    presetKey: appState.presetKey,
    itemName,
    itemDesc: itemDesc || `Verified high-concurrency auction lot under atomic escrow.`,
    basePrice: Math.round(basePrice),
    minIncrement: Math.round(minInc),
    customImageUrl: appState.customImageUrl,
    resetLot: appState.editMode
  });

  appState.editMode = false;
  renderDashboardStaticFields();
  renderDashboardMetrics();
  renderPlayersRoster();
  renderActivityFeed();
  renderLatencyChart();
}

function returnToSetup() {
  appState.launched = false;
  appState.editMode = true;
  document.getElementById(`entry-screen`)?.classList.remove(`hidden`);
  document.getElementById(`arena-dashboard`)?.classList.add(`hidden`);
  goToSetupStep(2);
}

/* =========================================================================
   DASHBOARD RENDERING
   ========================================================================= */
function formatCurrency(num) {
  return `$${Math.round(num).toLocaleString(`en-US`)}`;
}

function getInitials(name) {
  const parts = (name || `BL`).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function renderDashboardStaticFields() {
  renderItemVisualInto(document.getElementById(`arena-item-visual`));
  document.getElementById(`arena-item-name`).textContent = appState.itemName;
  document.getElementById(`arena-item-desc`).textContent = appState.itemDesc;
  document.getElementById(`col-base-price`).textContent = formatCurrency(appState.basePrice);
  document.getElementById(`col-min-increment`).textContent = `+${formatCurrency(appState.minIncrement)}`;
  document.getElementById(`display-username`).textContent = appState.username;
  document.getElementById(`display-usertier`).textContent = appState.userTier;
  document.getElementById(`user-avatar-initials`).textContent = getInitials(appState.username);

  const step10 = Math.max(10, appState.minIncrement);
  const step50 = Math.max(50, appState.minIncrement * 2);
  document.getElementById(`btn-bid-10`).innerHTML = `<span>Bid +$${step10}</span>`;
  document.getElementById(`btn-bid-50`).innerHTML = `<span>Bid +$${step50}</span>`;
}

function renderPlayersRoster() {
  const roster = document.getElementById(`bidders-roster`);
  const countEl = document.getElementById(`col-bidder-count`);
  if (countEl) {
    const n = appState.players.length;
    countEl.textContent = `${n} live ${n === 1 ? `player` : `players`}`;
  }
  if (!roster) return;

  if (appState.players.length === 0) {
    roster.innerHTML = `<span class="bot-pill">Waiting for players…</span>`;
    return;
  }

  roster.innerHTML = appState.players.map((p) => {
    const isMe = p.id === socket.id;
    return `<span class="bot-pill ${isMe ? `is-bidding` : ``}">${escapeHtml(p.name)}${isMe ? ` (You)` : ``}</span>`;
  }).join(``);
}

function renderDashboardMetrics() {
  document.getElementById(`display-current-bid`).textContent = formatCurrency(appState.currentBid);
  document.getElementById(`display-leader`).textContent = appState.leaderName;
  document.getElementById(`occ-version-tag`).textContent = `OCC v${appState.occVersion}`;
  document.getElementById(`display-user-bids`).textContent = `Your bids: ${appState.userBidCount}`;
  document.getElementById(`col-bid-summary`).textContent = `${appState.bidCount} ${appState.bidCount === 1 ? `bid` : `bids`}`;
  document.getElementById(`bots-toggle-text`).textContent = appState.autoBiddersEnabled ? `Auto-Bidders: ON` : `Auto-Bidders: OFF`;
  document.getElementById(`pause-label`).textContent = appState.timerPaused ? `Resume` : `Pause`;

  const leadBadge = document.getElementById(`user-lead-badge`);
  if (appState.leaderName.startsWith(appState.username)) {
    leadBadge.className = `badge-pill badge-emerald`;
    leadBadge.textContent = `Leading 🏆`;
  } else if (appState.bidCount === 0) {
    leadBadge.className = `badge-pill badge-cyan`;
    leadBadge.textContent = `Ready`;
  } else {
    leadBadge.className = `badge-pill badge-crimson`;
    leadBadge.textContent = `Outbid`;
  }

  const disabled = appState.auctionSettled;
  document.getElementById(`btn-bid-10`).disabled = disabled;
  document.getElementById(`btn-bid-50`).disabled = disabled;
  document.getElementById(`btn-burst-sim`).disabled = disabled;
  document.getElementById(`btn-settle-now`).disabled = disabled;

  updateTimerDisplay();
  updateModeVisuals();
}

function updateModeVisuals() {
  const isAtomic = appState.concurrencyMode === `atomic`;
  document.getElementById(`toggle-atomic`).className = `mode-toggle-btn ${isAtomic ? `is-atomic-active` : ``}`;
  document.getElementById(`toggle-unsafe`).className = `mode-toggle-btn ${!isAtomic ? `is-unsafe-active` : ``}`;

  const pill = document.getElementById(`sim-status-pill`);
  pill.className = `badge-pill ${isAtomic ? `badge-emerald` : `badge-crimson`}`;
  pill.textContent = isAtomic ? `Atomic Isolation Active` : `Race Vulnerability Exposed`;

  const headerBadge = document.getElementById(`header-mode-badge`);
  headerBadge.className = `badge-pill ${isAtomic ? `badge-emerald` : `badge-crimson`}`;
  headerBadge.textContent = isAtomic ? `🔒 Atomic Compare-and-Swap` : `⚠️ Unprotected Race Mode`;

  document.getElementById(`mode-explainer`).innerHTML = isAtomic
    ? `Server executes Read → Version Check → Set → Broadcast atomically. Duplicate same-millisecond bids return <code>409 REJECTED</code>.`
    : `No lock (120ms async read-check-write gap): two simultaneous bidders read the stale bid and both overwrite the leader state.`;

  const alertBox = document.getElementById(`corruption-alert`);
  alertBox.classList.toggle(`hidden`, appState.corruptionCount === 0);
  document.getElementById(`corruption-count-badge`).textContent = `${appState.corruptionCount} ${appState.corruptionCount === 1 ? `Collision` : `Collisions`}`;
}

function setConcurrencyMode(mode) {
  socket.emit(`set_mode`, mode);
}

/* =========================================================================
   BIDDING & REAL-TIME ACTIONS
   ========================================================================= */
function placeUserBid(buttonBaseStep) {
  if (appState.auctionSettled) return;
  const step = buttonBaseStep === 10
    ? Math.max(10, appState.minIncrement)
    : Math.max(50, appState.minIncrement * 2);

  // Send the bid + expected OCC version seen on this client right now
  const targetBid = appState.currentBid + step;
  const expectedVersion = appState.occVersion;

  socket.emit(`place_bid`, { increment: step, targetBid, expectedVersion }, (res) => {
    const fb = document.getElementById(`bid-feedback-line`);
    if (!fb || !res) return;
    if (res.ok) {
      fb.style.color = `var(--positive-text)`;
      fb.textContent = `Committed ${formatCurrency(res.amount)} atomically at OCC v${res.version}.`;
    } else if (res.reason === `conflict`) {
      fb.style.color = `var(--secondary)`;
      fb.textContent = res.message || `409 Conflict: stale bid rejected.`;
    } else if (res.reason === `corruption`) {
      fb.style.color = `var(--error)`;
      fb.textContent = res.message || `State corruption detected!`;
    }
  });
}

function simulateZeroMsBurst() {
  if (appState.auctionSettled) return;
  socket.emit(`trigger_burst`);
}

function flashPipeline(isCollision) {
  const nodes = [`pipe-1`, `pipe-2`, `pipe-3`, `pipe-4`];
  const cls = isCollision ? `lit-crimson` : (appState.concurrencyMode === `atomic` ? `lit-emerald` : `lit-cyan`);
  nodes.forEach((id, idx) => {
    const el = document.getElementById(id);
    if (!el) return;
    setTimeout(() => {
      el.classList.add(cls);
      setTimeout(() => el.classList.remove(cls), 420);
    }, idx * 55);
  });
}

function renderLatencyChart() {
  const svg = document.getElementById(`latency-svg`);
  const avgLabel = document.getElementById(`avg-latency-label`);
  if (!svg) return;

  const data = appState.latencyHistory;
  const w = 420, h = 84;
  const maxMs = Math.max(1.2, ...data.map((d) => d.ms));
  const slotW = w / Math.max(1, data.length);
  const barW = Math.max(10, slotW - 8);

  let sum = 0;
  let barsHtml = `<line x1="0" y1="${h - 14}" x2="${w}" y2="${h - 14}" stroke="#1e2a4a" stroke-width="1" />`;

  data.forEach((pt, idx) => {
    sum += pt.ms;
    const barH = Math.max(8, (pt.ms / maxMs) * (h - 28));
    const x = idx * slotW + 4;
    const y = (h - 14) - barH;
    const fill = pt.status === `err` ? `#ff5c7c` : (pt.status === `warn` ? `#fbbf24` : `#00f5d4`);
    barsHtml += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${fill}" opacity="0.9" />`;
    barsHtml += `<text x="${(x + barW / 2).toFixed(1)}" y="${h - 2}" text-anchor="middle" fill="#718096" font-family="JetBrains Mono, monospace" font-size="8">${pt.ms.toFixed(1)}</text>`;
  });

  svg.innerHTML = barsHtml;
  if (avgLabel && data.length > 0) avgLabel.textContent = `Avg: ${(sum / data.length).toFixed(2)}ms`;
}

/* =========================================================================
   ACTIVITY FEED
   ========================================================================= */
function setFeedFilter(filter) {
  appState.feedFilter = filter;
  const map = { all: `filter-all`, accepted: `filter-accepted`, conflicts: `filter-conflicts` };
  Object.keys(map).forEach((k) => document.getElementById(map[k])?.classList.toggle(`is-selected`, k === filter));
  renderActivityFeed();
}

function renderActivityFeed() {
  const container = document.getElementById(`activity-feed`);
  if (!container) return;
  const filtered = appState.feedEvents.filter((ev) => {
    if (appState.feedFilter === `accepted`) return ev.status === `accepted`;
    if (appState.feedFilter === `conflicts`) return ev.status === `conflict` || ev.status === `corruption`;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="feed-item"><span class="mono-label">No matching events yet</span><span class="feed-log-line">Place a bid or fire a 0ms collision burst to inspect logs.</span></div>`;
    return;
  }

  container.innerHTML = filtered.map((ev) => {
    let cls = `is-emerald`, badgeCls = `badge-emerald`;
    if (ev.status === `conflict` || ev.status === `corruption`) { cls = `is-crimson`; badgeCls = `badge-crimson`; }
    else if (ev.bidder === appState.username) { cls = `is-gold`; badgeCls = `badge-gold`; }

    const priceLine = ev.delta > 0
      ? `<span class="currency-figure" style="color: var(--secondary);">📈 +${formatCurrency(ev.delta)} → ${formatCurrency(ev.amount)}</span>`
      : `<span class="currency-figure" style="color: var(--on-surface-variant);">${formatCurrency(ev.amount)}</span>`;

    return `<article class="feed-item ${cls}">
      <div class="feed-row-top">
        <strong style="font-size: 0.9rem;">${escapeHtml(ev.bidder)}</strong>
        <span class="badge-pill ${badgeCls}" style="padding: 2px 8px; font-size: 0.65rem;">${escapeHtml(ev.badgeText)}</span>
      </div>
      <div class="feed-row-top">
        ${priceLine}
        <span class="mono-label" style="font-size: 0.68rem;">${escapeHtml(ev.time)}</span>
      </div>
      <div class="feed-log-line">${escapeHtml(ev.execLog)}</div>
    </article>`;
  }).join(``);
}

function escapeHtml(str) {
  return String(str).replace(/&/g, `&amp;`).replace(/</g, `&lt;`).replace(/>/g, `&gt;`).replace(/"/g, `&quot;`);
}

/* =========================================================================
   TIMER, GAVEL, SETTLEMENT & CONFETTI
   ========================================================================= */
function updateTimerDisplay() {
  const mins = String(Math.floor(appState.secondsRemaining / 60)).padStart(2, `0`);
  const secs = String(appState.secondsRemaining % 60).padStart(2, `0`);
  document.getElementById(`timer-digits`).textContent = `${mins}:${secs}`;
  document.getElementById(`timer-readout`).classList.toggle(`is-urgent`, appState.secondsRemaining <= 10 && !appState.auctionSettled);
  const ratio = Math.max(0, Math.min(1, appState.secondsRemaining / Math.max(1, appState.totalSeconds)));
  document.getElementById(`timer-progress-fill`).style.transform = `scaleX(${ratio})`;
}

function toggleTimerPause() {
  socket.emit(`toggle_pause`);
}

function extendTimer(extraSec) {
  socket.emit(`extend_timer`, extraSec);
}

function toggleAutomatedBidders() {
  socket.emit(`toggle_bots`);
}

function tapGavelVisualOnly() {
  const gavelBtn = document.getElementById(`gavel-button`);
  if (!gavelBtn) return;
  gavelBtn.classList.remove(`striking`);
  void gavelBtn.offsetWidth;
  gavelBtn.classList.add(`striking`);
}

function tapGavel() {
  tapGavelVisualOnly();
  if (!appState.auctionSettled) {
    document.getElementById(`gavel-subtext`).textContent = `Going once, going twice… ${appState.secondsRemaining}s remaining before final settlement.`;
  }
}

function settleAuctionNow() {
  socket.emit(`settle_now`);
}

function showWinnerUI() {
  tapGavelVisualOnly();
  setTimeout(tapGavelVisualOnly, 340);
  launchConfettiBurst();

  document.getElementById(`winner-headline`).textContent = `Sold to ${appState.leaderName} for ${formatCurrency(appState.currentBid)}`;
  document.getElementById(`winner-occ-proof`).textContent = appState.corruptionCount > 0
    ? `Settled with ${appState.corruptionCount} Unprotected Race Collision(s) — Enable Atomic Mode to prevent`
    : `OCC Commit: version v${appState.occVersion} (affected rows = 1) · Redlock TTL released`;

  const gavelStatus = document.getElementById(`gavel-status-label`);
  gavelStatus.textContent = `Auction Closed · Winner Verified`;
  gavelStatus.style.color = `var(--positive-text)`;
  document.getElementById(`winner-banner`).classList.remove(`hidden`);
}

function hideWinnerUI() {
  document.getElementById(`winner-banner`)?.classList.add(`hidden`);
  const gavelStatus = document.getElementById(`gavel-status-label`);
  if (gavelStatus) {
    gavelStatus.textContent = `Auction Live · Anti-Sniping +5s Active`;
    gavelStatus.style.color = `var(--secondary)`;
  }
  document.getElementById(`gavel-subtext`).textContent = `Tap the gavel or settle when the clock reaches 00:00 to lock the winning state.`;
  const fb = document.getElementById(`bid-feedback-line`);
  if (fb) {
    fb.style.color = `var(--on-surface-variant)`;
    fb.textContent = `Awaiting atomic bid execution…`;
  }
}

function startNewAuctionRound() {
  socket.emit(`reset_round`);
}

function resetAuctionRound(btn) {
  if (btn && btn.dataset.armed !== `true`) {
    btn.dataset.armed = `true`;
    const span = btn.querySelector(`span`);
    if (span) span.textContent = `Confirm?`;
    setTimeout(() => {
      if (btn.dataset.armed === `true`) {
        btn.dataset.armed = `false`;
        if (span) span.textContent = `Restart`;
      }
    }, 3200);
    return;
  }
  if (btn) {
    btn.dataset.armed = `false`;
    const span = btn.querySelector(`span`);
    if (span) span.textContent = `Restart`;
  }
  startNewAuctionRound();
}

function toggleArchBrief() {
  appState.archBriefVisible = !appState.archBriefVisible;
  const el = document.getElementById(`arch-brief-section`);
  if (el) {
    el.classList.toggle(`hidden`, !appState.archBriefVisible);
    if (appState.archBriefVisible) el.scrollIntoView({ behavior: `smooth`, block: `nearest` });
  }
}

function launchConfettiBurst() {
  const canvas = document.getElementById(`confetti-canvas`);
  if (!canvas) return;
  const ctx = canvas.getContext(`2d`);
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const palette = [`#fbbf24`, `#00f5d4`, `#8b5cf6`, `#10b981`, `#ff5c7c`];
  const particles = Array.from({ length: 135 }, (_, i) => {
    const angle = (Math.random() * Math.PI) + Math.PI;
    const speed = 5 + Math.random() * 11;
    return {
      x: canvas.width * (0.3 + Math.random() * 0.4),
      y: canvas.height * 0.48,
      vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 8,
      vy: Math.sin(angle) * speed - Math.random() * 5,
      size: 5 + Math.random() * 6,
      color: palette[i % palette.length],
      rot: Math.random() * 360,
      vr: (Math.random() - 0.5) * 12,
      life: 1
    };
  });

  if (confettiAnimId) cancelAnimationFrame(confettiAnimId);
  function step() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    particles.forEach((p) => {
      if (p.life <= 0) return;
      alive = true;
      p.x += p.vx; p.y += p.vy; p.vy += 0.28; p.vx *= 0.99; p.rot += p.vr; p.life -= 0.011;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    });
    if (alive) confettiAnimId = requestAnimationFrame(step);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  confettiAnimId = requestAnimationFrame(step);
}

/* =========================================================================
   BOOTSTRAP
   ========================================================================= */
document.addEventListener(`DOMContentLoaded`, () => {
  initDriftingBackground();
  renderPreviewThumbnail();

  if (window.lucide && typeof window.lucide.createIcons === `function`) {
    window.lucide.createIcons();
  }
});