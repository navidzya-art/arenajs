// game.js — rendering dan UI untuk semua fase game

const HEX_SIZE  = 52;
const SQRT3     = Math.sqrt(3);
const MAX_HP    = 30;
const ISO_Y     = 0.36;   // Y-compression → ~20° elevation, very horizontal
const PILLAR_H  = 15;     // pillar extrusion height
const STANDEE_H = 50;     // hero standee height

const HERO_COLORS = {
  thor:     '#e8c84c',
  osiris:   '#4ce89a',
  quetzal:  '#e84c4c',
  ares:     '#e84c9a',
  kali:     '#9a4ce8',
  izanagi:  '#4c9ae8',
  odin:     '#a0c8f0'
};
const HERO_ICONS = {
  thor: '⚡', osiris: '🪬', quetzal: '🐍', ares: '🗡️', kali: '🔱', izanagi: '🌊', odin: '🔵'
};
const CAT_EMOJI  = { weapon: '⚔', movement: '◈', shield: '⬡', spell: '✦' };
const CAT_COLOR  = { weapon: '#C0392B', movement: '#4a8c5a', shield: '#4a6a9c', spell: '#7a4a9c' };
const CARD_ART   = { weapon: 'art/card-weapon.svg', movement: 'art/card-movement.svg', shield: 'art/card-shield.svg', spell: 'art/card-spell.svg' };
// Maps server card.category (weapon/pet/armor/spell) → slot key used by CAT_EMOJI/CAT_COLOR/CARD_ART
const CAT_SLUG   = { weapon: 'weapon', pet: 'movement', armor: 'shield', spell: 'spell' };
const PORTRAIT   = { thor:'art/portrait-norse.svg', odin:'art/portrait-norse.svg', osiris:'art/portrait-egyptian.svg', ares:'art/portrait-greek.svg', quetzal:'art/portrait-aztec.svg', izanagi:'art/portrait-aztec.svg', kali:'art/portrait-aztec.svg' };

let canvas, ctx;
let boardOffsetX = 0, boardOffsetY = 0;
let hoveredTile = null;
let selectedTarget = null;

let bidAmount = 0;
let selectedBidCardIdx = null;
let pendingCardSlot = null;

// ===== Damage animation state =====
const damageAnims  = [];   // { x, y, amount, startTime }
const heroHitAnims = {};   // { playerId: startTimeMs }
const prevPlayerHp = {};   // { playerId: hp } — last known HP per player
let animLoopId = null;

window.addEventListener('DOMContentLoaded', () => {
  canvas = document.getElementById('arena-canvas');
  ctx = canvas.getContext('2d');

  document.getElementById('btn-roll').addEventListener('click', () => {
    const diceEl = document.getElementById('dice-display');
    diceEl.classList.add('dice-rolling');
    setTimeout(() => diceEl.classList.remove('dice-rolling'), 700);
    rollDice();
  });
  document.getElementById('btn-end-turn').addEventListener('click', endTurn);
  document.getElementById('btn-attack').addEventListener('click', () => {
    if (selectedTarget) attackTarget(selectedTarget);
  });
  document.getElementById('btn-spell').addEventListener('click', () => {
    if (selectedTarget) spellTarget(selectedTarget);
  });
  document.getElementById('btn-submit-bid').addEventListener('click', submitBid);
  document.getElementById('btn-bid-pass').addEventListener('click', () => {
    bidAmount = 0;
    socket.emit('submit_bid', { amount: 0 });
  });
  document.getElementById('bid-minus').addEventListener('click', () => {
    const me = State.me();
    bidAmount = Math.max(0, bidAmount - 1);
    document.getElementById('bid-amount-display').textContent = bidAmount;
  });
  document.getElementById('bid-plus').addEventListener('click', () => {
    const me = State.me();
    const max = me ? me.hp : 30;
    bidAmount = Math.min(max, bidAmount + 1);
    document.getElementById('bid-amount-display').textContent = bidAmount;
  });

  canvas.addEventListener('mousemove', onCanvasHover);
  canvas.addEventListener('click', onCanvasClick);
});

// ===== Card helpers =====
// Cards use "move" in cost but dice faces are "movement" — normalize
const normDie = d => d === 'move' ? 'movement' : d;

function canAffordCard(card, dice) {
  const needed = {};
  (card.cost || []).forEach(d => { const k = normDie(d); needed[k] = (needed[k] || 0) + 1; });
  return Object.entries(needed).every(([die, n]) => dice.filter(d => d === die).length >= n);
}

function cardNeedsTarget(card) {
  return /attack|inflict exhaust|swap position/i.test(card.skill || '');
}

function activateCard(slot) {
  const state = State.gameState;
  const me = State.me();
  if (!me || !state || !State.isMyTurn()) return;
  const card = me.cards[slot];
  if (!card) return;

  if (pendingCardSlot === slot) {
    pendingCardSlot = null;
    renderGame();
    return;
  }

  if (cardNeedsTarget(card)) {
    pendingCardSlot = slot;
    renderGame();
  } else {
    pendingCardSlot = null;
    socket.emit('use_card', { slot, targetId: null });
  }
}

function cancelPendingCard() {
  pendingCardSlot = null;
  renderGame();
}

