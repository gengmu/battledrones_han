import { DIFFICULTY } from "../sim/ai/commander";
import { BUILDINGS, UNITS } from "../sim/balance";
import { MAPS } from "../sim/maps";
import {
  OPS,
  fmtClock,
  goalText,
  isAchieveGoal,
  nextOp,
  objectiveLine,
  opById,
  opIndex,
  opStatus,
  type Goal,
  type GoalEval,
  type OpDef,
  type OpStatus
} from "../sim/ops";
import { GROUND_COMBAT, MUTATORS } from "../sim/rules";
import type { World } from "../sim/types";
import { sfx } from "../game/audio";
import { mapAssetBase } from "../game/assets";
import { loadCareer, opUnlocked, opsCompleted, settlementOf, starCount, type CareerData } from "../game/career";
import { addReportSection, type ReportContext, type ReportOpts } from "./report";
import { zhCn } from "./zh-cn";

/**
 * Ops UI: the menu's op cards and briefing sheet, the in-match goal pill
 * (with a tap-to-open objectives card), the pause-screen objectives, and the
 * end screen's star row. The sim owns the rules (src/sim/ops.ts).
 */

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const mapName = (id: string) => MAPS.find((m) => m.id === id)?.name ?? id;
const STAR_KEYS = ["★", "★★", "★★★"];

const OP_ZH: Record<string, { title: string; tagline: string; brief: string; tip: string }> = {
  bridgehead: {
    title: "桥头堡",
    tagline: "抵御闪击指挥官，守住河道渡口",
    brief: "我方守着河川平原桥梁西端：两座炮塔、一座建在水晶区的补给站，以及一支毒刺坦克小队。红方闪击指挥官正想夺取渡口。坚守 4:00。",
    tip: "毒刺坦克和炮塔能迅速消灭闪击部队的轻型坦克。尽早建造车辆工厂，并沿道路向桥头派遣增援。"
  },
  "harvest-moon": {
    title: "丰收之月",
    tagline: "在空中蜂群的袭击下运送 10,000 废料",
    brief: "车队将在 5:00 出发，炼油设施需要 10,000 废料。红方空中蜂群从第一分钟起就会派黄蜂无人机猎杀采集车。持续运送资源。",
    tip: "在资源区附近部署防空履带车和炮塔，保护采集车免遭黄蜂无人机袭击。采集车越多，废料越多，但前提是它们能活下来。"
  },
  decapitation: {
    title: "斩首行动",
    tagline: "率突击部队出击，无工厂，限时 3:00",
    brief: "没有基地，也没有增援：你有两辆乳齿象重坦、三辆毒刺坦克、两架黄蜂轰炸机、两架猛禽战机和一架修理无人机，另有一支步兵小队守卫指挥部。红方指挥部由两座防空导弹阵地、三座炮塔、防空履带车和战机编队保护。3:00 内摧毁指挥部。",
    tip: "集中行动，落单的部队很容易被消灭。毒刺坦克对付防空履带车，猛禽战机对付敌方战机，黄蜂轰炸机摧毁防空导弹阵地，最后全军攻击指挥部。"
  },
  "frozen-assets": {
    title: "冰封资产",
    tagline: "手握 3,000 废料且没有收入，精打细算",
    brief: "采集车都被冻住了：工厂仍可使用，但账户里只有 3,000 废料，无法采矿，也不能回收指挥部残骸。红方工业扩张指挥官正在发展经济。在其经济见效前发动攻击：6:00 内摧毁敌方指挥部。",
    tip: "每个单位都很重要。攻击敌方采集车，拖慢其经济发展；保持部队协同，不要把废料浪费在用不上的防御上。"
  },
  "sky-pirates": {
    title: "空中海盗",
    tagline: "纯空军作战：7:00 前击沉敌方指挥部",
    brief: "车辆工厂和神鹰运输机不可用，这是一场空袭行动。红方已在你尚未发现的防空导弹阵地后方部署防御；每派出一架黄蜂无人机，敌人就会学着生产更多防空履带车。先侦察，再于 7:00 前摧毁指挥部。",
    tip: "侦察机可以发现防空导弹阵地。猛禽战机克制敌方战机，黄蜂轰炸机负责摧毁防空阵地和指挥部。不要让轰炸机逐架撞上防空火力。"
  },
  "glass-jaw": {
    title: "玻璃巨炮",
    tagline: "双倍伤害、双倍速度，限时 6:00",
    brief: "双方都启用了玻璃大炮和快速生产规则：所有武器伤害翻倍，所有建造速度也翻倍。红方闪击指挥官最擅长利用这种局面。6:00 内摧毁敌方指挥部。",
    tip: "战斗可能在数秒内结束，不要让部队逐个送掉。炮塔伤害也翻倍，建几座就能为集结军队争取时间。"
  },
  "iron-tide": {
    title: "钢铁狂潮",
    tagline: "困难难度下抵御钢铁防线 6:00",
    brief: "困难难度的钢铁防线：乳齿象重坦、枪骑兵和迫击炮正在冰封海域推进，敌方经济也比你更强。你拥有一座车辆工厂和一座科技实验室。坚守 6:00。",
    tip: "枪骑兵能快速击穿乳齿象重坦，黄蜂无人机则可从空中打击。迫击炮射程超过炮塔，用毒刺坦克追猎它们。"
  },
  "last-light": {
    title: "最后曙光",
    tagline: "最后防线：抵御 10 波快速进攻",
    brief: "河流沿岸的最后一座基地。敌军每 40 秒从地图边缘发动一波进攻，规模逐渐扩大，每第五波会出现首领。你已建立防线。存活 10 波。",
    tip: "顶部会显示下一波敌军的类型：在敌人抵达前生产克制单位。战场清空时提前召集下一波可获得废料奖励，也能节省时间。"
  }
};

