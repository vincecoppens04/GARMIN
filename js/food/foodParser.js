/**
 * Free text -> rough nutrition, entirely in the browser (no API, works offline).
 *   "a good plate of spaghetti, a banana and 1 small yoghurt"
 * Splits into items, reads quantity / unit / size words, looks the food up in foodDb.js.
 * Anything it cannot place becomes an "unknown" item the user can fill in with one tap.
 */
import { FOODS } from './foodDb.js';

const strip = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ---- alias index (longest alias wins: "peanut butter" beats "peanut") ----
const INDEX = [];
for (const food of FOODS) {
  for (const alias of food.aliases) INDEX.push({ alias: strip(alias).replace(/_/g, " "), food });
}
INDEX.sort((a, b) => b.alias.length - a.alias.length);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const INDEX_RE = INDEX.map((e) => ({
  food: e.food, alias: e.alias,
  re: new RegExp(`(?:^|[^a-z])${escapeRe(e.alias)}(?:s|es|en|n|men)?(?![a-z])`),
}));

function findFood(text) {
  for (const e of INDEX_RE) if (e.re.test(text)) return e;
  return null;
}

// ---- quantities, units, sizes ----
const NUMBER_WORDS = {
  a: 1, an: 1, one: 1, een: 1, un: 1, une: 1, two: 2, twee: 2, deux: 2, three: 3, drie: 3, trois: 3,
  four: 4, vier: 4, quatre: 4, five: 5, vijf: 5, cinq: 5, six: 6, zes: 6, half: 0.5, halve: 0.5, demi: 0.5,
  couple: 2, few: 3, several: 3, some: 1, dozen: 12,
};

const UNITS = {
  g: "g", gr: "g", gram: "g", grams: "g", gramme: "g", kg: "kg", kilo: "kg",
  ml: "ml", cl: "cl", dl: "dl", l: "l", liter: "l", litre: "l", liters: "l",
  slice: "slice", slices: "slice", snee: "slice", sneden: "slice", sneetje: "slice", sneetjes: "slice", tranche: "slice",
  piece: "piece", pieces: "piece", pcs: "piece", stuk: "piece", stuks: "piece", stukken: "piece", morceau: "piece",
  cup: "cup", cups: "cup", kop: "cup", kopje: "cup", tas: "cup", tasse: "cup",
  bowl: "bowl", bowls: "bowl", kom: "bowl", kommetje: "bowl", bol: "bowl",
  plate: "plate", plates: "plate", bord: "plate", bordje: "plate", assiette: "plate",
  glass: "glass", glasses: "glass", glas: "glass", glazen: "glass", verre: "glass",
  tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", eetlepel: "tbsp", lepel: "tbsp", lepels: "tbsp",
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp", koffielepel: "tsp", theelepel: "tsp",
  can: "can", cans: "can", blik: "can", blikje: "can", canette: "can",
  bottle: "bottle", bottles: "bottle", fles: "bottle", flesje: "bottle", bouteille: "bottle",
  bar: "bar", bars: "bar", reep: "bar", repen: "bar",
  gel: "gel", gels: "gel", scoop: "scoop", scoops: "scoop", bolletje: "scoop", bolletjes: "scoop",
  handful: "handful", handfuls: "handful", handvol: "handful", poignee: "handful",
  pot: "pot", pots: "pot", potje: "pot", pint: "pint", square: "square", squares: "square", blokje: "square", blokjes: "square",
  portion: "portion", portions: "portion", serving: "portion", servings: "portion", portie: "portion", porties: "portion",
  sandwich: "sandwich", sandwiches: "sandwich",
};

const SIZE_WORDS = [
  [/\b(tiny|mini|very small|heel klein|tout petit)\b/, 0.5],
  [/\b(small|little|klein|kleine|petit|petite|light|lichte|beetje)\b/, 0.7],
  [/\b(huge|giant|enormous|massive|gigantic|reusachtig|gigantisch|enorme)\b/, 1.8],
  [/\b(large|big|good|generous|hearty|solid|groot|grote|flinke|flink|stevige|goed|grand|grande|copieux|bon)\b/, 1.3],
  [/\b(double|dubbel|dubbele)\b/, 2],
];

