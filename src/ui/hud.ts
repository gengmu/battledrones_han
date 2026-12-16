import { BUILDINGS, ECONOMY, GOLIATH, INFANTRY as INF, LIFELINE, OBJECTIVES, POWERS, TICK_RATE, UNITS } from "../sim/balance";
import { buildingBlocker, queuesOf, unitBlocker } from "../sim/economy";
import { Vis } from "../sim/fog";
import { anchorBlocker, modeProgress, unitCost, weaponReady } from "../sim/goliath";
import { isTransport, squadAlive, squadSize, unitSeenBy } from "../sim/infantry";
import { liftedBy } from "../sim/lift";
import { goliathBase } from "../sim/rules";
import type { BuildingKind, Faction, GoliathWeapon, PerSide, QueueItem, Unit, UnitKind, World } from "../sim/types";
import { hasBuilding } from "../sim/world";
import { sfx } from "../game/audio";
import { mapThumbUrl } from "../game/assets";
import type { Controller } from "../game/controller";
import { PLAYER, isArmyUnit, isProducer, isRooted, pickProducer } from "../game/controller";
import { onAnnounce, type Announcement } from "../game/announce";
import { radioCue } from "../game/announcer";
import { mountAudioToggles } from "./audio-panel";
import { createSurvivalHud } from "./survival";
import { NAMED_RANK, heroLine, killsLabel, stars } from "../game/heroes";
import { addReportSection, showReport } from "./report";
import { markBanned, pauseRulesHtml } from "./career";
import { rematchToken } from "../game/mode";
import { createOpsHud } from "./ops";
import { mountHudLayout } from "./layout";
import { HINTS, HintQueue, type HintOffer } from "../game/hints";
import { fullscreen } from "./fullscreen";
import { mapById } from "../sim/maps";
import { SIDE_NAME, iconUrl } from "../game/side-style";
import { sidesOf } from "../sim/sides";

export interface HudApi {
  world: World;
  ctrl: Controller;
  /** The ground the camera sees (tiles; a trapezoid under the tilted view), outlined on the minimap. */
  viewQuad(): { x: number; y: number }[];
  centerCamera(wx: number, wy: number): void;
  zoomBy(factor: number): void;
  matchSeconds(): number;
  /** Spectator mode: each side's AI strategy name (a four-player map's four), else null. */
  strategies: PerSide<string> | null;
  enemy: { strategy: string; difficulty: string };
  /** Extra info-card line for a build option (the counter advisor). */
  cardNote?(kind: UnitKind | BuildingKind): string | null;
  /** Battlefield wrecks the player knows about (tiles), drawn as gold minimap dots. */
  wrecks?: () => { x: number; y: number }[];
  /** While a calldown is armed: the "Tap map: …" chip and its cancel (powers). */
  targetChip?: () => { label: string; cancel(): void } | null;
  /** Calldown reticles in flight (tiles), drawn as rings on the minimap. */
  calldowns?: () => { x: number; y: number; r: number; enemy: boolean }[];
  /** A big moment owns the screen (opener cards, the finale): no new hints, the hint clock stops. */
  busy?: () => boolean;
  /** Extra minimap marks (map objectives), drawn over the unit blips; k = minimap px per tile. */
  minimapOverlay?: (ctx: CanvasRenderingContext2D, k: number) => void;
  /**
   * Uncharted (mode.ts unchartedMatch, read once at the start): the map is played blind. The minimap
   * shows only what's been scouted, the pause menu has no map reveal, and the end screen reveals it.
   */
  uncharted?: boolean;
  /** A sound duel (an interactive feed): its pause menu and report buttons. Absent in single player and replays. */
  duel?: DuelHud;
  /** The match as a battle record (GameScene.battleRecord): the end screen's Copy replay JSON. Null: none to copy. */
  battleRecord?: () => object | null;
}

/**
 * A sound duel's parts of the HUD (SOUND-DUEL.md "MatchFeed and GameScene"),
 * from its feed (src/versus/feed.ts): the pause menu's line and its ways out
 * in place of "Quit to menu", and the report's buttons.
 */
export interface DuelHud {
  /** Who the other phone is: "your friend". */
  opponent: string;
  /** The input delay in ms (the pause line: "vs your friend · 🔊 400 ms"). */
  delayMs(): number;
  /** Resign, confirmed in the pause menu. `leave` ("Resign and leave"): no finale, straight to the report once it lands. */
  resign(leave: boolean): void;
  /** "Leave (no result)", confirmed: the match ends here for both phones. */
  leave(): void;
  /** The pause menu's ways out besides Resign: "Resign and leave" while the friend's packets arrive, "Leave (no result)" once the link is lost. */
  exits(): { resignAndLeave: boolean; leave: boolean };
  /** A resign is on its way: the pause menu offers none. */
  resigning(): boolean;
  /** The report's Rematch and Main menu: each leaves the duel first (its end frames go out), then reloads. */
  rematch(): void;
  menu(): void;
  /** The report's buttons between Rematch and the menu (Save battle). */
  actions(): { id: string; label: string; cls?: string; on(): void }[];
  /** A practice link (no sound): no record kept, and the report says so. */
  practice: boolean;
  /** An online duel, through the relay. */
  online?: boolean;
  /** The confirm lines, where a duel's don't fit (a four-player battle: resigning knocks you out, the others play on). */
  asks?: { resign: string; leave: string; leaveButton: string };
  /** Who played each side, for the report (a four-player online battle's names). */
  names?: Partial<PerSide<string>>;
}

/** What a duel's end screen adds: a head instead of VICTORY / DEFEAT (no result), and more buttons (Copy debug info). */
export interface EndOpts {
  head?: { title: string; cls: "win" | "lose"; sub: string };
  actions?: { id: string; label: string; cls?: string; on(): void }[];
}

export interface Hud {
  /** Every frame; `dtMs` is the frame's real time (drives hint pacing). */
  update(dtMs?: number): void;
  /** The end screen: who won, or "draw" (Robot Love), which never reads as a defeat; null: a duel with no result (`opts.head` says why). */
  showEnd(winner: Faction | "draw" | null, opts?: EndOpts): void;
  alert(msg: string, x: number, y: number): void;
  /** A small radio caption for an announcer line (tap jumps to x, y). */
  radio(msg: string, tone: string, x?: number, y?: number): void;
  /** A minimap ping; "inbound" is a bigger amber pulse for an approaching raid. */
  ping(x: number, y: number, kind?: "hit" | "inbound"): void;
  /** A 💡 tip in the ticker right now (feedback to a tap), shown for `ms`; tapping it jumps to (x, y). */
  hint(msg: string, ms?: number, x?: number, y?: number): void;
  /**
   * A one-time onboarding hint, paced through the hint queue (src/game/hints.ts):
   * at most one every 12 s, most important first, never over a banner or the
   * opener cards. Re-offering a waiting id is a no-op.
   */
  offerHint(h: HintOffer): void;
  /** Is a banner whose key starts with `prefix` showing or waiting? */
  bannerUp(prefix: string): boolean;
  /** A small toast (veteran promoted / lost…); tapping it jumps to (x, y). */
  notice(msg: string, tone: "good" | "bad" | "info", x: number, y: number): void;
  /** A plain short toast (e.g. why a calldown can't fire). */
  notify(msg: string, tone?: "bad" | "good"): void;
  /** A free-for-all player knocked out: the build dock and the ⚡ panel go, as a spectator sees the battle. */
  watchOnly(): void;
  togglePause(): void;
  destroy(): void;
}

type Tab = "build" | "ground" | "infantry" | "air";
/** The duel exit a pause menu is asking about. */
type DuelAsk = "resign" | "resign-leave" | "leave";

/** The end screen's button that copies the match's battle record. */
const COPY_REPLAY = "📋 复制战斗回放 JSON";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "build", label: "基地", icon: "🏗" },
  { id: "ground", label: "载具", icon: "⛓" },
  { id: "infantry", label: "步兵", icon: "🤖" },
  { id: "air", label: "空军", icon: "✈" }
];

const BUILDABLE: BuildingKind[] = ["fab-plant", "airpad", "assembly-bay", "tech-lab", "depot", "turret", "sam-site", "radar", "gantry"];
const GROUND: UnitKind[] = ["harvester", "stinger", "flak-crawler", "mortar", "mastodon", "lancer", "goliath"];
const INFANTRY: UnitKind[] = ["trooper", "rocket-squad", "sniper"];
const AIR: UnitKind[] = ["scout", "wasp", "raptor", "hornet", "mender", "condor"];
const UNIT_TABS: { tab: Tab; kinds: UnitKind[] }[] = [
  { tab: "ground", kinds: GROUND },
  { tab: "infantry", kinds: INFANTRY },
  { tab: "air", kinds: AIR }
];
const ALL_UNITS = UNIT_TABS.flatMap((t) => t.kinds);
/** The build-bar tab a unit's button sits on. */
const tabOf = (kind: UnitKind): Tab => UNIT_TABS.find((t) => t.kinds.includes(kind))?.tab ?? "ground";

/** Counter hints for the info card, distilled from the duel matrix (tools/balance.ts). */
const MATCHUPS: Partial<Record<UnitKind | BuildingKind, { strong: string; weak: string }>> = {
  harvester: { strong: "—", weak: "Everything. Guard it." },
  scout: { strong: "Spotting through the fog", weak: "Flak, Raptors, SAMs" },
  stinger: { strong: "Flak, Mortars, Lancers, Harvesters", weak: "Wasps, Mastodons, Hornets" },
  "flak-crawler": { strong: "All aircraft", weak: "Any ground unit" },
  mortar: { strong: "Buildings, clumped armies", weak: "Stingers up close, aircraft" },
  mastodon: { strong: "Stingers, Flak, Mortars", weak: "Rocket Squads, Lancers, Wasps" },
  lancer: { strong: "Mastodons, Goliaths, Flak, Raptors; crosses water", weak: "Stinger swarms, Hornets" },
  goliath: { strong: "Ground armies and bases; a walking base itself", weak: "Rocket Squads, Wasps, Lancers, Hornets" },
  wasp: { strong: "Stingers, Mastodons, Goliaths, Mortars", weak: "Flak, Raptors, Lancers" },
  raptor: { strong: "Wasps, Hornets, Scouts", weak: "Flak, Lancers, SAMs" },
  hornet: { strong: "Bases, Mastodons, Goliaths, clumps", weak: "Flak, Raptors, SAMs" },
  mender: { strong: "Keeps your army alive; the only repair a Goliath takes", weak: "Anything that shoots air" },
  trooper: { strong: "Rocket Squads, light raids; shoots air too", weak: "Snipers, Mortars, Hornets, Turrets" },
  "rocket-squad": { strong: "Mastodons, Goliaths, Hornets, heavy armour", weak: "Troopers, Snipers, Mortars" },
  sniper: { strong: "Infantry at long range; hides in woods", weak: "Stingers, Wasps, anything armoured" },
  condor: { strong: "Drops 2 squads anywhere, over water and rock", weak: "Flak, Raptors, SAMs" },
  turret: { strong: "Raids by ground or air, infantry", weak: "Mortars, Hornets" },
  "sam-site": { strong: "Aircraft at long range", weak: "Any ground unit" },
  "assembly-bay": { strong: "Cheap squads that hold woods and Uplinks", weak: "Splash: Mortars, Hornets" },
  gantry: { strong: "Builds Goliaths, the base that walks", weak: "Always in the enemy's sight; Mortars, Hornets" }
};

