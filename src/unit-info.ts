// Every unit's and building's description, read from balance.ts so it never
// drifts from the game, plus hand-written notes on what makes each one
// special: the cards on the vehicles page (vehicles.html) and the 3D models
// page (models.html).
import {
  BUILDINGS, DAMAGE_VS, ECONOMY, GOLIATH, INFANTRY, OBJECTIVES, TERRAIN, UNITS, shotDamage,
  type ArmedStats, type GoliathWeaponStats
} from "./sim/balance";
import { COUNTERS } from "./game/advisor";
import { Terrain, type ArmorClass, type BuildingKind, type UnitKind } from "./sim/types";

export const FEATURES: Record<UnitKind, string[]> = {
  harvester: [
    "经济核心：驶往最近的废料堆或水晶区，装满后运回指挥部或补给站。",
    "每趟水晶收益是废料的 1.6 倍，因此值得争夺水晶区。",
    "没有武装且速度较慢，容易成为空袭目标。可在远处资源区附近建造补给站缩短运输路线。",
    "被摧毁后不会留下可回收残骸。"
  ],
  scout: [
    "全场速度最快、视野最广的单位。",
    "没有武装：用它寻找敌方基地、发现资源区，并监视战争迷雾中的敌军动向。",
    "造价低、生产快；只要换来有价值的情报，损失一架也值得。"
  ],
  stinger: [
    "造价低、速度快的轻型坦克，配有炮塔，是前期军队的主力。",
    "适合突袭采集车，也能甩开较慢的装甲单位。",
    "同等造价下克制防空履带车、迫击炮和枪骑兵，但无法攻击空中目标。"
  ],
  "flak-crawler": [
    "专职防空单位：快速发射高射炮弹撕碎无人机，对轻型机体尤其有效。",
    "同等造价下克制所有飞机，包括黄蜂轰炸机。",
    "完全无法对抗地面单位，需要坦克护卫。"
  ],
  mortar: [
    "远程火炮：射程超过所有炮塔和防空导弹阵地，是攻破基地的重要武器。",
    "炮弹会飞行并造成范围伤害，瞄准目标所在位置；速度快的单位可以躲避。",
    "有最小射程且装甲薄弱，敌人近身后很容易被摧毁。"
  ],
  mastodon: [
    "超重型双炮坦克，生命值远高于其他坦克。",
    "双炮对重型装甲伤害更高，还能碾压毒刺坦克、防空履带车和迫击炮。",
    "速度较慢且无法攻击空中目标，黄蜂无人机和枪骑兵是它的克星。"
  ],
  lancer: [
    "悬浮坦克：可穿越水域和浅滩，并无视崎岖地面，开辟履带单位无法通行的路线。",
    "激光对重型装甲造成 1.55 倍伤害，是乳齿象重坦的克星。",
    "唯一能攻击空中目标的坦克，但伤害会降低。"
  ],
  wasp: [
    "火箭攻击无人机，可飞越所有障碍攻击地面目标。",
    "同等造价下克制坦克和火炮，适合骚扰采集车与迫击炮。",
    "容易被防空履带车、猛禽战机和防空导弹阵地击落。"
  ],
  raptor: [
    "制空拦截机：使用高速导弹猎杀其他飞机。",
    "克制黄蜂无人机、黄蜂轰炸机和修理无人机。",
    "无法攻击任何地面目标。"
  ],
  hornet: [
    "重型装甲轰炸机，可用范围轰炸攻击地面单位和建筑。",
    "爆炸弹对建筑造成 1.35 倍伤害，适合夷平敌方基地。",
    "炸弹会飞行，可以躲避；它需要护航来应对防空履带车、猛禽战机和防空导弹阵地。"
  ],
  mender: [
    "维修无人机：使用光束修复射程内一名受损友军单位或建筑。",
    "延长军队的作战时间；AI 会让它伴随部队行动。",
    "没有武装且装甲薄弱，容易被猛禽战机和防空履带车击落。"
  ],
  trooper: [
    `五名步枪机器人组成一支小队，共用生命值；每损失五分之一生命值就会倒下一名机器人，小队火力也会随之降低。`,
    "造价最低的防空单位，但对空伤害减半。双方开局时各有一支小队。",
    `穿越树林和崎岖地面时不会减速，在树林中只受到 ${Math.round(INFANTRY.woodsCover * 100)}% 伤害（载具受到 ${Math.round(TERRAIN[Terrain.Forest].cover * 100)}% 伤害）。`,
    `占领通讯中继站的速度是载具的 ${INFANTRY.captureWeight} 倍，还能拾取补给箱。不会留下残骸。`
  ],
  "rocket-squad": [
    `三名机器人使用肩扛式火箭，火炮对重型装甲造成 ${DAMAGE_VS.cannon.heavy} 倍伤害，是对付乳齿象重坦的廉价选择。`,
    `也能攻击飞机（伤害倍率 ${UNITS["rocket-squad"].airMult}），让低空掠过的黄蜂轰炸机和黄蜂无人机付出代价。`,
    "容易被其他步兵克制：步兵小队和狙击小队都能将其击败。"
  ],
  sniper: [
    `两名神射手使用电磁步枪造成精准伤害，每发 ${Math.round(shotDamage(UNITS.sniper))} 点；对步兵伤害倍率为 ${DAMAGE_VS.precision.infantry}，一枪约能击倒三名步枪机器人。`,
    `潜伏在树林时，敌人必须进入 ${INFANTRY.concealRadius} 格范围才能发现它；开火后 ${INFANTRY.concealAfterShot} 秒内会暴露。`,
    "对装甲和建筑几乎无效，射速也较慢；注意让载具远离它。"
  ],
  condor: [
    `运输机：可搭载 ${UNITS.condor.capacity} 支步兵小队，飞越水面、岩石及其他地形。没有武装。`,
    `选择小队后点击神鹰运输机即可登机（每队登机需要 1 秒）；长按地图飞往目标并空投（运输机会悬停 ${INFANTRY.unloadHover} 秒），也可点击“卸载”。`,
    `在陆地上被击落时，机上小队会带着至多 ${Math.round(INFANTRY.bailoutHp * 100)}% 生命值撤离；在水域或岩石上被击落则会一同损失。`
  ],
  goliath: [
    "巨型行走机甲兼移动基地，配有肩部迫击炮、眼部激光、臂部火炮和可攻击飞机的机枪。",
    `锚定部署需要 ${GOLIATH.anchorTime} 秒，收起支架需要 ${GOLIATH.packTime} 秒。部署后可接收采集车交付的废料、训练步兵，并能在地图任意位置以自身为中心 ${GOLIATH.buildRing} 格内建造前哨站。`,
    `受损时武器会依次失效：耐久低于 ${Math.round(GOLIATH.weapons.mortars.lostBelow * 100)}% 时迫击炮停用，低于 ${Math.round(GOLIATH.weapons.laser.lostBelow * 100)}% 时激光停用，低于 ${Math.round(GOLIATH.weapons.cannons.lostBelow * 100)}% 时火炮停用。只有修理无人机能维修；修好后武器会重新启动。`,
    `敌方始终可见。两架空载神鹰运输机可以吊运它；只要己方仍有巨像机甲存活，即使指挥部被毁也不会战败。每拥有一台，下一台的造价就会增加 ${Math.round(GOLIATH.costStep * 100)}%。`
  ]
};

