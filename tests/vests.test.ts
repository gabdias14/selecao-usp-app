import { describe, expect, it } from "vitest";
import { suggestWasher } from "../shared/vests.ts";

const ana = { userId: 1, name: "Ana" };
const bruno = { userId: 2, name: "Bruno" };
const caio = { userId: 3, name: "Caio" };

describe("escala dos coletes", () => {
  it("quem nunca lavou vem primeiro", () => {
    const stats = [{ userId: 1, name: "Ana", count: 2, lastAt: "2026-11-01" }];
    expect(suggestWasher([ana, bruno], stats)?.userId).toBe(2);
  });

  it("empate em quantidade: quem lavou há mais tempo", () => {
    const stats = [
      { userId: 1, name: "Ana", count: 1, lastAt: "2026-11-20" },
      { userId: 2, name: "Bruno", count: 1, lastAt: "2026-10-01" },
    ];
    expect(suggestWasher([ana, bruno], stats)?.userId).toBe(2);
  });

  it("empate total: ordem alfabética (previsível)", () => {
    expect(suggestWasher([caio, bruno, ana], [])?.name).toBe("Ana");
  });

  it("sem candidatos, sem sugestão", () => {
    expect(suggestWasher([], [])).toBeNull();
  });
});
