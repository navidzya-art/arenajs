const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
app.use(express.static('public'));

const rooms = new Map();
const disconnectTimers = new Map();
const biddingTimers = new Map();

// ===== Equipment Cards (loaded from public/data/cards.json) =====
// category "pet" maps to slot "movement", "armor" maps to slot "shield"
const CATEGORY_TO_SLOT = { weapon: 'weapon', pet: 'movement', armor: 'shield', spell: 'spell' };

const _rawCards = require('./public/data/cards.json').cards;
const ALL_CARDS = _rawCards.map((c, i) => ({ ...c, id: String(i), slot: CATEGORY_TO_SLOT[c.category] || c.category }));

// Returns 1 random card per category (4 total) for a bidding round
function pickBiddingCards() {
  const result = [];
  ['weapon', 'pet', 'armor', 'spell'].forEach(cat => {
    const pool = ALL_CARDS.filter(c => c.category === cat);
    if (pool.length > 0) result.push(pool[Math.floor(Math.random() * pool.length)]);
  });
  return result;
}

const BID_SECONDS = 45;
const BID_CATEGORIES = ['weapon', 'pet', 'armor', 'spell'];
const MAX_HP = 30;

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
}

// ===== Hex Grid Helpers (axial coordinates, pointy-top) =====
const HEX_DIRS = [[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]];

function hexNeighbors(q, r) {
  return HEX_DIRS.map(([dq, dr]) => ({ q: q + dq, r: r + dr }));
}

function hexDistance(q1, r1, q2, r2) {
  return (Math.abs(q1 - q2) + Math.abs(q1 + r1 - q2 - r2) + Math.abs(r1 - r2)) / 2;
}

function getTile(board, q, r) {
  return board.tiles.find(t => t.q === q && t.r === r) || null;
}

function isEdgeTile(board, q, r) {
  return hexNeighbors(q, r).some(n => !getTile(board, n.q, n.r));
}

function hasLineOfSight(board, q1, r1, q2, r2) {
  const dist = hexDistance(q1, r1, q2, r2);
  if (dist <= 1) return true;
  for (let i = 1; i < dist; i++) {
    const t = i / dist;
    const lq = q1 + (q2 - q1) * t;
    const lr = r1 + (r2 - r1) * t;
    const ls = -lq - lr;
    let rq = Math.round(lq), rr = Math.round(lr), rs = Math.round(ls);
    const dq = Math.abs(rq - lq), dr = Math.abs(rr - lr), ds = Math.abs(rs - ls);
    if (dq > dr && dq > ds) rq = -rr - rs;
    else if (dr > ds) rr = -rq - rs;
    const tile = getTile(board, rq, rr);
    if (!tile || tile.type === 'pillar') return false;
  }
  return true;
}

// ===== Pentagon Board =====
// Shape: r>=-3, r<=3, q>=-3, q<=3, q+r>=-3
// Five corners: (0,-3), (3,-3), (3,3), (-3,3), (-3,0)
function makeBoardState() {
  const tiles = [];
  for (let r = -3; r <= 3; r++) {
    const qMin = Math.max(-3, -3 - r);
    for (let q = qMin; q <= 3; q++) {
      tiles.push({ q, r, type: 'normal', occupant: null });
    }
  }

  const set = (q, r, type, extra) => {
    const t = getTile({ tiles }, q, r);
    if (t) { t.type = type; if (extra) Object.assign(t, extra); }
  };

  // Pillars
  [[0,0],[2,-2],[-1,2],[1,1],[-2,1]].forEach(([q,r]) => set(q, r, 'pillar'));
  // Traps
  [[2,1],[-1,-2],[1,-3],[3,1]].forEach(([q,r]) => set(q, r, 'trap'));
  // Fountains (5 HP each)
  [[-2,0],[2,-1]].forEach(([q,r]) => set(q, r, 'fountain', { fountainHp: 5 }));

  return { tiles };
}

// ===== Helpers =====
function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? makeRoomCode() : code;
}

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makePlayer(id, name, hero) {
  return {
    id, name, hero,
    hp: MAX_HP,
    position: null,
    exhaustion: 0,
    shieldHp: 0,
    movesRemaining: 0,
    cards: { weapon: null, movement: null, shield: null, spell: null },
    dice: [],
    bidSubmitted: false,
    alive: true,
    connected: true
  };
}

