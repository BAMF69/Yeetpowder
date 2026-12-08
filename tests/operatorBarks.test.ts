import { describe, expect, it } from "vitest";
import barks from "../data/operator_barks.json";
import { baseOf, OPERATORS, type OperatorId } from "../src/net/profile";

// A new or renamed operator must be given a voice, or it would be silent in play.
describe("operator barks data", () => {
  it("gives every operator exactly one voice", () => {
    const cast = Object.values(barks.voices).flatMap((v) => Object.keys(v.operators));
    expect([...cast].sort()).toEqual([...new Set((Object.keys(OPERATORS) as OperatorId[]).map(baseOf))].sort());
  });
});
