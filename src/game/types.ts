export type TribeId = 'frelia' | 'arthunion' | 'arabis' | 'hann' | 'katumba' | 'ragnar';

export type TerrainType = 'ocean' | 'water' | 'plain' | 'forest' | 'mountain';

export type ResourceType = 'fruit' | 'clam' | 'cheese' | 'gem' | 'meat';

export type BuildingType =
  | 'farm'
  | 'windmill'
  | 'coral_farm'
  | 'fish_farm'
  | 'camp'
  | 'pasture'
  | 'mine'
  | 'quarry'
  | 'lumber_mill'
  | 'paper_mill';

export type TechPath = 'plants' | 'water' | 'fire' | 'mineral' | 'earth';

export type TechId =
  // Plants
  | 'fruit'
  | 'farm'
  | 'windmill'
  | 'guard'
  | 'city_wall'
  | 'plant_mastery'
  // Water
  | 'clam'
  | 'coral_farm'
  | 'fish_farm'
  | 'water_bomber'
  | 'ocean_admiral'
  | 'water_mastery'
  // Fire
  | 'cheese'
  | 'camp'
  | 'pasture'
  | 'horseman'
  | 'knight'
  | 'fire_mastery'
  // Mineral
  | 'gem'
  | 'mine'
  | 'quarry'
  | 'spearman'
  | 'swordsman'
  | 'mineral_mastery'
  // Earth
  | 'meat'
  | 'lumber_mill'
  | 'paper_mill'
  | 'archer'
  | 'cannon'
  | 'earth_mastery';

export type UnitTypeId =
  // Generic units
  | 'warrior'
  | 'guard'
  | 'horseman'
  | 'spearman'
  | 'archer'
  | 'knight'
  | 'swordsman'
  | 'cannon'
  | 'bomber'
  | 'admiral'
  // Tribe Unique units
  | 'arbalist'
  | 'paladin'
  | 'assassin'
  | 'turtle_ship'
  | 'jaguar_warrior'
  | 'berserker'
  // Primary Guardians
  | 'stone_golem'
  | 'griffin'
  | 'ifrit'
  | 'tiger'
  | 'quetzal'
  | 'frost_yeti'
  // Secondary Guardians
  | 'oracle'
  | 'priest'
  | 'genie'
  | 'priestess'
  | 'shaman'
  | 'valkyrie';

export type UnitAbility =
  | 'rush'
  | 'retreat'
  | 'rampage'
  | 'pierce'
  | 'splash'
  | 'knockback'
  | 'hellfire'
  | 'flight'
  | 'stealth'
  | 'heal_aura';

export interface AxialCoord {
  q: number;
  r: number;
}

export interface TribeDef {
  id: TribeId;
  name: string;
  title: string;
  description: string;
  startingTech: TechId;
  startingExtraUnit?: UnitTypeId;
  startingExtraGold?: number;
  boatMoveBonus?: number;
  uniqueUnit: UnitTypeId;
  guardianUnit: UnitTypeId;
  secondaryGuardian: UnitTypeId;
  colors: {
    primary: string;
    secondary: string;
    accent: string;
    plain: string;
    forest: string;
    mountain: string;
    roof: string;
  };
  cityNames: string[];
}

export interface TechDef {
  id: TechId;
  name: string;
  path: TechPath;
  tier: number; // 1..4 (col 1 root, col 2, col 3, col 4 mastery)
  prereqs: TechId[];
  baseCost: number;
  description: string;
  icon: string;
  unlocksUnit?: UnitTypeId;
  unlocksBuilding?: BuildingType;
  unlocksResource?: ResourceType;
}

export interface BuildingDef {
  id: BuildingType;
  name: string;
  tech: TechId;
  cost: number;
  devPoints: number;
  allowedTerrains: TerrainType[];
  bonusAdjacent?: BuildingType;
  description: string;
}

export interface UnitStats {
  hp: number;
  attack: number;
  defense: number;
  counter: number;
  move: number;
  range: number;
  sight: number;
}

export interface UnitDef {
  id: UnitTypeId;
  name: string;
  waterName?: string;
  cost: number;
  tech: TechId | null;
  tribeOnly?: TribeId;
  isGuardian?: boolean;
  stats: UnitStats;
  waterStats?: UnitStats;
  abilities: UnitAbility[];
  description: string;
}

