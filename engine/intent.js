// Local intent parser: plain commands ("fish", "chop wood then light a fire") become a plan without an AI call.
// Strict on purpose: every part of the command must match in full. Anything else (questions, dialogue, names,
// unknown words) returns null and goes to the AI. Loaded by index.html (global `Intent`) and by the tests.
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Sv = node ? require("./survival.js") : globalThis.Survival;

  const PLACES = {
    water: "water", lake: "water", shore: "water", river: "water", pond: "water", forest: "forest", woods: "forest", trees: "forest",
    rocks: "rocks", swamp: "swamp", marsh: "swamp", hills: "hills", hill: "hills", sand: "sand", beach: "sand", grass: "grass", fire: "fire", campfire: "fire", shelter: "shelter", camp: "shelter", "drying rack": "rack", rack: "rack", trap: "trap", traps: "trap", snare: "trap", hut: "hut", "storage pit": "storage", chest: "storage", storehouse: "storage", "fire pit": "firepit", firepit: "firepit", hearth: "firepit", lookout: "lookout", platform: "lookout", garden: "garden", plot: "garden", "garden plot": "garden", bench: "bench", workbench: "bench", "work bench": "bench", raft: "raft", "my raft": "raft", dog: "dog", puppy: "dog", grave: "remains", remains: "remains", "old camp": "remains", cairn: "remains",
    wreck: "wreck", shipwreck: "wreck", boat: "wreck", cave: "cave", cavern: "cave", spring: "spring",
    // Hinglish and a few more names
    jungle: "forest", van: "forest", pani: "water", paani: "water", nadi: "water", jheel: "water", talab: "water", samundar: "water", kinara: "water", kinaare: "water",
    pahad: "hills", pahadi: "hills", ret: "sand", chattan: "rocks", chattaan: "rocks", daldal: "swamp", ghas: "grass", aag: "fire", ghar: "shelter"
  };
  const some = "(?: a| an| the| my| some| more)?";
  // Clothes by the names a player might type. "coat" alone is left to the AI: it could mean either coat.
  const CLOTHES = {
    "shirt": "shirt", "suit": "suit", "office suit": "suit", "scrubs": "scrubs", "jacket": "jacket", "oilskin": "oilskin", "oilskin coat": "oilskin",
    "leaf cloak": "leafcloak", "cloak": "leafcloak", "feather cloak": "feathercloak", "hide coat": "hidecoat", "hide cap": "hidecap", "cap": "hidecap", "hat": "hidecap"
  };
  const garment = "(" + Object.keys(CLOTHES).sort((a, b) => b.length - a.length).join("|") + ")";
  const boar = "(?: the| a| that)? (?:wild )?(?:boar|pig)";
  // First match wins. Each pattern must cover the whole clause. Hinglish phrases sit next to their English ones.
  const ACTS = [
    ...["meat", "fish", "crab", "eggs", "berries", "cooked", "dried", "salted", "stew", "soup", "jam", "trailmix"].map(f =>
      ["feed", `(?:feed|give)${some} (?:dog|puppy) ${f}|give${some} ${f} to${some} (?:dog|puppy)`, { item: f }]),
    ["feed", `(?:feed|give${some} (?:food|scraps?|something) to)${some} (?:dog|puppy)|feed${some} dog`],
    ["call", `(?:call|whistle for|summon)${some} (?:dog|puppy)|(?:dog|puppy) follow me|follow me|come here(?: dog| puppy)?`],
    ["stay", `(?:tell|make|ask)${some} (?:dog|puppy) to stay|(?:dog|puppy) stay(?: here)?|stay here`],
    ["treat", `(?:treat|bandage|heal|patch up)${some} (?:dog|puppy)`, { item: "dog" }],
    ["spear", `(?:make|craft|carve|build|sharpen)${some}(?: wooden)? spear|spear|bhala banao`],
    ["gather", `(?:gather|collect|pick up|find|get|look for)${some} (?:stones|stone|rocks)|gather stones`],
    ["rack", `(?:build|make|put up|set up)${some}(?: drying)? rack|drying rack`],
    ["collect", `(?:collect|take|gather|get)${some} dried(?: food| fish| meat)?|(?:collect|take)${some}(?: food)? (?:from|off)${some} rack`],
    ["set", `(?:set|make|build|lay|put up)${some} snare|snare`, { item: "snare" }],
    ["set", `(?:set|make|build|lay|put up)${some}(?: fish ?trap| fishtrap| net)|fish ?trap`, { item: "fishtrap" }],
    ["set", `(?:set|lay)${some} trap`],
    ["check", `(?:check|inspect|look at)${some}(?: traps?|snare|fish ?trap)`],
    ["dry", `(?:dry|smoke|hang)${some} (?:fish|meat|crab|eggs|food)(?: up| on${some} rack| to dry)?|hang${some} (?:fish|meat|crab|eggs|food) up to dry`],
    ["bed", `(?:make|build|lay(?: out| down)?|prepare)${some}(?: leaf)? bed(?: of leaves)?|bistar (?:banao|lagao)`],
    ["signal", `(?:light|make|build|start)${some} signal(?: fire)?|signal(?: for (?:help|rescue))?`],
    ["flash", `(?:flash|signal with|use)${some}(?: signal)? mirror|flash${some} (?:at${some} )?(?:ship|sail|horizon)|mirror flash`],
    ["respects", `(?:pay|paying)${some} respects(?: at${some} (?:grave|cairn|remains|old camp))?|visit${some} (?:grave|cairn|remains)|mourn(?: at${some} (?:grave|cairn))?|remember${some} (?:dead|predecessor)`],
    ["launch", `(?:launch|push out|set sail(?: on)?|sail away(?: on)?|leave|escape)(?: on)?${some} raft|launch${some} raft|set sail|sail away`],
    ["raft", `(?:build|assemble|make|lash together|mend|repair)${some} raft|raft`],
    ["light", `(?:light|kindle)${some} torch|torch`],
    ["cure", `(?:salt|cure|preserve)${some} (?:fish|meat|crab|eggs|food)|cure${some} food`],
    ["salt", `(?:make|boil|gather|collect)${some} salt|boil${some} seawater|salt`],
    ["stoke", `(?:stoke|feed|tend|refuel|restoke|top up)${some} (?:camp ?)?fire|(?:add|put)${some} (?:wood|logs?|firewood) (?:on|onto|to|in)${some} (?:camp ?)?fire|keep the fire (?:going|burning|alive)|aag (?:mein|me) lakdi (?:dalo|daalo)`],
    ["fire", `(?:light|make|build|start|kindle)${some} (?:camp ?)?fire|(?:camp ?)?fire|aag (?:jalao|lagao)`],
    ["hut", `(?:upgrade|rebuild|turn)${some} (?:shelter|lean-to)(?: into| to)?${some} hut|(?:build|make|put up)${some} hut|hut`],
    ["storage", `(?:build|make|dig|put up)${some} (?:storage pit|storage|storehouse|chest|pit)|storage pit`],
    ["stash", `(?:stash|store|put)${some} (?:food|berries|fish|meat|crab|eggs)(?: in| into)?${some} (?:storage pit|pit|chest|storehouse)|stash${some} food`],
    ["retrieve", `(?:retrieve|fetch|get|take)${some} (?:stored food|food)(?: from| out of)?${some} (?:storage pit|pit|chest|storehouse)|retrieve${some} food`],
    ["hearth", `(?:upgrade|improve|build|make)${some} (?:clay )?(?:hearth|fireplace|chimney)|upgrade${some} fire ?pit`],
    ["firepit", `(?:build|make|ring|put up)${some} (?:stone )?(?:fire ?pit|hearth)|fire ?pit`],
    ["lookout", `(?:build|make|put up|raise)${some} (?:lookout(?: platform)?|platform|watchtower|tower)|lookout platform`],
    ["climb", `(?:climb|go up)${some} (?:lookout|platform|tower)|climb up and look(?: around)?|look around from${some} (?:lookout|platform)`],
    ["garden", `(?:build|make|clear|dig|put up)${some} (?:garden(?: plot)?|plot)|garden plot`],
    ["bench", `(?:build|make|put up)${some} (?:work ?bench|bench)|work ?bench`],
    ["dig", `(?:dig|gather|collect|get)${some} clay|dig`],
    ["plant", `plant${some} (?:berries|seeds|crop)(?: in${some} (?:garden|plot))?|plant berries`],
    ["harvest", `harvest${some} (?:berries|garden|plot|crop)|pick${some} (?:ripe )?berries from${some} (?:garden|plot)`],
    ["shelter", `(?:build|make|put up|set up)${some} (?:shelter|lean-to)|build|shelter|(?:ghar|jhopdi) banao`],
    ["sleep", `(?:go to )?(?:sleep|rest|bed)(?: (?:a while|a bit|for the night))?|take a (?:nap|rest)|lie down|nap|get some (?:sleep|rest)|turn in|so ?jao|aaram karo`],
    ["wait", `wait(?: a (?:while|bit|moment))?|stay put|hang around|hold on|ruko`],
    ["hunt", `(?:fight|attack|kill|spear)${boar}`, { fight: true }],
    ["hunt", `(?:fight|attack|kill|spear)(?: the| a| that)? (?:goat|snake|turtle|bird|deer)`],
    ["hunt", `(?:go )?(?:hunt|hunting)(?:(?: for)?${some}(?: small)? (?:game|food|meat|deer|boar|goat|snake|turtle|bird))? (?:quietly|sneakily|carefully|stealthily|silently)|(?:sneak up on|stalk)(?: a| the)? (?:deer|boar|goat|snake|turtle|bird|animal|game|prey)|sneak(?: up)?(?: and)? hunt(?:ing)?|(?:chupke|chupchap) shikar karo`, { sneak: true }],
    ["hunt", `(?:go )?(?:hunt|hunting)(?:(?: for)?${some}(?: small)? (?:game|food|meat|deer|boar|goat|snake|turtle|bird))?|track(?: a| the)? (?:deer|boar|goat|snake|turtle|bird|animal|game|prey)|shikar karo`],
    ["fish", `(?:go )?(?:fish|fishing|catch${some} fish|cast a line)(?: (?:in|at) the (?:water|lake|river))?|(?:machli|machhli) (?:pakdo|pakadna)`],
    ["drink", `boil(?:${some} water)?|(?:go )?drink${some} boiled water|pani (?:ubalo|ubaalo)`, { boil: true }],
    ["fill", `(?:fill|refill)${some}(?: (?:bamboo )?(?:flask|pot|bottle|container|water))?(?: with water)?|fill up(?: with water)?|collect${some} water|pani bharo`],
    ["drink", `(?:go )?(?:drink|get a drink|quench my thirst)(?:${some} water)?(?: (?:from|at) the (?:water|lake|river|spring)| from${some} (?:flask|pot))?|(?:pani|paani) (?:piyo|pee ?lo)`],
    ["cook", `(?:cook|make|brew|prepare)${some} (?:herb )?tea`, { item: "tea" }],
    ["cook", `(?:cook|make|prepare)${some} (?:stew|soup|broth|berry jam|jam|trail mix)`, null], // item filled below by name
    ["cook", `(?:cook|roast|grill|fry)(?:${some} (?:food|fish|meat|crab|eggs))?|khana (?:pakao|banao)`],
    ["eat", `eat${some} (stew|soup|broth|berry jam|jam|trail mix|herb tea|tea)`, null],
    ["eat", `(?:drink|sip)${some} (?:herb )?tea`, { item: "tea" }],
    ["eat", `eat(?:${some} (?:food|something|fish|meat|crab|eggs|egg|berries|dried(?: food)?|salted(?: food)?))?|have (?:a meal|something to eat)|(?:grab|have|get) a bite|khana khao|khao`],
    ["chop", `(?:go )?(?:chop|(?:chop|cut|gather|collect|get|find|pick up|fetch)(?: down)?${some} (?:wood|firewood|trees?|sticks|logs))|(?:lakdi|lakri) (?:kato|lao|ikattha karo|ikatha karo)`],
    ["search", `(?:search|loot|look through|explore|check)${some} (?:wreck|shipwreck|boat)`, { item: "wreck" }],
    ["search", `(?:search|explore|look through|check)${some} (?:cave|cavern)`, { item: "cave" }],
    ["search", `(?:search|explore|look at|check)${some} spring`, { item: "spring" }],
    ["search", `search(?: around| the place| here)?|look around`],
    ["forage", `(?:go )?(?:forage|foraging|scavenge(?: for food)?|gather|(?:forage|look|search) for${some} (?:food|berries|herbs|leaves|eggs|feathers|crabs)|(?:gather|pick|collect|find|get)${some} (?:food|berries|herbs|leaves|eggs|feathers|crabs))`],
    ["treat", `treat(?: (?:myself|(?:my |the )?(?:wounds?|injury|illness)))?|use${some} (?:herbs?|medicine)|take${some} medicine|(?:bandage|heal|patch up)(?: myself| my wounds?)?`]
  ].map(([act, p, extra]) => [act, new RegExp("^(?:" + p + ")$"), extra]);
  const GOTO = new RegExp("^(?:go|head|walk|return|run|sneak|hurry)(?: back)?(?: to)?(?: the| my| a)? (" + Object.keys(PLACES).join("|") + ")$");
  const GOTO_HI = new RegExp("^(?:(?:the |my )?(" + Object.keys(PLACES).join("|") + ") (?:ko )?(?:jao|chalo|ja)|(?:chalo|jao) (" + Object.keys(PLACES).join("|") + ") (?:ko|tak))$");
  const MAKE = new RegExp("^(?:make|sew|craft|stitch)" + some + " " + garment + "$");
  const MAKE_BOX = new RegExp("^(?:make|craft|build|twist)" + some + " (bamboo flask|flask|clay pot|pot|stone axe|axe|stone knife|knife|fishing line|line|hammer|saw|shovel|fishing rod|rod|bow|sewing kit|needle|mortar|arrows|arrow|medicine|clay bricks|bricks|brick|rope|torch|raft parts|raft part|signal mirror|mirror)$");
  const BOX_ITEM = { flask: "flask", pot: "pot", axe: "axe", knife: "knife", line: "line", hammer: "hammer", saw: "saw", shovel: "shovel", rod: "rod", bow: "bow", needle: "needle", kit: "needle", mortar: "mortar", arrows: "arrows", arrow: "arrows", medicine: "medicine", bricks: "bricks", brick: "bricks", rope: "rope", torch: "torch", parts: "raftpart", part: "raftpart", mirror: "mirror" };
  const REPAIR = new RegExp("^(?:repair|mend|fix)" + some + " (spear|stone axe|axe|stone knife|knife|fishing line|line|hammer|saw|shovel|fishing rod|rod|bow|sewing kit|needle|mortar|" + garment.slice(1, -1) + "|clothes)$|^(?:repair|mend|fix)(?: my)? (?:tools|gear)$");
  const WEAR = new RegExp("^(?:wear|put on|don)" + some + " " + garment + "$|^put" + some + " " + garment + " on$");
  const STRIP = new RegExp("^(?:take off|remove)" + some + " (?:" + garment + "|(clothes|headgear))$|^take" + some + " " + garment + " off$");
  const LEAD = /^(?:(?:ok|okay|please|now|lets|let's|i'll|i will|i want to|i wanna|i'd like to|i|try to|go and) )+/;

  // ---- Quantities: "gather 6 wood", "catch 3 more fish", "fish until I have 3" ----
  const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20 };
  const NUM = "(\\d+|" + Object.keys(NUMBERS).join("|") + ")";
  const ITEM = Object.fromEntries(Object.entries(Sv.ITEMS).flatMap(([k, it]) => it.words.map(w => [w, k])));
  const itemRe = "(" + Object.keys(ITEM).join("|") + ")";
  const FROM = Object.fromEntries(Object.entries(Sv.ITEMS).map(([k, it]) => [k, it.from]));
  const COUNT = new RegExp("^(?:go )?(?:gather|collect|chop|cut|get|find|pick|catch|hunt|forage|fetch)(?: for| up)? " + NUM + "(?: more)?(?: pieces of| units of)? " + itemRe + "$");
  const UNTIL = new RegExp("^(.+?) (?:until|till) (?:i have|i've got|i got|you have|we have|there (?:is|are)) " + NUM + "(?: " + itemRe + ")?$");
  const num = v => NUMBERS[v] || Number(v);
  const enough = (act, item, n, total) => (Sv.YIELDS[act] || []).includes(item) && n >= 1 && n <= Sv.MAX_WANT ? { act, want: { item, n, total } } : null;

  function exact(c) {
    let m = c.match(COUNT);
    if (m) return enough(FROM[ITEM[m[2]]], ITEM[m[2]], num(m[1]), false);
    m = c.match(UNTIL);
    if (m) {
      const base = exact(m[1]);
      if (!base || base.want) return null;
      // Without a named item the act's usual one is meant ("fish until I have 3").
      return enough(base.act, m[3] ? ITEM[m[3]] : Sv.YIELDS[base.act]?.[0], num(m[2]), true);
    }
    const hit = ACTS.find(([, re]) => re.test(c));
    if (hit) {
      if (hit[2]) return { act: hit[0], ...hit[2] };
      const meal = { stew: "stew", soup: "soup", broth: "soup", "berry jam": "jam", jam: "jam", "trail mix": "trailmix", "herb tea": "tea", tea: "tea" };
      const name = Object.keys(meal).sort((a, b) => b.length - a.length).find(k => c.endsWith(k));
      return name ? { act: hit[0], item: meal[name] } : { act: hit[0] };
    }
    if ((m = c.match(GOTO))) return { act: "goto", to: PLACES[m[1]] };
    if ((m = c.match(GOTO_HI))) return { act: "goto", to: PLACES[m[1] || m[2]] };
    if ((m = c.match(MAKE_BOX))) return { act: "make", item: BOX_ITEM[m[1].split(" ").at(-1)] };
    if ((m = c.match(REPAIR))) {
      if (!m[1]) return { act: "repair" };
      if (m[1] === "clothes") return { act: "repair", item: "body" };
      const tool = m[1] === "sewing kit" ? "needle" : ["spear", "axe", "knife", "line", "hammer", "saw", "shovel", "rod", "bow", "needle", "mortar"].find(k => m[1].includes(k));
      return { act: "repair", item: tool || CLOTHES[m[1]] };
    }
    if ((m = c.match(MAKE))) { const k = CLOTHES[m[1]]; return Sv.GARMENTS[k].make ? { act: "make", item: k } : null; }
    if ((m = c.match(WEAR))) return { act: "wear", item: CLOTHES[m[1] || m[2]] };
    if ((m = c.match(STRIP))) return { act: "strip", item: m[2] ? (m[2] === "headgear" ? "head" : "body") : CLOTHES[m[1] || m[3]] };
    return null;
  }

  // ---- Typos ----
  // The vocabulary is read from the command patterns themselves, so a new synonym is typo-tolerant the day it is added. A word of 4+
  // letters that is not a known word, starts like one, and is one slip (two for words of 8+ letters) from exactly one is read as it.
  // A word equally close to two known words is left alone. Only the whole clause matching a pattern counts in the end, so this cannot
  // turn chatter into a command on its own.
  const VOCAB = new Set([PLACES, CLOTHES, ITEM, NUMBERS].flatMap(o => Object.keys(o).join(" ").match(/[a-z]{4,}/g) || [])
    .concat([...ACTS.map(a => a[1]), GOTO, MAKE, MAKE_BOX, REPAIR, WEAR, STRIP, COUNT, UNTIL].flatMap(re => re.source.match(/[a-z]{4,}/g) || [])));
  // Damerau-Levenshtein (adjacent swaps count as one slip), stopping early once every cell is past the limit.
  function slips(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let p2 = null, p1 = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], p2[j - 2] + 1);
      }
      if (Math.min(...row) > max) return max + 1;
      p2 = p1; p1 = row;
    }
    return p1[b.length];
  }
  function mend(w) {
    if (w.length < 4 || VOCAB.has(w) || !/^[a-z]+$/.test(w)) return w;
    const max = w.length >= 8 ? 2 : 1;
    let best = max + 1, hits = [];
    for (const v of VOCAB) {
      if (v[0] !== w[0]) continue;
      const d = slips(w, v, max);
      if (d < best) { best = d; hits = [v]; } else if (d === best && d <= max) hits.push(v);
    }
    return hits.length === 1 ? hits[0] : w;
  }
  const fix = c => c.split(" ").map(mend).join(" ");

  // "hunt, run if it charges": a clause that only says what to do when a boar charges sets the stance of the hunt before it.
  const STANCES = [["fight", "fight|attack|stand (?:my|your) ground|(?:fight|hit) (?:it|back)"], ["flee", "run(?: away)?|flee|escape|back off|run for it|bhaag(?:o| jao| jana)"]]
    .map(([k, p]) => [k, new RegExp("^(?:" + p + ")(?: from it)? (?:if|when|in case|agar) (?:it|the boar|that|a boar|the pig|wo|woh) (?:charges|attacks|chases me|comes at me|notices me|sees me)$")]);
  const stanceOf = c => (STANCES.find(([, re]) => re.test(c)) || [])[0] || null;

  function step(clause) {
    const c = clause.replace(LEAD, "").replace(/(?: (?:please|now))+$/, "");
    return exact(c) || exact(fix(c));
  }

  // Returns { narration: "", route: [], steps } or null when the command is not plain.
  function parse(text) {
    const t = String(text || "").toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ").trim();
    if (!t || t.length > 120 || /[?"\[\]:]/.test(t)) return null;
    const clauses = t.split(/[,;.!]|\band\b|\bthen\b|\baur\b|\bphir\b/).map(c => c.trim()).filter(Boolean);
    if (!clauses.length || clauses.length > Sv.MAX_STEPS) return null;
    const steps = [];
    for (const c of clauses) {
      const k = stanceOf(c.replace(LEAD, ""));
      if (!k) { steps.push(step(c)); continue; }
      const last = steps[steps.length - 1];
      // Only a hunt takes a stance, and it takes one: a second, different one is for the AI to sort out.
      if (!last || last.act !== "hunt" || last.fight || last.flee) return null;
      last[k] = true;
    }
    return steps.includes(null) ? null : { narration: "", route: [], steps };
  }

  // Up to 3 short commands computed from the game state, most urgent first. Each one parses 1:1, so tapping it needs no AI.
  function suggest(g, world) {
    if (!g || g.over) return [];
    const out = [], add = c => { if (c && !out.includes(c)) out.push(c) };
    const food = Sv.FOOD.some(f => g.inv[f] > 0), raw = Sv.raw(g) > 0, fire = Sv.fireNear(g), night = Sv.isNight(g.time);
    // A storm stops fires being lit in the open, so then a shelter comes first.
    const stormy = ["storm", "thunder"].includes(Sv.weatherOf(g)) && !Sv.sheltered(g, world), foul = !["clear", "calm", "overcast", "heat"].includes(Sv.weatherOf(g)) && !Sv.sheltered(g, world);
    // A shelter you already have close by is walked back to, not built again.
    const home = !Sv.sheltered(g, world) && !!Sv.homeShelter(g, world), goHome = "go to my shelter";
    const canFire = !fire && g.inv.wood >= Sv.WOOD.fire && !stormy, canShelter = !Sv.sheltered(g, world) && !home && g.inv.wood >= Sv.WOOD.shelter;
    const warmUp = () => canFire ? "light a fire" : stormy && home ? goHome : stormy && canShelter ? "build a shelter" : "chop wood";
    // Critical needs, worst first.
    const needs = ["thirst", "hunger", "warmth", "energy"].filter(k => g[k] < Sv.LOW).sort((a, b) => g[a] - g[b]);
    for (const k of needs) {
      if (k === "thirst") add("drink");
      else if (k === "hunger") add(food ? "eat" : "forage");
      else if (k === "energy") add("sleep");
      else if (!fire) add(warmUp());
    }
    if ((g.injury || g.illness) && g.inv.herbs) add("treat myself");
    const dog = g.dog;
    if (dog?.seen && ["wild", "taming", "tamed"].includes(dog.state)) {
      if (dog.injury > 0 && (g.inv.herbs || g.inv.medicine)) add("treat the dog");
      else if (food && (dog.state !== "tamed" || dog.hunger < 45)) add("feed the dog");
      else if (dog.state === "tamed" && !dog.following) add("call the dog");
    }
    if (night && !fire) add(warmUp());
    if ((night || foul) && home) add(goHome);
    if ((night || foul) && canShelter) add("build a shelter");
    if (foul && !canShelter && !home && !Sv.sheltered(g, world)) add("chop wood");
    // Useful next steps.
    if ((g.drying || []).some(d => g.time >= d.done)) add("collect the dried food");
    if (Sv.seenSite(g, "wreck") && !Sv.siteState(g, "wreck").looted) add("search the wreck");
    if ((g.traps || []).some(t => g.time - t.set >= 12)) add("check the traps");
    if ((g.gardens || []).some(t => t.planted != null && g.time >= t.done)) add("harvest the garden");
    if (g.hunger < 50 && Sv.storedFood(g) > 0 && !food) add("retrieve food from the pit");
    if (Sv.FOOD.reduce((n, k) => n + g.inv[k], 0) >= 6 && (g.stores || []).length) add("stash food in the pit");
    if (g.illness > 0 && g.inv.herbs > 0 && (g.inv.pot || g.inv.flask) && (fire || canFire)) add("brew herb tea");
    else if (g.inv.meat > 0 && g.inv.berries > 0 && fire && g.hunger < 65) add("cook stew");
    if (raw) add(fire ? "cook" : canFire ? "light a fire" : stormy && home ? goHome : stormy && canShelter ? "build a shelter" : "chop wood");
    if (Sv.raw(g) >= 3 && g.inv.salt >= Math.ceil(Sv.raw(g) / 3)) add("salt the food");
    else if (Sv.raw(g) >= 3 && Sv.findNear(world, g, "rack", 6)) add("hang the food to dry");
    if (night && !fire && g.inv.torch > 0 && !Sv.torchLit(g)) add("light a torch");
    if (Sv.shipToday(g) && g.inv.mirror > 0 && Sv.mirrorSky(g) && g.mirrorDay !== Sv.dayNum(g.time) && !g.signalDays.includes(Sv.dayNum(g.time))) add("flash the mirror");
    if ((g.camps || []).some(c => c.found && c.respectsDay !== Sv.dayNum(g.time) && Math.abs(c.x - g.x) + Math.abs(c.y - g.y) <= 6)) add("pay respects");
    if (!g.raft && g.inv.raftpart >= Sv.RAFT_PARTS) add("build a raft");
    if (g.raft && g.raft.hull < 100 && g.inv.raftpart >= 1 && g.inv.rope >= 1) add("mend the raft");
    // Carried water only boils in a pot or bamboo flask: a shell alone cannot, so point at making one instead of looping on a refusal.
    if (g.water?.dirty > 0 && fire) add(Sv.canBoil(g) ? "boil water" : g.inv.bamboo ? "make a flask" : "make a clay pot");
    if (Sv.waterCap(g) > Sv.waterCarried(g) && Sv.waterAt(g, world, g.x, g.y)) add("fill up");
    if (g.inv.bamboo && !g.inv.flask) add("make a flask");
    for (const k of Object.keys(Sv.TOOLS)) if (Sv.toolUses(g, k) === 0) add("make a " + Sv.TOOLS[k].name); // a broken tool he knows
    for (const k of Object.keys(Sv.TOOLS)) if (Sv.toolNearly(g, k)) add("mend my " + Sv.TOOLS[k].name);
    if (Sv.weatherOf(g) === "heat" && Sv.waterCap(g) > Sv.waterCarried(g) && Sv.waterAt(g, world, g.x, g.y)) add("fill up");
    if (g.thirst < 60) add("drink");
    if (g.hunger < 60) add(food ? "eat" : "forage");
    if (g.inv.wood < Sv.WOOD.shelter) add("chop wood"); else if (canShelter) add("build a shelter");
    add("forage"); add("fish"); add("go to the forest");
    return out.slice(0, 3);
  }

  // What to show: local suggestions by default. AI choices are kept only when they add something a plain command does not.
  function choices(local, ai) {
    const extra = (ai || []).filter(c => !parse(c)).slice(0, 2);
    return [...local.slice(0, 3 - extra.length), ...extra];
  }

  const api = { parse, suggest, choices };
  if (node) module.exports = api; else globalThis.Intent = api;
})();