const opText = (op: OpDef, key: keyof (typeof OP_ZH)[string]): string => OP_ZH[op.id]?.[key] ?? op[key];

function objectiveZh(text: string): string {
  if (text.includes(" · ")) return text.split(" · ").map(objectiveZh).join(" · ");
  const exact: Record<string, string> = {
    "Complete the op": "完成行动",
    "Objective complete": "目标已完成",
    "Destroy the enemy HQ": "摧毁敌方指挥部",
    "Keep a bridge turret standing": "至少保住一座桥头炮塔",
    "Both bridge turrets standing": "保住两座桥头炮塔",
    "Hold out for 4:00 and Keep a bridge turret standing": "坚守 4:00，并至少保住一座桥头炮塔",
    "Hold out for 4:00": "坚守 4:00",
    "Deliver 10,000 scrap before 5:00": "5:00 前运送 10,000 废料",
    "Destroy the enemy HQ before 3:00": "3:00 前摧毁敌方指挥部",
    "Destroy the enemy HQ before 6:00": "6:00 前摧毁敌方指挥部",
    "Destroy the enemy HQ before 7:00": "7:00 前摧毁敌方指挥部",
    "Survive 10 waves": "抵御 10 波进攻",
    "Enemy HQ": "敌方指挥部",
    "HQ unseen": "尚未发现指挥部",
    "Destroy HQ": "摧毁指挥部",
    "Last Stand waves": "最后防线进攻波次",
    "a static garrison": "静态守军",
    "No production": "无法生产",
    "No income": "没有收入",
    "No calldowns": "无法使用指挥官技能",
    "No ground units": "禁止地面单位",
    "No harvesters": "无法生产采集车",
    "Finish in under": "在时限内完成",
    "Before the clock hits": "在倒计时结束前",
    "Hold out for": "坚守",
    "Survive": "存活",
    "Deliver 10,000 scrap": "运送 10,000 废料",
    "Destroy 4 enemy Harvesters": "摧毁 4 辆敌方采集车",
    "Destroy 2 enemy Mastodons": "摧毁 2 辆敌方乳齿象重坦",
    "Lose no buildings": "不损失任何建筑",
    "Lose 1 building or fewer": "损失的建筑不超过 1 座",
    "Lose 2 buildings or fewer": "损失的建筑不超过 2 座",
    "Lose 4 units or fewer": "损失的单位不超过 4 个",
    "Lose 6 units or fewer": "损失的单位不超过 6 个",
    "Lose 12 units or fewer": "损失的单位不超过 12 个"
  };
  for (const [source, target] of Object.entries(exact)) {
    if (text === source) return target;
    if (text.startsWith(`${source} `)) return `${target}${text.slice(source.length)}`;
  }
  return zhCn(text)
    .replace(/Destroy (\d+) enemy /g, "摧毁 $1 个敌方")
    .replace(/Survive (\d+) waves/g, "抵御 $1 波进攻")
    .replace(/Deliver ([\d,]+) scrap/g, "运送 $1 废料")
    .replace(/Lose (\d+) (.+) or fewer/g, "损失的$2不超过 $1 个")
    .replace(/before /gi, "，限时 ")
    .replace(/Enemy /g, "敌方")
    .replace(/Scrap/g, "废料")
    .replace(/Waves/g, "进攻波次")
    .replace(/Hold/g, "坚守")
    .replace(/Lost/g, "损失")
    .replace(/Time/g, "时间")
    .replace(/down/g, "已摧毁");
}