export interface Tile {
  q: number;
  r: number;
  key: string;
  terrain: TerrainType;
  biome: TribeId;
  resource: ResourceType | null;
  building: BuildingType | null;
  hasRoad: boolean;
  hasRuins: boolean;
  ownerCityId: string | null;
  elevation: number;
}

export interface City {
  id: string;
  name: string;
  q: number;
  r: number;
  tileKey: string;
  ownerId: TribeId | null; // null = neutral village
  isCapital: boolean;
  isOriginalCapital?: boolean;
  level: number;
  devPoints: number;
  devNeeded: number;
  hasWall: boolean;
  connectedToCapital: boolean;
  tradeGrantedTribes?: TribeId[];
  borderRadius: number;
  popBonus: number;
  goldBonus: number;
  sightBonus: number;
  pendingUpgrades: number[];
  capturingBy: TribeId | null;
}

export interface Unit {
  id: string;
  type: UnitTypeId;
  ownerId: TribeId;
  homeCityId: string | null;
  q: number;
  r: number;
  tileKey: string;
  hp: number;
  maxHp: number;
  kills: number;
  veteran: boolean;
  hasMoved: boolean;
  hasAttacked: boolean;
  canRetreat: boolean;
  isNaval: boolean;
  justTrained: boolean;
}

export interface PlayerState {
  tribeId: TribeId;
  isHuman: boolean;
  alive: boolean;
  gold: number;
  score: number;
  techs: Set<TechId>;
  explored: Set<string>;
}

export type MapSize = 'small' | 'normal' | 'large';
export type MapType = 'continents' | 'pangaea' | 'archipelago';
export type TribeCount = 2 | 3 | 4 | 5 | 6;
export type Difficulty = 'easy' | 'normal' | 'hard';
export type GameMode = 'domination' | 'score';

export interface GameConfig {
  playerTribe: TribeId;
  mapSize: MapSize;
  difficulty: Difficulty;
  mode: GameMode;
  mapType?: MapType;
  tribeCount?: TribeCount;
  humanCount?: 1 | 2 | 3 | 4 | 5 | 6;
}

export interface ReplaySnapshot {
  turn: number;
  cities: Array<{ q: number; r: number; ownerId: TribeId | null; isCapital: boolean }>;
  units: Array<{ q: number; r: number; ownerId: TribeId }>;
  scores: Record<TribeId, number>;
}

export interface CombatPreview {
  attackerDamage: number;
  defenderCounter: number;
  willKill: boolean;
  willDie: boolean;
  defenseMultiplier: number;
  splashTargets: string[];
  pierceTargets: string[];
  hellfireTargets: string[];
  knockbackTo: string | null;
  knockbackCrush: boolean;
  knockbackCrushDamage: number;
}

export interface GameEvent {
  type:
    | 'move'
    | 'attack'
    | 'projectile'
    | 'hellfire'
    | 'shockwave'
    | 'heal_aura'
    | 'kill'
    | 'harvest'
    | 'build'
    | 'demolish'
    | 'disband'
    | 'undo'
    | 'road'
    | 'capture'
    | 'levelup'
    | 'guardian'
    | 'ruins'
    | 'heal'
    | 'train'
    | 'research'
    | 'veteran'
    | 'turn'
    | 'victory'
    | 'defeat';
  tileKey?: string;
  fromKey?: string;
  toKey?: string;
  damage?: number;
  unitId?: string;
  unitType?: UnitTypeId;
  tribeId?: TribeId;
  message?: string;
  color?: string;
}

export interface CityUpgradeChoice {
  cityId: string;
  level: number;
  optionA: { id: string; label: string; desc: string; icon: string };
  optionB: { id: string; label: string; desc: string; icon: string };
  isGuardian?: boolean;
  guardianTypeA?: UnitTypeId;
  guardianTypeB?: UnitTypeId;
}

export interface SerializedGameState {
  version: number;
  savedAt: number;
  config: GameConfig;
  activeTribes?: TribeId[];
  activeHumanTribe?: TribeId;
  turn: number;
  maxTurns: number;
  radius: number;
  nextUnitId: number;
  winner: TribeId | null;
  gameOver: boolean;
  turnLog?: string[];
  replayHistory?: ReplaySnapshot[];
  tiles: Tile[];
  cities: City[];
  units: Unit[];
  players: Array<{
    tribeId: TribeId;
    isHuman: boolean;
    alive: boolean;
    gold: number;
    score: number;
    techs: TechId[];
    explored: string[];
  }>;
}
