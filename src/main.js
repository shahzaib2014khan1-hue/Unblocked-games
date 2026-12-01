import {
  filterGames,
  parseIframeDefinition,
  resolveAppAssetUrl,
} from './catalogLogic.js';
import { clampDockPosition, isDragDistance } from './chatDragLogic.js';

const FAVORITES_KEY = 'bt_arcade_favorites_v1';
const USERNAME_KEY = 'sas_username_v1';
const CHAT_POS_KEY = 'sas_chat_pos_v1';
const DEVICE_ID_KEY = 'sas_device_id_v1';
let memoryDeviceId = '';

const state = {
  games: [],
  favorites: new Set(),
  category: 'All',
  query: '',
  sort: 'featured',
  activeGameId: null,
  username: '',
  adminToken: null, // Kept strictly in memory, never in localStorage
  adminStatus: { configured: false, source: 'unclaimed', authenticated: false },
  chatMessages: [],
  chatIds: new Set(),
  onlineUsers: [],
  chatOpen: false,
  chatLocked: false,
  chatBlocked: false,
  chatModeration: { chatLocked: false, blockedUsers: [], onlineUsers: [] },
  chatPos: null,
  suppressChatToggleClick: false,
  ws: null,
  reconnectTimer: null,
  backendAvailable: true,
  gamesBase: './',
};

// DOM References
const gamesGrid = document.getElementById('games-grid');
const catalogCount = document.getElementById('catalog-count');
const footerCount = document.getElementById('footer-count');
const footerJsonBtn = document.getElementById('footer-json-btn');
const footerJsonSep = document.getElementById('footer-json-sep');
const emptyState = document.getElementById('empty-state');
const emptyTitle = document.getElementById('empty-title');
const emptyDesc = document.getElementById('empty-desc');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const resetFiltersBtn = document.getElementById('reset-filters-btn');
const heroPlayBtn = document.getElementById('hero-play-btn');

// Dropdown Menu Elements
const optionsMenuBtn = document.getElementById('options-menu-btn');
const optionsMenu = document.getElementById('options-menu');
const menuUsernameDisplay = document.getElementById('menu-username-display');
const menuAdminUnlockBtn = document.getElementById('menu-admin-unlock-btn');
const menuAdminActions = document.getElementById('menu-admin-actions');

// Chat Elements
const chatDock = document.getElementById('chat-dock');
const chatHead = document.getElementById('chat-head');
const chatToggleBtn = document.getElementById('chat-toggle-btn');
const chatDrawer = document.getElementById('chat-drawer');
const chatCloseBtn = document.getElementById('chat-close-btn');
const chatOnlineCount = document.getElementById('chat-online-count');
const chatHeadSub = document.getElementById('chat-head-sub');
const chatMessagesEl = document.getElementById('chat-messages');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const chatSendBtn = document.getElementById('chat-send-btn');
const chatError = document.getElementById('chat-error');
const chatNotice = document.getElementById('chat-notice');

// Player Overlay Elements
const playerOverlay = document.getElementById('player-overlay');
const playerTitle = document.getElementById('player-title');
const playerControls = document.getElementById('player-controls');
const playerFavBtn = document.getElementById('player-fav-btn');
const playerJsonBtn = document.getElementById('player-json-btn');
const playerReloadBtn = document.getElementById('player-reload-btn');
const playerFullscreenBtn = document.getElementById('player-fullscreen-btn');
const closePlayerBtn = document.getElementById('close-player-btn');
const iframeShell = document.getElementById('iframe-shell');
const iframeMount = document.getElementById('iframe-mount');
const iframeLoading = document.getElementById('iframe-loading');

// Dialog Elements
const usernameDialog = document.getElementById('username-dialog');
const usernameForm = document.getElementById('username-form');
const usernameGateInput = document.getElementById('username-gate-input');
const usernameFormError = document.getElementById('username-form-error');
const closeUsernameBtn = document.getElementById('close-username-btn');

const passcodeDialog = document.getElementById('passcode-dialog');
const passcodeForm = document.getElementById('passcode-form');
const passcodeDialogTitle = document.getElementById('passcode-dialog-title');
const passcodeDialogDesc = document.getElementById('passcode-dialog-desc');
const passcodeInputLabel = document.getElementById('passcode-input-label');
const passcodeInput = document.getElementById('passcode-input');
const passcodeSubmitBtn = document.getElementById('passcode-submit-btn');
const passcodeFormError = document.getElementById('passcode-form-error');

const addDialog = document.getElementById('add-game-dialog');
const addDialogTitle = document.getElementById('add-dialog-title');
const addForm = document.getElementById('add-game-form');
const addFormSubmitBtn = document.getElementById('add-form-submit-btn');
const editGameIdInput = document.getElementById('edit-game-id');
const gameTitleInput = document.getElementById('game-title-input');
const gameCategoryInput = document.getElementById('game-category-input');
const gameIframeInput = document.getElementById('game-iframe-input');
const gameControlsInput = document.getElementById('game-controls-input');
const gameDescInput = document.getElementById('game-desc-input');
const addFormError = document.getElementById('add-form-error');

const manageDialog = document.getElementById('manage-dialog');
const manageList = document.getElementById('manage-list');

const jsonDialog = document.getElementById('json-dialog');
const jsonViewer = document.getElementById('json-viewer');
const copyJsonBtn = document.getElementById('copy-json-btn');
const downloadJsonBtn = document.getElementById('download-json-btn');

const chatModDialog = document.getElementById('chat-mod-dialog');
const modChatStatusTitle = document.getElementById('mod-chat-status-title');
const modChatStatusDesc = document.getElementById('mod-chat-status-desc');
const modToggleLockBtn = document.getElementById('mod-toggle-lock-btn');
const modClearChatBtn = document.getElementById('mod-clear-chat-btn');
const blockUserForm = document.getElementById('block-user-form');
const blockUsernameInput = document.getElementById('block-username-input');
const blockFormError = document.getElementById('block-form-error');
const modOnlineList = document.getElementById('mod-online-list');
const modBlockedList = document.getElementById('mod-blocked-list');