// ===== Main render entry point =====
function renderGame() {
  const state = State.gameState;
  if (!state) return;

  updateHeader(state);
  updateSelfInfo(state);
  updateAllDice(state);
  updateEnemyList(state);
  updateLog(state);

  if (state.phase === 'gameover') {
    showSection('game-sections');
    drawBoard(state);
    showGameOver(state);
    return;
  }

  if (state.phase === 'bidding') {
    showSection('bidding-overlay');
    renderBidding(state);
    updateCombatCardBar(state);
  } else {
    showSection('game-sections');
    drawBoard(state);
    detectDamage(state);  // uses boardOffsetX/Y set by drawBoard above
    updateButtons(state);
    updateTargetPanel(state);
    updateCombatCardBar(state);
  }
}

function showGameOver(state) {
  const overlay = document.getElementById('gameover-overlay');
  if (!overlay) return;
  if (!overlay.classList.contains('hidden')) return; // already showing

  const winner = state.winner;
  const isWinner = winner && winner.id === State.playerId;
  const word = document.getElementById('gameover-word');
  const sub  = document.getElementById('gameover-sub');
  const art  = document.getElementById('gameover-art');

  if (art)  art.src = isWinner ? 'art/gameover-victory.svg' : 'art/gameover-defeat.svg';
  if (word) {
    word.textContent = isWinner ? 'Victory' : 'Defeat';
    word.style.color = isWinner ? 'var(--gold-light)' : 'var(--red-light)';
  }
  if (sub) sub.textContent = winner ? `${winner.name} is the last warrior standing!` : 'All warriors have fallen.';

  overlay.classList.remove('hidden');
  overlay.style.display = 'flex';
}

function showSection(active) {
  document.getElementById('bidding-overlay').classList.toggle('hidden', active !== 'bidding-overlay');
  document.getElementById('game-sections').classList.toggle('hidden', active !== 'game-sections');
}

// ===== Header =====
function updateHeader(state) {
  const phaseMap = { lobby:'Arena', bidding:'⚖ Bidding', placement:'◈ Placement', combat:'⚔ Combat', gameover:'Game Over' };
  document.getElementById('phase-label').textContent = phaseMap[state.phase] || state.phase;
  document.getElementById('round-label').textContent = state.phase === 'combat' ? 'Round ' + state.round : '';
  document.getElementById('topbar-room-code').textContent = State.roomCode || '—';

  const turnPlayer = state.players[state.turn];
  const isMyTurn = State.isMyTurn();
  let turnText = '';
  if (state.phase === 'placement') {
    turnText = isMyTurn ? '⭐ YOUR TURN TO PLACE' : (turnPlayer ? turnPlayer.name + ' is placing…' : '');
  } else if (state.phase === 'combat') {
    turnText = isMyTurn ? '⭐ YOUR TURN' : (turnPlayer ? turnPlayer.name + '\'s turn' : '');
  }
  document.getElementById('turn-label').textContent = turnText;
}

// ===== Self Info =====
function updateSelfInfo(state) {
  const me = State.me();
  if (!me) return;

  document.getElementById('self-name').textContent = (HERO_ICONS[me.hero] || '') + ' ' + me.name;
  document.getElementById('self-hp').textContent = me.hp;
  document.getElementById('self-exhaustion').textContent = me.exhaustion;

  // HP bar
  const hpRatio = Math.max(0, me.hp / MAX_HP);
  const bar = document.getElementById('self-hp-bar');
  if (bar) {
    bar.style.width = (hpRatio * 100) + '%';
    bar.className = 'hp-bar-fill ' + (hpRatio > 0.4 ? 'hp-safe' : '');
  }

  // Shield display
  const shieldEl = document.getElementById('self-shield');
  if (shieldEl) shieldEl.textContent = me.shieldHp || 0;

  // Bid max
  const bidMaxEl = document.getElementById('bid-hp-max');
  if (bidMaxEl) bidMaxEl.textContent = me.hp;
}

// ===== All Dice Display (left panel) =====
function updateAllDice(state) {
  const me = State.me();
  const diceEl = document.getElementById('dice-display');
  const othersEl = document.getElementById('dice-others');
  if (!me || !diceEl) return;

  // My dice — big grid in left sidebar (always re-render; CSS animation handles visual)
  diceEl.innerHTML = '';
  (me.dice || []).forEach(symbol => {
    const d = document.createElement('span');
    d.className = 'die ' + symbol;
    d.textContent = diceLabel(symbol);
    diceEl.appendChild(d);
  });

  // Other players' dice — smaller, below
  if (othersEl && state.phase === 'combat') {
    othersEl.innerHTML = '';
    State.others().forEach(p => {
      if (!p.alive || !p.dice || p.dice.length === 0) return;
      const color = HERO_COLORS[p.hero] || '#ffffff';
      const section = document.createElement('div');
      section.className = 'other-dice-section';
      section.innerHTML = `<div class="other-dice-label"><span style="color:${color};">${HERO_ICONS[p.hero] || ''} ${p.name}</span></div>`;
      const row = document.createElement('div');
      row.className = 'other-dice-row';
      p.dice.forEach(symbol => {
        const d = document.createElement('span');
        d.className = 'die die-sm ' + symbol;
        d.textContent = diceLabel(symbol);
        row.appendChild(d);
      });
      section.appendChild(row);
      othersEl.appendChild(section);
    });
  } else if (othersEl) {
    othersEl.innerHTML = '';
  }
}

