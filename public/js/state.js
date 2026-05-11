// state.js — satu-satunya tempat menyimpan game state di client
// Jangan ubah langsung dari file lain, pakai fungsi setState()

const State = {
  playerId: null,
  roomCode: null,
  gameState: null,

  set(newState) {
    this.gameState = newState;
  },

  me() {
    if (!this.gameState || !this.playerId) return null;
    return this.gameState.players[this.playerId] || null;
  },

  isMyTurn() {
    if (!this.gameState) return false;
    return this.gameState.turn === this.playerId;
  },

  others() {
    if (!this.gameState) return [];
    return Object.values(this.gameState.players).filter(p => p.id !== this.playerId);
  }
};