export const GROUPS: { title: string; kinds: UnitKind[] }[] = [
  { title: "指挥部建造", kinds: ["harvester"] },
  { title: "车辆工厂 — 地面载具", kinds: ["stinger", "flak-crawler", "mortar", "mastodon", "lancer"] },
  { title: "组装厂 — 机器人步兵", kinds: ["trooper", "rocket-squad", "sniper"] },
  { title: "航空台 — 飞行无人机", kinds: ["scout", "wasp", "raptor", "hornet", "mender", "condor"] },
  { title: "巨像组装架 — 巨像机甲", kinds: ["goliath"] }
];

const BUILT_AT: Record<string, string> = { hq: "指挥部", "fab-plant": "车辆工厂", airpad: "航空台", "assembly-bay": "组装厂", gantry: "巨像组装架" };
const TARGETS = { ground: "地面", air: "空中", both: "地面与空中", none: "无武装" };

type Threat = UnitKind | "turret" | "sam-site";
const threatName = (k: Threat): string =>
  k === "turret" ? "炮塔" : k === "sam-site" ? "防空导弹阵地" : UNITS[k].name;
const threatLink = (k: Threat): string =>
  k in UNITS ? `<a href="#${k}">${threatName(k)}</a>` : threatName(k);

// "Weak against" is the inverse of the advisor's counter table
const counteredBy = (kind: UnitKind): Threat[] =>
  (Object.entries(COUNTERS) as [Threat, Threat[]][]).filter(([, beats]) => beats.includes(kind)).map(([k]) => k);