const FILLERS = new RegExp(
  "\\b(i|ik|je|j'ai|ate|had|have|eaten|drank|drink|just|also|some|of|the|my|for|lunch|dinner|breakfast|snack|supper|" +
  "at|heb|gegeten|gedronken|mangé|ate|with|met|avec|and|en|et|plus|then|nog|ook|wat|een beetje|about|ongeveer|around|like|" +
  "good|big|large|small|little|medium|tiny|huge|nice|tasty|lekker|lekkere|groot|grote|klein|kleine|flinke|stevige|" +
  "double|dubbele|generous|hearty|light)\\b", "g");

function protectDishes(text) {
  // keep dishes that contain "and" intact before splitting on "and"
  return text
    .replace(/\bmac(aroni)? (and|en|et) cheese\b/g, "mac_and_cheese")
    .replace(/\bfish (and|en|et) chips\b/g, "fish_and_chips");
}

function splitItems(raw) {
  const t = protectDishes(strip(raw))
    .replace(/[&+]/g, ",")
    .replace(/\b(and then|and also|and|en|et|plus|then|met|with|avec|samen met)\b/g, ",")
    .replace(/[;\n]/g, ",");
  return t.split(",").map((s) => s.replace(/_/g, " ").trim()).filter(Boolean);
}

function readQuantity(segment) {
  // returns { qty, unit, rest, explicit } where qty may be null (none given)
  let s = segment.replace(/^[^a-z0-9]+/, "");
  s = s.replace(/^(i |ik |j'ai )?(ate|had|have|eaten|drank|at|heb|gegeten|dronk|mange) /, "");
  let qty = null;
  let m = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:\/\s*(\d+))?\s*/);
  if (m) {
    qty = m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1].replace(",", "."));
    s = s.slice(m[0].length);
  } else {
    m = s.match(/^(a couple|a few|een paar|anderhalf|een halve|half a|half an|a half|een|a|an|one|two|three|four|five|six|twee|drie|vier|vijf|zes|un|une|deux|trois|half|halve|demi|couple|few|several|some)\b\s*/);
    if (m) {
      const w = m[1];
      qty = w === "a couple" || w === "een paar" ? 2 : w === "a few" ? 3 : w === "anderhalf" ? 1.5
        : w === "een halve" || w === "half a" || w === "half an" || w === "a half" ? 0.5 : (NUMBER_WORDS[w] ?? 1);
      s = s.slice(m[0].length);
    }
  }
  // optional size words between number and unit ("a good plate", "1 small yoghurt")
  let unit = null;
  const um = s.match(/^(?:(?:very |heel |extra )?(?:small|little|big|large|good|medium|tiny|huge|nice|klein|kleine|groot|grote|flinke|stevige|goed)\s+)*([a-z']+)\b\s*(?:of |van |de |d')?/);
  if (um && UNITS[um[1]]) {
    unit = UNITS[um[1]];
    s = s.slice(um[0].length);
  }
  return { qty, unit, rest: s };
}

function sizeFactor(segment) {
  for (const [re, factor] of SIZE_WORDS) if (re.test(segment)) return factor;
  return 1;
}

function cleanName(text) {
  return text.replace(FILLERS, " ").replace(/\s+/g, " ").replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, "").trim();
}

const round1 = (v) => Math.round(v * 10) / 10;

function gramsFor(food, qty, unit, size) {
  const count = qty ?? 1;
  const perUnit = (u) => (food.units[u] != null ? food.units[u] : null);
  if (unit === "g") return { grams: count, explicit: true };
  if (unit === "kg") return { grams: count * 1000, explicit: true };
  if (unit === "ml") return { grams: count, explicit: true };
  if (unit === "cl") return { grams: count * 10, explicit: true };
  if (unit === "dl") return { grams: count * 100, explicit: true };
  if (unit === "l") return { grams: count * 1000, explicit: true };
  if (unit) {
    const g = perUnit(unit) ?? (unit === "plate" || unit === "bowl" || unit === "portion" ? food.portion : null);
    if (g != null) return { grams: count * g * size, explicit: false, counted: true };
  }
  // no (usable) unit: use the food's natural unit for counts, else its normal portion
  const defGrams = perUnit(food.def);
  if (food.def !== "portion" && defGrams != null) return { grams: count * defGrams * size, explicit: false, counted: true };
  return { grams: count * food.portion * size, explicit: false, counted: false };
}