function loadStoredState() {
  try {
    const savedFavs = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
    if (Array.isArray(savedFavs)) {
      state.favorites = new Set(savedFavs);
    }
  } catch {
    state.favorites = new Set();
  }

  try {
    state.username = String(localStorage.getItem(USERNAME_KEY) || '').trim();
  } catch {
    state.username = '';
  }

  try {
    const savedPos = JSON.parse(localStorage.getItem(CHAT_POS_KEY) || 'null');
    if (
      savedPos &&
      typeof savedPos.left === 'number' &&
      typeof savedPos.top === 'number' &&
      Number.isFinite(savedPos.left) &&
      Number.isFinite(savedPos.top)
    ) {
      state.chatPos = { left: savedPos.left, top: savedPos.top };
    }
  } catch {
    state.chatPos = null;
  }
}

function saveFavorites() {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify([...state.favorites]));
}

function saveUsername(name) {
  state.username = name;
  localStorage.setItem(USERNAME_KEY, name);
  menuUsernameDisplay.textContent = name || 'Guest';
}

function getDeviceId() {
  if (memoryDeviceId) return memoryDeviceId;
  try {
    let existing = String(localStorage.getItem(DEVICE_ID_KEY) || '').trim();
    if (existing.length < 8) {
      existing =
        typeof crypto?.randomUUID === 'function'
          ? crypto.randomUUID()
          : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(DEVICE_ID_KEY, existing);
    }
    memoryDeviceId = existing;
    return existing;
  } catch {
    memoryDeviceId = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    return memoryDeviceId;
  }
}

function getAdminHeaders(extra = {}) {
  const headers = {
    ...extra,
    'X-Device-Id': getDeviceId(),
  };
  if (state.adminToken) {
    headers.Authorization = `Bearer ${state.adminToken}`;
  }
  return headers;
}

function createSvgArtwork(key) {
  const wrap = document.createElement('div');
  wrap.className = 'card-svg-art';

  if (key === 'svg:block-stacker') {
    wrap.innerHTML = `
      <svg viewBox="0 0 240 180" width="180" height="135" aria-hidden="true">
        <rect x="48" y="24" width="144" height="132" rx="10" fill="#141923" stroke="rgba(255,255,255,0.12)" />
        <rect x="70" y="114" width="24" height="24" rx="4" fill="#38bdf8" />
        <rect x="96" y="114" width="24" height="24" rx="4" fill="#38bdf8" />
        <rect x="122" y="114" width="24" height="24" rx="4" fill="#ff5a1f" />
        <rect x="148" y="114" width="24" height="24" rx="4" fill="#ff5a1f" />
        <rect x="96" y="88" width="24" height="24" rx="4" fill="#facc15" />
        <rect x="122" y="88" width="24" height="24" rx="4" fill="#facc15" />
        <rect x="122" y="62" width="24" height="24" rx="4" fill="#ff5a1f" />
        <rect x="148" y="88" width="24" height="24" rx="4" fill="#ff5a1f" />
      </svg>`;
  } else if (key === 'svg:memory-matrix') {
    wrap.innerHTML = `
      <svg viewBox="0 0 240 180" width="180" height="135" aria-hidden="true">
        <rect x="52" y="28" width="58" height="58" rx="8" fill="#1b2232" stroke="rgba(255,255,255,0.12)" />
        <rect x="130" y="28" width="58" height="58" rx="8" fill="#273248" stroke="#ff5a1f" stroke-width="2" />
        <polygon points="159,42 174,70 144,70" fill="#ff5a1f" />
        <rect x="52" y="96" width="58" height="58" rx="8" fill="#273248" stroke="#ff5a1f" stroke-width="2" />
        <polygon points="81,110 96,138 66,138" fill="#ff5a1f" />
        <rect x="130" y="96" width="58" height="58" rx="8" fill="#1b2232" stroke="rgba(255,255,255,0.12)" />
      </svg>`;
  } else {
    wrap.innerHTML = `
      <svg viewBox="0 0 240 180" width="160" height="120" aria-hidden="true">
        <rect x="50" y="45" width="140" height="90" rx="14" fill="#141923" stroke="rgba(255,90,31,0.5)" stroke-width="2" />
        <polygon points="108,72 146,90 108,108" fill="#ff5a1f" />
      </svg>`;
  }
  return wrap;
}

function renderCardMedia(game) {
  const media = document.createElement('div');
  media.className = 'card-media';

  if (game.thumbnail && !game.thumbnail.startsWith('svg:')) {
    const img = document.createElement('img');
    img.src = resolveAppAssetUrl(game.thumbnail, {
      assetBase: './',
      gamesBase: state.gamesBase,
    });
    img.alt = `${game.title} game preview`;
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      img.remove();
      media.appendChild(createSvgArtwork('svg:fallback'));
    });
    media.appendChild(img);
  } else {
    media.appendChild(createSvgArtwork(game.thumbnail || 'svg:custom'));
  }

  return media;
}