/** A Goliath's weapon systems in the order damage takes them, with short labels for the selection panel. */
const GOLIATH_STRIP: { k: GoliathWeapon; short: string }[] = [
  { k: "mortars", short: "Mortars" },
  { k: "laser", short: "Laser" },
  { k: "cannons", short: "Cannons" },
  { k: "mg", short: "MG" }
];

/** A Goliath's state for the selection panel: walking, anchoring (with progress), anchored, packing up, or on a lift. */
function goliathMode(u: Unit): string {
  const g = u.goliath!;
  if (g.lift) return g.lift.phase === "hooking" ? "Condors hooking on…" : "⇡ On a lift";
  const pct = `${Math.floor(modeProgress(u) * 20) * 5}%`;
  if (g.mode === "anchoring") return `⚓ Anchoring ${pct}`;
  if (g.mode === "packing") return `⇡ Packing up ${pct}`;
  return g.mode === "anchored" ? "⚓ Anchored" : "Walking";
}

/** One weapon system's state: firing, held (grounded to its machine guns on a lift), rebooting or offline. */
function weaponState(u: Unit, k: GoliathWeapon): "on" | "held" | "boot" | "off" {
  const ws = u.goliath!.weapons[k];
  if (ws.online) return weaponReady(u, k) ? "on" : "held";
  return ws.reboot >= 0 ? "boot" : "off";
}

/** Compact labels for the narrow build buttons. */
const SHORT: Partial<Record<UnitKind | BuildingKind, string>> = {
  "fab-plant": "工厂", "tech-lab": "科技", "sam-site": "防空", "flak-crawler": "防空车", harvester: "采集车",
  "assembly-bay": "组装厂", trooper: "步兵", "rocket-squad": "火箭兵", sniper: "狙击兵"
};

const MINIMAP_PX = 256;
/** Under Uncharted, unscouted ground on the minimap: solid (the usual shroud's colour, opaque). */
const MINIMAP_SHROUD = "rgb(5,7,12)";
/**
 * Minimap marks in side colours, not friend and foe: blue is blue on both
 * phones of a sound duel. Unit blips come in two tints of each side's colour,
 * the brighter one for our own army so it still stands out. Blue's own tint
 * and red's foe tint are the two the minimap always used, so blue's player
 * sees it exactly as before; a red player sees red lifted a step and blue
 * dimmed by about the same step (7 L*), still clear of blue's building fill.
 */
const MINIMAP_SIDE: Record<Faction, { building: string; own: string; foe: string; ring: string; goliath: string; goliathRim: string }> = {
  blue: { building: "#3d8bff", own: "#9fd0ff", foe: "#78bcff", ring: "rgba(159,208,255,0.6)", goliath: "#cfe8ff", goliathRim: "#1d4f8f" },
  red: { building: "#ff4a3a", own: "#ffccc2", foe: "#ffb0a0", ring: "rgba(255,140,120,0.6)", goliath: "#ff7a66", goliathRim: "#5a0f08" },
  green: { building: "#2fbf55", own: "#c2f7cf", foe: "#8ee6a4", ring: "rgba(150,240,170,0.6)", goliath: "#c8ffd6", goliathRim: "#0f4d22" },
  purple: { building: "#9a55ff", own: "#e3ccff", foe: "#c9a8ff", ring: "rgba(200,160,255,0.6)", goliath: "#e6d4ff", goliathRim: "#3a1270" }
};

/**
 * The minimap blip of one of side `f`'s units, as `pov`'s player sees it. A
 * spectator (null) has no army of its own and sees what blue's player sees,
 * which is what spectators have always seen.
 */
export function minimapDot(f: Faction, pov: Faction | null): string {
  const side = MINIMAP_SIDE[f];
  return f === (pov ?? "blue") ? side.own : side.foe;
}

/**
 * Under Uncharted, the minimap's unexplored tiles as solid rects (x, y, w, h, … in px of an S-px
 * minimap): a run per row, on whole pixels, covering every pixel an unexplored tile touches —
 * translucent tiles meeting mid-pixel would let the map's thumbnail through at their seams.
 */
export function shroudRects(vis: ArrayLike<number>, W: number, H: number, S: number): number[] {
  const k = S / W;
  const out: number[] = [];
  for (let ty = 0; ty < H; ty++) {
    const y0 = Math.floor(ty * k);
    const y1 = Math.ceil((ty + 1) * k);
    for (let tx = 0; tx < W; ) {
      if (vis[ty * W + tx] !== Vis.Unexplored) {
        tx++;
        continue;
      }
      const run = tx;
      while (tx < W && vis[ty * W + tx] === Vis.Unexplored) tx++;
      const x0 = Math.floor(run * k);
      out.push(x0, y0, Math.ceil(tx * k) - x0, y1 - y0);
    }
  }
  return out;
}

const escHtml = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);

/** Uncharted's end-screen reveal: the map played blind, its name, share code and whole thumbnail. */
export function revealHtml(mapId: string): string {
  const def = mapById(mapId);
  const code = def.random ? ` <small style="opacity:0.7">#${escHtml(def.random.code)}</small>` : "";
  return `<div class="aar-tip reveal" style="flex-direction:row;align-items:center;gap:12px;text-align:left">
    <img src="${mapThumbUrl(mapId)}" alt="" draggable="false" width="76" height="76" style="flex:none;border-radius:8px"/>
    <div style="display:flex;flex-direction:column;gap:2px;min-width:0">
      <b>Revealed</b><span>${escHtml(def.name)}${code}</span>
      <small style="color:#c3cde0">Play it again from the 🎲 card</small>
    </div></div>`;
}

/** A portrait in a side's paint (ours unless told otherwise): red's units and buildings show red, whoever is looking. */
const icon = (kind: string, f: Faction = PLAYER) => iconUrl(kind, f);