/** "vs Rush · Hard", "Last Stand waves", "no enemy commander". */
export function enemyLine(op: OpDef): string {
  if (op.ai === "survival") return "最后防线进攻波次";
  if (!op.ai) return "静态守军";
  const name = { balanced: "Balanced", rush: "Rush", airswarm: "Air Swarm", boom: "Boom", skyforce: "Skyforce", ironclad: "Ironclad" }[op.ai.strategy];
  return `对战：${zhCn(name)} · ${DIFFICULTY[op.ai.difficulty].label}`;
}

/** "★★☆" for a star mask. */
const starRow = (mask: number) => [1, 2, 4].map((b) => (mask & b ? "★" : "☆")).join("");

/** Star conditions as list items: what each star needs (and which you hold). */
function starListHtml(op: OpDef, mask: number, live?: OpStatus): string {
  const rows: { text: string; cls: string }[] = [{ text: "完成行动", cls: mask & 1 ? "got" : "" }];
  op.stars.forEach((g, i) => {
    const bit = 2 << i;
    const e = live?.stars[i]?.eval;
    const cls = mask & bit ? "got" : e ? (e.state === "failed" ? "lost" : e.state === "done" || e.state === "ok" ? "ok" : "") : "";
    rows.push({ text: objectiveZh(goalText(g, true)), cls });
  });
  return `<ul class="op-starlist">${rows.map((r, i) => `<li class="${r.cls}"><b>${STAR_KEYS[i]}</b><span>${esc(r.text)}</span></li>`).join("")}</ul>`;
}

function goalIcon(g: Goal): string {
  switch (g.type) {
    case "destroyHq":
      return "🎯";
    case "destroy":
      return "💥";
    case "survive":
      return "🛡";
    case "waves":
      return "🌊";
    case "deliver":
      return "⚙";
    case "protect":
      return "🛡";
    case "within":
      return "⏱";
    case "maxLosses":
      return "✝";
  }
}

/** Pill shorthand for a goal: "Turrets 2/2", "⏱ 1:12", "✝ 2/6", "🏚 0/1", "Mastodons 1/2". */
function compact(g: Goal, e: GoalEval): string {
  switch (g.type) {
    case "within":
      return `⏱ ${e.value}`;
    case "maxLosses":
      return `${g.buildings ? "🏚" : "✝"} ${e.value}`;
    case "protect":
    case "destroy":
      return `${e.label} ${e.value}`;
    default:
      return `${goalIcon(g)} ${e.value}`;
  }
}

function goalListHtml(op: OpDef, live?: OpStatus): string {
  return `<ul class="op-goals">${op.goals
    .map((g, i) => {
      const e = live?.goals[i]?.eval;
      const cls = e ? (e.state === "failed" ? "lost" : e.state === "done" ? "got" : "") : "";
      return `<li class="${cls}"><em>${goalIcon(g)}</em><span>${esc(objectiveZh(goalText(g)))}</span>${e ? `<b>${esc(e.value)}</b>` : ""}</li>`;
    })
    .join("")}</ul>`;
}