function renderCatalog() {
  const visible = filterGames(state.games, {
    category: state.category,
    query: state.query,
    favoriteIds: state.favorites,
    sort: state.sort,
  });

  catalogCount.textContent = `${visible.length} ${visible.length === 1 ? 'game' : 'games'}`;
  footerCount.textContent = `${state.games.length} playable games`;

  gamesGrid.innerHTML = '';

  if (visible.length === 0) {
    emptyState.classList.remove('hidden');
    if (state.category === 'Saved' && !state.query.trim()) {
      emptyTitle.textContent = 'No saved games yet';
      emptyDesc.textContent = 'Click Save on any game card to keep quick access to your favorites.';
    } else {
      emptyTitle.textContent = 'No matching games found';
      emptyDesc.textContent = 'Try clearing your search query or switching back to all categories.';
    }
    return;
  }

  emptyState.classList.add('hidden');

  for (const game of visible) {
    const card = document.createElement('article');
    card.className = 'game-card';
    card.dataset.gameId = game.id;

    card.appendChild(renderCardMedia(game));

    const body = document.createElement('div');
    body.className = 'card-body';

    const title = document.createElement('h3');
    title.className = 'card-title';
    title.textContent = game.title;

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    meta.textContent = `${game.category} · ${game.controls}`;

    const desc = document.createElement('p');
    desc.className = 'card-desc';
    desc.textContent = game.description;

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'btn-primary card-play-btn';
    playBtn.textContent = 'Play';
    playBtn.setAttribute('aria-label', `Play ${game.title}`);
    playBtn.addEventListener('click', () => launchGame(game.id));

    const isSaved = state.favorites.has(game.id);
    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = `btn-secondary${isSaved ? ' is-saved' : ''}`;
    favBtn.textContent = isSaved ? 'Saved' : 'Save';
    favBtn.setAttribute('aria-pressed', String(isSaved));
    favBtn.setAttribute(
      'aria-label',
      isSaved ? `Remove ${game.title} from saved games` : `Save ${game.title} to favorites`
    );
    favBtn.addEventListener('click', () => toggleFavorite(game.id));

    actions.appendChild(playBtn);
    actions.appendChild(favBtn);

    body.appendChild(title);
    body.appendChild(meta);
    body.appendChild(desc);
    body.appendChild(actions);
    card.appendChild(body);
    gamesGrid.appendChild(card);
  }
}

function setActiveCategory(category) {
  state.category = category;
  document.querySelectorAll('[data-category]').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.category === category);
  });
  renderCatalog();
}

function toggleFavorite(gameId) {
  if (state.favorites.has(gameId)) {
    state.favorites.delete(gameId);
  } else {
    state.favorites.add(gameId);
  }
  saveFavorites();
  renderCatalog();
  if (state.activeGameId === gameId) {
    syncPlayerFavoriteBtn();
  }
}

function syncPlayerFavoriteBtn() {
  const isSaved = state.activeGameId && state.favorites.has(state.activeGameId);
  playerFavBtn.textContent = isSaved ? 'Saved' : 'Save';
  playerFavBtn.classList.toggle('is-saved', Boolean(isSaved));
  playerFavBtn.setAttribute('aria-pressed', String(Boolean(isSaved)));
}