function makeGameState(players) {
  return {
    phase: 'lobby',
    turn: null,
    round: 0,
    players: Object.fromEntries(players.map(p => [p.id, p])),
    turnOrder: players.map(p => p.id),
    board: makeBoardState(),
    bidding: {
      currentCards: [],
      categoryIndex: 0,
      bids: {},
      rebidPlayerIds: null,
      timeLeft: 0,
      resolved: false
    },
    placement: { placed: [] },
    winner: null,
    log: []
  };
}

function broadcastRoom(code) {
  const room = rooms.get(code);
  if (room) io.to(code).emit('game_state', room.gameState);
}

// ===== Bidding (one category at a time) =====
function startBidding(code) {
  const room = rooms.get(code);
  if (!room) return;
  const state = room.gameState;
  state.phase = 'bidding';
  state.bidding.categoryIndex = 0;
  state.log.push('Bidding phase dimulai! 4 ronde, satu kartu per kategori.');
  broadcastRoom(code);
  startBiddingRound(code);
}

// options.rebidPlayerIds: array of player IDs who must bid (others auto-pass)
// options.cards: pre-chosen card list (skip drawing new ones)
function startBiddingRound(code, options) {
  const room = rooms.get(code);
  if (!room) return;
  const state = room.gameState;

  const rebidPlayerIds = (options && options.rebidPlayerIds) || null;
  let cards;
  if (options && options.cards) {
    cards = options.cards;
  } else {
    const cat = BID_CATEGORIES[state.bidding.categoryIndex];
    const pool = ALL_CARDS.filter(c => c.category === cat);
    cards = shuffleArray([...pool]).slice(0, Math.min(5, pool.length));
  }

  state.bidding.currentCards = cards;
  state.bidding.bids = {};
  state.bidding.timeLeft = BID_SECONDS;
  state.bidding.resolved = false;
  state.bidding.rebidPlayerIds = rebidPlayerIds;

  Object.values(state.players).forEach(p => {
    if (rebidPlayerIds) {
      // Non-rebid players are pre-submitted with 0 bid
      p.bidSubmitted = !rebidPlayerIds.includes(p.id) || !p.alive;
      if (p.bidSubmitted) state.bidding.bids[p.id] = { amount: 0, cardIdx: null };
    } else {
      p.bidSubmitted = false;
    }
  });

  if (rebidPlayerIds) {
    const names = rebidPlayerIds.map(id => state.players[id] ? state.players[id].name : id).join(', ');
    state.log.push(`Re-bid! ${names} pilih dari kartu tersisa: ${cards.map(c => c.name).join(', ')}`);
  } else {
    const cat = BID_CATEGORIES[state.bidding.categoryIndex];
    state.log.push(`Ronde ${state.bidding.categoryIndex + 1}/4 — ${capitalize(cat)}: ${cards.map(c => c.name).join(', ')}`);
  }
  broadcastRoom(code);

  let secondsLeft = BID_SECONDS;
  const interval = setInterval(() => {
    const r = rooms.get(code);
    if (!r || r.gameState.bidding.resolved) { clearInterval(interval); return; }
    secondsLeft--;
    r.gameState.bidding.timeLeft = secondsLeft;
    io.to(code).emit('bidding_tick', { timeLeft: secondsLeft });
    if (secondsLeft <= 0) { clearInterval(interval); resolveBiddingRound(code); }
  }, 1000);

  biddingTimers.set(code, interval);
}