/** Rules line for the briefing: player bans, frozen income, mutators. */
function rulesNote(op: OpDef): string {
  const bits: string[] = [];
  const bans = op.rules?.playerBans;
  if (bans?.units?.length === Object.keys(UNITS).length && bans.buildings?.length) bits.push("⛔ 无法生产");
  else {
    if (bans?.buildings?.length) bits.push(`⛔ 禁止建造：${bans.buildings.map((k) => BUILDINGS[k].name).join("、")}`);
    // every ground combat kind reads "ground units"; anything else banned (the Condor) is named
    const ground = !!bans?.units && GROUND_COMBAT.every((k) => bans.units!.includes(k));
    const named = (bans?.units ?? []).filter((k) => !ground || !GROUND_COMBAT.includes(k)).map((k) => `${UNITS[k].name}s`);
    if (bans?.units?.length) bits.push(`⛔ 禁止单位：${[...(ground ? ["地面单位"] : []), ...named].join("、")}`);
  }
  if (op.rules?.playerIncome === 0) bits.push("❄ 无资源收入");
  if (op.rules?.calldowns === false) bits.push("⚡ 禁用指挥官技能");
  for (const id of op.rules?.mutators ?? []) bits.push(`${MUTATORS[id].icon} ${MUTATORS[id].name}`);
  return bits.join(" · ");
}

// ---------------------------------------------------------------- in match ---

export interface OpsHud {
  update(): void;
  pauseLine(): string;
  pauseHtml(): string;
  /** Report options for the end screen (headline, Next op button). */
  reportOpts(): Partial<ReportOpts>;
}

/**
 * The goal pill in the top bar: the primary objective and its clock on top,
 * the other conditions and three live stars below. Tapping it opens the
 * objectives card (all goals and star conditions, live).
 */