function mountGameIframe(game) {
  iframeMount.innerHTML = '';
  iframeLoading.classList.remove('hidden');

  const parsed = parseIframeDefinition(game.iframe, game.title);
  if (!parsed) {
    iframeLoading.textContent = 'Invalid iframe configuration in games.json.';
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.src = resolveAppAssetUrl(parsed.src, {
    assetBase: './',
    gamesBase: state.gamesBase,
  });
  iframe.title = parsed.title;
  iframe.allow = parsed.allow;
  if (parsed.allowFullscreen && !parsed.allow.toLowerCase().includes('fullscreen')) {
    iframe.setAttribute('allowfullscreen', '');
  }
  iframe.addEventListener('load', () => {
    iframeLoading.classList.add('hidden');
    iframe.focus();
  });

  iframeMount.appendChild(iframe);
}

function launchGame(gameId) {
  const game = state.games.find((g) => g.id === gameId);
  if (!game) return;

  state.activeGameId = game.id;
  playerTitle.textContent = game.title;
  playerControls.textContent = `${game.category} · ${game.controls}`;
  syncPlayerFavoriteBtn();
  mountGameIframe(game);

  playerOverlay.classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closePlayer() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  state.activeGameId = null;
  iframeMount.innerHTML = '';
  playerOverlay.classList.add('hidden');
  document.body.classList.remove('modal-open');
}

function openJsonModal(focusGameId = null) {
  if (!state.adminToken) {
    openPasscodeModal();
    return;
  }
  const payload = focusGameId
    ? state.games.find((g) => g.id === focusGameId) || state.games
    : state.games;
  jsonViewer.textContent = JSON.stringify(payload, null, 2);
  jsonDialog.showModal();
}

// Dropdown Menu Helpers
function setMenuOpen(open) {
  optionsMenu.classList.toggle('hidden', !open);
  optionsMenuBtn.setAttribute('aria-expanded', String(open));
}

function syncAdminMenuUI() {
  const unlocked = Boolean(state.adminToken);
  menuAdminUnlockBtn.classList.toggle('hidden', unlocked);
  menuAdminActions.classList.toggle('hidden', !unlocked);
  footerJsonBtn.classList.toggle('hidden', !unlocked);
  footerJsonSep.classList.toggle('hidden', !unlocked);
  playerJsonBtn.classList.toggle('hidden', !unlocked);
  if (!unlocked) {
    if (jsonDialog.open) jsonDialog.close();
    if (chatModDialog.open) chatModDialog.close();
    if (addDialog.open) addDialog.close();
    if (manageDialog.open) manageDialog.close();
  }
}

async function fetchAdminStatus() {
  if (!state.backendAvailable) return;
  try {
    const res = await fetch('./api/admin/status', { headers: getAdminHeaders() });
    if (res.ok) {
      state.adminStatus = await res.json();
      if (!state.adminStatus.authenticated) {
        state.adminToken = null;
      }
      syncAdminMenuUI();
    }
  } catch {
    // Keep existing state on transient error
  }
}

async function openPasscodeModal() {
  passcodeForm.reset();
  passcodeFormError.classList.add('hidden');

  if (!state.backendAvailable) {
    passcodeDialogTitle.textContent = 'Admin Server Required';
    passcodeDialogDesc.textContent =
      'Admin passcode login and live catalog/chat moderation require running the Node server (npm start). On GitHub Pages, the game library runs in static read-only mode.';
    passcodeInputLabel.textContent = 'Passcode';
    passcodeInput.placeholder = 'Unavailable on static hosting';
    passcodeInput.disabled = true;
    passcodeSubmitBtn.disabled = true;
    passcodeSubmitBtn.textContent = 'Unavailable';
    passcodeDialog.showModal();
    return;
  }

  passcodeInput.disabled = false;
  passcodeSubmitBtn.disabled = false;
  await fetchAdminStatus();

  if (!state.adminStatus.configured) {
    passcodeDialogTitle.textContent = 'Set Admin Passcode';
    passcodeDialogDesc.textContent =
      'Create the encrypted admin passcode. Unlocking only applies to this device.';
    passcodeInputLabel.textContent = 'New Passcode (4+ characters)';
    passcodeInput.placeholder = 'Create admin passcode...';
    passcodeInput.autocomplete = 'new-password';
    passcodeSubmitBtn.textContent = 'Save Passcode & Unlock';
  } else {
    passcodeDialogTitle.textContent = 'Enter Admin Passcode';
    passcodeDialogDesc.textContent =
      'Enter your passcode to unlock admin tools on this device only. Other visitors stay locked.';
    passcodeInputLabel.textContent = 'Passcode';
    passcodeInput.placeholder = 'Enter passcode...';
    passcodeInput.autocomplete = 'current-password';
    passcodeSubmitBtn.textContent = 'Unlock';
  }

  passcodeDialog.showModal();
  passcodeInput.focus();
}

function openAddOrEditDialog(game = null) {
  if (!state.adminToken) {
    openPasscodeModal();
    return;
  }
  addForm.reset();
  addFormError.classList.add('hidden');

  if (game) {
    addDialogTitle.textContent = `Edit ${game.title}`;
    addFormSubmitBtn.textContent = 'Save Changes';
    editGameIdInput.value = game.id;
    gameTitleInput.value = game.title;
    gameCategoryInput.value = game.category;
    gameIframeInput.value = game.iframe;
    gameControlsInput.value = game.controls || '';
    gameDescInput.value = game.description || '';
  } else {
    addDialogTitle.textContent = 'Add Iframe Game';
    addFormSubmitBtn.textContent = 'Add to Catalog';
    editGameIdInput.value = '';
  }

  addDialog.showModal();
  gameTitleInput.focus();
}

function renderManageList() {
  manageList.innerHTML = '';
  for (const game of state.games) {
    const row = document.createElement('div');
    row.className = 'manage-row';

    const info = document.createElement('div');
    info.className = 'manage-row-info';
    const titleEl = document.createElement('strong');
    titleEl.textContent = game.title;
    const subEl = document.createElement('span');
    subEl.textContent = `${game.category} · ${game.id}`;
    info.appendChild(titleEl);
    info.appendChild(subEl);

    const actions = document.createElement('div');
    actions.className = 'manage-row-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn-secondary';
    editBtn.textContent = 'Edit';
    editBtn.setAttribute('aria-label', `Edit ${game.title}`);
    editBtn.addEventListener('click', () => {
      manageDialog.close();
      openAddOrEditDialog(game);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-danger';
    delBtn.textContent = 'Remove';
    delBtn.setAttribute('aria-label', `Delete ${game.title}`);
    delBtn.addEventListener('click', async () => {
      try {
        const res = await fetch(`/api/games/${encodeURIComponent(game.id)}`, {
          method: 'DELETE',
          headers: getAdminHeaders(),
        });
        if (res.status === 401) {
          state.adminToken = null;
          syncAdminMenuUI();
          openPasscodeModal();
          return;
        }
        if (res.ok) {
          state.games = state.games.filter((g) => g.id !== game.id);
          renderCatalog();
          renderManageList();
        }
      } catch {
        // Ignore transient network failures cleanly
      }
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    row.appendChild(info);
    row.appendChild(actions);
    manageList.appendChild(row);
  }
}

// Global Chat Helpers
function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function appendChatMessage(msg) {
  if (!msg?.id || state.chatIds.has(msg.id)) return;
  state.chatIds.add(msg.id);
  state.chatMessages.push(msg);
  if (state.chatMessages.length > 150) {
    state.chatMessages.shift();
  }
  renderChatMessages();
}

function renderChatMessages() {
  chatMessagesEl.innerHTML = '';
  if (state.chatMessages.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'chat-empty';
    empty.textContent = 'No messages yet. Say hello to everyone online.';
    chatMessagesEl.appendChild(empty);
    return;
  }

  for (const msg of state.chatMessages) {
    const item = document.createElement('div');
    item.className = `chat-msg${msg.username === state.username ? ' is-self' : ''}`;

    const head = document.createElement('div');
    head.className = 'chat-msg-head';

    const userEl = document.createElement('span');
    userEl.className = 'chat-msg-user';
    userEl.textContent = msg.username;

    const timeEl = document.createElement('span');
    timeEl.className = 'chat-msg-time';
    timeEl.textContent = formatTime(msg.createdAt);

    head.appendChild(userEl);
    head.appendChild(timeEl);

    const bodyEl = document.createElement('div');
    bodyEl.className = 'chat-msg-text';
    bodyEl.textContent = msg.text;

    item.appendChild(head);
    item.appendChild(bodyEl);
    chatMessagesEl.appendChild(item);
  }

  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

function updatePresenceDisplay() {
  if (!state.backendAvailable) {
    chatOnlineCount.textContent = 'Static mode';
    chatHeadSub.textContent = 'Static GitHub Pages mode';
    return;
  }
  const count = state.onlineUsers.length;
  const label = `${count} online`;
  chatOnlineCount.textContent = label;
  chatHeadSub.textContent = state.username ? `${label} · Chatting as ${state.username}` : label;
}

function syncChatInputAvailability() {
  if (!state.backendAvailable) {
    chatInput.disabled = true;
    chatSendBtn.disabled = true;
    chatNotice.textContent = 'Live Global Chat requires the Node server. Games run directly in your browser.';
    chatNotice.classList.remove('hidden');
    chatInput.placeholder = 'Live chat offline on static host';
    return;
  }
  const disabled = Boolean(state.chatLocked || state.chatBlocked);
  chatInput.disabled = disabled;
  chatSendBtn.disabled = disabled;

  if (state.chatLocked) {
    chatNotice.textContent = 'Global Chat is currently paused by an admin.';
    chatNotice.classList.remove('hidden');
    chatInput.placeholder = 'Chat paused by admin';
  } else if (state.chatBlocked) {
    chatNotice.textContent = 'You have been blocked from texting in Global Chat.';
    chatNotice.classList.remove('hidden');
    chatInput.placeholder = 'Blocked from chat';
  } else {
    chatNotice.classList.add('hidden');
    chatError.classList.add('hidden');
    chatInput.placeholder = 'Message everyone...';
  }
}

function renderChatModerationModal() {
  const mod = state.chatModeration;
  const locked = Boolean(mod.chatLocked);
  modChatStatusTitle.textContent = locked ? 'Global Chat is Paused' : 'Global Chat is Active';
  modChatStatusDesc.textContent = locked
    ? 'Sending messages is currently disabled for everyone.'
    : 'Everyone with a username can send messages.';
  modToggleLockBtn.textContent = locked ? 'Resume Global Chat' : 'Pause Global Chat';

  const blockedSet = new Set(
    (mod.blockedUsers || []).map((u) => String(u.key || u.username || '').toLowerCase())
  );

  // Render online users (live presence when connected, else last server snapshot)
  const wsConnected = state.ws && state.ws.readyState === WebSocket.OPEN;
  const online = wsConnected ? state.onlineUsers : (mod.onlineUsers || state.onlineUsers || []);

  modOnlineList.innerHTML = '';
  if (online.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'mod-empty';
    empty.textContent = 'No users online right now.';
    modOnlineList.appendChild(empty);
  } else {
    for (const user of online) {
      const row = document.createElement('div');
      row.className = 'manage-row';

      const info = document.createElement('div');
      info.className = 'manage-row-info';
      const nameEl = document.createElement('strong');
      nameEl.textContent = user;
      const isBlocked = blockedSet.has(user.toLowerCase());
      const subEl = document.createElement('span');
      subEl.textContent = isBlocked ? 'Blocked from chat' : 'Active in chat';
      info.appendChild(nameEl);
      info.appendChild(subEl);

      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = isBlocked ? 'btn-secondary' : 'btn-danger';
      actionBtn.textContent = isBlocked ? 'Unblock' : 'Block';
      actionBtn.setAttribute('aria-label', isBlocked ? `Unblock ${user}` : `Block ${user}`);
      actionBtn.addEventListener('click', () => {
        if (isBlocked) unblockChatUser(user);
        else blockChatUser(user);
      });

      row.appendChild(info);
      row.appendChild(actionBtn);
      modOnlineList.appendChild(row);
    }
  }

  // Render blocked users
  modBlockedList.innerHTML = '';
  const blocked = Array.isArray(mod.blockedUsers) ? mod.blockedUsers : [];
  if (blocked.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'mod-empty';
    empty.textContent = 'No blocked usernames.';
    modBlockedList.appendChild(empty);
  } else {
    for (const entry of blocked) {
      const displayName = entry.username || entry.key;
      const row = document.createElement('div');
      row.className = 'manage-row';

      const info = document.createElement('div');
      info.className = 'manage-row-info';
      const nameEl = document.createElement('strong');
      nameEl.textContent = displayName;
      const subEl = document.createElement('span');
      subEl.textContent = 'Blocked from sending chat messages';
      info.appendChild(nameEl);
      info.appendChild(subEl);

      const unblockBtn = document.createElement('button');
      unblockBtn.type = 'button';
      unblockBtn.className = 'btn-secondary';
      unblockBtn.textContent = 'Unblock';
      unblockBtn.setAttribute('aria-label', `Unblock ${displayName}`);
      unblockBtn.addEventListener('click', () => unblockChatUser(displayName));

      row.appendChild(info);
      row.appendChild(unblockBtn);
      modBlockedList.appendChild(row);
    }
  }
}

async function openChatModerationModal() {
  if (!state.adminToken) {
    openPasscodeModal();
    return;
  }
  blockFormError.classList.add('hidden');
  try {
    const res = await fetch('/api/admin/chat-moderation', {
      headers: getAdminHeaders(),
    });
    if (res.status === 401) {
      state.adminToken = null;
      syncAdminMenuUI();
      openPasscodeModal();
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      blockFormError.textContent = data.error || 'Could not load chat moderation settings.';
      blockFormError.classList.remove('hidden');
      return;
    }
    state.chatModeration = await res.json();
    renderChatModerationModal();
    chatModDialog.showModal();
  } catch {
    blockFormError.textContent = 'Network error loading chat moderation.';
    blockFormError.classList.remove('hidden');
  }
}

async function setGlobalChatLocked(locked) {
  if (!state.adminToken) return;
  blockFormError.classList.add('hidden');
  try {
    const res = await fetch('/api/admin/chat-moderation/lock', {
      method: 'POST',
      headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ locked }),
    });
    if (res.status === 401) {
      state.adminToken = null;
      syncAdminMenuUI();
      openPasscodeModal();
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      blockFormError.textContent = data.error || 'Could not update Global Chat state.';
      blockFormError.classList.remove('hidden');
      return;
    }
    state.chatModeration = await res.json();
    renderChatModerationModal();
  } catch {
    blockFormError.textContent = 'Network error updating Global Chat state.';
    blockFormError.classList.remove('hidden');
  }
}

async function blockChatUser(username) {
  if (!state.adminToken) return;
  blockFormError.classList.add('hidden');
  try {
    const res = await fetch('/api/admin/chat-moderation/block', {
      method: 'POST',
      headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ username }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      state.adminToken = null;
      syncAdminMenuUI();
      openPasscodeModal();
      return;
    }
    if (!res.ok) {
      blockFormError.textContent = data.error || 'Could not block user.';
      blockFormError.classList.remove('hidden');
      return;
    }
    state.chatModeration = data;
    blockUsernameInput.value = '';
    renderChatModerationModal();
  } catch {
    blockFormError.textContent = 'Network error blocking user.';
    blockFormError.classList.remove('hidden');
  }
}

async function unblockChatUser(username) {
  if (!state.adminToken) return;
  blockFormError.classList.add('hidden');
  try {
    const res = await fetch(`/api/admin/chat-moderation/block/${encodeURIComponent(username)}`, {
      method: 'DELETE',
      headers: getAdminHeaders(),
    });
    if (res.status === 401) {
      state.adminToken = null;
      syncAdminMenuUI();
      openPasscodeModal();
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      blockFormError.textContent = data.error || 'Could not unblock user.';
      blockFormError.classList.remove('hidden');
      return;
    }
    state.chatModeration = await res.json();
    renderChatModerationModal();
  } catch {
    blockFormError.textContent = 'Network error unblocking user.';
    blockFormError.classList.remove('hidden');
  }
}

function applyChatDockPosition(left, top, persist = true) {
  const rect = chatDock.getBoundingClientRect();
  const clamped = clampDockPosition({
    left,
    top,
    dockWidth: rect.width || chatDock.offsetWidth,
    dockHeight: rect.height || chatDock.offsetHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    margin: 12,
  });

  state.chatPos = clamped;
  chatDock.style.left = `${clamped.left}px`;
  chatDock.style.top = `${clamped.top}px`;
  chatDock.style.right = 'auto';
  chatDock.style.bottom = 'auto';

  if (persist) {
    try {
      localStorage.setItem(CHAT_POS_KEY, JSON.stringify(clamped));
    } catch {
      // Ignore storage quota issues
    }
  }
}

function wireChatDragging(handleEl, { ignoreSelector = null, suppressToggleOnDrag = false } = {}) {
  let dragState = null;

  handleEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (ignoreSelector && e.target.closest(ignoreSelector)) return;

    const rect = chatDock.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: rect.left,
      startTop: rect.top,
      moved: false,
    };
    handleEl.setPointerCapture?.(e.pointerId);
  });

  handleEl.addEventListener('pointermove', (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && isDragDistance(dx, dy)) {
      dragState.moved = true;
      chatDock.classList.add('is-dragging');
    }
    if (dragState.moved) {
      applyChatDockPosition(dragState.startLeft + dx, dragState.startTop + dy, false);
    }
  });

  const endDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const wasMoved = dragState.moved;
    dragState = null;
    chatDock.classList.remove('is-dragging');
    handleEl.releasePointerCapture?.(e.pointerId);

    if (wasMoved) {
      if (suppressToggleOnDrag) {
        state.suppressChatToggleClick = true;
        setTimeout(() => {
          state.suppressChatToggleClick = false;
        }, 50);
      }
      const rect = chatDock.getBoundingClientRect();
      applyChatDockPosition(rect.left, rect.top, true);
    }
  };

  handleEl.addEventListener('pointerup', endDrag);
  handleEl.addEventListener('pointercancel', endDrag);
}