// ===== Enemy List (simplified — shield + exhaustion only) =====
function updateEnemyList(state) {
  const list = document.getElementById('enemy-list');
  list.innerHTML = '';
  State.others().forEach(p => {
    const isSelected = p.id === selectedTarget;
    const color = HERO_COLORS[p.hero] || '#ffffff';
    const div = document.createElement('div');
    div.className = 'enemy-card' + (isSelected ? ' enemy-selected' : '');

    const exhaustTokens = p.exhaustion > 0
      ? `<div class="exhaust-tokens">${'●'.repeat(Math.min(p.exhaustion, 7))}</div>`
      : '';

    div.innerHTML = `
      <div class="enemy-header">
        <div class="enemy-dot" style="background:${color};"></div>
        <div class="ename">${HERO_ICONS[p.hero] || ''} ${p.name}${!p.alive ? ' ☠' : ''}</div>
      </div>
      <div class="enemy-tokens">
        <span class="token-item" title="Shield">🛡 ${p.shieldHp || 0}</span>
        ${p.exhaustion > 0 ? `<span class="token-item exhaust" title="Exhaustion">⚡ ${p.exhaustion}</span>` : ''}
      </div>
      ${exhaustTokens}
    `;
    if (p.alive && state.phase === 'combat') {
      div.style.cursor = 'pointer';
      div.addEventListener('click', () => {
        if (pendingCardSlot) {
          const slot = pendingCardSlot;
          pendingCardSlot = null;
          socket.emit('use_card', { slot, targetId: p.id });
          return;
        }
        selectedTarget = (selectedTarget === p.id) ? null : p.id;
        renderGame();
      });
    }
    list.appendChild(div);
  });
}

// ===== Log =====
function updateLog(state) {
  const ul = document.getElementById('log-list');
  ul.innerHTML = '';
  (state.log || []).slice(-20).reverse().forEach(msg => {
    const li = document.createElement('li');
    li.textContent = msg;
    ul.appendChild(li);
  });
}

// ===== Buttons (combat) =====
function updateButtons(state) {
  const myTurn = State.isMyTurn();
  const me = State.me();
  const hasDice = me && me.dice && me.dice.length > 0;
  const inCombat = state.phase === 'combat';
  const inPlacement = state.phase === 'placement';

  document.getElementById('btn-roll').disabled = !inCombat || !myTurn || hasDice;
  document.getElementById('btn-end-turn').disabled = !inCombat || !myTurn;
  document.getElementById('btn-roll').style.display = inCombat ? '' : 'none';
  document.getElementById('btn-end-turn').style.display = inCombat ? '' : 'none';

  if (inPlacement && myTurn) {
    document.getElementById('placement-banner').textContent = 'Klik tile di pinggir board untuk meletakkan hero!';
    document.getElementById('placement-banner').classList.remove('hidden');
  } else if (inPlacement) {
    const cur = state.players[state.turn];
    document.getElementById('placement-banner').textContent = `Menunggu ${cur ? cur.name : '?'} menempatkan hero...`;
    document.getElementById('placement-banner').classList.remove('hidden');
  } else {
    document.getElementById('placement-banner').classList.add('hidden');
  }
}

// ===== Target Panel =====
function updateTargetPanel(state) {
  const panel = document.getElementById('target-panel');
  const me = State.me();
  if (!me || !selectedTarget || state.phase !== 'combat') {
    panel.classList.add('hidden');
    return;
  }
  const target = state.players[selectedTarget];
  if (!target || !target.alive) { selectedTarget = null; panel.classList.add('hidden'); return; }

  panel.classList.remove('hidden');
  document.getElementById('target-name').textContent = `Target: ${HERO_ICONS[target.hero] || ''} ${target.name}`;

  const myTurn = State.isMyTurn();
  const hasSword2 = me.dice.filter(d => d === 'sword').length >= 2;
  const hasSpell2 = me.dice.filter(d => d === 'spell').length >= 2;

  document.getElementById('btn-attack').disabled = !myTurn || !hasSword2;
  document.getElementById('btn-spell').disabled = !myTurn || !hasSpell2;
}

// ===== Bidding UI =====
const BID_CAT_NAMES = { weapon: 'Weapon', pet: 'Movement', armor: 'Shield', spell: 'Spell' };

