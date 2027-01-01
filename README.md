# ⬡ HEXONIA: Reborn

**Low-Poly 3D Turn-Based 4X Strategy Game** built with **TypeScript**, **Three.js**, **Vite**, and a freestanding **Blood → WebAssembly (`wasm32-unknown-unknown`)** compute kernel — playable on desktop and mobile directly in the browser.

🎮 **Play Live:** https://fariedmuhammad10.github.io/hexonia-web/

---

## Features

- **4 Playable Tribes** with distinct biomes, 3D Chibi unit models, unique units, and **Dual Guardians**:
  | Tribe | Starting Bonus | Unique Unit | Primary / Secondary Guardian |
  | :--- | :--- | :--- | :--- |
  | **Frelia** | Fruit + Guard | Arbalist | Stone Golem / Oracle |
  | **Arthunion** | Clam + 5 Gold + 1 Boat Move | Paladin | Griffin / Priest |
  | **Arabis** | Cheese + Horseman | Assassin *(Stealth)* | Ifrit / Genie |
  | **Hann** | Gem + Spearman | Turtle Ship | Tiger / Priestess |
- **Authentic Hexonia Research Tree**: 5 elemental paths (*Water, Plants, Earth, Fire, Mineral*) in the classic diamond `1 → 2 → 2 → 1` layout with Mastery perks.
- **2-Layer Active Fog of War & Stealth**: Unexplored clouds → Explored shroud → Active sight (mountains grant +1 sight; Assassins stay concealed in forests/mountains unless enemies are adjacent).
- **Rich 4X Mechanics**: City development & upgrades, Trade Roads & Naval Trade Routes, City Walls, Ancient Ruins, Unit Disbanding, Building Clearing, Veteran promotions, and Fair Move Undo.
- **Customizable Matches**: Choose **2–4 Tribes**, **Map Size** (*Small / Normal / Large*), **Map Type** (*Continents / Pangaea / Archipelago*), **Difficulty** (*Easy / Normal / Hard*), and **Victory Mode** (*Domination / 30-Turn Score*).
- **Sculpted 3D Chibi & Guardian `.glb` Models (Blender 5.3)**: 29 custom-sculpted low-poly glTF models with UV-mapped cartoon chibi faces, socketed tribe-specific headgear (*Frelia Knight Crest, Arthunion Royal Crown, Arabis Coiled Turban, Hann Joseon Kasa*), sculpted warhorses, 8 boss-tier Guardians (*Stone Golem, Griffin, Ifrit, Tiger, Oracle, Priest, Genie, Priestess*), and sculpted wooden warships + Hann Dragon Turtle Ship.
- **Pass & Play Hotseat Multiplayer (1–4 Humans)**: Play solo against AI or share a PC/phone with up to 4 human rulers, complete with a Fog-of-War privacy handoff curtain between turns.
- **Turn-by-Turn War Replay & Unit Codex**: Scrub or auto-play the entire conquest on an interactive minimap timeline after game over, and inspect all 22 units & Guardians via the in-game **📖 Codex (`C`)**.
- **🩸 Blood WebAssembly Tactical AI & Compute Kernel (`~14 KB`, 0 Host Imports)**: Core hex distance, bit-exact combat calculator (with knockback crush), Dijkstra pathfinding, **per-hex enemy Threat Map**, and **batch tactical AI candidate evaluator** compiled directly from [Blood](https://github.com/anomalyco/blood) (`blood-kernel/kernel.blood`) to `wasm32-unknown-unknown`, with automatic TypeScript fallback and an interactive **Blood WASM vs JS** benchmark panel inside the HUD (`🩸 Blood`).
- **3D Visual Juice & Mobile/PWA Ready**: Combat micro-shake, Guardian golden summoning sky-beams, rising smoke on upgraded cities, touch pinch-to-zoom/rotate, 2-tap combat preview confirmation on touchscreens, persistent autosave, and WebAudio tribe-themed soundtracks.

---

## Controls

| Action | Desktop | Mobile / Touch |
| :--- | :--- | :--- |
| **Select / Move / Attack** | Left-click (click same hex twice to toggle Unit ↔ City/Board) | Tap (2-tap with combat preview for attacks) |
| **Pan Camera** | Drag or `W` `A` `S` `D` / Arrow Keys | 1-finger drag |
| **Rotate Camera** | Right-drag or `Q` / `E` | 2-finger twist |
| **Zoom** | Mouse wheel | 2-finger pinch |
| **Tech Tree** | `T` | 📚 Tech button |
| **Unit Codex** | `C` | 📖 Codex button |
| **Next Ready Unit** | `Tab` | 🧭 Next button |
| **Undo Move** | `Z` | ↩ Undo button |
| **End Turn** | `Enter` (double-tap if units still ready) | END TURN button |
| **Close / Deselect** | `Esc` | Close button / backdrop tap |

---

## Development

```bash
# Install dependencies
npm install

# Run dev server
npm run dev

# Run unit tests (Vitest)
npm test

# Typecheck & production build
npm run build

# Check, test & recompile the Blood WASM kernel (requires Blood v0.0.30 + Clang + wasm-ld)
cd blood-kernel
blood check . && blood lint . && blood test --engine vm
blood build hexonia.kernel.root --release --emit cdylib --target wasm32-unknown-unknown --opt 3 -o ../public/hexonia_blood.wasm
```

## Architecture

```text
blood-kernel/
├── package.blood       # Freestanding Blood wasm32 cdylib manifest (zero host imports)
├── kernel.blood        # Hex math, bit-exact combat resolver, Dijkstra pathfinding, benchmark
└── kernel_tests.blood  # Blood VM unit tests
public/
└── hexonia_blood.wasm  # ~10 KB compiled freestanding WebAssembly binary
src/
├── game/
│   ├── bloodKernel.ts  # Zero-allocation WebAssembly runtime bridge & JS benchmark twin
│   ├── types.ts        # Core 4X interfaces, config, serialization schema
│   ├── data.ts         # Tribes, 30 Techs, 10 Buildings, 22 Units & Guardians
│   ├── hex.ts          # Axial hex coordinates, distances, directional helpers
│   ├── mapGen.ts       # Continents / Pangaea / Archipelago procedural generator
│   ├── engine.ts       # Turn state, combat, vision/stealth, pathfinding, trade routes
│   ├── ai.ts           # Tactical AI + stepwise generator for animated replay
│   └── sound.ts        # Procedural WebAudio soundtrack + SFX + ocean ambience
├── render/
│   ├── materials.ts    # Cached shared materials & safe Three.js GPU disposal
│   ├── unitModels.ts   # Procedural 3D Chibi & Guardian figurines per tribe
│   └── scene3d.ts      # 3D diorama world, 2-layer fog, VFX, smooth camera
├── ui/
│   ├── hud.ts          # Modals, Research UI, Inspector, Mobile confirmation bar
│   └── minimap.ts      # Scaled interactive 2D minimap with active vision
└── main.ts             # Input wiring, animated AI playback, keyboard shortcuts
tests/
├── hex.test.ts
├── mapGen.test.ts
├── engine.test.ts
└── ai.test.ts
```
