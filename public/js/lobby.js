// lobby.js — index.html logic

const HEROES = [
  { id: 'thor',    name: 'Thor',         myth: 'Norse',    icon: '⚡' },
  { id: 'osiris',  name: 'Osiris',       myth: 'Egyptian', icon: '🪬' },
  { id: 'quetzal', name: 'Quetzalcoatl', myth: 'Aztec',    icon: '🐍' },
  { id: 'ares',    name: 'Ares',         myth: 'Greek',    icon: '🗡️' },
  { id: 'izanagi', name: 'Izanagi',      myth: 'Japanese', icon: '🌊' },
  { id: 'odin',    name: 'Odin',         myth: 'Norse',    icon: '🔵' }
];

let selectedHero = null;
let isHost = false;

const socket = io();

// --- Render hero picker ---
function renderHeroes() {
  const grid = document.getElementById('hero-grid');
  grid.innerHTML = '';
  HEROES.forEach(h => {
    const div = document.createElement('div');
    div.className = 'hero-card';
    div.dataset.id = h.id;
    div.innerHTML = `
      <span class="hero-icon">${h.icon}</span>
      <div class="hero-name">${h.name}</div>
      <div class="hero-myth">${h.myth}</div>
    `;
    div.addEventListener('click', () => selectHero(h.id));
    grid.appendChild(div);
  });
}

function selectHero(id) {
  selectedHero = id;
  document.querySelectorAll('.hero-card').forEach(el => {
    el.classList.toggle('selected', el.dataset.id === id);
  });
}

function getInputs() {
  const name = document.getElementById('input-name').value.trim();
  if (!name) { showError('Please enter your name.'); return null; }
  if (!selectedHero) { showError('Please select a hero.'); return null; }
  return { name, hero: selectedHero };
}

function showError(msg) {
  const box = document.getElementById('error-box');
  if (!box) return;
  box.textContent = msg;
  box.classList.remove('hidden');
  setTimeout(() => box.classList.add('hidden'), 3000);
}

document.getElementById('btn-create').addEventListener('click', () => {
  const inputs = getInputs();
  if (!inputs) return;
  isHost = true;
  socket.emit('create_room', inputs);
});

document.getElementById('btn-join').addEventListener('click', () => {
  const inputs = getInputs();
  if (!inputs) return;
  const code = document.getElementById('input-code').value.trim().toUpperCase();
  if (code.length !== 4) { showError('Room code must be 4 characters.'); return; }
  socket.emit('join_room', { ...inputs, code });
});

document.getElementById('btn-start').addEventListener('click', () => {
  socket.emit('start_game');
});

socket.on('room_joined', ({ code, playerId }) => {
  // Save to sessionStorage so game.html can rejoin the same room
  sessionStorage.setItem('playerId', playerId);
  sessionStorage.setItem('roomCode', code);

  State.playerId = playerId;
  State.roomCode = code;

  document.getElementById('room-code-display').textContent = code;
  document.getElementById('setup-section').classList.add('hidden');
  document.getElementById('waiting-section').classList.remove('hidden');
  document.getElementById('btn-start').style.display = isHost ? 'block' : 'none';
});

socket.on('game_state', (state) => {
  State.set(state);

  const list = document.getElementById('player-list');
  list.innerHTML = '';
  Object.values(state.players).forEach(p => {
    const hero = HEROES.find(h => h.id === p.hero);
    const row = document.createElement('div');
    row.className = 'player-row';
    row.innerHTML = `
      <span class="dot"></span>
      <span class="pname">${p.name}</span>
      <span class="phero">${hero ? hero.icon + ' ' + hero.name : p.hero}</span>
    `;
    list.appendChild(row);
  });

  if (state.phase !== 'lobby') {
    sessionStorage.setItem('playerId', State.playerId);
    sessionStorage.setItem('roomCode', State.roomCode);
    window.location.href = '/game.html';
  }
});

socket.on('error_msg', (msg) => showError(msg));

function copyRoomCode() {
  const code = document.getElementById('room-code-display').textContent;
  if (!code) return;
  navigator.clipboard.writeText(code).then(() => showSuccess('Kode disalin! ✓')).catch(() => {});
}

function showSuccess(msg) {
  const box = document.getElementById('error-box');
  if (!box) return;
  box.textContent = msg;
  box.style.background = 'rgba(30,80,160,0.18)';
  box.style.borderColor = '#4a90d9';
  box.style.color = '#7ec8ff';
  box.classList.remove('hidden');
  clearTimeout(box._hideTimer);
  box._hideTimer = setTimeout(() => {
    box.classList.add('hidden');
    box.style.background = '';
    box.style.borderColor = '';
    box.style.color = '';
  }, 2500);
}

function pasteRoomCode() {
  navigator.clipboard.readText().then(text => {
    const code = text.trim().toUpperCase().substring(0, 4);
    document.getElementById('input-code').value = code;
  }).catch(() => showError('Tidak bisa akses clipboard.'));
}

renderHeroes();
