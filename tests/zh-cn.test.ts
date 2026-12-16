import { describe, expect, it } from "vitest";
import { lineSeconds } from "../src/game/announcer";
import { zhCn } from "../src/ui/zh-cn";

describe("Simplified Chinese localization", () => {
  it("translates menu phrases and preserves surrounding markup text", () => {
    expect(zhCn("Choose your opener")).toBe("选择你的开局方案");
    expect(zhCn("⚡ Warning: our HQ is under attack!")).toBe("⚡ 警告：指挥部正遭受攻击!");
    expect(zhCn("+200 scrap from the wreckage")).toBe("+200 废料 来自残骸");
    expect(zhCn("How to play")).toBe("如何开始游戏");
  });

  it("uses a character-based duration estimate for Chinese speech", () => {
    expect(lineSeconds("我方指挥部正遭受攻击")).toBeGreaterThan(1.5);
    expect(lineSeconds("小队全灭")).toBeLessThan(1.2);
  });
});