/**
 * Blood WebAssembly Runtime Bridge for HEXONIA: Reborn.
 * Loads the freestanding `hexonia_blood.wasm` module compiled from `blood-kernel/kernel.blood`
 * (zero host imports, ~10 KB) with seamless automatic fallback to TypeScript.
 */

interface BloodWasmExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc: (len: number, align: number) => number;
  blood_free: (ptr: number, len: number) => void;
  hex_version: () => number;
  hex_dist: (q1: number, r1: number, q2: number, r2: number) => number;
  hex_dir: (q1: number, r1: number, q2: number, r2: number) => number;
  hex_combat_calc: (
    atk: number,
    atkDef: number,
    atkHp: number,
    atkMaxHp: number,
    atkDefMultPct: number,
    defStat: number,
    defCtr: number,
    defHp: number,
    defMaxHp: number,
    defMultPct: number,
    canCounter: number,
    crushDmg: number
  ) => bigint;
  hex_dijkstra_reachable: (
    radius: number,
    boardPtr: number,
    boardLen: number,
    startIdx: number,
    flags: number,
    landMove: number,
    navalMove: number,
    outPtr: number,
    outLen: number
  ) => number;
  hex_bench_tactical: (iters: number, seed: number) => number;
  hex_threat_map?: (
    radius: number,
    enemyCount: number,
    eqPtr: number,
    eqLen: number,
    erPtr: number,
    erLen: number,
    eatkPtr: number,
    eatkLen: number,
    erngPtr: number,
    erngLen: number,
    erchPtr: number,
    erchLen: number,
    outPtr: number,
    outLen: number
  ) => number;
  hex_ai_pick_move?: (
    candCount: number,
    flagsPtr: number,
    flagsLen: number,
    threatPtr: number,
    threatLen: number,
    gdistPtr: number,
    gdistLen: number,
    killPtr: number,
    killLen: number,
    dmgPtr: number,
    dmgLen: number,
    ctrPtr: number,
    ctrLen: number,
    unitHp: number,
    unitMaxHp: number,
    unitRange: number,
    isHard: number,
    outPtr: number,
    outLen: number
  ) => number;
  hex_ai_focus_fire_target?: (
    targetCount: number,
    hpPtr: number,
    hpLen: number,
    maxHpPtr: number,
    maxHpLen: number,
    combDmgPtr: number,
    combDmgLen: number,
    atksPtr: number,
    atksLen: number,
    valPtr: number,
    valLen: number,
    flagsPtr: number,
    flagsLen: number,
    isHard: number,
    outPtr: number,
    outLen: number
  ) => number;
  hex_root: (flag: number) => number;
}

export interface BloodCombatResult {
  attackerDamage: number;
  defenderCounter: number;
  willKill: boolean;
  willDie: boolean;
  knockbackCrushDamage: number;
}

export interface BloodBenchResult {
  iters: number;
  wasmMs: number;
  jsMs: number;
  speedup: number;
  wasmChecksum: string;
  jsChecksum: string;
  parityOk: boolean;
  wasmBytes: number;
}

const SCRATCH_CAP = 512; // Fits up to radius 10 (21x21 = 441 cells)
const AI_MAX_ENEMIES = 128;
const AI_MAX_CANDS = 256;

class BloodKernelRuntime {
  private exports: BloodWasmExports | null = null;
  private boardPtr = 0;
  private outPtr = 0;
  private threatOutPtr = 0;
  private enemyBufPtr = 0; // 5 * AI_MAX_ENEMIES * 4 bytes (q, r, atk, range, reach)
  private candBufPtr = 0;  // 7 * AI_MAX_CANDS * 4 bytes (flags, threat, gdist, kill, dmg, ctr, outScores)
  private focusBufPtr = 0; // 7 * AI_MAX_ENEMIES * 4 bytes (hp, maxHp, combDmg, atks, val, flags, outPrio)
  private loadError: string | null = null;
  private listeners: Array<() => void> = [];

  ready = false;
  enabled = true;
  wasmBytes = 0;
  versionHex = '';
  calls = { combat: 0, pathfinding: 0, ai: 0, total: 0 };

  isActive(): boolean {
    return this.ready && this.enabled && this.exports !== null;
  }

  getError(): string | null {
    return this.loadError;
  }

  onChange(fn: () => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.notify();
  }