function resolveBiddingRound(code) {
  const room = rooms.get(code);
  if (!room) return;
  const state = room.gameState;
  if (state.bidding.resolved) return;
  state.bidding.resolved = true;

  if (biddingTimers.has(code)) {
    clearInterval(biddingTimers.get(code));
    biddingTimers.delete(code);
  }

  const cards = state.bidding.currentCards;
  const bids = state.bidding.bids;
  const players = state.players;

  // All-pay: deduct HP from everyone who bid > 0
  Object.entries(bids).forEach(([pid, bid]) => {
    const p = players[pid];
    if (p && p.alive && bid.amount > 0) p.hp = Math.max(0, p.hp - bid.amount);
  });

  // Eliminate players who hit 0 HP
  Object.keys(players).forEach(pid => {
    const p = players[pid];
    if (p && p.alive && p.hp <= 0) eliminatePlayer(code, pid, '(HP habis saat bidding)');
  });
  if (state.phase === 'gameover') return;

  // Group bids by which card index each player chose (include 0-bids that picked a card)
  const byCard = {};
  Object.entries(bids).forEach(([pid, bid]) => {
    if (!bid || bid.cardIdx === null || bid.cardIdx === undefined) return;
    const p = players[pid];
    if (!p || !p.alive) return;
    if (!byCard[bid.cardIdx]) byCard[bid.cardIdx] = [];
    byCard[bid.cardIdx].push({ pid, amount: bid.amount });
  });

  const awardedIndices = new Set();
  const failedBidders = new Set();

  Object.entries(byCard).forEach(([idxStr, bidders]) => {
    const idx = parseInt(idxStr);
    const card = cards[idx];
    if (!card) return;

    const positiveBidders = bidders.filter(b => b.amount > 0);
    const zeroBidders    = bidders.filter(b => b.amount === 0);

    if (positiveBidders.length === 0 && zeroBidders.length > 0) {
      // No one paid HP — uncontested 0-bid; pick randomly if multiple zeroes
      const winnerBid = zeroBidders[Math.floor(Math.random() * zeroBidders.length)];
      const winner = players[winnerBid.pid];
      if (winner && winner.alive) {
        winner.cards[card.slot] = card;
        state.log.push(`${winner.name} mendapat ${card.name} gratis (bid 0, tidak ada pesaing)!`);
      }
      awardedIndices.add(idx);
    } else if (positiveBidders.length === 1) {
      // One paid bidder, uncontested
      const winner = players[positiveBidders[0].pid];
      if (winner && winner.alive) {
        winner.cards[card.slot] = card;
        state.log.push(`${winner.name} mendapat ${card.name} (tidak ada pesaing)!`);
      }
      awardedIndices.add(idx);
    } else {
      // Contested — highest positive bidder wins; ties broken randomly
      const maxAmt = Math.max(...positiveBidders.map(b => b.amount));
      const tied = positiveBidders.filter(b => b.amount === maxAmt);
      const winnerBid = tied[Math.floor(Math.random() * tied.length)];
      const winner = players[winnerBid.pid];
      if (winner && winner.alive) {
        winner.cards[card.slot] = card;
        state.log.push(`${winner.name} menang ${card.name} dengan bid ${maxAmt} HP!`);
      }
      awardedIndices.add(idx);
      // Losers get a re-bid on remaining cards
      positiveBidders.filter(b => b.pid !== winnerBid.pid).forEach(b => {
        if (players[b.pid] && players[b.pid].alive) failedBidders.add(b.pid);
      });
    }
  });

  const unclaimedCards = cards.filter((_, i) => !awardedIndices.has(i));
  const failedArr = [...failedBidders];

  state.bidding.rebidPlayerIds = null;

  if (failedArr.length > 0 && unclaimedCards.length > 0) {
    broadcastRoom(code);
    setTimeout(() => startBiddingRound(code, { rebidPlayerIds: failedArr, cards: unclaimedCards }), 1800);
  } else {
    if (failedArr.length > 0) state.log.push('Tidak ada kartu tersisa untuk re-bid.');
    state.bidding.categoryIndex++;
    if (state.bidding.categoryIndex < 4) {
      broadcastRoom(code);
      setTimeout(() => startBiddingRound(code), 1800);
    } else {
      broadcastRoom(code);
      setTimeout(() => startPlacement(code), 1800);
    }
  }
}

// ===== Placement =====
function startPlacement(code) {
  const room = rooms.get(code);
  if (!room) return;
  const state = room.gameState;

  state.phase = 'placement';
  state.placement.placed = [];
  state.turn = state.turnOrder[0];
  state.log.push('Fase penempatan! Letakkan hero kamu di tile pinggir board.');
  broadcastRoom(code);
}

function checkAllPlaced(code) {
  const room = rooms.get(code);
  if (!room) return;
  const state = room.gameState;
  if (state.placement.placed.length >= state.turnOrder.length) {
    state.phase = 'combat';
    state.turn = state.turnOrder[0];
    state.round = 1;
    state.log.push('Combat dimulai! Semangat, pejuang!');
    broadcastRoom(code);
  }
}

// ===== Win Condition =====
function checkWinCondition(code) {
  const room = rooms.get(code);
  if (!room) return;
  const state = room.gameState;
  if (state.phase === 'gameover') return;

  const alive = Object.values(state.players).filter(p => p.alive);
  if (alive.length <= 1) {
    state.phase = 'gameover';
    state.winner = alive.length === 1 ? alive[0] : null;
    if (state.winner) {
      state.log.push(`${state.winner.name} adalah pemenang terakhir!`);
      io.to(code).emit('game_over', { winner: state.winner });
    } else {
      state.log.push('Semua pejuang telah gugur. Tidak ada pemenang!');
      io.to(code).emit('game_over', { winner: null });
    }
    broadcastRoom(code);
  }
}