const stat = (value: string | number, label: string): string =>
  `<div class="stat"><b>${value}</b><span>${label}</span></div>`;

const fmt = (n: number): string => String(Math.round(n * 100) / 100);

/** One of the Goliath's weapon systems: what it fires, how hard and how far, and when damage takes it offline. */
function goliathWeapon(w: GoliathWeaponStats): string {
  const bits = [
    `<b>${w.name}</b> ${w.dmgType}`,
    `每 ${w.shotInterval ?? 0.5} 秒造成 ${fmt(shotDamage(w))} 点伤害`,
    `射程 ${w.range}${w.minRange ? `（最小射程 ${w.minRange}）` : ""}`,
    w.targets === "both" ? "可攻击地面与空中" : w.targets === "air" ? "可攻击空中" : "可攻击地面",
    w.lostBelow > 0 ? `耐久低于 ${Math.round(w.lostBelow * 100)}% 时停用` : "不会停用"
  ];
  return bits.join(" · ");
}

function weaponLine(kind: UnitKind): string {
  const u = UNITS[kind];
  // four weapon systems, the long-ranged first (damage takes them in that order)
  if (kind === "goliath")
    return (["mortars", "laser", "cannons", "mg"] as const).map((k) => goliathWeapon(GOLIATH.weapons[k])).join("<br />");
  if (u.heal) return `<b>维修光束</b> · 每秒 ${u.heal} 点 · 射程 ${u.range}`;
  return armedLine(u);
}

/** A unit's or building's weapon: its damage type, how hard and how often, and what it's strong against. */
function armedLine(u: ArmedStats): string {
  if (u.targets === "none") return "<b>无武装</b>";
  const strong = (Object.entries(DAMAGE_VS[u.dmgType!]) as [ArmorClass, number][])
    .filter(([a, m]) => a !== "structure" ? m > 1 : m >= 1.3)
    .map(([a, m]) => `${a === "structure" ? "建筑" : a === "infantry" ? "步兵" : `${({ light: "轻型", medium: "中型", heavy: "重型" } as Record<string, string>)[a] ?? a}装甲`} ×${m}`);
  const bits = [
    `<b>${({ kinetic: "动能", cannon: "火炮", explosive: "爆炸", laser: "激光", precision: "精准" } as Record<string, string>)[u.dmgType!] ?? u.dmgType}</b> 伤害`,
    `每 ${u.shotInterval ?? 0.5} 秒发射一次，每发 ${fmt(shotDamage(u))} 点伤害`,
    u.minRange ? `最小射程 ${u.minRange}` : "",
    u.splash ? `范围伤害 ${u.splash} 格` : "",
    u.airMult ? `对空倍率 ×${u.airMult}` : "",
    strong.length ? `擅长攻击：${strong.join("、")}` : ""
  ];
  return bits.filter(Boolean).join(" · ");
}

/**
 * A unit's description card: name, role, tags, stats, weapon, notes and matchups.
 * `portrait: false` leaves out its portrait, and `id: false` the anchor (models.html
 * puts both on the row it shares with the unit's 3D model).
 */
