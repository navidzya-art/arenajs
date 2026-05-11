# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Browser-based online multiplayer adaptation of the **Arena for the Gods** board game (by IELLO). Up to 4 players compete in real-time via a shared room link.

Full game rules are in [docs/rules.md](docs/rules.md). Read it before implementing any game logic.

## Key Constraints

- **User has limited JS/Node.js experience** — keep code simple, well-named, no clever tricks
- No TypeScript, no build tools (webpack/vite), no frameworks — vanilla only
- No database — all state is in-memory on the server
- Asset source: https://www.artstation.com/artwork/olWAq (fan-made, confirm permission before use)

## Tech Stack

- **Frontend:** Vanilla HTML + CSS + JavaScript
- **Backend:** Node.js + Socket.io
- **Hosting target:** Render.com or Railway

## Dev Commands

```bash
npm install       # install dependencies
npm start         # run server (node server.js)
npm run dev       # run with nodemon (auto-reload on save)
```

Local: `http://localhost:3000`

## File Structure

```
arenajs/
  server.js              # Express + Socket.io server; owns all game state
  package.json
  public/                # served as static files
    index.html           # lobby: enter name, create/join room
    game.html            # game screen
    css/
      style.css
    js/
      socket.js          # all Socket.io client events (send & receive)
      game.js            # rendering: draw board, heroes, cards, HP
      state.js           # local mirror of server state; never mutated directly
  docs/
    outline.md           # project roadmap / step-by-step plan
    rules.md             # full Arena for the Gods rules reference
```

## Architecture

**Server is the single source of truth.**

```
Client                        Server
------                        ------
user action (click)
  → emit socket event    →    validate action against game state
                              update game state
                         ←    broadcast new state to all players in room
  ← receive new state
  render board/UI
```

### Server responsibilities (`server.js`)
- Room management: create room (generate code), join room, store active rooms in a `rooms` Map
- Game state per room: hero positions on grid, HP, turn order, cards in hand, phase (bidding/combat)
- Validate all actions before applying (prevent cheating / desync)
- Emit `game_state` to all clients in a room after every change

### Client responsibilities
- `socket.js` — listens to server events, calls render functions
- `game.js` — draws the arena grid, heroes, HP bars, card UI using Canvas or HTML/CSS
- `state.js` — holds the last received game state; read-only on the client

### Socket event naming convention
- Client → Server: `player_action`, `join_room`, `create_room`, `bid_lp`, `end_turn`
- Server → Client: `game_state`, `room_joined`, `error_msg`, `game_over`

## Game State Shape (reference)

```js
{
  phase: "bidding" | "combat",
  turn: "player_id",
  players: {
    "player_id": {
      name: String,
      hero: String,          // e.g. "Thor", "Osiris"
      lp: Number,            // life points (also used as currency in bidding)
      position: { x, y },   // grid coordinates
      exhaustion: Number,    // reduces dice count
      cards: {
        weapon: Card | null,
        movement: Card | null,
        shield: Card | null,
        spell: Card | null
      },
      dice: [...]            // current roll results
    }
  },
  board: {
    width: 7,
    height: 7,
    tiles: [...],            // "normal" | "pillar" | "trap" | "fountain"
  },
  bidding: {
    reserve: [Card],         // cards available to bid on
    currentCard: Card | null,
    bids: { "player_id": Number }
  }
}
```