function setChatOpen(open) {
  state.chatOpen = open;
  chatDrawer.classList.toggle('hidden', !open);
  chatToggleBtn.classList.toggle('hidden', open);
  chatToggleBtn.setAttribute('aria-expanded', String(open));
  if (state.chatPos) {
    applyChatDockPosition(state.chatPos.left, state.chatPos.top, false);
  }
  if (open) {
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    chatInput.focus();
  }
}

function connectWebSocket() {
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  state.ws = ws;

  ws.addEventListener('open', () => {
    if (state.username) {
      ws.send(JSON.stringify({ type: 'user:identify', username: state.username }));
    }
  });

  ws.addEventListener('message', (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }

    if (payload?.type === 'chat:history' && Array.isArray(payload.messages)) {
      for (const m of payload.messages) {
        appendChatMessage(m);
      }
    } else if (payload?.type === 'chat:message' && payload.message) {
      chatError.classList.add('hidden');
      appendChatMessage(payload.message);
    } else if (payload?.type === 'presence:update' && Array.isArray(payload.users)) {
      state.onlineUsers = payload.users;
      state.chatModeration.onlineUsers = payload.users;
      updatePresenceDisplay();
      if (chatModDialog.open) renderChatModerationModal();
    } else if (payload?.type === 'chat:status') {
      state.chatLocked = Boolean(payload.chatLocked);
      state.chatBlocked = Boolean(payload.isBlocked);
      syncChatInputAvailability();
      if (chatModDialog.open) {
        state.chatModeration.chatLocked = state.chatLocked;
        renderChatModerationModal();
      }
    } else if (payload?.type === 'chat:cleared') {
      state.chatMessages = [];
      state.chatIds = new Set();
      renderChatMessages();
    } else if (payload?.type === 'games:updated' && Array.isArray(payload.games)) {
      state.games = payload.games;
      renderCatalog();
      if (manageDialog.open) renderManageList();
    } else if (payload?.type === 'chat:error' && payload.error) {
      chatError.textContent = payload.error;
      chatError.classList.remove('hidden');
    }
  });

  ws.addEventListener('close', () => {
    state.ws = null;
    state.reconnectTimer = setTimeout(connectWebSocket, 2000);
  });
}