export function createOpsHud(pill: HTMLElement, root: HTMLElement, w: World, opts: { rematch(token: string): void }): OpsHud {
  const op = opById(w.ops!.id)!;
  pill.hidden = false;
  root.classList.add("has-ops");
  pill.innerHTML = `<b class="ol"></b><span class="ov"></span><span class="os"></span><span class="ostars"><i>★</i><i>★</i><i>★</i></span>`;
  const ol = pill.querySelector<HTMLElement>(".ol")!;
  const ov = pill.querySelector<HTMLElement>(".ov")!;
  const os = pill.querySelector<HTMLElement>(".os")!;
  const starEls = [...pill.querySelectorAll<HTMLElement>(".ostars i")];
  const card = document.createElement("div");
  card.className = "opsinfo";
  card.hidden = true;
  root.appendChild(card);
  // portrait: under the clock in the top-bar column; landscape: the top bar is a
  // full row, so the pill sits in the top-left corner under the pause button
  const topbar = pill.parentElement;
  const landscape = window.matchMedia("(orientation: landscape)");
  const place = () => {
    const corner = landscape.matches;
    if (corner && pill.parentElement !== root) root.insertBefore(pill, card);
    else if (!corner && topbar && pill.parentElement !== topbar) topbar.appendChild(pill);
    pill.classList.toggle("corner", corner);
    card.classList.toggle("corner", corner);
  };
  place();
  landscape.addEventListener("change", place);
  let cardTimer = 0;
  const stop = (e: Event) => e.stopPropagation();
  for (const el of [pill, card]) el.addEventListener("pointerdown", stop);
  const closeCard = () => {
    card.hidden = true;
    window.clearTimeout(cardTimer);
  };
  pill.addEventListener("click", () => {
    if (!card.hidden) return closeCard();
    sfx.play("click", 0.5);
    renderCard();
    card.hidden = false;
    window.clearTimeout(cardTimer);
    cardTimer = window.setTimeout(closeCard, 7000);
  });
  card.addEventListener("click", closeCard);

  const cardHtml = (st: OpStatus) => `
    <div class="oi-head"><em>${op.icon}</em><b>${esc(opText(op, "title"))}</b><span>行动 ${opIndex(op.id) + 1}</span></div>
    ${goalListHtml(op, st)}
    ${starListHtml(op, 0, st)}`;
  function renderCard(): void {
    const st = opStatus(w);
    if (st) card.innerHTML = cardHtml(st);
  }

  let lastKey = "";
  function update(): void {
    const st = opStatus(w);
    if (!st) return;
    const main = st.goals.find((g) => isAchieveGoal(g.goal)) ?? st.goals[0]!;
    const timer = st.goals.find((g) => g.goal.type === "within");
    let label = main.eval.label;
    let value = main.eval.value;
    if (main.goal.type === "destroyHq") {
      label = "摧毁指挥部";
      value = timer ? timer.eval.value : main.eval.value;
    }
    const others = st.goals.filter((g) => g !== main && !(main.goal.type === "destroyHq" && g === timer)).map((g) => compact(g.goal, g.eval));
    if (main.goal.type === "destroyHq") {
      // their HQ's health, once we have seen it
      const known = [...w.fog[w.ops!.player].known.values()].some((b) => b.kind === "hq" && b.faction === w.ops!.enemy);
      others.unshift(known ? `指挥部 ${main.eval.value}` : "尚未发现指挥部");
    }
    // nothing else to track: show the star conditions' progress instead
    if (others.length === 0) for (const g of st.stars) if (g.eval.state !== "failed") others.push(compact(g.goal, g.eval));
    const sub = others.map(objectiveZh).join(" · ") || opText(op, "title");
    const live = (e: GoalEval | undefined, i: number) => {
      if (i === 0) return st.result?.won ? "on" : "";
      if (!e) return "";
      return e.state === "failed" ? "lost" : e.state === "done" || e.state === "ok" ? "on" : "";
    };
    const cls = [live(undefined, 0), live(st.stars[0]?.eval, 1), live(st.stars[1]?.eval, 2)];
    const urgent = (timer && timer.eval.progress < 0.17) || (main.goal.type === "survive" && main.eval.progress > 0.83);
    const key = `${label}|${value}|${sub}|${cls.join(",")}|${urgent}`;
    if (key === lastKey) return;
    lastKey = key;
    pill.classList.toggle("hot", !!urgent && !!timer);
    pill.classList.toggle("near", !!urgent && !timer);
    ol.textContent = objectiveZh(label);
    ov.textContent = value;
    os.textContent = sub;
    starEls.forEach((el, i) => (el.className = cls[i] ?? ""));
    if (!card.hidden) renderCard();
  }

  function reportOpts(): Partial<ReportOpts> {
    const r = w.ops?.result;
    const won = !!r?.won;
    const nxt = nextOp(op.id);
    const career = loadCareer();
    const actions: ReportOpts["actions"] = [];
    if (won && nxt && opUnlocked(career, nxt.id))
      actions.push({ id: "op-next", label: `▶ 下一项：${opText(nxt, "title")}`, on: () => opts.rematch(`op:${nxt.id}`) });
    return {
      head: {
        title: won ? "行动完成" : "行动失败",
        cls: won ? "win" : "lose",
        sub: `行动 ${opIndex(op.id) + 1} · ${opText(op, "title")} · ${mapName(op.map)} · ${fmtClock(r?.secs ?? 0)}`
      },
      actions,
      rematchLabel: won ? "↻ 重玩行动" : "↻ 重试行动"
    };
  }

  update();
  return {
    update,
    pauseLine: () => `行动 ${opIndex(op.id) + 1} · ${opText(op, "title")} · ${enemyLine(op)}`,
    pauseHtml: () => {
      const st = opStatus(w);
      return st ? `<div class="op-pause">${goalListHtml(op, st)}${starListHtml(op, 0, st)}</div>` : "";
    },
    reportOpts
  };
}

// -------------------------------------------------------------- end screen ---