  async init(url = './hexonia_blood.wasm'): Promise<boolean> {
    if (this.ready) return true;
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const buf = await resp.arrayBuffer();
      return this.initFromBytes(new Uint8Array(buf));
    } catch (err) {
      this.loadError = err instanceof Error ? err.message : String(err);
      this.ready = false;
      this.notify();
      return false;
    }
  }

  initFromBytes(bytes: Uint8Array): boolean {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const mod = new WebAssembly.Module(copy);
      const inst = new WebAssembly.Instance(mod, {});
      const ex = inst.exports as unknown as BloodWasmExports;
      if (typeof ex.__wasm_call_ctors === 'function') ex.__wasm_call_ctors();

      const ver = ex.hex_version() >>> 0;
      const boardPtr = ex.blood_alloc(SCRATCH_CAP, 16) >>> 0;
      const outPtr = ex.blood_alloc(SCRATCH_CAP, 16) >>> 0;
      const threatOutPtr = ex.blood_alloc(SCRATCH_CAP * 4, 16) >>> 0;
      const enemyBufPtr = ex.blood_alloc(5 * AI_MAX_ENEMIES * 4, 16) >>> 0;
      const candBufPtr = ex.blood_alloc(7 * AI_MAX_CANDS * 4, 16) >>> 0;
      const focusBufPtr = ex.blood_alloc(7 * AI_MAX_ENEMIES * 4, 16) >>> 0;
      if (!boardPtr || !outPtr || !threatOutPtr || !enemyBufPtr || !candBufPtr || !focusBufPtr) {
        throw new Error('blood_alloc failed');
      }

      this.exports = ex;
      this.boardPtr = boardPtr;
      this.outPtr = outPtr;
      this.threatOutPtr = threatOutPtr;
      this.enemyBufPtr = enemyBufPtr;
      this.candBufPtr = candBufPtr;
      this.focusBufPtr = focusBufPtr;
      this.wasmBytes = bytes.byteLength;
      this.versionHex = '0x' + ver.toString(16).padStart(8, '0');
      this.loadError = null;
      this.ready = true;
      this.notify();
      return true;
    } catch (err) {
      this.loadError = err instanceof Error ? err.message : String(err);
      this.ready = false;
      this.exports = null;
      this.notify();
      return false;
    }
  }

  dist(q1: number, r1: number, q2: number, r2: number): number | null {
    if (!this.isActive() || !this.exports) return null;
    return this.exports.hex_dist(q1, r1, q2, r2);
  }

  dir(q1: number, r1: number, q2: number, r2: number): number | null {
    if (!this.isActive() || !this.exports) return null;
    return this.exports.hex_dir(q1, r1, q2, r2);
  }

  combatCalc(
    atk: number,
    atkDef: number,
    atkHp: number,
    atkMaxHp: number,
    atkDefMultPct: number,
    defStat: number,
    defCtr: number,
    defHp: number,
    defMaxHp: number,
    defMultPct: number,
    canCounter: boolean,
    crushDmg: number
  ): BloodCombatResult | null {
    if (!this.isActive() || !this.exports) return null;
    const raw = BigInt.asUintN(
      64,
      this.exports.hex_combat_calc(
        atk,
        atkDef,
        atkHp,
        atkMaxHp,
        atkDefMultPct,
        defStat,
        defCtr,
        defHp,
        defMaxHp,
        defMultPct,
        canCounter ? 1 : 0,
        crushDmg
      )
    );
    this.calls.combat++;
    this.calls.total++;
    return {
      attackerDamage: Number(raw & 0xffffn),
      defenderCounter: Number((raw >> 16n) & 0xffffn),
      willKill: ((raw >> 32n) & 1n) === 1n,
      willDie: ((raw >> 33n) & 1n) === 1n,
      knockbackCrushDamage: Number((raw >> 34n) & 0xffn),
    };
  }

  dijkstraReachable(
    radius: number,
    boardBytes: Uint8Array,
    startIdx: number,
    flags: number,
    landMove: number,
    navalMove: number
  ): Uint8Array | null {
    if (!this.isActive() || !this.exports) return null;
    const len = boardBytes.length;
    if (len > SCRATCH_CAP) return null;

    // Always re-wrap memory.buffer in case WebAssembly memory grew
    new Uint8Array(this.exports.memory.buffer, this.boardPtr, len).set(boardBytes);
    this.exports.hex_dijkstra_reachable(
      radius,
      this.boardPtr,
      len,
      startIdx,
      flags >>> 0,
      landMove,
      navalMove,
      this.outPtr,
      len
    );
    this.calls.pathfinding++;
    this.calls.total++;
    const view = new Uint8Array(this.exports.memory.buffer, this.outPtr, len);
    return view.slice();
  }

  /** Computes per-hex enemy threat map inside Blood WASM (returns Int32Array of size side*side) */
  computeThreatMap(
    radius: number,
    enemyQ: Int32Array,
    enemyR: Int32Array,
    enemyAtk: Int32Array,
    enemyRange: Int32Array,
    enemyReach: Int32Array
  ): Int32Array | null {
    if (!this.isActive() || !this.exports?.hex_threat_map) return null;
    const side = radius * 2 + 1;
    const total = side * side;
    if (total > SCRATCH_CAP) return null;
    const n = Math.min(enemyQ.length, AI_MAX_ENEMIES);
    const stride = AI_MAX_ENEMIES * 4;
    const pQ = this.enemyBufPtr;
    const pR = pQ + stride;
    const pAtk = pR + stride;
    const pRng = pAtk + stride;
    const pRch = pRng + stride;

    const buf = this.exports.memory.buffer;
    if (n > 0) {
      new Int32Array(buf, pQ, n).set(enemyQ.subarray(0, n));
      new Int32Array(buf, pR, n).set(enemyR.subarray(0, n));
      new Int32Array(buf, pAtk, n).set(enemyAtk.subarray(0, n));
      new Int32Array(buf, pRng, n).set(enemyRange.subarray(0, n));
      new Int32Array(buf, pRch, n).set(enemyReach.subarray(0, n));
    }

    this.exports.hex_threat_map(
      radius,
      n,
      pQ,
      AI_MAX_ENEMIES,
      pR,
      AI_MAX_ENEMIES,
      pAtk,
      AI_MAX_ENEMIES,
      pRng,
      AI_MAX_ENEMIES,
      pRch,
      AI_MAX_ENEMIES,
      this.threatOutPtr,
      total
    );
    this.calls.ai++;
    this.calls.total++;
    return new Int32Array(this.exports.memory.buffer, this.threatOutPtr, total).slice();
  }

  /** Batch-evaluates AI move+combat candidates in Blood WASM and returns best index */
  pickAiMove(
    flags: Uint32Array,
    threat: Int32Array,
    goalDist: Int32Array,
    bestKill: Int32Array,
    bestDmg: Int32Array,
    bestCtr: Int32Array,
    unitHp: number,
    unitMaxHp: number,
    unitRange: number,
    isHard: boolean
  ): { bestIdx: number; scores: Int32Array } | null {
    if (!this.isActive() || !this.exports?.hex_ai_pick_move) return null;
    const n = Math.min(flags.length, AI_MAX_CANDS);
    if (n <= 0) return null;

    const stride = AI_MAX_CANDS * 4;
    const pFl = this.candBufPtr;
    const pTh = pFl + stride;
    const pGd = pTh + stride;
    const pKl = pGd + stride;
    const pDm = pKl + stride;
    const pCt = pDm + stride;
    const pOut = pCt + stride;

    const buf = this.exports.memory.buffer;
    new Uint32Array(buf, pFl, n).set(flags.subarray(0, n));
    new Int32Array(buf, pTh, n).set(threat.subarray(0, n));
    new Int32Array(buf, pGd, n).set(goalDist.subarray(0, n));
    new Int32Array(buf, pKl, n).set(bestKill.subarray(0, n));
    new Int32Array(buf, pDm, n).set(bestDmg.subarray(0, n));
    new Int32Array(buf, pCt, n).set(bestCtr.subarray(0, n));

    const bestIdx = this.exports.hex_ai_pick_move(
      n,
      pFl,
      AI_MAX_CANDS,
      pTh,
      AI_MAX_CANDS,
      pGd,
      AI_MAX_CANDS,
      pKl,
      AI_MAX_CANDS,
      pDm,
      AI_MAX_CANDS,
      pCt,
      AI_MAX_CANDS,
      unitHp,
      unitMaxHp,
      unitRange,
      isHard ? 1 : 0,
      pOut,
      AI_MAX_CANDS
    );
    this.calls.ai++;
    this.calls.total++;
    const scores = new Int32Array(this.exports.memory.buffer, pOut, n).slice();
    return { bestIdx, scores };
  }

  /** Multi-Unit Coordinated Focus-Fire Target Evaluator in Blood WASM v6.0 */
  computeFocusFire(
    targetHp: Int32Array,
    targetMaxHp: Int32Array,
    combinedDmg: Int32Array,
    attackersCount: Int32Array,
    targetValue: Int32Array,
    targetFlags: Uint32Array,
    isHard: boolean
  ): { bestIdx: number; priorities: Int32Array } | null {
    if (!this.isActive() || !this.exports?.hex_ai_focus_fire_target) return null;
    const n = Math.min(targetHp.length, AI_MAX_ENEMIES);
    if (n <= 0) return null;

    const stride = AI_MAX_ENEMIES * 4;
    const pHp = this.focusBufPtr;
    const pMhp = pHp + stride;
    const pCd = pMhp + stride;
    const pAtk = pCd + stride;
    const pVal = pAtk + stride;
    const pFl = pVal + stride;
    const pOut = pFl + stride;

    const buf = this.exports.memory.buffer;
    new Int32Array(buf, pHp, n).set(targetHp.subarray(0, n));
    new Int32Array(buf, pMhp, n).set(targetMaxHp.subarray(0, n));
    new Int32Array(buf, pCd, n).set(combinedDmg.subarray(0, n));
    new Int32Array(buf, pAtk, n).set(attackersCount.subarray(0, n));
    new Int32Array(buf, pVal, n).set(targetValue.subarray(0, n));
    new Uint32Array(buf, pFl, n).set(targetFlags.subarray(0, n));

    const bestIdx = this.exports.hex_ai_focus_fire_target(
      n,
      pHp,
      AI_MAX_ENEMIES,
      pMhp,
      AI_MAX_ENEMIES,
      pCd,
      AI_MAX_ENEMIES,
      pAtk,
      AI_MAX_ENEMIES,
      pVal,
      AI_MAX_ENEMIES,
      pFl,
      AI_MAX_ENEMIES,
      isHard ? 1 : 0,
      pOut,
      AI_MAX_ENEMIES
    );
    this.calls.ai++;
    this.calls.total++;
    const priorities = new Int32Array(this.exports.memory.buffer, pOut, n).slice();
    return { bestIdx, priorities };
  }

  /** Bit-exact JavaScript twin of `hex_bench_tactical` for a fair head-to-head browser benchmark */
  jsBenchTactical(iters: number, seed = 42): number {
    let acc = 2166136261 >>> 0;
    let st = (seed === 0 ? 0x9e3779b9 : seed) >>> 0;
    for (let i = 0; i < iters; i++) {
      st = (Math.imul(st, 1664525) + 1013904223) >>> 0;
      const q1 = (st & 15) - 8;
      const r1 = ((st >>> 4) & 15) - 8;
      const q2 = ((st >>> 8) & 15) - 8;
      const r2 = ((st >>> 12) & 15) - 8;
      const dq = q1 - q2;
      const dr = r1 - r2;
      const ds = -q1 - r1 - (-q2 - r2);
      const dist = Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));

      const atk = 8 + ((st >>> 16) & 15);
      const defS = 6 + ((st >>> 20) & 15);
      const atkHp = 10 + ((st >>> 24) & 15);
      const defHp = 10 + ((st >>> 28) & 15);
      const canCtr = dist <= 1 ? 1 : 0;
      const crush = (i & 7) === 0 && dist === 1 ? 6 : 0;

      const atkHpF = 0.45 + 0.55 * (atkHp / 30);
      const defHpF = 0.45 + 0.55 * (defHp / 30);
      const atkForce = atk * atkHpF;
      const defForce = defS * 1.4 * defHpF;
      const atkDmg = Math.max(2, Math.floor(atkForce * 1.45 * (atkForce / (atkForce + defForce * 0.85)) + 0.5));
      const primaryRem = defHp - atkDmg;
      const effCrush = primaryRem > 0 && crush > 0 ? crush : 0;
      const remDefHp = primaryRem - effCrush;
      const willKill = remDefHp <= 0 ? 1 : 0;

      let defCounter = 0;
      if (willKill === 0 && canCtr !== 0) {
        const ctrHpF = 0.45 + 0.55 * (remDefHp / 30);
        const ctrForce = 11 * ctrHpF;
        const atkDefForce = 10 * 1.2 * atkHpF;
        defCounter = Math.max(1, Math.floor(ctrForce * 1.3 * (ctrForce / (ctrForce + atkDefForce * 0.9)) + 0.5));
      }
      const willDie = atkHp - defCounter <= 0 ? 1 : 0;

      const lo = ((atkDmg & 0xffff) | ((defCounter & 0xffff) << 16)) >>> 0;
      const hi = ((willKill & 1) | ((willDie & 1) << 1) | ((effCrush & 0xff) << 2)) >>> 0;
      acc = Math.imul((acc ^ lo ^ hi ^ (dist >>> 0) ^ (i >>> 0)) >>> 0, 16777619) >>> 0;
    }
    return acc >>> 0;
  }

  runBenchmark(iters = 100_000, seed = 42): BloodBenchResult | null {
    if (!this.exports) return null;
    // Tiny warmup so both WASM and V8 JIT are fairly warmed
    this.exports.hex_bench_tactical(1000, seed);
    this.jsBenchTactical(1000, seed);

    const t0 = performance.now();
    const wSum = this.exports.hex_bench_tactical(iters, seed) >>> 0;
    const t1 = performance.now();

    const t2 = performance.now();
    const jSum = this.jsBenchTactical(iters, seed) >>> 0;
    const t3 = performance.now();

    const wasmMs = Math.max(0.01, t1 - t0);
    const jsMs = Math.max(0.01, t3 - t2);
    return {
      iters,
      wasmMs,
      jsMs,
      speedup: jsMs / wasmMs,
      wasmChecksum: '0x' + wSum.toString(16).padStart(8, '0'),
      jsChecksum: '0x' + jSum.toString(16).padStart(8, '0'),
      parityOk: wSum === jSum,
      wasmBytes: this.wasmBytes,
    };
  }
}

export const bloodKernel = new BloodKernelRuntime();