function describe(grams, explicit, counted, unit, qty, size) {
  const g = Math.round(grams / 5) * 5;
  const sizeTxt = size < 1 ? "small " : size > 1.5 ? "very large " : size > 1 ? "large " : "";
  if (explicit) return `${Math.round(grams)} g`;
  if (counted && unit) return `${qty ?? 1} ${sizeTxt}${unit} (about ${g} g)`;
  if (counted) return `${qty ?? 1} ${sizeTxt}piece (about ${g} g)`;
  if (qty != null && qty !== 1) return `${qty} x ${sizeTxt}typical portion (about ${g} g)`;
  return `${sizeTxt}portion (about ${g} g)`;
}

/** Parses one segment into an item, or an "unknown" placeholder. */
function parseSegment(segment) {
  // explicit calories typed by the user: "tiramisu 450 kcal"
  const kc = segment.match(/(\d{2,4})\s*(?:kcal|cal|calories|kcals)\b/);
  if (kc) {
    const name = cleanName(segment.replace(kc[0], " ")) || "Meal";
    return {
      name: name.charAt(0).toUpperCase() + name.slice(1), quantity_text: "your own number",
      kcal: Number(kc[1]), carbs_g: 0, protein_g: 0, fat_g: 0, confidence: "manual",
    };
  }

  const { qty, unit, rest } = readQuantity(segment);
  const size = sizeFactor(segment);
  const hit = findFood(rest) || findFood(segment);
  if (!hit) {
    const name = cleanName(rest || segment);
    if (!name) return null;
    return {
      name: name.charAt(0).toUpperCase() + name.slice(1), quantity_text: "not recognised: tap to enter kcal",
      kcal: 0, carbs_g: 0, protein_g: 0, fat_g: 0, confidence: "unknown",
    };
  }
  const food = hit.food;
  // "half" as a size ("half a plate") when no number was parsed
  const effSize = /\bhalf\b|\bhalve\b/.test(segment) && qty == null ? 0.5 : size;
  const { grams, explicit, counted } = gramsFor(food, qty, unit, effSize);
  const factor = grams / 100;
  const confidence = explicit ? "high" : (food.dish ? "low" : counted ? "high" : "medium");
  const display = food.aliases.find((a) => strip(a) === hit.alias) || food.aliases[0];
  const title = display;
  return {
    name: title.charAt(0).toUpperCase() + title.slice(1),
    quantity_text: describe(grams, explicit, counted, unit, qty, effSize),
    kcal: Math.round(food.per100.kcal * factor),
    carbs_g: round1(food.per100.c * factor),
    protein_g: round1(food.per100.p * factor),
    fat_g: round1(food.per100.f * factor),
    confidence,
  };
}

export function parseMeal(text) {
  const raw = String(text || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 500);
  if (!raw) return { items: [], unknown: 0, error: "Describe what you ate first, e.g. 'a plate of spaghetti and a banana'." };
  const items = splitItems(raw).map(parseSegment).filter(Boolean).slice(0, 15);
  if (!items.length) return { items: [], unknown: 0, error: "I could not find any food in that." };
  const unknown = items.filter((i) => i.confidence === "unknown").length;
  return { items, unknown, error: null };
}

/** Clamps items returned by the server (defence in depth; the server already validates). */
export function sanitizeRemoteItems(raw) {
  const n = (v, hi) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.round(Math.min(x, hi) * 10) / 10 : 0; };
  return (Array.isArray(raw) ? raw : []).slice(0, 15).map((r) => ({
    name: String((r && r.name) || "").trim().slice(0, 80),
    quantity_text: String((r && r.quantity_text) || "").trim().slice(0, 80),
    kcal: n(r && r.kcal, 3000), carbs_g: n(r && r.carbs_g, 400), protein_g: n(r && r.protein_g, 400), fat_g: n(r && r.fat_g, 400),
    confidence: ["high", "medium", "low"].includes(r && r.confidence) ? r.confidence : "medium",
  })).filter((i) => i.name);
}