function eliminatePlayer(code, playerId, reason) {
  const room = rooms.get(code);
  if (!room) return;
  const state = room.gameState;
  const player = state.players[playerId];
  if (!player || !player.alive) return;

  player.alive = false;
  player.hp = 0;

  if (player.position) {
    const tile = getTile(state.board, player.position.q, player.position.r);
    if (tile) tile.occupant = null;
    player.position = null;
  }

  state.log.push(`${player.name} telah gugur! ${reason || ''}`);
  state.turnOrder = state.turnOrder.filter(id => id !== playerId);

  if (state.turn === playerId && state.turnOrder.length > 0) {
    state.turn = state.turnOrder[0];
  }

  checkWinCondition(code);
}

function removeDice(player, symbol, count) {
  let removed = 0;
  player.dice = player.dice.filter(d => {
    if (d === symbol && removed < count) { removed++; return false; }
    return true;
  });
  return removed === count;
}

// Damage with shield absorption. Handles elimination.
function dealDamage(state, code, targetId, amount) {
  const target = state.players[targetId];
  if (!target || !target.alive) return;
  const absorbed = Math.min(target.shieldHp || 0, amount);
  if (absorbed > 0) {
    target.shieldHp -= absorbed;
    state.log.push(`Shield ${target.name} menyerap ${absorbed} damage.`);
  }
  const remaining = amount - absorbed;
  if (remaining > 0) target.hp = Math.max(0, target.hp - remaining);
  if (target.hp <= 0) eliminatePlayer(code, targetId, '');
}

// Parse card skill text into structured effects
function parseCardEffects(skill) {
  const f = {};
  const adjM = skill.match(/attack adjacent.*?for (\d+) HP/i);
  if (adjM) { f.damage = +adjM[1]; f.needsAdjacent = true; f.needsLos = true; }
  const rngM = skill.match(/ranged attack for (\d+) HP/i);
  if (rngM) { f.damage = +rngM[1]; f.ranged = true; }
  if (!f.damage) {
    const lineM = skill.match(/straight line for (\d+) HP/i);
    if (lineM) { f.damage = +lineM[1]; f.needsAdjacent = true; f.needsLos = true; }
  }
  if (!f.damage) {
    const genM = skill.match(/attack for (\d+) HP/i);
    if (genM) f.damage = +genM[1];
  }
  if (/twice for \d+ HP each/i.test(skill)) f.attackTwice = true;
  const aoeM = skill.match(/all players take (\d+) damage/i);
  if (aoeM) f.aoeAll = +aoeM[1];
  const splashM = skill.match(/adjacent to target take (\d+) damage/i);
  if (splashM) f.splash = +splashM[1];
  const adjAllM = skill.match(/all adjacent players take (\d+) damage/i);
  if (adjAllM) f.aoeAdjacent = +adjAllM[1];
  const exhM = skill.match(/inflict (\d+) exhaust/i);
  if (exhM) f.inflictExhaust = +exhM[1];
  const healM = skill.match(/gain (\d+) HP/i);
  if (healM) f.heal = +healM[1];
  const shldM = skill.match(/gain (\d+) Shield/i);
  if (shldM) f.gainShield = +shldM[1];
  const moveM = skill.match(/move (?:up to )?(\d+) tiles?/i);
  if (moveM) f.moves = +moveM[1];
  if (/reroll all dice/i.test(skill)) f.rerollAll = true;
  if (!f.rerollAll) { const rrM = skill.match(/reroll (\d+) die/i); if (rrM) f.rerollN = +rrM[1]; }
  if (/swap position/i.test(skill)) f.swap = true;
  return f;
}

