import { ALL, BL, BRANDS, MOD } from "./data";

export type Suggestion = {
  kind: "brand" | "range" | "code";
  id: string;
  label: string;
  hint: string;
  brand: string;
  query: string;
  series: string;
};

function norm(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function compact(value: string): string {
  return norm(value).replace(/[^a-z0-9]+/g, "");
}

/** Replie les groupes de voyelles qui se confondent à l'oreille (ai, ei, aie…). */
function fold(value: string): string {
  return compact(value).replace(/ph/g, "f").replace(/qu/g, "k").replace(/aie|ai|ei|ay|ey|ae/g, "e");
}

function levenshtein(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = row[j];
      row[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, row[j], row[j - 1]);
      prev = next;
    }
  }
  return row[b.length];
}

function scoreName(query: string, label: string): number {
  const q = compact(query);
  if (q.length < 1) return 0;
  const words = norm(label).split(/[^a-z0-9]+/).filter((word) => word.length > 0);
  const whole = words.join("");
  if (whole.startsWith(q) || words.some((word) => word.startsWith(q))) return 1000 - Math.min(whole.length, 80);
  if (whole.includes(q) || words.some((word) => word.includes(q))) return 700;
  if (q.length < 3) return 0;
  const folded = fold(q);
  if (fold(whole).startsWith(folded) || words.some((word) => fold(word).startsWith(folded))) return 560;
  const head = words[0] || whole;
  const distance = Math.min(levenshtein(q, head.slice(0, q.length)), head.length <= q.length + 2 ? levenshtein(q, head) : 99);
  const limit = q.length >= 5 ? 2 : 1;
  return distance > 0 && distance <= limit ? 420 - distance * 20 : 0;
}

function scoreCode(query: string, code: string): number {
  const q = compact(query);
  const c = compact(code);
  if (q.length < 2 || c.length < 1) return 0;
  if (c === q) return 900;
  if (c.startsWith(q)) return 640;
  return 0;
}

export function suggestionsFor(query: string): Suggestion[] {
  const q = query.trim();
  if (q.length < 1) return [];
  const brands = BRANDS
    .filter((brand) => brand.value !== "all")
    .map((brand) => ({ brand, score: scoreName(q, brand.label) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.brand.label.length - b.brand.label.length)
    .slice(0, 5)
    .map((item): Suggestion => ({
      kind: "brand",
      id: "b:" + item.brand.value,
      label: item.brand.label,
      hint: "Marque",
      brand: item.brand.value,
      query: "",
      series: "",
    }));

  const ranges = MOD
    .map((range) => ({ range, score: Math.max(scoreName(q, range[1]), q.length >= 3 ? scoreName(q, range[4]) : 0) }))
    .filter((item) => item.score >= 700)
    .sort((a, b) => b.score - a.score || a.range[1].length - b.range[1].length)
    .slice(0, 3)
    .map((item): Suggestion => ({
      kind: "range",
      id: "r:" + item.range[0] + ":" + item.range[1],
      label: item.range[1],
      hint: BL[item.range[0]] || "Gamme",
      brand: item.range[0],
      query: item.range[1],
      series: "",
    }));

  const seen = new Set<string>();
  const codes: Suggestion[] = [];
  if (compact(q).length >= 2) {
    const ranked = ALL
      .map((item) => ({ item, score: scoreCode(q, item.c) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.item.c.length - b.item.c.length);
    for (const entry of ranked) {
      const key = entry.item.b + "|" + entry.item.c + "|" + entry.item.s;
      if (seen.has(key)) continue;
      seen.add(key);
      codes.push({
        kind: "code",
        id: "c:" + key,
        label: entry.item.c,
        hint: (BL[entry.item.b] || "") + " · " + entry.item.m,
        brand: entry.item.b,
        query: entry.item.c,
        series: entry.item.s,
      });
      if (codes.length >= 3) break;
    }
  }

  return brands.concat(ranges, codes).slice(0, 8);
}