export function card(kind: UnitKind, { portrait = true, id = true } = {}): string {
  const u = UNITS[kind];
  const beats = (COUNTERS[kind] ?? []) as Threat[];
  const fears = counteredBy(kind);
  const tags = [
    `<span class="tag">${u.hover ? "悬浮" : u.squad ? "步兵" : u.domain === "air" ? "空中" : "地面"}</span>`,
    `<span class="tag">${u.armor === "infantry" ? `${u.squad} 人小队` : `${({ light: "轻型", medium: "中型", heavy: "重型", structure: "建筑" } as Record<string, string>)[u.armor] ?? u.armor}装甲`}</span>`,
    u.capacity ? `<span class="tag">可运载 ${u.capacity} 个小队</span>` : "",
    `<span class="tag">${BUILT_AT[u.builtAt]}</span>`,
    u.requires ? `<span class="tag tech">⚗ 需要科技实验室</span>` : ""
  ].join("");
  const matchups =
    beats.length || fears.length
      ? `<div class="matchups">
          <div class="beats"><h4>克制</h4>${beats.map(threatLink).join("、") || "—"}</div>
          <div class="fears"><h4>惧怕</h4>${fears.map(threatLink).join("、") || "—"}</div>
        </div>`
      : "";
  return `<article${id ? ` id="${kind}"` : ""}>
    <div class="head">
      ${portrait ? `<img src="./assets/icons/${kind}.webp" alt="" loading="lazy" />` : ""}
      <div>
        <h3>${u.name}</h3>
        <div class="role">${u.role}</div>
        <div class="tags">${tags}</div>
      </div>
    </div>
    <div class="stats">
      ${stat(u.cost, "废料")}
      ${stat(u.hp, "生命值")}
      ${stat(u.speed, "速度")}
      ${stat(u.sight, "视野")}
      ${stat(u.dps || (u.heal ? `+${u.heal}` : "—"), u.heal ? "维修/秒" : "伤害/秒")}
      ${stat(u.range || "—", "射程")}
      ${stat(TARGETS[u.targets], "攻击目标")}
      ${stat(`${u.buildTime}s`, "生产时间")}
    </div>
    <div class="weapon">${weaponLine(kind)}</div>
    <ul class="features">${FEATURES[kind].map((f) => `<li>${f}</li>`).join("")}</ul>
    ${matchups}
  </article>`;
}

// ------------------------------------------------------------ buildings ---

/** The map's objectives: no one builds them, both sides fight over them. */
export type ObjectiveKind = "uplink" | "supply-crate";
export type SiteKind = BuildingKind | ObjectiveKind;

export const BUILDING_GROUPS: { title: string; kinds: SiteKind[] }[] = [
  { title: "指挥与经济", kinds: ["hq", "depot", "radar"] },
  { title: "生产设施", kinds: ["fab-plant", "airpad", "assembly-bay", "tech-lab", "gantry"] },
  { title: "防御设施", kinds: ["turret", "sam-site"] },
  { title: "地图目标", kinds: ["uplink", "supply-crate"] }
];

const isObjective = (k: SiteKind): k is ObjectiveKind => k === "uplink" || k === "supply-crate";
const U = OBJECTIVES.uplink;
const D = OBJECTIVES.drops;
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const OBJECTIVE_INFO: Record<ObjectiveKind, { name: string; role: string; tags: string[]; stats: [string | number, string][]; features: string[] }> = {
  uplink: {
    name: "通讯中继站",
    role: "位于地图中央的可占领中继设施，为控制方提供废料、视野和指挥官能量。",
    tags: ["中立", "可占领"],
    stats: [[`${U.income}/秒`, "废料收入"], [U.sight, "视野"], [U.radius, "控制范围"], [`约 ${Math.round(100 / U.maxRate)} 秒`, "占领时间"]],
    features: [
      `让单位进入 ${U.radius} 格范围即可争夺控制权：四个单位约需 ${Math.round(100 / U.maxRate)} 秒从中立状态占领；从敌方手中夺取所需时间约为两倍。`,
      `步兵小队的占领权重为 ${INFANTRY.captureWeight} 倍，飞机为 ${U.airWeight} 倍；采集车不计入。`,
      `控制方每秒获得 ${U.income} 废料，获得周围 ${U.sight} 格视野，并为指挥官技能充能。`,
      "部分中继站位于岛屿上，只能由神鹰运输机运送的机器人步兵占领；岛上中继站只有在有部队驻守时才会提供收入。"
    ]
  },
  "supply-crate": {
    name: "补给箱",
    role: "每次成对空投至战场，由最先抵达的单位领取。",
    tags: ["中立", "双方可见通知"],
    stats: [[mmss(D.first), "首次空投"], [`${D.every} 秒`, "空投间隔"], [`${D.warning} 秒`, "预警时间"], [`${D.ttl} 秒`, "存在时间"]],
    features: [
      `首次空投时间为 ${mmss(D.first)}，之后每隔 ${D.every} 秒空投一次。双方会提前 ${D.warning} 秒收到通知，降落点会出现光柱。`,
      `除采集车外，任何单位进入 ${D.claimRadius} 格范围都可领取；${D.ttl} 秒后未领取的补给箱会消失。`,
      `补给内容包括：${D.scrap} 废料、老兵（领取者及 ${D.veteranRadius} 格内友军提升 1 级）、战地维修（${D.repairRadius} 格内己方单位恢复 ${Math.round(D.repairShare * 100)}% 生命值）、${D.charge} 点指挥官能量，或罕见的免费枪骑兵。`
    ]
  }
};