export function createHud(api: HudApi): Hud {
  const root = document.getElementById("hud")!;
  root.innerHTML = `
    <div class="topbar">
      <div class="res" id="res"><span class="gear">⚙</span><span id="scrap">0</span><span class="rate" id="rate"></span></div>
      <div class="clock" id="clock">0:00</div>
      <div id="versus" class="versus" hidden></div>
      <div class="wavepill" id="wavepill" hidden></div>
      <div class="opspill" id="opspill" hidden></div>
    </div>
    <div class="tl">
      <button id="btn-menu" class="round" title="Pause (P)">❚❚</button>
      <button id="btn-mute" class="round" title="Mute all (sound settings in the pause menu)">🔊</button>
    </div>
    <div id="toasts" class="toasts"></div>
    <div id="banner" class="banner" hidden></div>
    <div class="minimap-wrap"><canvas id="minimap"></canvas></div>
    <div class="zoombtns">
      <button id="zoom-in" class="zb" title="Zoom in (+)">＋</button>
      <button id="zoom-out" class="zb" title="Zoom out (−)">−</button>
    </div>
    <div class="dock">
      <div class="ctx">
        <div class="selpanel" id="selpanel" hidden></div>
        <div class="chips" id="chips"></div>
      </div>
      <div class="buildbar">
        <div class="tabs" id="tabs"></div>
        <div class="grid" id="grid"></div>
      </div>
    </div>
    <div id="card" class="card" hidden></div>
    <div id="pause" class="screen" hidden></div>
    <div id="endscreen" class="screen" hidden></div>
  `;
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const scrapEl = $("#scrap");
  const rateEl = $("#rate");
  const clockEl = $("#clock");
  const chipsEl = $("#chips");
  const selEl = $("#selpanel");
  const tabsEl = $("#tabs");
  const gridEl = $("#grid");
  const cardEl = $("#card");
  const pauseEl = $("#pause");
  const endEl = $("#endscreen");
  const toastsEl = $("#toasts");
  const bannerEl = $("#banner");
  const minimap = $<HTMLCanvasElement>("#minimap");
  minimap.width = MINIMAP_PX;
  minimap.height = MINIMAP_PX;
  const mctx = minimap.getContext("2d")!;
  const uncharted = !!api.uncharted;
  // (under Uncharted it only ever shows through scouted tiles: drawMinimap)
  const thumb = new Image();
  thumb.src = mapThumbUrl(api.world.mapId);
  // the ticker and banner sit under whatever the top band really occupies (src/ui/layout.ts)
  const layout = mountHudLayout(root);

  // keep HUD touches from reaching the game canvas
  const shield = (el: HTMLElement) => el.addEventListener("pointerdown", (e) => e.stopPropagation());
  [root.querySelector(".dock"), root.querySelector(".tl"), root.querySelector(".zoombtns"), cardEl, toastsEl, bannerEl]
    .forEach((el) => el && shield(el as HTMLElement));

  const w = api.world;
  const f = () => w.factions[PLAYER];
  // Last Stand: wave pill, call-wave chip, minimap arrow, end screen
  const surv = w.survival
    ? createSurvivalHud($("#wavepill"), w, { ctrl: api.ctrl, spectator: api.ctrl.spectator, centerCamera: api.centerCamera })
    : null;
  /** Reload straight into another match ("1", "spectate", "daily", "op:<id>"). */
  const relaunch = (token: string) => {
    try {
      sessionStorage.setItem("battledrones.rematch", token);
    } catch {
      /* ignore */
    }
    fullscreen.reload();
  };
  // Ops: goal pill under the clock, objectives card, end-screen stars (ui/ops.ts)
  const ops = w.ops ? createOpsHud($("#opspill"), root, w, { rematch: relaunch }) : null;

  // ---------------------------------------------------------- build bar ---
  let tab: Tab = "build";
  const buttons = new Map<string, HTMLButtonElement>();
  /** Cached child elements of each build button (no per-frame DOM queries), and the price its label shows. */
  const parts = new Map<string, { prog: HTMLElement; lock: HTMLElement; badge: HTMLElement; cost: HTMLElement; price: number }>();

  for (const t of TABS) {
    const b = document.createElement("button");
    b.className = "tab";
    b.dataset.tab = t.id;
    b.innerHTML = `<span class="ti">${t.icon}</span><span class="tl2">${t.label}</span><span class="tbadge" hidden></span>`;
    b.addEventListener("click", () => {
      sfx.play("click", 0.5);
      tab = t.id;
      renderGrid();
    });
    tabsEl.appendChild(b);
  }

  const makeButton = (key: string, kind: string, cost: number, name: string, onTap: () => void, onInfo: () => void) => {
    const b = document.createElement("button");
    b.className = "bb";
    b.dataset.key = key;
    b.innerHTML = `
      <img class="ic" src="${icon(kind)}" alt="" draggable="false" />
      <span class="nm">${name}</span>
      <span class="cost">${cost}</span>
      <span class="badge" hidden></span>
      <span class="prog" hidden></span>
      <span class="lock" hidden>🔒</span>`;
    // long-press (touch) or right-click (mouse) opens the info card
    let timer = 0;
    let longFired = false;
    b.addEventListener("pointerdown", (e) => {
      longFired = false;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        longFired = true;
        if (navigator.vibrate) navigator.vibrate(8);
        onInfo();
      }, 420);
      if (e.button === 2) {
        window.clearTimeout(timer);
        onInfo();
        longFired = true;
      }
    });
    const clear = () => window.clearTimeout(timer);
    b.addEventListener("pointerup", clear);
    b.addEventListener("pointerleave", clear);
    b.addEventListener("pointercancel", clear);
    b.addEventListener("contextmenu", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      if (longFired) return;
      onTap();
    });
    buttons.set(key, b);
    parts.set(key, {
      prog: b.querySelector<HTMLElement>(".prog")!,
      lock: b.querySelector<HTMLElement>(".lock")!,
      badge: b.querySelector<HTMLElement>(".badge")!,
      cost: b.querySelector<HTMLElement>(".cost")!,
      price: cost
    });
    return b;
  };

  for (const kind of BUILDABLE)
    makeButton(`b:${kind}`, kind, BUILDINGS[kind].cost, SHORT[kind] ?? BUILDINGS[kind].name, () => {
      // (a sound duel: orders still on their way count as applied, controller.ts BuildView)
      const view = api.ctrl.view();
      const p = view.pending;
      if (p?.kind === kind && p.ready) {
        api.ctrl.placing = kind;
        api.ctrl.clearSelection();
        sfx.play("click");
        return;
      }
      if (p) {
        toast(p.kind === kind ? "Under construction…" : "Already constructing a building");
        return;
      }
      const why = buildingBlocker(w, PLAYER, kind);
      if (why) return toast(why);
      if (view.scrap < BUILDINGS[kind].cost) {
        radioCue("no-scrap");
        return toast("Not enough scrap");
      }
      api.ctrl.enqueue({ type: "startBuilding", faction: PLAYER, building: kind });
      sfx.play("click");
    }, () => showCard(kind));

  for (const kind of ALL_UNITS)
    makeButton(`u:${kind}`, kind, unitCost(w, PLAYER, kind), SHORT[kind] ?? UNITS[kind].name, () => {
      const why = unitBlocker(w, PLAYER, kind);
      if (why) return toast(why);
      const view = api.ctrl.view();
      if (view.scrap < unitCost(w, PLAYER, kind)) {
        radioCue("no-scrap");
        return toast("Not enough scrap");
      }
      // (infantry: a selected anchored Goliath first, else the shortest queue, Bays and Goliaths alike)
      const at = pickProducer(w, kind, api.ctrl.selectedUnits, view);
      if (!at) return toast(kind === "goliath" ? "Gantry busy" : "Production queue full");
      api.ctrl.enqueue({ type: "produce", faction: PLAYER, buildingId: at.id, unit: kind });
      sfx.play("click");
    }, () => showCard(kind));

  function renderGrid(): void {
    gridEl.innerHTML = "";
    const keys =
      tab === "build" ? BUILDABLE.map((k) => `b:${k}`) : UNIT_TABS.find((t) => t.tab === tab)!.kinds.map((k) => `u:${k}`);
    for (const k of keys) gridEl.appendChild(buttons.get(k)!);
    for (const el of tabsEl.children) (el as HTMLElement).classList.toggle("on", (el as HTMLElement).dataset.tab === tab);
    cardEl.hidden = true;
  }
  renderGrid();

  // ------------------------------------------------------------ info card ---
  function showCard(kind: UnitKind | BuildingKind): void {
    const isUnit = kind in UNITS;
    const s = isUnit ? UNITS[kind as UnitKind] : BUILDINGS[kind as BuildingKind];
    const m = MATCHUPS[kind];
    const rows: string[] = [];
    // (a Goliath's price climbs with every one you have: the card shows today's)
    const cost = isUnit ? unitCost(w, PLAYER, kind as UnitKind) : s.cost;
    rows.push(`<tr><td>Cost</td><td>${cost}</td><td>HP</td><td>${s.hp}</td></tr>`);
    /** A Goliath's four weapon systems, in a table of their own after the cost. */
    let weapons = "";
    if (kind === "goliath") {
      rows.push(`<tr><td>Price</td><td colspan="3">+${Math.round(GOLIATH.costStep * 100)}% for each Goliath you have</td></tr>`);
      // four weapon systems instead of one: the longest reach goes first as it is hurt
      weapons = `<table class="gwt"><tr class="gw-head"><td>Weapon</td><td>Range</td><td></td></tr>${GOLIATH_STRIP.map(({ k }) => {
        const ws = GOLIATH.weapons[k];
        const off = ws.lostBelow > 0 ? `offline below ${Math.round(ws.lostBelow * 100)}%` : "always on";
        return `<tr><td>${ws.name}</td><td>${ws.range}</td><td>${off}${ws.targets === "both" ? " · air too" : ""}</td></tr>`;
      }).join("")}</table>`;
    } else if (s.dps > 0) {
      const tgt = s.targets === "both" ? "Air + Ground" : s.targets === "air" ? "Air" : "Ground";
      rows.push(`<tr><td>DPS</td><td>${s.dps}</td><td>Range</td><td>${s.range}</td></tr>`);
      rows.push(`<tr><td>Hits</td><td colspan="3">${tgt}${s.splash ? " · splash" : ""}${s.minRange ? ` · min range ${s.minRange}` : ""}</td></tr>`);
    }
    if (isUnit) {
      const u = UNITS[kind as UnitKind];
      rows.push(`<tr><td>Speed</td><td>${u.speed}</td><td>Armor</td><td>${u.armor}</td></tr>`);
      if (u.heal) rows.push(`<tr><td>Repair</td><td colspan="3">${u.heal} HP/s</td></tr>`);
      // a squad is one unit drawn as several robots; the Condor is a flying bus
      if (u.squad) rows.push(`<tr><td>Squad</td><td colspan="3">${u.squad} robots · firepower drops as they fall</td></tr>`);
      if (u.capacity) rows.push(`<tr><td>Cargo</td><td colspan="3">Carries ${u.capacity} squads · unarmed</td></tr>`);
      if (kind === "goliath") rows.push(`<tr><td>Repair</td><td colspan="3">Menders only</td></tr>`);
      rows.push(`<tr><td>Built at</td><td colspan="3">${BUILDINGS[u.builtAt].name}${u.requires ? ` + ${BUILDINGS[u.requires].name}` : ""}</td></tr>`);
    } else {
      const b = BUILDINGS[kind as BuildingKind];
      // every prerequisite, ticked off as it stands (the Gantry needs all four)
      if (b.requiresAll)
        rows.push(`<tr><td>Needs</td><td colspan="3" class="needs">${b.requiresAll
          .map((k) => (hasBuilding(w, PLAYER, k) ? `<span class="have">✓ ${BUILDINGS[k].name}</span>` : `<span>${BUILDINGS[k].name}</span>`))
          .join(" ")}</td></tr>`);
      if (b.unique) rows.push(`<tr><td>Limit</td><td colspan="3">One per side</td></tr>`);
    }
    const note = api.cardNote?.(kind) ?? null;
    const view = api.ctrl.view();
    const queuedHere = isUnit
      ? queuesOf(w, PLAYER, kind as UnitKind).reduce((n, p) => n + p.queue.filter((q) => q.kind === kind).length + view.extra(p.id, kind as UnitKind), 0)
      : 0;
    cardEl.innerHTML = `
      <div class="ch"><img src="${icon(kind)}" alt="" /><div><b>${s.name}</b><p>${s.role}</p></div>
      <button class="x" id="card-x">✕</button></div>
      ${weapons ? `<table>${rows.slice(0, 2).join("")}</table>${weapons}<table>${rows.slice(2).join("")}</table>` : `<table>${rows.join("")}</table>`}
      ${m ? `<p class="good">▲ ${m.strong}</p><p class="bad">▼ ${m.weak}</p>` : ""}
      ${note ? `<p class="ctr">⚔ ${note}</p>` : ""}
      ${queuedHere > 0 ? `<button class="cta small" id="card-cancel">Cancel one (${queuedHere} queued)</button>` : ""}
      ${!isUnit && view.pending?.kind === kind ? `<button class="cta small warn" id="card-cancel-b">Cancel construction</button>` : ""}`;
    cardEl.hidden = false;
    layout.refresh(true); // (portrait: kept under the band at its real height)
    cardEl.querySelector("#card-x")!.addEventListener("click", () => (cardEl.hidden = true));
    cardEl.querySelector("#card-cancel")?.addEventListener("click", () => {
      const now = api.ctrl.view();
      const p = queuesOf(w, PLAYER, kind as UnitKind).find((p) => p.queue.some((q) => q.kind === kind) || now.extra(p.id, kind as UnitKind) > 0);
      if (p) api.ctrl.enqueue({ type: "cancelProduce", faction: PLAYER, buildingId: p.id, unit: kind as UnitKind });
      cardEl.hidden = true;
    });
    cardEl.querySelector("#card-cancel-b")?.addEventListener("click", () => {
      api.ctrl.enqueue({ type: "cancelBuilding", faction: PLAYER });
      api.ctrl.placing = null;
      cardEl.hidden = true;
    });
  }

  // --------------------------------------------------------------- chips ---
  type Chip = { id: string; label: string; cls?: string; on: () => void; active?: boolean };
  let lastChipKey = "";
  let lastChipShape = "";
  /** The class each chip was last given (so a refused tap's "nope" shake survives a label tick). */
  let chipCls: string[] = [];
  const chipClass = (c: Chip) => `chip ${c.cls ?? ""} ${c.active ? "active" : ""}`;
  /** The chips as last rendered: a tap runs the current chip's action (one updated in place may now do something else). */
  let chipList: Chip[] = [];
  function renderChips(list: Chip[]): void {
    chipList = list;
    const key = list.map((c) => c.id + (c.active ? "*" : "") + (c.cls ?? "") + c.label).join("|");
    if (key === lastChipKey) return;
    lastChipKey = key;
    // same chips, only a label or style ticked (the call-wave bonus, ✓ Place
    // turning ⚠ Blocked): update in place so a tap in progress isn't lost to a rebuilt button
    const shape = list.map((c) => c.id + (c.active ? "*" : "")).join("|");
    if (shape === lastChipShape && chipsEl.children.length === list.length) {
      list.forEach((c, i) => {
        const el = chipsEl.children[i] as HTMLElement;
        if (el.textContent !== c.label) el.textContent = c.label;
        const cls = chipClass(c);
        if (chipCls[i] !== cls) el.className = chipCls[i] = cls;
      });
      return;
    }
    lastChipShape = shape;
    chipCls = list.map(chipClass);
    chipsEl.innerHTML = "";
    list.forEach((c, i) => {
      const b = document.createElement("button");
      b.className = chipClass(c);
      b.dataset.id = c.id;
      b.textContent = c.label;
      b.addEventListener("click", () => {
        sfx.play("click", 0.5);
        chipList[i]?.on();
      });
      chipsEl.appendChild(b);
    });
  }

  /** Shake chip `id` with a buzz: that tap was refused. */
  function nope(id: string): void {
    sfx.play("deny", 0.6);
    const el = chipsEl.querySelector<HTMLElement>(`.chip[data-id="${id}"]`);
    if (!el) return;
    el.classList.remove("nope");
    void el.offsetWidth;
    el.classList.add("nope");
  }

  /**
   * The selected Goliaths' chip, one id through every state so it updates in
   * place: ⚓ Anchor (or ⚠ why it can't here, which says so and shakes), ⇡ Pack
   * up once anchored, and a progress readout while digging in or packing up
   * (the G key does the same). On a narrow phone the progress is short ("⚓
   * 40%": the panel above says it in full) and a reason wraps onto two lines,
   * so the row stays one row. Null with no Goliath on the ground selected.
   */
  function goliathChip(gs: Unit[], narrow: boolean): Chip | null {
    if (gs.length === 0) return null;
    const ctrl = api.ctrl;
    const walking = gs.filter((g) => g.goliath!.mode === "walking");
    if (walking.length > 0) {
      // (any one that can dig in makes it ⚓ Anchor: those that can, do)
      const why = walking.every((g) => anchorBlocker(w, g)) ? anchorBlocker(w, walking[0]!) : null;
      if (why)
        return { id: "anchor", label: `⚠ ${why}`, cls: "anchor bad", on: () => (ctrl.toggleAnchor(), nope("anchor")) };
      return { id: "anchor", label: "⚓ Anchor", cls: "anchor go", on: () => ctrl.toggleAnchor() };
    }
    if (gs.some((g) => g.goliath!.mode === "anchored"))
      return { id: "anchor", label: "⇡ Pack up", cls: "anchor", on: () => ctrl.toggleAnchor() };
    // digging in or packing up: progress only (the one furthest from done)
    const slow = gs.reduce((a, b) => (modeProgress(b) < modeProgress(a) ? b : a));
    const short = `${slow.goliath!.mode === "packing" ? "⇡" : "⚓"} ${Math.floor(modeProgress(slow) * 20) * 5}%`;
    return { id: "anchor", label: narrow ? short : goliathMode(slow), cls: "info", on: () => {} };
  }

  // ------------------------------------------------------ selection panel ---
  let lastSelKey = "";
  /**
   * What ticks between rebuilds, updated in place: a building's or a
   * Goliath's HP, its head queue item's progress bar, a Goliath digging in
   * or packing up.
   */
  let selHpEl: HTMLElement | null = null;
  let selHeadEl: HTMLElement | null = null;
  let selModeEl: HTMLElement | null = null;
  type Live = { hp: string; head: string; mode?: string };

  /** A producer's queue as cancel buttons (`p`: the building's or anchored Goliath's id, on side `f`). */
  const queueHtml = (p: number, q: readonly QueueItem[], f: Faction) =>
    `<div class="queue">${q
      .map((it) => `<button class="qi" data-p="${p}" data-kind="${it.kind}"><img src="${icon(it.kind, f)}" alt=""/><span class="qp" style="height:0%"></span></button>`)
      .join("")}</div>`;
  /** How far the head of a queue is (a CSS height). */
  const headShare = (q: readonly QueueItem[]) => {
    const head = q[0];
    return `${Math.round((head ? 1 - head.remaining / (UNITS[head.kind].buildTime * TICK_RATE) : 0) * 100)}%`;
  };

  /**
   * One Goliath's panel: its mode (and progress), its weapon systems (firing,
   * held on a lift, rebooting or offline), HP and, ours and anchored, its
   * training queue with cancel buttons. Rebuilt only when that structure
   * changes (HP and progress tick in place), so a tap on the queue isn't lost.
   * The enemy's, or any to a spectator: information only.
   */
  function goliathPanel(u: Unit): { key: string; html: string; live: Live } {
    const g = u.goliath!;
    const st = UNITS[u.kind];
    const own = u.faction === PLAYER && !api.ctrl.spectator;
    const states = GOLIATH_STRIP.map(({ k }) => weaponState(u, k));
    const mode = g.lift ? g.lift.phase : g.mode;
    const key = `g${u.id}:${mode}:${states.join(",")}:${g.queue.map((q) => q.kind).join(",")}:${u.rank}:${u.kills}:${own}`;
    const title = `${st.name}${u.rank ? ` <span class="rank">${stars(u.rank)}</span>` : ""}${u.kills ? ` · ${killsLabel(u.kills)}` : ""}`;
    const said = { on: "firing", held: "held on the lift", boot: "rebooting", off: "offline" };
    const strip = GOLIATH_STRIP.map(
      ({ k, short }, i) => `<span class="gw ${states[i]}" title="${GOLIATH.weapons[k].name}: ${said[states[i]!]}">${short}</span>`
    ).join("");
    // ours, anchored: it trains squads, and under Nomads or Goliath Armada Harvesters too (a queue that
    // stopped when it packed up stays cancellable)
    const train = !own
      ? ""
      : g.queue.length > 0
        ? queueHtml(u.id, g.queue, u.faction)
        : g.mode === "anchored" && !g.lift
          ? `<span class="hint">${goliathBase(w) ? "Trains Harvesters and squads" : "Trains squads"} · tap the map to rally</span>`
          : "";
    const live: Live = { hp: `${Math.ceil(u.hp)} / ${st.hp}`, head: headShare(g.queue), mode: goliathMode(u) };
    // (short landscape screens put the name and the HP line side by side: style.css)
    const html = `<img class="pi" src="${icon(u.kind, u.faction)}" alt=""/><div class="pt"><div class="ghead"><b>${title}</b>
      <span class="gline"><span class="hp">${live.hp}</span><span class="gmode">${live.mode}</span></span></div>
      <span class="gweap">${strip}</span>${train}</div>`;
    return { key, html, live };
  }

  function renderSelection(): void {
    const ctrl = api.ctrl;
    let html = "";
    let key = "";
    let live: Live | null = null;
    if (ctrl.selectedBuilding !== null) {
      const b = w.buildings.get(ctrl.selectedBuilding);
      if (b) {
        const st = BUILDINGS[b.kind];
        // rebuilt only when the queue itself changes: HP and progress tick in
        // place below, so a tap on a queue button (cancel) isn't lost to a rebuild
        key = `b${b.id}:${b.queue.map((x) => x.kind).join(",")}`;
        live = { hp: `${Math.ceil(b.hp)} / ${st.hp}`, head: headShare(b.queue) };
        // producers say how to set a rally point here (it used to be a chip; the row needs the room);
        // an outpost (built in a Goliath's ring) that it doesn't count as base
        const rally = isProducer(b.kind);
        const note = b.outpost
          ? "Outpost: doesn't extend build range"
          : rally && !ctrl.spectator ? "Tap the map to set a rally point" : st.role;
        html = `<img class="pi" src="${icon(b.kind, b.faction)}" alt=""/><div class="pt"><b>${st.name}${b.outpost ? ' <span class="outpost">· Outpost</span>' : ""}</b>
          <span class="hp">${Math.ceil(b.hp)} / ${st.hp}</span>
          ${b.queue.length ? queueHtml(b.id, b.queue, b.faction) : `<span class="hint">${note}</span>`}</div>`;
      }
    } else if (ctrl.selectedUnits.size > 0) {
      const counts = new Map<UnitKind, number>();
      /** Squads riding in the selected Condors, by kind. */
      const aboard = new Map<UnitKind, number>();
      /** Whose they are (a selection is one side's). */
      let side: Faction = PLAYER;
      for (const id of ctrl.selectedUnits) {
        const u = w.units.get(id);
        if (!u) continue;
        side = u.faction;
        counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);
        for (const p of u.passengers ?? []) aboard.set(p.kind, (aboard.get(p.kind) ?? 0) + 1);
      }
      key = `u:${side}:${[...counts].map(([k, n]) => k + n).join(",")}|${[...aboard].map(([k, n]) => k + n).join(",")}`;
      if (ctrl.selectedUnits.size === 1) {
        const u = w.units.get([...ctrl.selectedUnits][0]!);
        if (u?.goliath) ({ key, html, live } = goliathPanel(u));
        else if (u) {
          // a Condor on a lift shows the Goliath it carries
          const lifting = liftedBy(w, u);
          key += `:${Math.round(u.hp)}:${u.rank}:${u.kills}:${(u.passengers ?? []).map((p) => `${p.id}/${squadAlive(p)}`).join(",")}:${lifting?.goliath!.lift!.phase ?? ""}`;
          const st = UNITS[u.kind];
          // veterans earn a callsign: "★★ Viper · Lancer · 9 kills"
          const title =
            u.rank >= NAMED_RANK
              ? heroLine(w, u).replace(/^(★+)/, '<span class="rank">$1</span>')
              : `${st.name}${u.rank ? ` <span class="rank">${stars(u.rank)}</span>` : ""}${u.kills ? ` · ${killsLabel(u.kills)}` : ""}`;
          // a squad counts its robots still standing ("4/5 robots")
          const n = squadSize(u.kind);
          const robots = n > 1 ? `<span class="robots"> · ${squadAlive(u)}/${n} robots</span>` : "";
          // a Condor shows who is aboard, seat by seat, instead of its role line (or the Goliath it lifts)
          const transport = isTransport(u.kind);
          const empty =
            mine("gantry") || [...w.units.values()].some((o) => o.goliath && o.faction === PLAYER)
              ? `<span class="hint">Empty: tap a squad to load it</span><span class="hint">Select two and tap a Goliath to lift it</span>`
              : `<span class="hint">Empty: tap a squad to load it</span>`;
          const how = u.faction === PLAYER && !ctrl.spectator;
          const hint = lifting
            ? lifting.goliath!.lift!.phase === "hooking"
              ? `<span class="hint">Hooking onto a Goliath</span>`
              : `<span class="hint">Carrying a Goliath</span>${how ? `<span class="hint">Long-press the map to set it down</span>` : ""}`
            : transport
              ? (u.passengers?.length ?? 0) > 0 || ctrl.spectator ? "" : empty
              : `<span class="hint">${st.role}</span>`;
          const hold = lifting
            ? `<div class="cargo"><span class="seat lift" title="Goliath"><img src="${icon("goliath", u.faction)}" alt=""/></span></div>`
            : transport ? cargoHtml(u) : "";
          html = `<img class="pi" src="${icon(u.kind, u.faction)}" alt=""/><div class="pt"><b class="${u.rank >= NAMED_RANK ? "hero" : ""}">${title}</b>
            <span class="hp">${Math.ceil(u.hp)} / ${st.hp}${robots}</span>${hint}</div>${hold}`;
        }
      } else {
        html = `<div class="group">${[...counts]
          .map(([k, n]) => `<span class="gi"><img src="${icon(k, side)}" alt=""/><b>${n}</b></span>`)
          .join("")}${[...aboard]
          .map(([k, n]) => `<span class="gi aboard" title="Aboard a Condor"><img src="${icon(k, side)}" alt=""/><b>${n}</b></span>`)
          .join("")}</div>`;
      }
    }
    if (key !== lastSelKey) {
      lastSelKey = key;
      selEl.hidden = html === "";
      selEl.innerHTML = html;
      selHpEl = live ? selEl.querySelector<HTMLElement>(".hp") : null;
      selHeadEl = live ? selEl.querySelector<HTMLElement>(".qi .qp") : null;
      selModeEl = live?.mode !== undefined ? selEl.querySelector<HTMLElement>(".gmode") : null;
      // (each button names its producer: a building, or an anchored Goliath)
      selEl.querySelectorAll<HTMLButtonElement>(".qi").forEach((el) =>
        el.addEventListener("click", () => {
          if (ctrl.spectator) return;
          ctrl.enqueue({
            type: "cancelProduce", faction: PLAYER, buildingId: Number(el.dataset.p), unit: el.dataset.kind as UnitKind
          });
          sfx.play("sell", 0.5);
        })
      );
    }
    if (live) {
      if (selHpEl && selHpEl.textContent !== live.hp) selHpEl.textContent = live.hp;
      if (selHeadEl && selHeadEl.style.height !== live.head) selHeadEl.style.height = live.head;
      if (selModeEl && live.mode !== undefined && selModeEl.textContent !== live.mode) selModeEl.textContent = live.mode;
    }
  }
  shield(selEl);

  // ------------------------------------------------------------- toasts ---
  function toast(msg: string, onTap?: () => void, cls = "", ms = 2200): void {
    const t = document.createElement("div");
    t.className = `toast ${cls}`;
    const tx = document.createElement("span");
    tx.className = "tx";
    tx.textContent = msg;
    t.appendChild(tx);
    if (onTap) t.addEventListener("click", onTap);
    // nothing to tap: let touches fall through to the battlefield underneath
    else t.classList.add("passive");
    toastsEl.appendChild(t);
    // the ticker keeps two lines at most: the newest pushes the oldest out (a
    // waiting reader's 💡 hint outlives a burst of alerts)
    while (toastsEl.children.length > 2) {
      const kids = [...toastsEl.children].filter((c) => c !== t);
      const old = kids.find((c) => c.classList.contains("out")) ?? kids.find((c) => !c.classList.contains("hint")) ?? kids[0];
      old?.remove();
    }
    setTimeout(() => t.classList.add("out"), ms);
    setTimeout(() => t.remove(), ms + 500);
  }

  // ------------------------------------------------------------ banners ---
  // Big centre-top callouts for announce(): one at a time, the more
  // important line pre-empts, others wait in a short queue.
  let bannerCur: Announcement | null = null;
  let bannerTimer = 0;
  const bannerQueue: Announcement[] = [];
  const prio = (a: Announcement) => a.priority ?? 2;
  function showBanner(a: Announcement): void {
    bannerCur = a;
    bannerEl.className = `banner ${a.tone ?? "info"}`;
    bannerEl.innerHTML = `<b></b>${a.sub ? "<span></span>" : ""}`;
    bannerEl.querySelector("b")!.textContent = a.text;
    if (a.sub) bannerEl.querySelector("span")!.textContent = a.sub;
    bannerEl.hidden = false;
    layout.refresh(true); // centre it under the band at its real width
    // restart the entrance animation
    void bannerEl.offsetWidth;
    bannerEl.classList.add("in");
    layout.refresh(true); // (landscape: the ticker steps under it)
    window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      bannerEl.classList.remove("in");
      bannerEl.classList.add("out");
      bannerTimer = window.setTimeout(() => {
        bannerEl.hidden = true;
        bannerCur = null;
        const next = bannerQueue.shift();
        if (next) showBanner(next);
        else layout.refresh(true);
      }, 260);
    }, prio(a) <= 1 ? 3000 : 2200);
  }
  bannerEl.addEventListener("click", () => {
    if (bannerCur?.x !== undefined && bannerCur.y !== undefined) api.centerCamera(bannerCur.x, bannerCur.y);
  });
  const offAnnounce = onAnnounce((a) => {
    if (bannerCur?.key === a.key || bannerQueue.some((q) => q.key === a.key)) return; // no stutter
    if (!bannerCur) return showBanner(a);
    if (prio(a) < prio(bannerCur)) return showBanner(a);
    bannerQueue.push(a);
    bannerQueue.sort((p, q) => prio(p) - prio(q));
    if (bannerQueue.length > 3) bannerQueue.pop();
  });

  // ---------------------------------------------------- first-run hints ---
  const TUTORIAL_KEY = "battledrones.tutorial";
  let hintStage = 99;
  try {
    hintStage = localStorage.getItem(TUTORIAL_KEY) === "done" ? 99 : 0;
  } catch {
    /* storage blocked: skip the hints */
  }
  if (api.ctrl.spectator || w.ops) hintStage = 99; // ops brief the player themselves
  // every one-time hint is paced through one queue (src/game/hints.ts)
  const hints = new HintQueue();
  const mine = (k: string) => [...w.buildings.values()].some((b) => b.faction === PLAYER && b.kind === k);
  const hasFactory = () => mine("fab-plant") || mine("airpad");
  const armySize = () => [...w.units.values()].filter(isArmyUnit).length;
  /** Move the tutorial on to stage `next`; at 99 it's done for good. */
  function advance(next: number): void {
    hintStage = next;
    if (next < 99) return;
    try {
      localStorage.setItem(TUTORIAL_KEY, "done");
    } catch {
      /* ignore */
    }
  }
  /** The tutorial's next stage, offered to the queue once its moment comes; the stage moves on when it is shown. */
  function tutorial(): void {
    if (hintStage >= 99 || hints.has(`tut-${hintStage}`)) return;
    const stage = hintStage;
    const secs = api.matchSeconds();
    let msg: string | null = null;
    let next = stage;
    let still = () => true;
    if (stage === 0 && secs > 4) {
      // quick-start openers hand out a factory (and maybe an army) up front
      const factory = hasFactory();
      const army = armySize() > 0;
      still = () => hasFactory() === factory && armySize() > 0 === army;
      if (factory) {
        msg = army
          ? "Your harvesters mine on their own. Tap a unit (or ⚔ Select army), then tap the map to send it."
          : "Your harvesters mine on their own. Train tanks in Vehicles, then tap a unit and tap the map to send it.";
        next = 2;
      } else {
        msg = "Your harvester mines scrap by itself. Open Base and tap Fab to build a factory.";
        next = 1;
      }
    } else if (stage === 1 && mine("fab-plant")) {
      msg = "Train tanks in Vehicles. Tap a unit, then tap the map to send it.";
      next = 2;
    } else if (stage === 2 && armySize() >= 3 && secs > 30) {
      msg = "Long-press any build button to see what it counters. ⚔ Select army grabs everyone.";
      next = 3;
    } else if (stage === 3 && secs > 150) {
      // (one already stands: nothing left to teach)
      if (mine("tech-lab")) return advance(99);
      msg = "Build a Tech Lab to unlock Mastodons, Lancers, Mortars, Hornets and Snipers.";
      still = () => !mine("tech-lab");
      next = 99;
    }
    if (!msg) return;
    hints.offer({
      id: `tut-${stage}`,
      msg,
      priority: HINTS.priority.tutorial,
      ttlS: 600,
      valid: () => hintStage === stage && still(),
      onShow: () => advance(next)
    });
  }

  const pings: { x: number; y: number; t: number; kind?: "hit" | "inbound" }[] = [];
  let lastReady: BuildingKind | null = null;
  /** The anchored Goliaths selected last frame (ids), to open the Infantry tab when one turns up. */
  let lastTrainers = "";

  // --------------------------------------------------------- top buttons ---
  const muteBtn = $<HTMLButtonElement>("#btn-mute");
  const syncMute = () => (muteBtn.textContent = sfx.muted ? "🔇" : "🔊");
  syncMute();
  // one-tap master mute; the per-bus switches live in the pause menu
  const offMute = sfx.onChange(syncMute);
  let offToggles: (() => void) | null = null;
  muteBtn.addEventListener("click", () => sfx.setMuted(!sfx.muted));
  $("#btn-menu").addEventListener("click", () => togglePause());

  for (const [id, factor] of [
    ["zoom-in", 1.45],
    ["zoom-out", 1 / 1.45]
  ] as const)
    $(`#${id}`).addEventListener("click", () => api.zoomBy(factor));

  // (a four-player online battle: who plays which colour, the player's own side "You")
  const roster = api.duel?.names && sidesOf(w).length > 2 ? api.duel.names : null;
  if (api.ctrl.spectator || roster) {
    if (api.ctrl.spectator) root.classList.add("spectator");
    const versus = $("#versus");
    versus.hidden = false;
    // (a four-player map's four commanders: two by two)
    const sides = sidesOf(w);
    const label = (f: Faction) => (roster ? (f === PLAYER ? "You" : roster[f] ?? SIDE_NAME[f]) : api.strategies?.[f] ?? SIDE_NAME[f]);
    versus.classList.toggle("multi", sides.length > 2);
    versus.innerHTML = sides.map((f) => `<span class="vs-${f}"></span>`).join("");
    for (const f of sides) versus.querySelector(`.vs-${f}`)!.textContent = label(f);
    versus.title = sides.map(label).join(" vs ");
  }
  /** A free-for-all's knocked-out sides, struck through on the spectator's pill as they go. */
  let outShown = 0;

  /** The match is over: the end screen is up (or a duel ended with no result). Nothing pauses any more. */
  let over = false;

  function togglePause(): void {
    if (over || !endEl.hidden || w.winner) return; // over (the finale is playing): nothing to pause
    api.ctrl.paused = !api.ctrl.paused;
    pauseEl.hidden = !api.ctrl.paused;
    offToggles?.();
    offToggles = null;
    duelShown = null;
    if (!api.ctrl.paused) return;
    const duel = api.duel;
    const line = duel
      ? `vs ${duel.opponent} · ${duel.online ? "🌐" : "🔊"} ${duel.delayMs()} ms`
      : ops ? ops.pauseLine() : surv ? surv.pauseLine() : api.strategies ? "AI vs AI" : `vs ${api.enemy.strategy} AI · ${api.enemy.difficulty}`;
    pauseEl.innerHTML = `
      <div class="panel">
        <h1>已暂停</h1>
        <p class="time">${line}</p>
        ${ops ? ops.pauseHtml() : ""}
        ${pauseRulesHtml(w)}
        <button class="cta" id="p-resume">▶ 继续</button>
        <div id="p-sound"></div>
        <button class="cta alt" id="p-help">如何开始游戏</button>
        ${uncharted || duel ? "" : `<button class="cta alt" id="p-fog">${api.ctrl.showFog ? "揭示地图（调试）" : "恢复战争迷雾"}</button>`}
        ${duel ? `<div id="p-duel" class="p-duel"></div>` : `<button class="cta alt" id="p-quit">Quit to menu</button>`}
        <div id="p-helptext" class="help" hidden>${HELP_HTML}</div>
      </div>`;
    shield(pauseEl);
    offToggles = mountAudioToggles(pauseEl.querySelector<HTMLElement>("#p-sound")!);
    pauseEl.querySelector("#p-resume")!.addEventListener("click", togglePause);
    pauseEl.querySelector("#p-help")!.addEventListener("click", () => {
      const h = pauseEl.querySelector<HTMLElement>("#p-helptext")!;
      h.hidden = !h.hidden;
    });
    pauseEl.querySelector("#p-fog")?.addEventListener("click", () => {
      api.ctrl.showFog = !api.ctrl.showFog;
      togglePause();
    });
    pauseEl.querySelector("#p-quit")?.addEventListener("click", () => fullscreen.reload());
    if (duel) renderDuelExits(duel, null);
  }

  /** The duel buttons as last rendered (null: the pause menu is closed), so update() redraws them only when they change. */
  let duelShown: { ask: DuelAsk | null; key: string } | null = null;
  const exitsKey = (duel: DuelHud) => {
    const ex = duel.exits();
    return `${ex.resignAndLeave}|${ex.leave}|${duel.resigning()}`;
  };
  /**
   * A duel's ways out, in place of "Quit to menu": Resign, "Resign and leave"
   * while the friend's packets arrive, "Leave (no result)" once the link is
   * lost; each asks first (`ask`: the one being confirmed).
   */
  function renderDuelExits(duel: DuelHud, ask: DuelAsk | null): void {
    const box = pauseEl.querySelector<HTMLElement>("#p-duel");
    if (!box) return;
    const ex = duel.exits();
    const resigning = duel.resigning();
    duelShown = { ask, key: exitsKey(duel) };
    if (ask) {
      const q =
        ask === "leave"
          ? duel.asks?.leave ?? `Leave with no result? The match ends for ${duel.opponent} too.`
          : ask === "resign" && duel.asks
          ? duel.asks.resign
          : `Resign${ask === "resign-leave" ? " and leave" : ""}? ${duel.opponent.charAt(0).toUpperCase()}${duel.opponent.slice(1)} wins.`;
      box.innerHTML = `<p class="p-ask">${q}</p>
        <button class="cta alt warn" id="p-yes">${ask === "leave" ? "Leave" : ask === "resign" ? "🏳 Resign" : "Resign and leave"}</button>
        <button class="cta alt" id="p-no">Cancel</button>`;
      box.querySelector("#p-no")!.addEventListener("click", () => renderDuelExits(duel, null));
      box.querySelector("#p-yes")!.addEventListener("click", () => {
        // (the pause menu closes and the game runs on: the resign lands D ticks later, both phones step it)
        if (api.ctrl.paused) togglePause();
        if (ask === "leave") duel.leave();
        else duel.resign(ask === "resign-leave");
      });
      return;
    }
    box.innerHTML = `${resigning ? "" : `<button class="cta alt" id="p-resign">🏳 Resign</button>`}
      ${ex.resignAndLeave && !resigning ? `<button class="cta alt" id="p-resign-leave">Resign and leave</button>` : ""}
      ${ex.leave ? `<button class="cta alt warn" id="p-leave">${duel.asks?.leaveButton ?? "Leave (no result)"}</button>` : ""}`;
    box.querySelector("#p-resign")?.addEventListener("click", () => renderDuelExits(duel, "resign"));
    box.querySelector("#p-resign-leave")?.addEventListener("click", () => renderDuelExits(duel, "resign-leave"));
    box.querySelector("#p-leave")?.addEventListener("click", () => renderDuelExits(duel, "leave"));
  }

  // ------------------------------------------------------------- minimap ---
  const miniMove = (e: PointerEvent) => {
    const r = minimap.getBoundingClientRect();
    api.centerCamera(((e.clientX - r.left) / r.width) * w.width, ((e.clientY - r.top) / r.height) * w.height);
  };
  let miniDown = false;
  minimap.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    miniDown = true;
    minimap.setPointerCapture(e.pointerId);
    miniMove(e);
  });
  minimap.addEventListener("pointermove", (e) => miniDown && miniMove(e));
  minimap.addEventListener("pointerup", () => (miniDown = false));

  let lastMinimapAt = 0;
  let lastScrap = -1;
  let lastClock = "";
  const incomeWindow: { t: number; v: number }[] = [];

  let lastFrame = performance.now();
  function update(dtMs?: number): void {
    const nowMs = performance.now();
    const dt = dtMs ?? Math.min(250, nowMs - lastFrame);
    lastFrame = nowMs;
    layout.refresh();
    if ((api.ctrl.spectator || roster) && (w.out?.length ?? 0) !== outShown) {
      outShown = w.out?.length ?? 0;
      // (a replay rewound past a knockout: that side is back in)
      for (const f of sidesOf(w)) root.querySelector(`#versus .vs-${f}`)?.classList.toggle("out", !!w.out?.some((o) => o.faction === f));
    }
    // one-time hints: one at a time, never over a banner or the opener cards, paused time doesn't count
    const busy = api.busy?.() ?? false;
    const quiet = busy || api.ctrl.paused || !!w.winner || bannerCur !== null || bannerQueue.length > 0;
    const shown = hints.update(busy || api.ctrl.paused ? 0 : dt / 1000, quiet);
    if (shown) {
      const { x, y } = shown;
      toast(`💡 ${shown.msg}`, x !== undefined && y !== undefined ? () => api.centerCamera(x, y) : undefined, "hint", shown.ms ?? HINTS.showMs);
    }
    // (a duel's pause menu: Leave appears once the link is lost, "Resign and leave" while packets arrive)
    if (api.duel && api.ctrl.paused && duelShown && !duelShown.ask && duelShown.key !== exitsKey(api.duel)) renderDuelExits(api.duel, null);
    const fs = f();
    // (a sound duel: orders still on their way count as applied, controller.ts BuildView)
    const view = api.ctrl.view();
    const scrap = Math.floor(view.scrap);
    if (scrap !== lastScrap) {
      lastScrap = scrap;
      scrapEl.textContent = String(scrap);
    }
    const secs = api.matchSeconds();
    const clock = `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;
    if (clock !== lastClock) {
      lastClock = clock;
      clockEl.textContent = clock;
      // income over the last 60 s of harvesting and salvage
      const os = w.objectives.stats[PLAYER];
      const earned = fs.stats.scrapHarvested + fs.stats.scrapSalvaged + os.uplinkScrap + os.crateScrap;
      incomeWindow.push({ t: secs, v: earned });
      while (incomeWindow.length > 1 && secs - incomeWindow[0]!.t > 60) incomeWindow.shift();
      const first = incomeWindow[0]!;
      const span = Math.max(10, secs - first.t);
      const rate = ((earned - first.v) / span) * 60;
      rateEl.textContent = secs > 10 ? `+${Math.round(rate)}/m` : "";
    }
    surv?.update();
    ops?.update();

    const ctrl = api.ctrl;
    tutorial();
    // chips
    const chips: Chip[] = [];
    // phones narrower than this get short chip labels so the squad chips fit on one row
    const narrow = window.innerWidth < 400;
    const armed = api.targetChip?.();
    if (armed) {
      // a calldown is armed: tap the map to fire it (src/ui/powers.ts)
      chips.push({ id: "target", label: armed.label, cls: "info", on: () => {} });
      chips.push({ id: "untarget", label: "✕", cls: "warn", on: () => armed.cancel() });
    } else if (ctrl.placing) {
      // the ghost's spot: build it here, or why not (src/game/placement-view.ts)
      const why = ctrl.placementProblem();
      chips.push({
        id: "place", label: why ? `⚠ ${why}` : `✓ Place ${BUILDINGS[ctrl.placing].name}`,
        cls: why ? "place bad" : "place go", on: () => ctrl.commitPlacement()
      });
      chips.push({ id: "cancel", label: "✕", cls: "warn", on: () => (ctrl.placing = null) });
    } else if (ctrl.selectedUnits.size > 0 && !ctrl.spectator) {
      // loaded Condors: drop the squads where they are (a long-press on the map drops them there);
      // a lift in the air: set its Goliath down where it hovers
      const aboard = ctrl.aboardSelected();
      const lifts = ctrl.liftsSelected();
      const setDown = lifts.some((g) => g.goliath!.lift!.phase === "carrying");
      const anchor = goliathChip(ctrl.goliathsSelected(), narrow);
      const unload = aboard > 0 || setDown;
      chips.push({ id: "stop", label: narrow && (unload || anchor) ? "■" : "■ 停止", on: () => ctrl.stopSelected() });
      if (unload)
        chips.push({ id: "unload", label: aboard > 0 ? `⇣ Unload ${aboard}` : "⇣ Set down", cls: "unload", on: () => ctrl.unloadSelected() });
      if (anchor) chips.push(anchor);
      // (unarmed Condors, lifts and anchored Goliaths have no fights to skip: Move only would
      // change nothing; on a phone the Unload or anchor chip takes its place in a mixed
      // selection, so the row stays one row. A sound duel: as the orders on their way leave them)
      const lifting = ctrl.liftMembers();
      const ahead = ctrl.ahead();
      const marchers = [...ctrl.selectedUnits].some((id) => {
        const u = w.units.get(id);
        return !!u && !isTransport(u.kind) && !lifting.has(id) && !isRooted(ahead.unit(u));
      });
      if (marchers && (!narrow || (!unload && !anchor) || ctrl.forceMove))
        chips.push({
          id: "move", label: narrow ? "➜ 移动" : "➜ 仅移动", active: ctrl.forceMove,
          on: () => (ctrl.forceMove = !ctrl.forceMove)
        });
      chips.push({ id: "clear", label: "✕", on: () => ctrl.clearSelection() });
    } else if (ctrl.selectedBuilding !== null && !ctrl.spectator) {
      const b = w.buildings.get(ctrl.selectedBuilding);
      if (b && b.kind !== "hq") {
        const refund = Math.floor(BUILDINGS[b.kind].cost * ECONOMY.sellRefund * (b.hp / BUILDINGS[b.kind].hp));
        chips.push({ id: "sell", label: `$ Sell +${refund}`, cls: "warn", on: () => ctrl.sellSelected() });
      }
      chips.push({ id: "clear", label: "✕", on: () => ctrl.clearSelection() });
    } else if (!ctrl.spectator) {
      // (anchored Goliaths stay put: they're neither the army ⚔ grabs nor idle)
      const army = ctrl.armyIds().length;
      // units with no orders, when that's not simply everyone
      const idle = army > 0 ? ctrl.idleArmy() : [];
      const showIdle = idle.length > 0 && idle.length < army;
      // Last Stand: bring the next wave in early
      const call = surv?.chip();
      if (army)
        chips.push({ id: "army", label: narrow && (showIdle || call) ? "⚔ 全军" : "⚔ 选择全军", on: () => ctrl.selectArmy() });
      if (showIdle)
        chips.push({ id: "idle", label: `💤 待命 ${idle.length}`, cls: "idle", on: () => ctrl.selectUnits(ctrl.idleArmy()) });
      if (call) chips.push(call);
    }
    renderChips(chips);
    renderSelection();
    // an anchored Goliath selected (or one selected finishing digging in): the
    // squads it trains are on the Infantry tab
    const trainers = ctrl.spectator ? "" : ctrl.goliathsSelected().filter((g) => g.goliath!.mode === "anchored").map((g) => g.id).join(",");
    if (trainers !== lastTrainers) {
      if (trainers && !lastTrainers && tab !== "infantry") {
        tab = "infantry";
        renderGrid();
      }
      lastTrainers = trainers;
    }

    // building buttons
    const p = view.pending;
    if (p?.ready && lastReady !== p.kind && !ctrl.spectator) {
      lastReady = p.kind;
      sfx.play("ready");
      toast(`${BUILDINGS[p.kind].name} ready — tap here to place it`, () => {
        // (not once it has been placed: in a sound duel the placement may still be on its way)
        if (ctrl.view().pending?.ready) ctrl.placing = p.kind;
      }, "good");
      if (tab !== "build") {
        tab = "build";
        renderGrid();
      }
    }
    if (!p) lastReady = null;
    for (const kind of BUILDABLE) {
      const el = buttons.get(`b:${kind}`)!;
      const { prog, lock } = parts.get(`b:${kind}`)!;
      const pendingThis = p?.kind === kind;
      const blocked = buildingBlocker(w, PLAYER, kind);
      el.classList.toggle("locked", !!blocked);
      el.classList.toggle("poor", !pendingThis && view.scrap < BUILDINGS[kind].cost);
      el.classList.toggle("busy", !!p && !pendingThis);
      el.classList.toggle("ready", !!(pendingThis && p.ready));
      el.classList.toggle("placing", ctrl.placing === kind);
      lock.hidden = !blocked;
      markBanned(lock, w, kind); // mutators: ⛔ instead of 🔒
      if (pendingThis && !p.ready) {
        prog.hidden = false;
        const total = BUILDINGS[kind].buildTime * TICK_RATE;
        prog.style.height = `${(1 - p.remaining / total) * 100}%`;
      } else prog.hidden = true;
    }
    // unit buttons
    const tabQ: Record<Tab, number> = { build: 0, ground: 0, infantry: 0, air: 0 };
    for (const kind of ALL_UNITS) {
      const el = buttons.get(`u:${kind}`)!;
      const pt = parts.get(`u:${kind}`)!;
      const { prog, lock, badge } = pt;
      // (Goliaths' training queues count with the Assembly Bays', paused ones too)
      let queued = 0;
      let headProg = -1;
      for (const p of queuesOf(w, PLAYER, kind)) {
        p.queue.forEach((q, i) => {
          if (q.kind !== kind) return;
          queued++;
          if (i === 0) headProg = Math.max(headProg, 1 - q.remaining / (UNITS[kind].buildTime * TICK_RATE));
        });
        queued += view.extra(p.id, kind);
      }
      queued = Math.max(0, queued);
      tabQ[tabOf(kind)] += queued;
      const blocked = unitBlocker(w, PLAYER, kind);
      // the live price (a Goliath's climbs with each one you have)
      const cost = unitCost(w, PLAYER, kind);
      if (pt.price !== cost) pt.cost.textContent = String((pt.price = cost));
      el.classList.toggle("locked", !!blocked);
      el.classList.toggle("poor", view.scrap < cost);
      lock.hidden = !blocked;
      markBanned(lock, w, kind); // mutators: ⛔ instead of 🔒
      badge.hidden = queued === 0;
      if (badge.textContent !== String(queued)) badge.textContent = String(queued);
      prog.hidden = headProg < 0;
      if (headProg >= 0) prog.style.height = `${headProg * 100}%`;
    }
    for (const el of tabsEl.children) {
      const t = (el as HTMLElement).dataset.tab as Tab;
      const n = t === "build" ? (p ? 1 : 0) : tabQ[t];
      const badge = el.querySelector<HTMLElement>(".tbadge")!;
      badge.hidden = n === 0 || t === tab;
      badge.textContent = t === "build" ? (p?.ready ? "!" : "•") : String(n);
      badge.classList.toggle("hot", t === "build" && !!p?.ready);
    }

    const now = performance.now();
    if (now - lastMinimapAt > 250) {
      lastMinimapAt = now;
      drawMinimap();
    }
  }

  function drawMinimap(): void {
    const S = MINIMAP_PX;
    const k = S / w.width;
    const fogOn = api.ctrl.showFog;
    const vis = w.fog[PLAYER].vis;
    mctx.clearRect(0, 0, S, S);
    if (thumb.complete && thumb.naturalWidth > 0) mctx.drawImage(thumb, 0, 0, S, S);
    else {
      mctx.fillStyle = "#26301f";
      mctx.fillRect(0, 0, S, S);
    }
    if (fogOn) {
      for (let ty = 0; ty < w.height; ty++)
        for (let tx = 0; tx < w.width; tx++) {
          const v = vis[ty * w.width + tx];
          if (v === Vis.Visible || (uncharted && v === Vis.Unexplored)) continue;
          mctx.fillStyle = v === Vis.Unexplored ? "rgba(5,7,12,0.96)" : "rgba(5,7,12,0.5)";
          mctx.fillRect(tx * k, ty * k, k + 0.5, k + 0.5);
        }
      if (uncharted) {
        mctx.fillStyle = MINIMAP_SHROUD;
        const r = shroudRects(vis, w.width, w.height, S);
        for (let i = 0; i < r.length; i += 4) mctx.fillRect(r[i]!, r[i + 1]!, r[i + 2]!, r[i + 3]!);
      }
    }
    // resource fields that still hold anything
    mctx.fillStyle = "rgba(255,214,110,0.55)";
    for (let i = 0; i < w.terrain.length; i++) {
      if (w.scrap[i]! <= 0) continue;
      const tx = i % w.width;
      const ty = (i - tx) / w.width;
      if (fogOn && vis[i] === Vis.Unexplored) continue;
      mctx.fillRect(tx * k + k * 0.25, ty * k + k * 0.25, k * 0.5, k * 0.5);
    }
    // wrecks worth salvaging (fog-respecting: the renderer only lists ones we've seen)
    mctx.fillStyle = "#ffd66e";
    for (const r of api.wrecks?.() ?? []) mctx.fillRect(r.x * k - 2, r.y * k - 2, 4, 4);
    const enemyBuildings = fogOn
      ? [...w.fog[PLAYER].known.values()]
      : [...w.buildings.values()].filter((b) => b.faction !== PLAYER);
    for (const kb of enemyBuildings) {
      const size = BUILDINGS[kb.kind].size;
      mctx.fillStyle = MINIMAP_SIDE[kb.faction].building;
      mctx.fillRect(kb.tx * k, kb.ty * k, size * k, size * k);
    }
    for (const b of w.buildings.values()) {
      if (b.faction !== PLAYER) continue;
      const size = BUILDINGS[b.kind].size;
      mctx.fillStyle = MINIMAP_SIDE[b.faction].building;
      mctx.fillRect(b.tx * k, b.ty * k, size * k, size * k);
    }
    const goliaths: Unit[] = [];
    for (const u of w.units.values()) {
      // (in sight, and not a Sniper Team hidden in the woods; an enemy Goliath can't hide)
      if (u.faction !== PLAYER && fogOn && !unitSeenBy(w, PLAYER, u)) continue;
      mctx.fillStyle = minimapDot(u.faction, api.ctrl.spectator ? null : PLAYER);
      if (u.goliath) goliaths.push(u);
      else mctx.fillRect(u.x * k - 2, u.y * k - 2, 4, 4);
    }
    // Goliaths on top: a big outlined diamond (anchored ones ringed with their build ring)
    for (const u of goliaths) {
      const side = MINIMAP_SIDE[u.faction];
      const x = u.x * k;
      const y = u.y * k;
      if (isRooted(u)) {
        mctx.strokeStyle = side.ring;
        mctx.lineWidth = 1;
        mctx.beginPath();
        mctx.arc(x, y, Math.max(7, (GOLIATH.buildRing + GOLIATH.footprint / 2) * k), 0, Math.PI * 2);
        mctx.stroke();
      }
      // (the minimap shows at under half its canvas size on a phone: a unit blip is ~2 px there, this ~8)
      const r = 9;
      mctx.beginPath();
      mctx.moveTo(x, y - r);
      mctx.lineTo(x + r, y);
      mctx.lineTo(x, y + r);
      mctx.lineTo(x - r, y);
      mctx.closePath();
      mctx.fillStyle = side.goliath;
      mctx.fill();
      mctx.strokeStyle = side.goliathRim;
      mctx.lineWidth = 2.5;
      mctx.stroke();
    }
    api.minimapOverlay?.(mctx, k); // Uplinks and supply crates (render/objectives.ts)
    // calldown reticles in flight (public: shown through the fog)
    for (const c of api.calldowns?.() ?? []) {
      mctx.strokeStyle = c.enemy ? "#ff3b30" : "#ffd23f";
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(c.x * k, c.y * k, Math.max(4, c.r * k), 0, Math.PI * 2);
      mctx.stroke();
    }
    // alert pings
    const now = api.matchSeconds();
    for (let i = pings.length - 1; i >= 0; i--) {
      const p = pings[i]!;
      const age = now - p.t;
      if (age > 3) {
        pings.splice(i, 1);
        continue;
      }
      if (p.kind === "inbound") {
        // a raid on its way: two amber rings, bigger and slower
        for (const off of [0, 0.6]) {
          const a = Math.max(0, age - off);
          mctx.strokeStyle = `rgba(255,190,70,${Math.max(0, 1 - a / 3)})`;
          mctx.lineWidth = 3;
          mctx.beginPath();
          mctx.arc(p.x * k, p.y * k, 6 + a * 14, 0, Math.PI * 2);
          mctx.stroke();
        }
        continue;
      }
      mctx.strokeStyle = `rgba(255,80,60,${1 - age / 3})`;
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(p.x * k, p.y * k, 4 + age * 8, 0, Math.PI * 2);
      mctx.stroke();
    }
    surv?.drawMinimap(mctx, k, performance.now());
    const quad = api.viewQuad();
    mctx.strokeStyle = "rgba(255,255,255,0.85)";
    mctx.lineWidth = 1.5;
    mctx.beginPath();
    quad.forEach((p, i) => (i === 0 ? mctx.moveTo(p.x * k, p.y * k) : mctx.lineTo(p.x * k, p.y * k)));
    mctx.closePath();
    mctx.stroke();
  }

  /** Copy replay JSON: the record on the clipboard, and the button says how it went for a moment. */
  function copyReplay(): void {
    const btn = endEl.querySelector<HTMLButtonElement>("#copy-replay");
    const say = (text: string) => {
      if (!btn) return;
      btn.textContent = text;
      setTimeout(() => btn.isConnected && (btn.textContent = COPY_REPLAY), 2500);
    };
    const record = api.battleRecord?.() ?? null;
    if (!record) return say("Nothing to copy");
    try {
      void navigator.clipboard.writeText(JSON.stringify(record)).then(
        () => say("Copied"),
        () => say("Couldn't copy")
      );
    } catch {
      say("Couldn't copy");
    }
  }

  function showEnd(winner: Faction | "draw" | null, opts?: EndOpts): void {
    over = true;
    // (a duel can end while its pause menu is up: the friend left, or the worlds drifted apart)
    if (api.ctrl.paused) {
      api.ctrl.paused = false;
      pauseEl.hidden = true;
      offToggles?.();
      offToggles = null;
      duelShown = null;
    }
    const rematch = () => relaunch(rematchToken());
    const duel = api.duel;
    // every end screen: the match as JSON for 🎬 Watch a replay (one played here, a duel, or the replay itself)
    const replay = api.battleRecord ? [{ id: "copy-replay", label: COPY_REPLAY, cls: "alt", on: () => copyReplay() }] : [];
    // (Last Stand only ends one way; a draw anywhere goes to the report, titled DRAW)
    if (surv && !ops && winner !== "draw" && winner !== null) {
      surv.showEnd(endEl, winner, Math.round(api.matchSeconds()), rematch, () => fullscreen.reload());
      if (uncharted) endEl.querySelector(".panel > .time")?.insertAdjacentHTML("afterend", revealHtml(w.mapId));
      for (const a of replay) {
        endEl.querySelector("#menu")?.insertAdjacentHTML("beforebegin", `<button id="${a.id}" class="cta ${a.cls}">${a.label}</button>`);
        endEl.querySelector(`#${a.id}`)?.addEventListener("click", a.on);
      }
      shield(endEl);
      return;
    }
    // Uncharted: the map it was played blind on, revealed under the career block (this report only)
    const offReveal = uncharted ? addReportSection({ id: "reveal", order: 6, col: "left", render: () => revealHtml(w.mapId) }) : null;
    // the after-action report (src/ui/report.ts)
    try {
      showReport(endEl, {
        world: w,
        winner,
        pov: PLAYER,
        spectator: api.ctrl.spectator,
        secs: Math.round(api.matchSeconds()),
        strategies: api.strategies,
        enemy: api.enemy,
        onRematch: rematch,
        onMenu: () => fullscreen.reload(),
        after: [...replay, ...(opts?.actions ?? [])],
        ...(ops?.reportOpts() ?? {}),
        // a sound duel: You and Friend, its own buttons (each leaves the duel before it reloads)
        ...(duel
          ? {
              opponent: duel.opponent,
              via: duel.practice ? "practice link (no sound)" : duel.online ? "online" : "over sound",
              ...(duel.names ? { names: duel.names } : {}),
              onRematch: () => duel.rematch(),
              onMenu: () => duel.menu(),
              after: [...duel.actions(), ...replay, ...(opts?.actions ?? [])]
            }
          : {}),
        ...(opts?.head ? { head: opts.head } : {})
      });
    } finally {
      offReveal?.();
    }
    shield(endEl);
  }

  return {
    update,
    showEnd,
    watchOnly() {
      root.classList.add("spectator");
    },
    alert(msg, x, y) {
      toast(`⚠ ${msg}`, () => api.centerCamera(x, y), "bad");
    },
    radio(msg, tone, x, y) {
      const jump = x !== undefined && y !== undefined ? () => api.centerCamera(x, y) : undefined;
      toast(`${msg}${jump ? " ›" : ""}`, jump, `radio ${tone}`, 2400);
    },
    ping(x, y, kind) {
      if (pings.length < 12 || kind === "inbound") pings.push({ x, y, t: api.matchSeconds(), kind });
    },
    hint(msg, ms = 7000, x, y) {
      toast(`💡 ${msg}`, x !== undefined && y !== undefined ? () => api.centerCamera(x, y) : undefined, "hint", ms);
    },
    offerHint(h) {
      if (!api.ctrl.spectator) hints.offer(h);
    },
    bannerUp(prefix) {
      return !!bannerCur?.key.startsWith(prefix) || bannerQueue.some((a) => a.key.startsWith(prefix));
    },
    notice(msg, tone, x, y) {
      toast(msg, () => api.centerCamera(x, y), tone === "info" ? "" : tone, 3600);
    },
    notify(msg, tone) {
      toast(msg, undefined, tone ?? "", tone === "bad" ? 2200 : 4200);
    },
    togglePause,
    destroy() {
      offAnnounce();
      offMute();
      layout.destroy();
      offToggles?.();
      window.clearTimeout(bannerTimer);
      root.innerHTML = "";
    }
  };
}