function renderBidding(state) {
  const bid = state.bidding;
  const me = State.me();
  if (!me) return;

  const isRebid = !!(bid.rebidPlayerIds && bid.rebidPlayerIds.length > 0);
  const amIRebidPlayer = isRebid && bid.rebidPlayerIds.includes(State.playerId);

  // Timer
  document.getElementById('bid-timer-num').textContent = bid.timeLeft;
  const pct = Math.round((bid.timeLeft / 45) * 100);
  document.getElementById('bid-timer-bar-fill').style.width = pct + '%';

  const grid = document.getElementById('bidding-cards-grid');
  const cards = bid.currentCards || [];
  const catIdx = bid.categoryIndex || 0;

  if (cards.length > 0) {
    const catKey = cards[0].category;

    // Split into 2 rows: top row ≤3 cards, bottom row remainder
    const topCards    = cards.slice(0, 3);
    const bottomCards = cards.slice(3);

    const makeCardHtml = (card, i) => {
      const slug  = CAT_SLUG[card.category] || card.category;
      const art   = CARD_ART[slug] || '';
      const color = CAT_COLOR[slug] || '#8a6e34';
      return `
        <div class="bid-card${selectedBidCardIdx === i ? ' bid-card-selected' : ''}" data-idx="${i}" onclick="selectBidCard(${i})">
          <div class="bid-card-art"><img src="${art}" alt="${slug}"/></div>
          <div class="bid-card-body">
            <div class="bid-card-cat" style="color:${color};">${CAT_EMOJI[slug] || ''} ${capitalize(slug)}</div>
            <div class="bid-card-name">${card.name}</div>
            <div class="bid-card-desc">${card.skill || card.desc || ''}</div>
          </div>
        </div>`;
    };

    const topHtml    = topCards.map((c, i) => makeCardHtml(c, i)).join('');
    const bottomHtml = bottomCards.map((c, i) => makeCardHtml(c, i + 3)).join('');

    const rebidTag = isRebid
      ? `<span class="rebid-tag">RE-BID</span>`
      : `<span style="color:var(--gold-dim);margin-left:6px;font-size:10px;">Pilih satu kartu</span>`;

    grid.innerHTML = `
      <div class="bid-round-header">
        RONDE ${catIdx + 1} / 4 &nbsp;—&nbsp; ${BID_CAT_NAMES[catKey] || catKey.toUpperCase()}
        ${rebidTag}
      </div>
      <div class="bid-cards-row">${topHtml}</div>
      ${bottomCards.length > 0 ? `<div class="bid-cards-row-bottom">${bottomHtml}</div>` : ''}
    `;
  } else {
    grid.innerHTML = '<div style="text-align:center;color:var(--text-dim);padding:24px;">Memilih kartu...</div>';
  }

  // Show form only if player must bid; otherwise show waiting message
  const mustBid = !isRebid || amIRebidPlayer;
  if (me.bidSubmitted || !mustBid) {
    document.getElementById('bid-form').classList.add('hidden');
    const msg = document.getElementById('bid-submitted-msg');
    msg.classList.remove('hidden');
    msg.textContent = me.bidSubmitted
      ? '✓  Bid dikirim — Menunggu pemain lain…'
      : '⏳  Menunggu re-bid dari pemain lain…';
  } else {
    document.getElementById('bid-form').classList.remove('hidden');
    document.getElementById('bid-submitted-msg').classList.add('hidden');
    document.getElementById('bid-hp-max').textContent = me.hp;
  }
}

function selectBidCard(idx) {
  selectedBidCardIdx = idx;
  document.querySelectorAll('#bidding-cards-grid .bid-card').forEach((el, i) => {
    el.classList.toggle('bid-card-selected', i === idx);
  });
}

function submitBid() {
  socket.emit('submit_bid', { amount: bidAmount, cardIdx: selectedBidCardIdx });
  bidAmount = 0;
  selectedBidCardIdx = null;
  document.getElementById('bid-amount-display').textContent = 0;
}