function openUsernamePrompt(allowClose = false) {
  usernameFormError.classList.add('hidden');
  usernameGateInput.value = state.username || '';
  closeUsernameBtn.classList.toggle('hidden', !allowClose);
  if (!usernameDialog.open) {
    usernameDialog.showModal();
  }
  usernameGateInput.focus();
}

function wireEvents() {
  document.getElementById('brand-home').addEventListener('click', (e) => {
    e.preventDefault();
    state.query = '';
    searchInput.value = '';
    setActiveCategory('All');
    if (state.activeGameId) closePlayer();
  });

  document.querySelectorAll('[data-category]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveCategory(btn.dataset.category));
  });

  searchInput.addEventListener('input', (e) => {
    state.query = e.target.value;
    renderCatalog();
  });

  sortSelect.addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderCatalog();
  });

  resetFiltersBtn.addEventListener('click', () => {
    state.query = '';
    searchInput.value = '';
    setActiveCategory('All');
  });

  heroPlayBtn.addEventListener('click', () => {
    const featured = state.games.find((g) => g.id === 'ghost-ops') || state.games[0];
    if (featured) launchGame(featured.id);
  });

  document.querySelectorAll('[data-launch-game]').forEach((card) => {
    card.addEventListener('click', () => {
      if (card.dataset.launchGame) launchGame(card.dataset.launchGame);
    });
  });

  document.querySelectorAll('.hero-backdrop-img, .spotlight-card img').forEach((img) => {
    img.addEventListener('error', () => {
      img.style.display = 'none';
    });
  });

  // Dropdown menu wiring
  optionsMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMenuOpen(optionsMenu.classList.contains('hidden'));
  });

  document.addEventListener('click', (e) => {
    if (!optionsMenu.classList.contains('hidden') && !e.target.closest('.dropdown-wrap')) {
      setMenuOpen(false);
    }
  });

  document.getElementById('menu-change-user-btn').addEventListener('click', () => {
    setMenuOpen(false);
    openUsernamePrompt(true);
  });

  document.getElementById('menu-chat-btn').addEventListener('click', () => {
    setMenuOpen(false);
    setChatOpen(true);
  });

  menuAdminUnlockBtn.addEventListener('click', () => {
    setMenuOpen(false);
    openPasscodeModal();
  });

  document.getElementById('menu-add-game-btn').addEventListener('click', () => {
    setMenuOpen(false);
    openAddOrEditDialog(null);
  });

  document.getElementById('menu-manage-games-btn').addEventListener('click', () => {
    setMenuOpen(false);
    if (!state.adminToken) {
      openPasscodeModal();
      return;
    }
    renderManageList();
    manageDialog.showModal();
  });

  document.getElementById('menu-json-btn').addEventListener('click', () => {
    setMenuOpen(false);
    openJsonModal(null);
  });

  document.getElementById('menu-chat-mod-btn').addEventListener('click', () => {
    setMenuOpen(false);
    openChatModerationModal();
  });

  document.getElementById('menu-admin-lock-btn').addEventListener('click', () => {
    const tokenToRevoke = state.adminToken;
    state.adminToken = null;
    syncAdminMenuUI();
    setMenuOpen(false);
    if (tokenToRevoke) {
      fetch('/api/admin/logout', {
        method: 'POST',
        headers: {
          'X-Device-Id': getDeviceId(),
          Authorization: `Bearer ${tokenToRevoke}`,
        },
      }).catch(() => {});
    }
  });

  // Username gate dialog (prevent Escape when initial setup is mandatory)
  usernameDialog.addEventListener('cancel', (e) => {
    if (!state.username) {
      e.preventDefault();
    }
  });
  closeUsernameBtn.addEventListener('click', () => {
    if (state.username) usernameDialog.close();
  });
  usernameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = usernameGateInput.value.trim();
    if (raw.length < 2 || raw.length > 20 || !/^[A-Za-z0-9 _.-]+$/.test(raw)) {
      usernameFormError.textContent =
        'Enter 2–20 characters using letters, numbers, spaces, dots, underscores, or hyphens.';
      usernameFormError.classList.remove('hidden');
      return;
    }
    saveUsername(raw);
    usernameDialog.close();
    updatePresenceDisplay();
    renderChatMessages();
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'user:identify', username: raw }));
    }
  });

  // Passcode dialog
  document.getElementById('close-passcode-btn').addEventListener('click', () => passcodeDialog.close());
  document.getElementById('cancel-passcode-btn').addEventListener('click', () => passcodeDialog.close());
  passcodeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    passcodeFormError.classList.add('hidden');
    const passcode = passcodeInput.value;
    if (!passcode || (!state.adminStatus.configured && passcode.trim().length < 4)) {
      passcodeFormError.textContent = state.adminStatus.configured
        ? 'Enter the admin passcode.'
        : 'Choose a passcode of at least 4 characters.';
      passcodeFormError.classList.remove('hidden');
      return;
    }

    const endpoint = state.adminStatus.configured ? '/api/admin/login' : '/api/admin/setup';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        passcodeFormError.textContent = data.error || 'Authentication failed.';
        passcodeFormError.classList.remove('hidden');
        return;
      }

      state.adminToken = data.token;
      state.adminStatus = { configured: true, source: data.source || state.adminStatus.source, authenticated: true };
      syncAdminMenuUI();
      passcodeDialog.close();
      setMenuOpen(true);
    } catch {
      passcodeFormError.textContent = 'Network error. Please try again.';
      passcodeFormError.classList.remove('hidden');
    }
  });

  // Chat controls & dragging
  wireChatDragging(chatToggleBtn, { suppressToggleOnDrag: true });
  wireChatDragging(chatHead, { ignoreSelector: '#chat-close-btn' });

  chatToggleBtn.addEventListener('click', () => {
    if (state.suppressChatToggleClick) {
      state.suppressChatToggleClick = false;
      return;
    }
    setChatOpen(!state.chatOpen);
  });
  chatCloseBtn.addEventListener('click', () => setChatOpen(false));
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    chatError.classList.add('hidden');
    if (state.chatLocked || state.chatBlocked) {
      syncChatInputAvailability();
      return;
    }
    const text = chatInput.value.trim();
    if (!text) {
      chatError.textContent = 'Type a message before sending.';
      chatError.classList.remove('hidden');
      return;
    }
    if (!state.username) {
      openUsernamePrompt(false);
      return;
    }
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      chatError.textContent = 'Reconnecting to chat server...';
      chatError.classList.remove('hidden');
      return;
    }
    state.ws.send(JSON.stringify({ type: 'chat:send', text }));
    chatInput.value = '';
  });

  // Player controls
  closePlayerBtn.addEventListener('click', closePlayer);
  playerFavBtn.addEventListener('click', () => {
    if (state.activeGameId) toggleFavorite(state.activeGameId);
  });
  playerReloadBtn.addEventListener('click', () => {
    const game = state.games.find((g) => g.id === state.activeGameId);
    if (game) mountGameIframe(game);
  });
  playerFullscreenBtn.addEventListener('click', () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (iframeShell.requestFullscreen) {
      iframeShell.requestFullscreen().catch(() => {});
    }
  });
  playerJsonBtn.addEventListener('click', () => openJsonModal(state.activeGameId));

  // Add / Edit Game Dialog (server-persisted, Bearer-protected)
  document.getElementById('close-add-btn').addEventListener('click', () => addDialog.close());
  document.getElementById('cancel-add-btn').addEventListener('click', () => addDialog.close());

  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    addFormError.classList.add('hidden');
    if (!state.adminToken) {
      addDialog.close();
      openPasscodeModal();
      return;
    }

    const editId = editGameIdInput.value.trim();
    const payload = {
      title: gameTitleInput.value,
      category: gameCategoryInput.value,
      iframeInput: gameIframeInput.value,
      controls: gameControlsInput.value,
      description: gameDescInput.value,
    };

    const url = editId ? `/api/games/${encodeURIComponent(editId)}` : '/api/games';
    const method = editId ? 'PUT' : 'POST';

    try {
      const res = await fetch(url, {
        method,
        headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        state.adminToken = null;
        syncAdminMenuUI();
        openPasscodeModal();
        return;
      }
      if (!res.ok) {
        addFormError.textContent = data.error || 'Could not save game.';
        addFormError.classList.remove('hidden');
        return;
      }

      if (editId) {
        state.games = state.games.map((g) => (g.id === editId ? data : g));
      } else if (state.games.some((g) => g.id === data.id)) {
        state.games = state.games.map((g) => (g.id === data.id ? data : g));
      } else {
        state.games = [...state.games, data];
      }
      renderCatalog();
      addDialog.close();
    } catch {
      addFormError.textContent = 'Network error saving game.';
      addFormError.classList.remove('hidden');
    }
  });

  // Manage Dialog
  document.getElementById('close-manage-btn').addEventListener('click', () => manageDialog.close());
  document.getElementById('manage-new-btn').addEventListener('click', () => {
    manageDialog.close();
    openAddOrEditDialog(null);
  });

  // JSON Viewer Dialog (Admin Only)
  footerJsonBtn.addEventListener('click', () => openJsonModal(null));
  document.getElementById('close-json-btn').addEventListener('click', () => jsonDialog.close());

  // Chat Moderation Dialog (Admin Only)
  document.getElementById('close-chat-mod-btn').addEventListener('click', () => chatModDialog.close());
  modToggleLockBtn.addEventListener('click', () => {
    setGlobalChatLocked(!state.chatModeration.chatLocked);
  });
  modClearChatBtn.addEventListener('click', async () => {
    if (!state.adminToken) return;
    blockFormError.classList.add('hidden');
    try {
      const res = await fetch('/api/chat', {
        method: 'DELETE',
        headers: getAdminHeaders(),
      });
      if (res.status === 401) {
        state.adminToken = null;
        syncAdminMenuUI();
        openPasscodeModal();
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        blockFormError.textContent = data.error || 'Could not clear chat messages.';
        blockFormError.classList.remove('hidden');
      }
    } catch {
      blockFormError.textContent = 'Network error clearing chat messages.';
      blockFormError.classList.remove('hidden');
    }
  });
  blockUserForm.addEventListener('submit', (e) => {
    e.preventDefault();
    blockChatUser(blockUsernameInput.value);
  });

  copyJsonBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(jsonViewer.textContent);
      copyJsonBtn.textContent = 'Copied';
      setTimeout(() => {
        copyJsonBtn.textContent = 'Copy JSON';
      }, 1500);
    } catch {
      copyJsonBtn.textContent = 'Copy Failed';
    }
  });

  downloadJsonBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.games, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'games.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!optionsMenu.classList.contains('hidden')) {
        setMenuOpen(false);
      } else if (state.activeGameId && !jsonDialog.open) {
        closePlayer();
      }
    }
  });
  window.addEventListener('resize', () => {
    if (state.chatPos) {
      applyChatDockPosition(state.chatPos.left, state.chatPos.top, false);
    }
  });
}