/** A building's or objective's name. */
export const siteName = (k: SiteKind): string => (isObjective(k) ? OBJECTIVE_INFO[k].name : BUILDINGS[k].name);

/** A building's or objective's card (buildingCard(), or the objective's own). */
export function siteCard(kind: SiteKind, { id = true } = {}): string {
  if (!isObjective(kind)) return buildingCard(kind, { id });
  const o = OBJECTIVE_INFO[kind];
  return `<article${id ? ` id="${kind}"` : ""}>
    <div class="head">
      <div>
        <h3>${o.name}</h3>
        <div class="role">${o.role}</div>
        <div class="tags">${o.tags.map((t) => `<span class="tag">${t}</span>`).join("")}</div>
      </div>
    </div>
    <div class="stats">${o.stats.map(([v, l]) => stat(v, l)).join("")}</div>
    <ul class="features">${o.features.map((f) => `<li>${f}</li>`).join("")}</ul>
  </article>`;
}

const BUILDING_FEATURES: Record<BuildingKind, string[]> = {
  hq: [
    "双方开局时各有一座，无法重新建造：这是基地的核心。",
    `生产采集车并接收其运回的废料；即使没有采集车，也会自行回收每秒 ${ECONOMY.hqTrickle} 废料，避免经济完全停摆。`,
    "近程防御炮可击退早期无人机袭击，但无法攻击地面单位，需要其他防御设施保护。",
    "指挥部和己方所有巨像机甲全部被摧毁后，比赛失败。"
  ],
  "fab-plant": [
    "地面载具工厂：生产坦克、防空单位、火炮和悬浮坦克。",
    `最多可同时排队生产 ${ECONOMY.maxQueue} 个单位；点击地图可设置集结点。`,
    "重型单位还需要科技实验室。"
  ],
  airpad: [
    "生产所有飞行单位，从侦察机到神鹰运输机。",
    `最多可同时排队生产 ${ECONOMY.maxQueue} 个单位；点击地图可设置集结点。`,
    "飞机不受地形阻挡，因此航空台建在哪里都能向各处发动攻击。"
  ],
  "assembly-bay": [
    "组装机器人步兵：步兵小队、火箭小队和狙击小队。",
    "小队造价低，可在树林中获得掩护，并能以最快速度占领通讯中继站。",
    "巨像机甲锚定部署后，也能就地训练步兵。"
  ],
  "tech-lab": [
    "科技实验室不负责生产，而是解锁其他工厂中的重型单位。",
    "需要先建造车辆工厂、航空台或组装厂。",
    "失去科技实验室后，相关单位将无法继续生产，直到重新建造。"
  ],
  gantry: [
    `生产巨像机甲，每次一台，耗时 ${UNITS.goliath.buildTime} 秒；机甲会在基座上逐步组装，吊机将装甲板安装到位。`,
    "需要拥有其他所有工厂和科技实验室。每方限建一座。",
    "敌方始终能看到组装架和正在成形的巨像，务必做好防御。"
  ],
  depot: [
    "前线卸货点：采集车会在最近的设施卸载资源，因此在远处资源区旁建造补给站可缩短往返路程。",
    "采集车也可以像向指挥部一样在补给站卸货；补给站不生产单位。",
    "在锚定的巨像机甲附近建造前哨补给站，即可在地图任何位置接收废料。"
  ],
  turret: [
    "自动炮防御设施，可攻击地面和空中单位。",
    `迫击炮射程更远（${UNITS.mortar.range} 格，对比炮塔的 ${BUILDINGS.turret.range} 格），用火炮攻破它，不要让坦克硬闯。`,
    `炮弹为动能伤害，对重型装甲效果较弱（×${DAMAGE_VS.kinetic.heavy}），乳齿象重坦可以轻松承受。`
  ],
  "sam-site": [
    `远程防空导弹，射程达 ${BUILDINGS["sam-site"].range} 格，超过所有飞机武器的射程。`,
    "无法攻击地面目标，坦克和火炮可以直接从旁通过。",
    "与炮塔搭配部署即可同时覆盖空中和地面。"
  ],
  radar: [
    `可侦察周围 ${BUILDINGS.radar.sight} 格，是游戏中视野最广的建筑，雷达天线会持续旋转扫描。`,
    "用于发现战争迷雾中的进攻，或寻找下一个资源区。",
    "没有武装且结构脆弱，容易在突袭中被摧毁。"
  ]
};

