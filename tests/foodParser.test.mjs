import assert from "node:assert/strict";
import { parseMeal } from "../js/food/foodParser.js";

const kcal = (r) => r.items.reduce((s, i) => s + i.kcal, 0);
const names = (r) => r.items.map((i) => i.name.toLowerCase());
const near = (v, lo, hi, label) => assert.ok(v >= lo && v <= hi, `${label}: ${v} not in [${lo}, ${hi}]`);

// the headline example
let r = parseMeal("I ate a good plate of spaghetti, a banana and 1 small yoghurt");
assert.equal(r.items.length, 3, JSON.stringify(r.items.map((i) => i.name)));
assert.equal(r.unknown, 0);
near(r.items[0].kcal, 650, 850, "good plate of spaghetti");
near(r.items[1].kcal, 95, 115, "banana");
near(r.items[2].kcal, 35, 75, "small yoghurt");
near(kcal(r), 780, 1010, "whole meal");

// explicit weights beat size words
r = parseMeal("200 g rice and 150g chicken");
near(r.items[0].kcal, 250, 270, "200 g rice");
near(r.items[1].kcal, 240, 255, "150 g chicken");
assert.equal(r.items[0].confidence, "high");

// counts, plurals, "and"/commas/plus
r = parseMeal("2 bananas + 3 eggs and a slice of bread");
assert.equal(r.items.length, 3);
near(r.items[0].kcal, 200, 215, "2 bananas");
near(r.items[1].kcal, 220, 250, "3 eggs");
near(r.items[2].kcal, 80, 95, "1 slice bread");

// sports nutrition + drinks
r = parseMeal("2 gels, a bottle of sports drink and an energy bar");
near(r.items[0].kcal, 190, 210, "2 gels");
near(r.items[1].kcal, 115, 145, "bottle sports drink");
near(r.items[2].kcal, 190, 210, "energy bar");

// Dutch / French
r = parseMeal("een bord pasta, twee boterhammen met kaas en een appel");
assert.ok(r.items.length >= 3, JSON.stringify(names(r)));
near(r.items[0].kcal, 500, 600, "bord pasta");
r = parseMeal("un croissant et un café");
near(kcal(r), 235, 255, "croissant + coffee");

// dishes that contain "and"
r = parseMeal("mac and cheese and a beer");
assert.equal(r.items.length, 2, JSON.stringify(names(r)));
assert.equal(r.items[0].confidence, "low");

// half portions / large / small
near(parseMeal("half a plate of rice").items[0].kcal, 180, 210, "half plate rice");
near(parseMeal("a large pizza").items[0].kcal, 1100, 1300, "large pizza");
near(parseMeal("3 slices of pizza").items[0].kcal, 840, 920, "3 slices pizza");

// unknown foods become placeholders, explicit kcal is honoured
r = parseMeal("a bowl of oatmeal, glorbnax with sauce");
assert.equal(r.unknown >= 1, true);
const unk = r.items.find((i) => i.confidence === "unknown");
assert.equal(unk.kcal, 0);
r = parseMeal("tiramisu 450 kcal and an apple");
assert.equal(r.items[0].kcal, 450); assert.equal(r.items[0].confidence, "manual");
near(r.items[1].kcal, 90, 98, "apple");

// bad input
assert.ok(parseMeal("").error);
assert.ok(parseMeal("   ").error);
assert.equal(parseMeal("x".repeat(2000)).items.length <= 15, true);

console.log("foodParser: all checks passed");

// Dutch plurals (boterhammen) are recognised and counted
r = parseMeal("twee boterhammen met kaas");
assert.equal(r.unknown, 0, JSON.stringify(r.items));
near(r.items[0].kcal, 160, 180, "2 boterhammen");
console.log("foodParser: dutch plural check passed");
