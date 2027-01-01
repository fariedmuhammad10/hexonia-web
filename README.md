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
- **Tactical AI & Animated Turns**: AI builds Roads, fortifies Cities with Walls, optimizes adjacency buildings, kites with ranged units, retreats after cavalry strikes, and animates visible enemy moves with a one-click Skip button.
- **🩸 Blood WebAssembly Compute Kernel (`~10 KB`, 0 Host Imports)**: Core hex distance, bit-exact combat calculator (with knockback crush), and Dijkstra pathfinding compiled directly from [Blood](https://github.com/anomalyco/blood) (`blood-kernel/kernel.blood`) to `wasm32-unknown-unknown`, with automatic TypeScript fallback and an interactive **Blood WASM vs JS** benchmark panel inside the HUD (`🩸 Blood`).
- **Mobile & PWA Ready**: Touch pinch-to-zoom/rotate, 2-tap combat preview confirmation on touchscreens, responsive minimap, persistent autosave & audio preferences, and WebAudio tribe-themed soundtracks.

---

## Controls

| Action | Desktop | Mobile / Touch |
| :--- | :--- | :--- |
| **Select / Move / Attack** | Left-click (click same hex twice to toggle Unit ↔ City/Board) | Tap (2-tap with combat preview for attacks) |
| **Pan Camera** | Drag or `W` `A` `S` `D` / Arrow Keys | 1-finger drag |
| **Rotate Camera** | Right-drag or `Q` / `E` | 2-finger twist |
| **Zoom** | Mouse wheel | 2-finger pinch |
| **Tech Tree** | `T` | 📚 Tech button |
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