const B_NAME = (k: BuildingKind): string => `<a href="#${k}">${BUILDINGS[k].name}</a>`;
const U_NAME = (k: UnitKind): string => `<a href="#${k}">${UNITS[k].name}</a>`;

/**
 * A building's description card: name, role, tags, stats, weapon, notes and
 * what it builds or unlocks. `id: false` leaves out the anchor (as card()).
 */
export function buildingCard(kind: BuildingKind, { id = true } = {}): string {
  const b = BUILDINGS[kind];
  const kinds = Object.keys(UNITS) as UnitKind[];
  const builds = kinds.filter((k) => UNITS[k].builtAt === kind);
  const unlocks = kinds.filter((k) => UNITS[k].requires === kind);
  const tags = [
    `<span class="tag">${b.size}×${b.size}</span>`,
    b.dropOff ? `<span class="tag">Scrap drop-off</span>` : "",
    b.dropOff ? `<span class="tag">资源卸载点</span>` : "",
    b.unique ? `<span class="tag">每方限建一座</span>` : "",
    b.alwaysVisible ? `<span class="tag">始终可见</span>` : "",
    b.requires ? `<span class="tag tech">需要 ${b.requires.map((k) => BUILDINGS[k].name).join("或")}</span>` : "",
    b.requiresAll ? `<span class="tag tech">需要 ${b.requiresAll.map((k) => BUILDINGS[k].name).join("、")}</span>` : ""
  ].join("");
  const armed = b.targets !== "none";
  const lists = [
    builds.length ? `<div class="beats"><h4>Builds</h4>${builds.map(U_NAME).join(", ")}</div>` : "",
    builds.length ? `<div class="beats"><h4>可生产</h4>${builds.map(U_NAME).join("、")}</div>` : "",
    unlocks.length ? `<div class="beats"><h4>解锁单位</h4>${unlocks.map(U_NAME).join("、")}</div>` : "",
    b.requires || b.requiresAll
      ? `<div class="fears"><h4>建造条件</h4>${b.requires ? b.requires.map(B_NAME).join("或") : b.requiresAll!.map(B_NAME).join("、")}</div>`
      : ""
  ].filter(Boolean);
  return `<article${id ? ` id="${kind}"` : ""}>
    <div class="head">
      <div>
        <h3>${b.name}</h3>
        <div class="role">${b.role}</div>
        <div class="tags">${tags}</div>
      </div>
    </div>
    <div class="stats">
      ${stat(b.cost || "—", "Scrap")}
      ${stat(b.cost || "—", "废料")}
      ${stat(b.hp, "生命值")}
      ${stat(b.sight, "视野")}
      ${stat(b.buildTime ? `${b.buildTime} 秒` : "—", "建造时间")}
      ${armed ? stat(b.dps, "每秒伤害") : ""}
      ${armed ? stat(b.range, "射程") : ""}
      ${armed ? stat(TARGETS[b.targets], "攻击目标") : ""}
    </div>
    ${armed ? `<div class="weapon">${armedLine(b)}</div>` : ""}
    <ul class="features">${BUILDING_FEATURES[kind].map((f) => `<li>${f}</li>`).join("")}</ul>
    ${lists.length ? `<div class="matchups">${lists.join("")}</div>` : ""}
  </article>`;
}