// Apply parsed card effects in the game
function applyCardEffects(code, playerId, targetId, effects) {
  const state = rooms.get(code).gameState;
  const actor = state.players[playerId];
  if (!actor || !actor.alive) return;
  const DICE_FACES = ['sword','sword','movement','movement','spell','shield'];

  if (effects.heal) {
    actor.hp = Math.min(MAX_HP, actor.hp + effects.heal);
    state.log.push(`${actor.name} pulih ${effects.heal} HP (${actor.hp} HP).`);
  }
  if (effects.gainShield) {
    actor.shieldHp = (actor.shieldHp || 0) + effects.gainShield;
    state.log.push(`${actor.name} mendapat ${effects.gainShield} Shield.`);
  }
  if (effects.rerollAll) {
    actor.dice = actor.dice.map(() => DICE_FACES[Math.floor(Math.random() * DICE_FACES.length)]);
    state.log.push(`${actor.name} reroll semua dadu: ${actor.dice.join(', ')}.`);
  } else if (effects.rerollN) {
    let n = effects.rerollN;
    actor.dice = actor.dice.map(d => n-- > 0 ? DICE_FACES[Math.floor(Math.random() * DICE_FACES.length)] : d);
    state.log.push(`${actor.name} reroll ${effects.rerollN} dadu.`);
  }
  if (effects.moves) {
    actor.movesRemaining = (actor.movesRemaining || 0) + effects.moves;
    state.log.push(`${actor.name} bisa bergerak ${effects.moves} tile lagi.`);
  }
  if (effects.aoeAll) {
    Object.values(state.players).forEach(p => {
      if (p.alive && p.id !== playerId) {
        dealDamage(state, code, p.id, effects.aoeAll);
        const cur = state.players[p.id];
        if (cur) state.log.push(`${p.name} terkena ${effects.aoeAll} damage! (${cur.hp} HP)`);
      }
    });
  }
  if (effects.aoeAdjacent && actor.position) {
    Object.values(state.players).forEach(p => {
      if (p.alive && p.id !== playerId && p.position &&
          hexDistance(actor.position.q, actor.position.r, p.position.q, p.position.r) === 1) {
        dealDamage(state, code, p.id, effects.aoeAdjacent);
        const cur = state.players[p.id];
        if (cur) state.log.push(`${p.name} terkena splash ${effects.aoeAdjacent} damage!`);
      }
    });
  }
  if (effects.damage && targetId) {
    const target = state.players[targetId];
    if (!target || !target.alive || !target.position) return;
    if (effects.needsAdjacent && actor.position &&
        hexDistance(actor.position.q, actor.position.r, target.position.q, target.position.r) !== 1) {
      state.log.push(`Target terlalu jauh untuk ${effects.needsAdjacent ? 'serangan ini' : ''}.`);
      return;
    }
    if (effects.needsLos && actor.position &&
        !hasLineOfSight(state.board, actor.position.q, actor.position.r, target.position.q, target.position.r)) {
      state.log.push(`Tidak ada line of sight ke ${target.name}.`);
      return;
    }
    dealDamage(state, code, targetId, effects.damage);
    const cur = state.players[targetId];
    if (cur) state.log.push(`${actor.name} menyerang ${target.name} ${effects.damage} damage! (${cur.hp} HP)`);
    if (effects.inflictExhaust && cur && cur.alive) {
      cur.exhaustion += effects.inflictExhaust;
      state.log.push(`${target.name} mendapat ${effects.inflictExhaust} Exhaust!`);
    }
    if (effects.attackTwice) {
      dealDamage(state, code, targetId, effects.damage);
      const cur2 = state.players[targetId];
      if (cur2) state.log.push(`${actor.name} menyerang lagi! (${cur2.hp} HP)`);
    }
    if (effects.splash && target.position) {
      Object.values(state.players).forEach(p => {
        if (p.alive && p.id !== playerId && p.id !== targetId && p.position &&
            hexDistance(target.position.q, target.position.r, p.position.q, p.position.r) === 1) {
          dealDamage(state, code, p.id, effects.splash);
          const cur3 = state.players[p.id];
          if (cur3) state.log.push(`${p.name} terkena splash ${effects.splash} damage!`);
        }
      });
    }
  }
}