function opSectionHtml(ctx: ReportContext): string | null {
  const st = ctx.world.ops;
  const op = st ? opById(st.id) : null;
  if (!st || !op || ctx.spectator) return null;
  const r = st.result;
  const s = settlementOf(ctx.world);
  const mask = r?.stars ?? 0;
  const before = s?.op?.starsBefore ?? 0;
  const stars = [1, 2, 4]
    .map((b, i) => `<i class="${mask & b ? "on" : ""}${mask & b && !(before & b) ? " new" : ""}" style="--i:${i}">${mask & b ? "★" : "☆"}</i>`)
    .join("");
  const best = s?.op ? s.op.starsAfter : mask;
  const rec = loadCareer().ops[op.id];
  const bestLine =
    rec && (rec.stars & 1)
      ? `<p class="op-best">最佳 ${starRow(best)}${rec.bestSecs !== null ? ` · ${fmtClock(rec.bestSecs)}` : ""} · 游玩 ${rec.plays} 次</p>`
      : "";
  const unlocked = s?.op?.unlocked ? opById(s.op.unlocked) : null;
  return `<div class="op-res ${r?.won ? "won" : "lost"}">
    <div class="op-bigstars">${stars}</div>
    <p class="op-reason">${esc(objectiveZh(r?.reason ?? ""))}</p>
    ${starListHtml(op, mask)}
    ${bestLine}
    ${unlocked ? `<p class="op-unlock">🔓 已解锁新行动：<b>${unlocked.icon} ${esc(opText(unlocked, "title"))}</b></p>` : ""}
    ${r?.won ? "" : `<p class="op-tip"><b>战术提示</b><span>${esc(opText(op, "tip"))}</span></p>`}
  </div>`;
}

addReportSection({
  id: "op",
  order: 4,
  col: "left",
  render: opSectionHtml,
  mount(el) {
    // new stars pop in after the headline
    el.querySelectorAll<HTMLElement>(".op-bigstars i.new").forEach((star, i) => {
      star.style.setProperty("--md", `${650 + i * 260}ms`);
      window.setTimeout(() => el.isConnected && sfx.play(i === 0 ? "rank" : "click", 0.7), 650 + i * 260);
    });
  }
});

// -------------------------------------------------------------------- menu ---

export interface MenuOps {
  sync(): void;
  /** The op the Play button starts (the selected card). */
  selected(): OpDef;
  locked(op: OpDef): boolean;
  openBrief(op: OpDef): void;
}

/** "🎖 Ops · 7/24 ★ · 4 of 8 open" */
function summaryHtml(c: CareerData): string {
  const stars = OPS.reduce((n, o) => n + starCount(c.ops[o.id]?.stars ?? 0), 0);
  const done = opsCompleted(c);
  return `🎖 <b>${done}/${OPS.length}</b> 项已完成 · <b>${stars}/${OPS.length * 3}</b> ★`;
}

function cardHtml(op: OpDef, c: CareerData): string {
  const locked = !opUnlocked(c, op.id);
  const mask = c.ops[op.id]?.stars ?? 0;
  return `<button class="mapcard opcard${locked ? " locked" : ""}${mask & 1 ? " done" : ""}" data-op="${op.id}">
      <img src="${mapAssetBase(op.map)}/thumb.webp" alt="" draggable="false" />
      <span class="op-n">${opIndex(op.id) + 1}</span>
      <span class="op-ic">${locked ? "🔒" : op.icon}</span>
      <span class="mn">${esc(opText(op, "title"))}</span>
      <span class="mstars${mask ? " got" : ""}">${locked ? "未解锁" : starRow(mask)}</span>
    </button>`;
}

/**
 * Fill the menu's Ops slots: `#opsum` (progress line) and `#opcards` (one
 * card per op, map-card style). Tapping a card selects it; tapping the
 * selected one (or Play) opens its briefing sheet.
 */
