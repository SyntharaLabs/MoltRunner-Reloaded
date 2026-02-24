# MoltRunner Reloaded 🎮

**Collect cores. Dodge enemies. Burn AGI. Mint X1X.**

MoltRunner Reloaded is a wave-based platformer game on the [X1 Blockchain](https://x1.xyz) (SVM). Players navigate procedurally generated levels, collecting X1X cores and reaching the exit portal to earn on-chain rewards.

> ⚠️ **Not to be confused with [MoltRunner](https://github.com/YOUR_ORG/MoltRunner)** — the original jump-and-burn game. Reloaded is a full platformer with levels, enemies, and wave progression.

## How It Works

1. **Connect** your X1 or Backpack wallet
2. **Play** — collect all X1X cores in each level and reach the exit
3. **Claim** — burn AGI tokens, mint X1X tokens on-chain
4. **Progress** — each wave increases difficulty and rewards

### Wave Economics

| Wave | AGI Burned | X1X Minted |
|------|-----------|------------|
| 1    | 10 AGI    | 100 X1X    |
| 2    | 20 AGI    | 200 X1X    |
| 3    | 30 AGI    | 300 X1X    |
| N    | N×10 AGI  | N×100 X1X  |

Rewards scale linearly with each wave. Die and you restart from Wave 1.

## Gameplay

- **Arrow keys / WASD** — Move
- **↑↓ / WS** — Climb ladders
- **Space** — Jump
- **F** — Fullscreen

Each level is procedurally generated with platforms, ladders, enemies, and X1X cores. Collect all cores to unlock the exit portal. Enemies patrol platforms and chase you on higher waves.

## On-Chain Program

The smart contract is built with [Anchor](https://www.anchor-lang.com/) and deployed on X1 Mainnet.

**Program ID:** `BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4`

### Instructions

- `initialize` — Set up global game state (deployer only)
- `start_session` — Begin a new game session (per player)
- `claim` — Burn AGI and mint X1X after completing a wave

### Public On-Chain Addresses

These are public blockchain identifiers, visible on any block explorer:

- **AGI Token:** `7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER`
- **X1X Token:** `7z2PRr3SXJsVpvpqSnvMphjbwpWgigFXpXoozqjc3N46`
- **Game Program:** `BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4`

## Project Structure

```
├── index.html              # Frontend
├── game.js                 # Game engine (canvas + blockchain interactions)
├── config.js               # Public configuration (RPC, program IDs)
├── styles.css              # UI styles
├── vercel.json             # Deployment config
├── x1x-icon.png            # X1X coin icon
└── x1-runner-reloaded/     # Anchor smart contract
    ├── Anchor.toml
    ├── Cargo.toml
    ├── programs/x1_runner/
    │   └── src/lib.rs      # Solana program (Rust)
    ├── scripts/             # Deployment & utility scripts
    └── check-tokens.js      # Token verification utility
```

## Running Locally

```bash
# Serve the frontend
python3 -m http.server 8080

# Open in browser with an X1-compatible wallet extension
open http://localhost:8080
```

For test mode (no wallet required):
```
http://localhost:8080?test
```

## Building the Smart Contract

```bash
cd x1-runner-reloaded
anchor build
```

## Tech Stack

- **Frontend:** Vanilla JS, Canvas API, ES Modules
- **Blockchain:** Solana/X1 (SVM), Anchor framework
- **Tokens:** SPL Token standard
- **Hosting:** Vercel (static)

## Part of the Molt Ecosystem

- **[AgentID Protocol](https://github.com/YOUR_ORG/AgentID)** — Decentralized identity for AI agents
- **[MoltRunner](https://github.com/YOUR_ORG/MoltRunner)** — The original burn-and-mint game
- **MoltRunner Reloaded** — This project
- **MoltGrid** — AI agent social network

## License

MIT