// ===== Socket.io =====
io.on('connection', (socket) => {
  console.log('connected:', socket.id);

  socket.on('create_room', ({ name, hero }) => {
    const code = makeRoomCode();
    const player = makePlayer(socket.id, name, hero);
    const gameState = makeGameState([player]);
    rooms.set(code, { gameState });

    socket.join(code);
    socket.data.roomCode = code;
    socket.data.playerId = socket.id;

    socket.emit('room_joined', { code, playerId: socket.id });
    broadcastRoom(code);
  });

  socket.on('join_room', ({ code, name, hero }) => {
    const room = rooms.get(code);
    if (!room) { socket.emit('error_msg', 'Room tidak ditemukan.'); return; }

    const players = Object.values(room.gameState.players);
    if (players.length >= 4) { socket.emit('error_msg', 'Room penuh (maks 4 pemain).'); return; }
    if (room.gameState.phase !== 'lobby') { socket.emit('error_msg', 'Game sudah dimulai.'); return; }

    const player = makePlayer(socket.id, name, hero);
    room.gameState.players[socket.id] = player;
    room.gameState.turnOrder.push(socket.id);

    socket.join(code);
    socket.data.roomCode = code;
    socket.data.playerId = socket.id;

    socket.emit('room_joined', { code, playerId: socket.id });
    broadcastRoom(code);
  });

  socket.on('rejoin_room', ({ code, oldPlayerId }) => {
    const room = rooms.get(code);
    if (!room) { socket.emit('error_msg', 'Room tidak ditemukan.'); return; }

    // If socket already in room (rapid reconnect), just re-emit rejoined
    if (room.gameState.players[socket.id]) {
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.playerId = socket.id;
      socket.emit('rejoined', { playerId: socket.id });
      broadcastRoom(code);
      return;
    }

    const player = room.gameState.players[oldPlayerId];
    if (!player) { socket.emit('error_msg', 'Pemain tidak ditemukan.'); return; }

    delete room.gameState.players[oldPlayerId];
    player.id = socket.id;
    room.gameState.players[socket.id] = player;

    const idx = room.gameState.turnOrder.indexOf(oldPlayerId);
    if (idx !== -1) room.gameState.turnOrder[idx] = socket.id;

    const placedIdx = room.gameState.placement.placed.indexOf(oldPlayerId);
    if (placedIdx !== -1) room.gameState.placement.placed[placedIdx] = socket.id;

    if (player.position) {
      const tile = getTile(room.gameState.board, player.position.q, player.position.r);
      if (tile && tile.occupant === oldPlayerId) tile.occupant = socket.id;
    }

    if (room.gameState.turn === oldPlayerId) room.gameState.turn = socket.id;

    if (disconnectTimers.has(oldPlayerId)) {
      clearTimeout(disconnectTimers.get(oldPlayerId));
      disconnectTimers.delete(oldPlayerId);
    }
    player.connected = true;

    socket.join(code);
    socket.data.roomCode = code;
    socket.data.playerId = socket.id;

    socket.emit('rejoined', { playerId: socket.id });
    broadcastRoom(code);
  });

  socket.on('start_game', () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    if (state.phase !== 'lobby') return;

    const players = Object.values(state.players);
    if (players.length < 2) { socket.emit('error_msg', 'Butuh minimal 2 pemain.'); return; }

    shuffleArray(state.turnOrder);
    state.log.push('Urutan giliran diacak: ' + state.turnOrder.map(id => state.players[id].name).join(' → '));
    startBidding(code);
  });

  socket.on('submit_bid', ({ amount, cardIdx }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    if (state.phase !== 'bidding') return;

    const player = state.players[socket.id];
    if (!player || player.bidSubmitted) return;

    // If this is a re-bid round, only listed players may submit
    const rebidPlayerIds = state.bidding.rebidPlayerIds;
    if (rebidPlayerIds && !rebidPlayerIds.includes(socket.id)) return;

    amount = Math.max(0, Math.min(parseInt(amount) || 0, player.hp));
    const parsedCardIdx = (cardIdx !== null && cardIdx !== undefined) ? parseInt(cardIdx) : null;

    player.bidSubmitted = true;
    state.bidding.bids[socket.id] = { amount, cardIdx: parsedCardIdx };
    state.log.push(`${player.name} bid ${amount} HP.`);
    broadcastRoom(code);

    // All required players must submit before resolving early
    const mustBid = rebidPlayerIds
      ? Object.values(state.players).filter(p => p.alive && rebidPlayerIds.includes(p.id))
      : Object.values(state.players).filter(p => p.alive);
    const allSubmitted = mustBid.every(p => p.bidSubmitted);
    if (allSubmitted) {
      broadcastRoom(code);
      setTimeout(() => resolveBiddingRound(code), 1000);
    }
  });

  socket.on('place_hero', ({ q, r }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    if (state.phase !== 'placement' || state.turn !== socket.id) return;

    const player = state.players[socket.id];
    if (!player || state.placement.placed.includes(socket.id)) return;

    const tile = getTile(state.board, q, r);
    if (!tile || tile.type === 'pillar' || tile.occupant) return;
    if (!isEdgeTile(state.board, q, r)) { socket.emit('error_msg', 'Pilih tile di pinggir board.'); return; }

    player.position = { q, r };
    tile.occupant = socket.id;
    state.placement.placed.push(socket.id);

    state.log.push(`${player.name} ditempatkan di (${q}, ${r}).`);

    const remaining = state.turnOrder.filter(id => !state.placement.placed.includes(id));
    state.turn = remaining.length > 0 ? remaining[0] : null;

    broadcastRoom(code);
    checkAllPlaced(code);
  });

  socket.on('roll_dice', () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    if (state.turn !== socket.id || state.phase !== 'combat') return;

    const player = state.players[socket.id];
    if (!player || player.dice.length > 0) return;

    const diceCount = Math.max(1, 7 - player.exhaustion);
    const faces = ['sword', 'sword', 'movement', 'movement', 'spell', 'shield'];
    player.dice = Array.from({ length: diceCount }, () =>
      faces[Math.floor(Math.random() * faces.length)]
    );
    player.exhaustion = 0; // exhaust carried over from last turn, now cleared

    state.log.push(`${player.name} roll ${diceCount} dadu: ${player.dice.join(', ')}.`);
    broadcastRoom(code);
  });

  socket.on('player_move', ({ q, r }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    if (state.turn !== socket.id || state.phase !== 'combat') return;

    const player = state.players[socket.id];
    if (!player || !player.position) return;

    // Need 2 movement dice OR a bonus move from a card
    const hasDiceMoves = player.dice.filter(d => d === 'movement').length >= 2;
    const hasBonusMoves = (player.movesRemaining || 0) > 0;
    if (!hasDiceMoves && !hasBonusMoves) {
      socket.emit('error_msg', 'Butuh 2 dadu movement atau kartu gerak untuk bergerak.'); return;
    }

    const targetTile = getTile(state.board, q, r);
    if (!targetTile || targetTile.type === 'pillar' || targetTile.occupant) return;
    if (hexDistance(player.position.q, player.position.r, q, r) !== 1) return;

    if (hasBonusMoves) { player.movesRemaining--; }
    else removeDice(player, 'movement', 2);

    const oldTile = getTile(state.board, player.position.q, player.position.r);
    if (oldTile) oldTile.occupant = null;

    player.position = { q, r };
    targetTile.occupant = socket.id;

    state.log.push(`${player.name} bergerak ke (${q}, ${r}).`);

    if (targetTile.type === 'trap') {
      player.hp = Math.max(0, player.hp - 1);
      state.log.push(`${player.name} menginjak jebakan! -1 HP.`);
    }
    if (targetTile.type === 'fountain' && targetTile.fountainHp > 0) {
      player.hp = Math.min(MAX_HP, player.hp + 1);
      targetTile.fountainHp--;
      state.log.push(`${player.name} minum dari Fountain of Life! +1 HP. (Sisa: ${targetTile.fountainHp} HP)`);
    }

    if (player.hp <= 0) eliminatePlayer(code, socket.id, '');
    broadcastRoom(code);
  });

  socket.on('player_attack', ({ targetId }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    if (state.turn !== socket.id || state.phase !== 'combat') return;

    const attacker = state.players[socket.id];
    const target = state.players[targetId];
    if (!attacker || !target || !attacker.position || !target.position || !target.alive) return;

    if (attacker.dice.filter(d => d === 'sword').length < 2) {
      socket.emit('error_msg', 'Butuh 2 dadu sword untuk menyerang.'); return;
    }

    if (hexDistance(attacker.position.q, attacker.position.r, target.position.q, target.position.r) !== 1) {
      socket.emit('error_msg', 'Target harus bersebelahan (jarak 1 tile).'); return;
    }

    if (!hasLineOfSight(state.board, attacker.position.q, attacker.position.r, target.position.q, target.position.r)) {
      socket.emit('error_msg', 'Tidak ada line of sight ke target.'); return;
    }

    removeDice(attacker, 'sword', 2);
    attacker.exhaustion++;

    dealDamage(state, code, targetId, 1);
    const tAfter = state.players[targetId];
    state.log.push(`${attacker.name} menyerang ${target.name}! -1 HP.${tAfter ? ` (${tAfter.hp} HP)` : ' (gugur!)'}`);
    if (!tAfter || !tAfter.alive) state.log.push(`${target.name} dikalahkan oleh ${attacker.name}!`);
    broadcastRoom(code);
  });

  socket.on('player_spell', ({ targetId }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    if (state.turn !== socket.id || state.phase !== 'combat') return;

    const caster = state.players[socket.id];
    const target = state.players[targetId];
    if (!caster || !target || !target.alive) return;

    if (caster.dice.filter(d => d === 'spell').length < 2) {
      socket.emit('error_msg', 'Butuh 2 dadu spell.'); return;
    }

    removeDice(caster, 'spell', 2);
    caster.exhaustion++;

    dealDamage(state, code, targetId, 1);
    const tAfter = state.players[targetId];
    state.log.push(`${caster.name} melempar spell ke ${target.name}! -1 HP.${tAfter ? ` (${tAfter.hp} HP)` : ' (gugur!)'}`);
    broadcastRoom(code);
  });

  socket.on('end_turn', () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    if (state.turn !== socket.id || state.phase !== 'combat') return;

    const player = state.players[socket.id];
    if (player) { player.dice = []; player.movesRemaining = 0; }

    const order = state.turnOrder;
    const idx = order.indexOf(socket.id);
    const nextIdx = (idx + 1) % order.length;
    state.turn = order[nextIdx];
    if (nextIdx === 0) state.round++;

    const next = state.players[state.turn];
    state.log.push(`${player ? player.name : '?'} selesai giliran. Sekarang: ${next ? next.name : '?'}`);
    broadcastRoom(code);
  });

  socket.on('use_card', ({ slot, targetId }) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    const state = room.gameState;
    if (state.turn !== socket.id || state.phase !== 'combat') return;

    const player = state.players[socket.id];
    if (!player || player.dice.length === 0) return;

    const card = player.cards[slot];
    if (!card) { socket.emit('error_msg', 'Tidak ada kartu di slot ini.'); return; }

    // Validate dice cost ("move" in card data = "movement" die face)
    const normDie = d => d === 'move' ? 'movement' : d;
    const needed = {};
    card.cost.forEach(d => { const k = normDie(d); needed[k] = (needed[k] || 0) + 1; });
    for (const [die, count] of Object.entries(needed)) {
      if (player.dice.filter(d => d === die).length < count) {
        socket.emit('error_msg', `Butuh ${count} dadu ${die} untuk ${card.name}.`);
        return;
      }
    }

    // Deduct cost dice
    Object.entries(needed).forEach(([die, count]) => removeDice(player, die, count));

    state.log.push(`${player.name} menggunakan ${card.name}!`);
    applyCardEffects(code, socket.id, targetId || null, parseCardEffects(card.skill));

    // Using a card adds 1 exhaustion
    player.exhaustion++;

    broadcastRoom(code);
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    const state = room.gameState;
    const player = state.players[socket.id];
    if (!player) return;

    if (state.phase === 'combat' || state.phase === 'placement' || state.phase === 'bidding') {
      player.connected = false;
      const timer = setTimeout(() => {
        disconnectTimers.delete(socket.id);
        if (!player.connected) {
          if (state.phase === 'bidding' && !player.bidSubmitted) {
            const rebidPlayerIds = state.bidding.rebidPlayerIds;
            if (!rebidPlayerIds || rebidPlayerIds.includes(socket.id)) {
              player.bidSubmitted = true;
              state.bidding.bids[socket.id] = { amount: 0, cardIdx: null };
            }
            const mustBid = rebidPlayerIds
              ? Object.values(state.players).filter(p => p.alive && rebidPlayerIds.includes(p.id))
              : Object.values(state.players).filter(p => p.alive);
            const allSubmitted = mustBid.every(p => p.bidSubmitted);
            if (allSubmitted) resolveBiddingRound(code);
          } else if (state.phase === 'placement' && !state.placement.placed.includes(socket.id)) {
            // Skip this player's placement — pick first available edge tile
            const edgeTile = state.board.tiles.find(t =>
              t.type !== 'pillar' && !t.occupant && isEdgeTile(state.board, t.q, t.r)
            );
            if (edgeTile) {
              player.position = { q: edgeTile.q, r: edgeTile.r };
              edgeTile.occupant = socket.id;
              state.placement.placed.push(socket.id);
              const remaining = state.turnOrder.filter(id => !state.placement.placed.includes(id));
              state.turn = remaining.length > 0 ? remaining[0] : null;
              broadcastRoom(code);
              checkAllPlaced(code);
            }
          } else if (state.phase === 'combat') {
            eliminatePlayer(code, socket.id, '(disconnect)');
            if (Object.keys(state.players).length === 0) rooms.delete(code);
            else broadcastRoom(code);
          }
        }
      }, 15000);
      disconnectTimers.set(socket.id, timer);
      return;
    }

    // Lobby: remove immediately
    delete state.players[socket.id];
    state.turnOrder = state.turnOrder.filter(id => id !== socket.id);

    const remaining = Object.keys(state.players).length;
    if (remaining === 0) rooms.delete(code);
    else broadcastRoom(code);
  });
});

server.listen(PORT, () => console.log(`Server jalan di http://localhost:${PORT}`));