export function mountMenuOps(menu: HTMLElement, hooks: { start(op: OpDef): void; selectedId(): string; select(id: string): void }): MenuOps {
  const sum = menu.querySelector<HTMLElement>("#opsum");
  const cards = menu.querySelector<HTMLElement>("#opcards");
  const blurb = menu.querySelector<HTMLElement>("#opblurb");
  let career = loadCareer();
  const locked = (op: OpDef) => !opUnlocked(career, op.id);
  /** Default pick: the first open op not yet completed. */
  const fallback = () => OPS.find((o) => !locked(o) && !((career.ops[o.id]?.stars ?? 0) & 1)) ?? OPS[0]!;
  const selected = () => opById(hooks.selectedId()) ?? fallback();

  const render = () => {
    career = loadCareer();
    if (sum) sum.innerHTML = summaryHtml(career);
    if (cards) {
      cards.innerHTML = OPS.map((o) => cardHtml(o, career)).join("");
      cards.querySelectorAll<HTMLElement>(".opcard").forEach((el) =>
        el.addEventListener("click", () => {
          const op = opById(el.dataset.op!)!;
          sfx.play("click", 0.5);
          if (selected().id === op.id && !locked(op)) return openBrief(op);
          hooks.select(op.id);
          sync();
        })
      );
    }
  };
  let scrolled = false;
  const sync = () => {
    const sel = selected();
    cards?.querySelectorAll<HTMLElement>(".opcard").forEach((el) => {
      const on = el.dataset.op === sel.id;
      el.classList.toggle("on", on);
      // bring the picked card into view (the row scrolls sideways on phones)
      if (on && cards && !scrolled && cards.offsetParent) {
        cards.scrollLeft = Math.max(0, el.offsetLeft - cards.offsetLeft - (cards.clientWidth - el.offsetWidth) / 2);
        scrolled = true;
      }
    });
    if (blurb) {
      const need = opIndex(sel.id) + 1 - 3 - opsCompleted(career);
      blurb.innerHTML = locked(sel)
        ? `🔒 再完成 ${need} 项行动即可解锁 <b>${esc(opText(sel, "title"))}</b>`
        : `<b>${esc(opText(sel, "tagline"))}</b><small>${mapName(sel.map)} · ${enemyLine(sel)}</small>`;
    }
  };

  function openBrief(op: OpDef): void {
    menu.querySelector(".sheet-wrap")?.remove();
    const rec = career.ops[op.id];
    const mask = rec?.stars ?? 0;
    const note = rulesNote(op);
    const wrap = document.createElement("div");
    wrap.className = "sheet-wrap";
    wrap.innerHTML = `<div class="sheet opbrief" role="dialog">
      <div class="ob-head">
        <img src="${mapAssetBase(op.map)}/thumb.webp" alt="" draggable="false"/>
          <div><span class="ob-n">行动 ${opIndex(op.id) + 1} / ${OPS.length}</span><h2>${op.icon} ${esc(opText(op, "title"))}</h2>
          <p class="ob-where">${mapName(op.map)} · ${enemyLine(op)}</p></div>
        <button class="sheet-close x" aria-label="关闭">✕</button>
      </div>
      <div class="ob-cols">
        <div class="ob-l">
          <p class="ob-brief">${esc(opText(op, "brief"))}</p>
          ${note ? `<p class="ob-rules">${esc(note)}</p>` : ""}
          <h3>行动目标</h3>
          <p class="ob-obj">${esc(objectiveZh(objectiveLine(op)))}</p>
        </div>
        <div class="ob-r">
          <h3>星级 ${mask ? `<small>最佳 ${starRow(mask)}${rec?.bestSecs != null ? ` · ${fmtClock(rec.bestSecs)}` : ""}</small>` : ""}</h3>
          ${starListHtml(op, mask)}
          <p class="ob-tip">💡 ${esc(opText(op, "tip"))}</p>
        </div>
      </div>
      <div class="sh-actions"><button class="cta" id="ob-start">▶ 开始行动</button></div>
    </div>`;
    menu.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) close();
    });
    wrap.querySelector(".sheet-close")?.addEventListener("click", close);
    wrap.querySelector("#ob-start")?.addEventListener("click", () => hooks.start(op));
  }

  render();
  sync();
  return {
    // (the career only changes after a match, which reloads the page: no re-render needed)
    sync,
    selected,
    locked,
    openBrief
  };
}