async function loadGamesCatalog() {
  const isGithubPages = window.location.hostname.endsWith('.github.io');
  if (!isGithubPages) {
    try {
      const res = await fetch('./api/games');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          state.games = data;
          state.backendAvailable = true;
          state.gamesBase = './';
          return;
        }
      }
    } catch {
      // Fall back to static JSON catalog
    }
  }

  state.backendAvailable = false;

  for (const candidate of [
    { url: './games.json', base: './' },
    { url: './public/games.json', base: './public/' },
  ]) {
    try {
      const res = await fetch(candidate.url);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          state.games = data;
          state.gamesBase = candidate.base;
          return;
        }
      }
    } catch {
      // Try next static catalog path
    }
  }

  state.games = [];
}

async function init() {
  loadStoredState();
  menuUsernameDisplay.textContent = state.username || 'Guest';
  wireEvents();
  syncAdminMenuUI();

  await loadGamesCatalog();

  renderCatalog();
  renderChatMessages();
  updatePresenceDisplay();
  syncChatInputAvailability();
  if (state.chatPos) {
    applyChatDockPosition(state.chatPos.left, state.chatPos.top, false);
  }
  if (state.backendAvailable) {
    fetchAdminStatus();
    connectWebSocket();
  }

  if (!state.username) {
    openUsernamePrompt(false);
  }

  const params = new URLSearchParams(window.location.search);
  const requestedGame = params.get('game');
  if (requestedGame) {
    launchGame(requestedGame);
  } else if (params.get('autostart') === '1' && state.games[0]) {
    launchGame(state.games[0].id);
  }
}

init();