// ===== Combat Card Bar (clickable cards with SVG art — click opens detail modal) =====
function updateCombatCardBar(state) {
  const bar = document.getElementById('combat-card-bar');
  if (!bar) return;
  const me = State.me();
  if (!me || state.phase !== 'combat') {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');

  const isMyTurn = State.isMyTurn();
  const hasDice = me.dice && me.dice.length > 0;
  const slots = ['weapon', 'movement', 'shield', 'spell'];

  bar.innerHTML = slots.map(slot => {
    const card = me.cards[slot];
    const slotColor = CAT_COLOR[slot] || '#8a6e34';
    const slotEmoji = CAT_EMOJI[slot] || '';
    const art = CARD_ART[slot] || '';

    if (!card) {
      return `
        <div class="combat-card combat-card-empty">
          <div class="combat-card-art" style="background:${slotColor}10;">
            <img src="${art}" alt="${slot}" style="opacity:0.2;"/>
          </div>
          <div class="combat-card-header" style="border-top:1px solid ${slotColor}33;">
            <span class="combat-card-cat">${slotEmoji} ${capitalize(slot)}</span>
            <span style="color:var(--text-dim);font-size:10px;">—</span>
          </div>
        </div>`;
    }

    const isPending = pendingCardSlot === slot;
    const canUse = isMyTurn && hasDice && canAffordCard(card, me.dice);
    // Normalize "move" → "movement" for correct CSS class and emoji
    const costHtml = (card.cost || []).map(d => {
      const dn = normDie(d);
      return `<span class="die ${dn}" style="font-size:10px;padding:2px 5px;">${diceLabel(dn)}</span>`;
    }).join('');

    return `
      <div class="combat-card${isPending ? ' combat-card-pending' : ''}${canUse ? ' combat-card-can-use' : ''}"
           onclick="showCardDetail('${slot}')">
        <div class="combat-card-art" style="background:linear-gradient(180deg,${slotColor}18 0%,#0a080600 100%);">
          <img src="${art}" alt="${slot}"/>
        </div>
        <div class="combat-card-header" style="border-top:1px solid ${slotColor}44;">
          <span class="combat-card-cat" style="color:${slotColor};">${slotEmoji} ${capitalize(slot)}</span>
          <div class="combat-card-cost">${costHtml}</div>
        </div>
        <div class="combat-card-body">
          <div class="combat-card-name">${card.name}</div>
          <div class="combat-card-skill">${card.skill || ''}</div>
        </div>
      </div>`;
  }).join('');
}

// ===== Card Detail Modal =====
let currentDetailSlot = null;

function showCardDetail(slot) {
  const state = State.gameState;
  const me = State.me();
  if (!me || !state) return;

  currentDetailSlot = slot;
  const card = me.cards[slot];
  const slotColor = CAT_COLOR[slot] || '#8a6e34';
  const slotEmoji = CAT_EMOJI[slot] || '';
  const art = CARD_ART[slot] || '';

  const header = document.getElementById('card-detail-header');
  if (header) header.style.borderBottom = `1px solid ${slotColor}88`;

  const catEl = document.getElementById('card-detail-cat');
  if (catEl) { catEl.textContent = slotEmoji + ' ' + capitalize(slot); catEl.style.color = slotColor; }

  const imgEl = document.getElementById('card-detail-img');
  if (imgEl) imgEl.src = art;

  const nameEl = document.getElementById('card-detail-name');
  if (nameEl) nameEl.textContent = card ? card.name : '— Empty Slot —';

  const skillEl = document.getElementById('card-detail-skill');
  if (skillEl) skillEl.textContent = card ? (card.skill || card.desc || '') : '';

  const costEl = document.getElementById('card-detail-cost');
  if (costEl) {
    if (card && card.cost && card.cost.length > 0) {
      costEl.innerHTML = (card.cost || []).map(d => {
        const dn = normDie(d);
        return `<span class="die ${dn}" style="font-size:17px;padding:7px 12px;">${diceLabel(dn)}</span>`;
      }).join('') + `<span style="font-family:var(--font-title);font-size:11px;letter-spacing:0.12em;color:var(--text-dim);margin-left:6px;">${card.cost.length} DICE</span>`;
    } else {
      costEl.innerHTML = card ? '<span style="color:var(--text-dim);font-size:12px;">No cost</span>' : '';
    }
  }

  const isMyTurn = State.isMyTurn();
  const hasDice = me.dice && me.dice.length > 0;
  const canUse = card && isMyTurn && hasDice && canAffordCard(card, me.dice);
  const isPending = pendingCardSlot === slot;

  const useBtn = document.getElementById('card-detail-use');
  const cancelBtn = document.getElementById('card-detail-cancel');
  if (useBtn) useBtn.style.display = (card && canUse && !isPending) ? '' : 'none';
  if (cancelBtn) cancelBtn.style.display = isPending ? '' : 'none';

  document.getElementById('card-detail-modal').classList.remove('hidden');
}

function hideCardDetail() {
  document.getElementById('card-detail-modal').classList.add('hidden');
  currentDetailSlot = null;
}

function useCardFromDetail() {
  const slot = currentDetailSlot;
  hideCardDetail();
  if (slot) activateCard(slot);
}

function cancelCardFromDetail() {
  hideCardDetail();
  cancelPendingCard();
}

// ===== Damage Detection & Animation =====
function detectDamage(state) {
  const now = Date.now();
  let anyNew = false;
  Object.values(state.players).forEach(p => {
    const prev = prevPlayerHp[p.id];
    if (prev !== undefined && p.hp < prev && p.position) {
      const delta = prev - p.hp;
      const { x, y } = hexToScreen(p.position.q, p.position.r);
      damageAnims.push({ x, y: y - STANDEE_H * 0.55, amount: delta, startTime: now });
      heroHitAnims[p.id] = now;
      anyNew = true;
    }
    prevPlayerHp[p.id] = p.hp;
  });
  if (anyNew && !animLoopId) startAnimLoop();
}

function startAnimLoop() {
  function loop() {
    const state = State.gameState;
    if (state && state.board) {
      drawBoard(state);
      drawDamageAnims();
    }
    const now = Date.now();
    const hitsActive = Object.values(heroHitAnims).some(t => now - t < 650);
    const numsActive = damageAnims.length > 0;
    if (hitsActive || numsActive) {
      animLoopId = requestAnimationFrame(loop);
    } else {
      animLoopId = null;
    }
  }
  animLoopId = requestAnimationFrame(loop);
}

function drawDamageAnims() {
  const now = Date.now();
  for (let i = damageAnims.length - 1; i >= 0; i--) {
    const a = damageAnims[i];
    const elapsed = now - a.startTime;
    if (elapsed >= 1300) { damageAnims.splice(i, 1); continue; }
    const t = elapsed / 1300;
    const alpha = t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.35);
    const rise  = t * 58;
    const size  = Math.round(26 - t * 8);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `bold ${size}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 4;
    ctx.strokeText('-' + a.amount, a.x, a.y - rise);
    ctx.fillStyle = '#ff3030';
    ctx.fillText('-' + a.amount, a.x, a.y - rise);
    ctx.restore();
  }
}

// ===== Isometric Hex Board Drawing =====

// World coordinates → screen coordinates (applies ISO_Y compression)
function hexToScreen(q, r) {
  const wx = HEX_SIZE * SQRT3 * (q + r / 2);
  const wy = HEX_SIZE * 1.5 * r;
  return { x: wx + boardOffsetX, y: wy * ISO_Y + boardOffsetY };
}

// Screen coordinates → axial hex (inverse of hexToScreen)
function pixelToHex(px, py) {
  const wx = px - boardOffsetX;
  const wy = (py - boardOffsetY) / ISO_Y;   // undo Y compression
  const q = (wx * SQRT3 / 3 - wy / 3) / HEX_SIZE;
  const r = (wy * 2 / 3) / HEX_SIZE;
  return axialRound(q, r);
}

function axialRound(fq, fr) {
  const fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr), s = Math.round(fs);
  const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
}

// Returns the 6 isometric screen-space vertices of a hex centered at (cx, cy)
function hexVerts(cx, cy) {
  const v = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 6;
    v.push({ x: cx + HEX_SIZE * Math.cos(a), y: cy + HEX_SIZE * Math.sin(a) * ISO_Y });
  }
  return v;
}

// Trace an isometric hex path (no fill/stroke — caller decides)
function isoHexPath(cx, cy) {
  const v = hexVerts(cx, cy);
  ctx.beginPath();
  ctx.moveTo(v[0].x, v[0].y);
  for (let i = 1; i < 6; i++) ctx.lineTo(v[i].x, v[i].y);
  ctx.closePath();
}

// Draw a 3-D pillar tile: top face raised UP by PILLAR_H, sides connect down to ground level
function drawPillar(cx, cy) {
  const v  = hexVerts(cx, cy);           // ground-level hex vertices
  const H  = PILLAR_H;
  const vt = v.map(p => ({ x: p.x, y: p.y - H })); // elevated top face

  // Right face: vt[0]–vt[1] (top) down to v[0]–v[1] (ground)
  ctx.beginPath();
  ctx.moveTo(vt[0].x, vt[0].y); ctx.lineTo(vt[1].x, vt[1].y);
  ctx.lineTo(v[1].x, v[1].y); ctx.lineTo(v[0].x, v[0].y);
  ctx.closePath();
  const rgRight = ctx.createLinearGradient(v[0].x, 0, v[1].x, 0);
  rgRight.addColorStop(0, '#8868b8');
  rgRight.addColorStop(1, '#6050a0');
  ctx.fillStyle = rgRight; ctx.fill();
  ctx.strokeStyle = '#c8a8f0'; ctx.lineWidth = 1.2; ctx.stroke();

  // Front face: vt[1]–vt[2]–vt[3] (top) down to v[1]–v[2]–v[3] (ground)
  ctx.beginPath();
  ctx.moveTo(vt[1].x, vt[1].y); ctx.lineTo(vt[2].x, vt[2].y); ctx.lineTo(vt[3].x, vt[3].y);
  ctx.lineTo(v[3].x, v[3].y); ctx.lineTo(v[2].x, v[2].y); ctx.lineTo(v[1].x, v[1].y);
  ctx.closePath();
  const rgFront = ctx.createLinearGradient(v[2].x, v[2].y - H, v[2].x, v[2].y);
  rgFront.addColorStop(0, '#b090d8');
  rgFront.addColorStop(1, '#6048a0');
  ctx.fillStyle = rgFront; ctx.fill();
  ctx.strokeStyle = '#c8a8f0'; ctx.lineWidth = 1.2; ctx.stroke();

  // Left face: vt[3]–vt[4] (top) down to v[3]–v[4] (ground) — darkest, shadow side
  ctx.beginPath();
  ctx.moveTo(vt[3].x, vt[3].y); ctx.lineTo(vt[4].x, vt[4].y);
  ctx.lineTo(v[4].x, v[4].y); ctx.lineTo(v[3].x, v[3].y);
  ctx.closePath();
  const rgLeft = ctx.createLinearGradient(v[4].x, 0, v[3].x, 0);
  rgLeft.addColorStop(0, '#1e1430');
  rgLeft.addColorStop(1, '#2e2048');
  ctx.fillStyle = rgLeft; ctx.fill();
  ctx.strokeStyle = '#6040a0'; ctx.lineWidth = 1; ctx.stroke();

  // Top hex face (elevated)
  ctx.beginPath();
  ctx.moveTo(vt[0].x, vt[0].y);
  for (let i = 1; i < 6; i++) ctx.lineTo(vt[i].x, vt[i].y);
  ctx.closePath();
  const topGrad = ctx.createRadialGradient(cx - HEX_SIZE * 0.2, cy - H - HEX_SIZE * ISO_Y * 0.4, 2, cx, cy - H, HEX_SIZE);
  topGrad.addColorStop(0, '#e0d0ff');
  topGrad.addColorStop(0.45, '#a888d0');
  topGrad.addColorStop(1, '#5a4080');
  ctx.fillStyle = topGrad; ctx.fill();

  // Bright rim on top face edges
  ctx.beginPath();
  ctx.moveTo(vt[4].x, vt[4].y); ctx.lineTo(vt[5].x, vt[5].y); ctx.lineTo(vt[0].x, vt[0].y);
  ctx.strokeStyle = 'rgba(255,230,255,0.75)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(vt[0].x, vt[0].y); ctx.lineTo(vt[1].x, vt[1].y);
  ctx.strokeStyle = 'rgba(200,170,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(vt[1].x, vt[1].y); ctx.lineTo(vt[2].x, vt[2].y); ctx.lineTo(vt[3].x, vt[3].y);
  ctx.strokeStyle = 'rgba(200,170,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();

  drawIcon(cx, cy - H - HEX_SIZE * ISO_Y * 0.35, '🗿', HEX_SIZE * 0.52);
}

// Draw a flat (non-pillar) tile with isometric shading
function drawFlatTile(tile, cx, cy, isHovered, isEdge, inPlacement, myTurn) {
  const topFill   = { normal: '#c8a05a', trap: '#7a1a1a', fountain: '#1a5090' };
  const sideColor = { normal: '#7a5a20', trap: '#4a0808', fountain: '#0a2860' };
  const edgeColor = { normal: 'rgba(255,200,100,0.25)', trap: 'rgba(255,60,60,0.4)', fountain: 'rgba(80,160,255,0.5)' };
  const type = tile.type;
  const v = hexVerts(cx, cy);
  const TH = 10; // tile thickness in screen pixels

  // Side face: front-facing bottom edge (v[1]–v[2]–v[3]) extruded down
  ctx.beginPath();
  ctx.moveTo(v[1].x, v[1].y); ctx.lineTo(v[2].x, v[2].y); ctx.lineTo(v[3].x, v[3].y);
  ctx.lineTo(v[3].x, v[3].y + TH); ctx.lineTo(v[2].x, v[2].y + TH); ctx.lineTo(v[1].x, v[1].y + TH);
  ctx.closePath();
  const sGrad = ctx.createLinearGradient(v[2].x, v[2].y, v[2].x, v[2].y + TH);
  sGrad.addColorStop(0, sideColor[type] || sideColor.normal);
  sGrad.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = sGrad; ctx.fill();

  isoHexPath(cx, cy);
  ctx.fillStyle = topFill[type] || topFill.normal;
  ctx.fill();

  // Radial shading for depth
  const grad = ctx.createRadialGradient(cx, cy - 4, 2, cx, cy, HEX_SIZE * 0.95);
  if (type === 'normal') {
    grad.addColorStop(0, 'rgba(255,230,160,0.3)');
    grad.addColorStop(1, 'rgba(0,0,0,0.25)');
  } else if (type === 'trap') {
    grad.addColorStop(0, 'rgba(255,80,80,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0.4)');
  } else {
    grad.addColorStop(0, 'rgba(120,200,255,0.3)');
    grad.addColorStop(1, 'rgba(0,0,0,0.3)');
  }
  isoHexPath(cx, cy);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = edgeColor[type] || edgeColor.normal;
  ctx.lineWidth = 1.5;
  isoHexPath(cx, cy);
  ctx.stroke();

  // Placement edge highlight
  if (inPlacement && myTurn && isEdge && !tile.occupant) {
    isoHexPath(cx, cy);
    ctx.fillStyle = 'rgba(200,168,76,0.3)';
    ctx.fill();
    ctx.strokeStyle = '#c9a84c';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Hover highlight
  if (isHovered) {
    isoHexPath(cx, cy);
    ctx.fillStyle = 'rgba(255,230,100,0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,80,0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Icons
  if (type === 'trap') {
    drawIcon(cx, cy, '⚠️', HEX_SIZE * 0.42);
  } else if (type === 'fountain') {
    drawIcon(cx, cy, '💧', HEX_SIZE * 0.42);
    ctx.font = 'bold 9px sans-serif';
    ctx.fillStyle = '#80d8ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(tile.fountainHp, cx, cy + HEX_SIZE * ISO_Y - 2);
  }
}

function drawBoard(state) {
  if (!state || !state.board) return;
  const board = state.board;
  const inPlacement = state.phase === 'placement';
  const myTurn = State.isMyTurn();

  // Compute bounds in world-space, apply ISO_Y for screen height
  let minWX = Infinity, maxWX = -Infinity, minWY = Infinity, maxWY = -Infinity;
  board.tiles.forEach(t => {
    const wx = HEX_SIZE * SQRT3 * (t.q + t.r / 2);
    const wy = HEX_SIZE * 1.5 * t.r;
    if (wx < minWX) minWX = wx; if (wx > maxWX) maxWX = wx;
    if (wy < minWY) minWY = wy; if (wy > maxWY) maxWY = wy;
  });

  const padX   = HEX_SIZE * 1.6;
  const padTop = Math.max(STANDEE_H, PILLAR_H) + 80;
  const padBot = HEX_SIZE * 2;

  boardOffsetX = -minWX + padX;
  boardOffsetY = -minWY * ISO_Y + padTop;
  canvas.width  = Math.ceil(maxWX - minWX + padX * 2);
  canvas.height = Math.ceil((maxWY - minWY) * ISO_Y + padTop + padBot);

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Painter's algorithm: sort tiles back-to-front by world Y (= r), then world X
  const sorted = [...board.tiles].sort((a, b) => {
    if (a.r !== b.r) return a.r - b.r;
    return (a.q + a.r / 2) - (b.q + b.r / 2);
  });

  sorted.forEach(tile => {
    const { x, y } = hexToScreen(tile.q, tile.r);
    const isEdge    = isEdgeTile(board, tile.q, tile.r);
    const isHovered = hoveredTile && hoveredTile.q === tile.q && hoveredTile.r === tile.r;

    if (tile.type === 'pillar') {
      drawPillar(x, y);
    } else {
      drawFlatTile(tile, x, y, isHovered, isEdge, inPlacement, myTurn);
    }
  });

  // Heroes — also back-to-front by r
  Object.values(state.players)
    .filter(p => p.position && p.alive)
    .sort((a, b) => a.position.r !== b.position.r
      ? a.position.r - b.position.r
      : (a.position.q + a.position.r / 2) - (b.position.q + b.position.r / 2))
    .forEach(player => drawHero(state, player, player.id === state.turn));
}

function isEdgeTile(board, q, r) {
  const dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]];
  return dirs.some(([dq, dr]) => !board.tiles.find(t => t.q === q + dq && t.r === r + dr));
}

// Draw hero as a vertical standee with base plate
function drawHero(state, player, isActive) {
  const { x, y } = hexToScreen(player.position.q, player.position.r);
  const color     = HERO_COLORS[player.hero] || '#ffffff';
  const isSelected = player.id === selectedTarget;

  // Hit animation — bounce up and flash red
  const hitStart   = heroHitAnims[player.id];
  const hitElapsed = hitStart ? Date.now() - hitStart : Infinity;
  const isHit      = hitElapsed < 650;
  const bounceY    = isHit ? Math.sin((hitElapsed / 650) * Math.PI) * 20 : 0;

  const sw = HEX_SIZE * 0.60;
  const sh = STANDEE_H;
  const sx = x - sw / 2;
  const sy = y - sh - bounceY;

  // Base plate (oval shadow on tile)
  ctx.beginPath();
  ctx.ellipse(x, y, sw * 0.85, sw * 0.85 * ISO_Y * 0.7, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.fill();
  ctx.strokeStyle = color + '66';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (isActive || isSelected) {
    ctx.shadowColor = isSelected ? '#ff4040' : color;
    ctx.shadowBlur = 18;
  }

  // Standee body with gradient
  const grad = ctx.createLinearGradient(sx, sy, sx, sy + sh);
  grad.addColorStop(0,   color + 'ee');
  grad.addColorStop(0.6, color + 'aa');
  grad.addColorStop(1,   color + '44');
  ctx.fillStyle = grad;
  ctx.strokeStyle = isSelected ? '#ff4040' : (isActive ? color : 'rgba(0,0,0,0.55)');
  ctx.lineWidth = isActive ? 2 : 1.2;

  const rad = 3;
  ctx.beginPath();
  ctx.moveTo(sx + rad, sy);
  ctx.lineTo(sx + sw - rad, sy);
  ctx.quadraticCurveTo(sx + sw, sy, sx + sw, sy + rad);
  ctx.lineTo(sx + sw, sy + sh - rad);
  ctx.quadraticCurveTo(sx + sw, sy + sh, sx + sw - rad, sy + sh);
  ctx.lineTo(sx + rad, sy + sh);
  ctx.quadraticCurveTo(sx, sy + sh, sx, sy + sh - rad);
  ctx.lineTo(sx, sy + rad);
  ctx.quadraticCurveTo(sx, sy, sx + rad, sy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Red flash overlay when hit
  if (isHit) {
    const redAlpha = Math.max(0, (1 - hitElapsed / 650) * 0.72);
    ctx.save();
    ctx.globalAlpha = redAlpha;
    ctx.fillStyle = '#ff1a1a';
    ctx.beginPath();
    ctx.moveTo(sx + rad, sy);
    ctx.lineTo(sx + sw - rad, sy);
    ctx.quadraticCurveTo(sx + sw, sy, sx + sw, sy + rad);
    ctx.lineTo(sx + sw, sy + sh - rad);
    ctx.quadraticCurveTo(sx + sw, sy + sh, sx + sw - rad, sy + sh);
    ctx.lineTo(sx + rad, sy + sh);
    ctx.quadraticCurveTo(sx, sy + sh, sx, sy + sh - rad);
    ctx.lineTo(sx, sy + rad);
    ctx.quadraticCurveTo(sx, sy, sx + rad, sy);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Hero icon
  drawIcon(x, sy + sh * 0.44, HERO_ICONS[player.hero] || '?', HEX_SIZE * 0.3);

  // Name above standee
  ctx.font = 'bold 7px sans-serif';
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(player.name.substring(0, 6), x, sy - 2);

  // HP bar at bottom of standee
  const barW = sw - 2, barH = 3;
  const barX = sx + 1, barY = sy + sh - barH - 2;
  const ratio = Math.max(0, player.hp / MAX_HP);
  ctx.fillStyle = '#0f0c1a';
  ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle = hpColor(ratio);
  ctx.fillRect(barX, barY, barW * ratio, barH);
}

function drawIcon(cx, cy, icon, size) {
  ctx.font = `${size}px serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(icon, cx, cy);
}

function hpColor(ratio) {
  if (ratio > 0.5) return '#27ae60';
  if (ratio > 0.25) return '#f39c12';
  return '#e74c3c';
}

// ===== Canvas Events =====
function onCanvasHover(e) {
  const { q, r } = canvasEventToHex(e);
  hoveredTile = { q, r };
  if (State.gameState) drawBoard(State.gameState);
}

function onCanvasClick(e) {
  const state = State.gameState;
  if (!state) return;

  const { q, r } = canvasEventToHex(e);

  if (state.phase === 'placement') {
    if (State.isMyTurn()) placeHero(q, r);
  } else if (state.phase === 'combat' && State.isMyTurn()) {
    const tile = state.board.tiles.find(t => t.q === q && t.r === r);
    if (!tile) return;

    if (tile.occupant && tile.occupant !== State.playerId) {
      if (pendingCardSlot) {
        const slot = pendingCardSlot;
        pendingCardSlot = null;
        socket.emit('use_card', { slot, targetId: tile.occupant });
        return;
      }
      selectedTarget = (selectedTarget === tile.occupant) ? null : tile.occupant;
      renderGame();
    } else if (!tile.occupant && tile.type !== 'pillar') {
      movePlayer(q, r);
    }
  }
}

function canvasEventToHex(e) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const px = (e.clientX - rect.left) * scaleX;
  const py = (e.clientY - rect.top)  * scaleY;
  return pixelToHex(px, py);
}

// ===== Helpers =====
function diceLabel(symbol) {
  return { sword: '⚔️', spell: '🔮', movement: '👟', shield: '🛡️' }[symbol] || symbol;
}

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
}

function phaseLabel(phase) {
  return { lobby: 'Lobby', bidding: 'Bidding', placement: 'Penempatan', combat: 'Combat', gameover: 'Game Over' }[phase] || phase;
}