/** A Condor's seats for the selection panel: a portrait (and robots standing) per squad aboard, dashed empty seats. */
function cargoHtml(c: Unit): string {
  const seats = (c.passengers ?? []).map(
    (p) => `<span class="seat" title="${UNITS[p.kind].name}"><img src="${icon(p.kind, c.faction)}" alt=""/><b>${squadAlive(p)}</b></span>`
  );
  for (let i = seats.length; i < (UNITS[c.kind].capacity ?? 0); i++) seats.push(`<span class="seat empty"></span>`);
  return `<div class="cargo">${seats.join("")}</div>`;
}

export const HELP_HTML = `
  <h3>胜利目标</h3><p>摧毁敌方指挥部及其所有巨像机甲，并守住己方基地：只要己方仍有巨像机甲存活，即使指挥部被毁也不会战败。</p>
  <h3>开局方案</h3><p>每场遭遇战开始时选择一套配置：<b>闪击</b>（车辆工厂和 3 辆毒刺坦克）、<b>工业</b>（车辆工厂、额外一辆采集车和 200 废料）或<b>空中联队</b>（航空台和 3 架黄蜂无人机）。敌方也会选择方案。</p>
  <h3>指挥官技能</h3><p>右侧的⚡能量条会缓慢充能，己方单位损失时充能更快。可消耗能量发动<b>炮火打击</b>（3 发炮弹）、<b>电磁脉冲</b>（冻结敌军 4 秒）或<b>空降舱</b>（在视野内投放 3 个单位）：点击技能按钮，再点击地图指定位置。到 6:00 时，双方都会获得<b>天锤轨道打击</b>，之后每隔 ${POWERS.hammer.cooldown / 60} 分钟发动一次。每次打击前都会显示警告圈；红色警告圈属于敌方，及时撤离！</p>
  <h3>地图目标</h3><p>📡<b>通讯中继站</b>位于各地图争夺激烈的中央区域：让单位进入圆环即可占领（飞机的占领效率减半，采集车无法占领；双方同时在场时进度会暂停）。占领后每秒获得 ${OBJECTIVES.uplink.income} 废料、驱散周围战争迷雾并为⚡技能充能。📦<b>补给空投</b>从 1:30 开始每 75 秒成对降落，双方会提前 10 秒收到通知；最先抵达货箱的单位可获得奖励（废料、老兵、战地维修、⚡能量，或罕见的免费枪骑兵）。货箱在 45 秒后失效。</p>
  <h3>群岛地图</h3><p>每座📡中继站都位于岛上，只有<b>神鹰运输机</b>能抵达；岛上只有机器人步兵可以占领，飞机、神鹰运输机和载具都无法占领或争夺。岛上中继站只有在己方步兵驻守时才会提供收入（空心标记表示已占领但无人驻守）。选择神鹰运输机，再点击岛屿即可空投机上的小队。开局时你拥有一架神鹰运输机和一支已登机的小队；若最后一架神鹰被击落，${LIFELINE.delay} 秒后会有一架免费的运输机从指挥部或巨像机甲附近的地图边缘飞来（步兵不足时还会附带一支免费小队）。公海会阻挡除飞机外的所有单位，包括悬浮坦克；陆地部队只能通过两座桥梁过海。</p>
  <h3>最后防线</h3><p>此模式没有敌方基地，你必须抵御无尽的进攻波次。顶部会显示下一波的类型（空袭、装甲纵队、炮兵、混编部队或机器人蜂群，每 5 波出现一次首领），小地图箭头标出敌军入口。清除一波后可获得废料；战场安全时点击<b>召集下一波</b>可提前迎战并获得奖励。</p>
  <h3>作战行动</h3><p>战役由一系列精心设计的特殊任务组成：守住桥头、在空袭中运送废料、率领突击部队斩首敌方基地，或在没有收入的情况下作战。时钟下方会显示主要目标，点击可查看完整目标。每项行动有三颗星：完成行动可获得一颗，另外两颗对应更难的条件。前三项行动一开始即可游玩；每完成一项就会解锁下一项。</p>
  <h3>军旅生涯、每日行动与变异规则</h3><p>赢得比赛、坚守最后防线和获得勋章都能赚取经验值并提升军衔。每张地图和每种难度有三颗星：获胜、在规定时间内获胜（群岛地图为 12:00，其余为 8:00）以及不损失建筑获胜。<b>每日行动</b>每天提供一场固定种子的比赛，所有玩家面对相同配置，并记录连胜。<b>变异规则</b>会同时改变双方遭遇战的规则，开启后无法获得星级。点击主菜单上的军衔可查看勋章和纪录。</p>
  <h3>资源与回收</h3><p>采集车会开采废料堆和价值更高的发光水晶，并将资源运回指挥部、补给站或已锚定的巨像机甲。采集车越多，收入越高。被摧毁的单位会留下闪光的<b>残骸</b>，持续一分钟，可回收其造价的 30%（最后防线中仅为 5%）：让任意地面单位驶过即可回收。</p>
  <h3>建造</h3><p>打开<b>基地</b>页并点击建筑开始建造。建筑完成后再次点击，选择基地附近的空地放置幽灵预览；点击地图或拖动预览调整位置，再点击预览或<b>✓ 放置</b>完成建造。使用鼠标时直接点击目标位置即可。带有⚔标记的生产按钮可以克制已侦察到的敌军；带有<b>待命</b>标记的页签表示有工厂闲置。</p>
  <h3>部队操作</h3><p>点击单位进行选择；按住并拖动（长按）可框选，双击可选中屏幕内所有同类单位。使用鼠标时，按住 Shift 并点击可将单位加入选择或从选择中移除。点击地面可下达攻击移动命令，点击敌人可直接攻击。<b>仅移动</b>会让部队撤退且不还击。点击<b>💤 待命</b>可选中没有收到命令的单位。</p>
  <h3>小队快捷编组</h3><p>长按小队按钮（<b>1</b>、<b>2</b>、<b>3</b>）可将当前选中的单位编入该队。点击按钮重新选择队伍，双击可将镜头移动到队伍位置。队员受击时按钮会闪红。键盘操作：按 1–3 选择小队，按 Ctrl+1–3（或 Shift+1–3）保存编组。</p>
  <h3>机器人步兵</h3><p>每场战斗开始时，指挥部旁都有一支<b>步兵小队</b>。建造<b>组装厂</b>可训练更多步兵：<b>步兵小队</b>使用廉价步枪，也能攻击空中目标；<b>火箭小队</b>克制乳齿象重坦和黄蜂轰炸机；建造科技实验室后可训练<b>狙击小队</b>，远距离消灭其他步兵，并在树林中隐蔽（开火或敌人进入 ${INF.concealRadius} 格范围时会暴露）。一支小队由多个机器人组成，受伤时成员会逐个倒下，火力也随之降低。步兵穿越树林和崎岖地面时不会减速，在树林中受到的伤害减半，占领中继站的速度加倍，但会被乳齿象重坦碾压。</p>
  <h3>神鹰运输机</h3><p>航空台生产的运输机可搭载两支小队，飞越水面、岩石及其他地形。选择步兵小队后点击神鹰（或先选神鹰再点击小队）即可登机；随后长按地图指挥运输机飞往目标并空投，或点击<b>⇣ 卸载</b>（快捷键 U）在当前位置卸载。神鹰在陆地上被击落时，乘员会受伤后撤离；在水面或岩石上被击落时，乘员会随运输机一同损失。</p>
  <h3>巨像组装架与巨像机甲</h3><p>拥有车辆工厂、航空台、科技实验室和组装厂后即可建造<b>巨像组装架</b>（每方限建一座，敌方始终可见）。组装架可生产<b>巨像机甲</b>，这是一座能行走的巨型机甲和移动基地。每拥有一台巨像，下一台的造价就会增加 ${Math.round(GOLIATH.costStep * 100)}%。选择巨像并点击<b>⚓ 锚定</b>（快捷键 G），等待 ${GOLIATH.anchorTime} 秒即可就地部署。部署后采集车可向它交付资源，它也能训练步兵（在步兵页签中生产，无需组装厂；点击地图设置集结点），并可在其 ${GOLIATH.buildRing} 格范围内建造建筑，即使远离主基地也可以。已建成的<b>前哨站</b>在巨像离开后仍可运作，但不会扩大建造范围。再次按 G 使用<b>⇡ 收起支架</b>，等待 ${GOLIATH.packTime} 秒后即可移动。巨像配备肩部迫击炮、眼部激光、臂部火炮和机枪，受损时武器会依次失效：耐久低于 ${Math.round(GOLIATH.weapons.mortars.lostBelow * 100)}% 时迫击炮停用，低于 ${Math.round(GOLIATH.weapons.laser.lostBelow * 100)}% 时激光停用，低于 ${Math.round(GOLIATH.weapons.cannons.lostBelow * 100)}% 时火炮停用（机枪不会停用）。只有<b>修理无人机</b>能维修巨像；武器恢复前需要重新启动。敌方始终能看到巨像机甲。</p>
  <h3>空运巨像</h3><p>两架空载神鹰运输机可以吊运正在行走的巨像：同时选择两架运输机并点击巨像进行挂载，然后长按目标位置将其运过去并放下（点击目标会让运输机飞过去悬停；点击<b>⇣ 放下</b>或按 U 可在当前位置放下）。巨像在空中只能使用机枪；任一运输机被击落都会导致巨像坠落：落在陆地会受损，落入水域、公海、熔岩或岩石则会损失。</p>
  <h3>兵种克制</h3><p>毒刺坦克克制防空履带车 · 防空履带车克制飞机 · 黄蜂无人机克制坦克 · 猛禽战机猎杀飞机 · 乳齿象重坦碾压地面部队 · 迫击炮和黄蜂轰炸机摧毁基地与集群 · 火箭小队克制乳齿象重坦 · 狙击小队克制步兵 · 火箭小队、黄蜂无人机、枪骑兵和黄蜂轰炸机可击败巨像机甲。长按任意生产按钮可查看详情。</p>
  <h3>地形</h3><p>道路可加速，泥地和树林会减速，树林能提供掩护。水域会阻挡坦克，枪骑兵可以悬浮通过，飞机能飞越所有地形；群岛周围的公海也会阻挡枪骑兵。步兵穿越树林和泥地时不会减速，但无法通过水域或岩石。</p>
  <h3>镜头</h3><p>拖动地图可移动镜头，双指捏合可缩放，点击小地图可快速跳转。屏幕边缘闪烁的箭头会指出视野外的战斗（红色表示己方正在受击）；点击箭头即可前往，或点击⚡循环查看。观看 AI 对战时，按 C 可启用🎥电影镜头自动跟随战局；手动移动或缩放镜头后会暂时交还控制权，几秒后电影镜头会重新接管。</p>
  <h3>游戏速度</h3><p>点击时钟旁的<b>1×</b>按钮可切换至 1.5× 或 2×；长按时钟可开启 3× 快进。</p>`;

