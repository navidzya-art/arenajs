// socket.js — Socket.io events untuk game.html

const socket = io();

const savedPlayerId = sessionStorage.getItem('playerId');
const savedRoomCode = sessionStorage.getItem('roomCode');

if (!savedPlayerId || !savedRoomCode) {
  window.location.href = '/';
}

State.playerId = savedPlayerId;
State.roomCode = savedRoomCode;

socket.on('disconnect', () => {
  const el = document.getElementById('reconnect-overlay');
  if (el) { el.classList.remove('hidden'); el.style.display = 'flex'; }
});

socket.on('connect', () => {
  const el = document.getElementById('reconnect-overlay');
  if (el) { el.classList.add('hidden'); el.style.display = ''; }
  socket.emit('rejoin_room', {
    code: sessionStorage.getItem('roomCode') || savedRoomCode,
    oldPlayerId: sessionStorage.getItem('playerId') || savedPlayerId
  });
});

socket.on('rejoined', ({ playerId }) => {
  State.playerId = playerId;
  sessionStorage.setItem('playerId', playerId);
});

socket.on('game_state', (state) => {
  State.set(state);
  renderGame();
});

socket.on('bidding_tick', ({ timeLeft }) => {
  const el = document.getElementById('bid-timer-num');
  const fill = document.getElementById('bid-timer-bar-fill');
  if (el) el.textContent = timeLeft;
  if (fill) fill.style.width = Math.round((timeLeft / 15) * 100) + '%';
});

socket.on('error_msg', (msg) => {
  console.error('Server error:', msg);
  showToast(msg);
});

function showToast(msg) {
  let toast = document.getElementById('error-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'error-toast';
    toast.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:rgba(180,40,40,0.95);color:#fff;padding:10px 20px;border-radius:8px;font-family:var(--font-body,sans-serif);font-size:14px;z-index:999;pointer-events:none;transition:opacity 0.4s;';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.opacity = '1';
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => { toast.style.opacity = '0'; }, 3000);
}

socket.on('game_over', ({ winner }) => {
  const overlay = document.getElementById('gameover-overlay');
  const word    = document.getElementById('gameover-word');
  const sub     = document.getElementById('gameover-sub');
  const art     = document.getElementById('gameover-art');
  if (!overlay) return;

  const isWinner = winner && winner.id === State.playerId;
  if (art) art.src = isWinner ? 'art/gameover-victory.svg' : 'art/gameover-defeat.svg';
  if (word) { word.textContent = isWinner ? 'Victory' : 'Defeat'; word.style.color = isWinner ? 'var(--gold-light)' : 'var(--red-light)'; }
  if (sub)  sub.textContent = winner ? `${winner.name} is the last warrior standing!` : 'All warriors have fallen.';
  overlay.classList.remove('hidden');
  overlay.style.display = 'flex';
});

// --- Actions ---

function rollDice() {
  socket.emit('roll_dice');
}

function endTurn() {
  socket.emit('end_turn');
}

function movePlayer(q, r) {
  socket.emit('player_move', { q, r });
}

function placeHero(q, r) {
  socket.emit('place_hero', { q, r });
}

function attackTarget(targetId) {
  socket.emit('player_attack', { targetId });
}

function spellTarget(targetId) {
  socket.emit('player_spell', { targetId });
}
