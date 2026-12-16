// Narration policy (plan.md R4.2): the AI is called only when it adds story — key moments,
// thinking lines, story messages and template flavour for routine events.
import Sv from "../index.js";
import { userMessage } from "./prompt.js";

// ---- Narration policy: the AI is called only when it adds story ----
// Which story markers a state starts with: the terrain already seen and the last day whose nightfall was told.
export const startMarks = (g, world) => ({ seen: [Sv.tile(world, g.x, g.y)], nightDay: Sv.isNight(g.time) ? Sv.dayNum(g.time) : 0 });
// Party facts for key moments (C6): who leads, who lives, who has boarded.
// A lone hero's snapshot adds nothing, so their moments are unchanged.
export const partySnapshot = g => ({ heroId: g.actors?.[0]?.id ?? null,
  party: (g.actors || []).map(a => ({ id: a.id, name: a.char?.name || "A companion",
    hp: a.hp, injury: a.injury, fate: a.fate || null })),
  rescue: !!g.rescue });
// Key moments since `before` (a copy of { injury, illness, ...partySnapshot }): returns { list, seen, nightDay }.
export function moments(before, g, world, trail, marks) {
  const list = [], seen = [...marks.seen];
  let nightDay = marks.nightDay;
  for (const [x, y] of trail || []) {
    const code = Sv.tile(world, x, y);
    if (code && !seen.includes(code)) { seen.push(code); list.push("first time on " + Sv.TERRAIN[code].name); }
  }
  if (Sv.isNight(g.time) && nightDay !== Sv.dayNum(g.time)) { nightDay = Sv.dayNum(g.time); list.push("night falls"); }
  if (g.injury > before.injury) list.push("a new injury");
  if (before.dog && before.dog !== "tamed" && g.dog?.state === "tamed") list.push("the dog is tamed at last");
  if (before.dog && before.dog !== "dead" && g.dog?.state === "dead") list.push("the dog dies");
  if (g.illness > before.illness) list.push("falling ill");
  if (Array.isArray(before.party)) {
    const now = partySnapshot(g);
    for (const was of before.party) {
      const is = now.party.find(a => a.id === was.id);
      if (!is) continue;
      if (was.hp > 0 && is.hp <= 0) list.push(was.name + " dies");
      else if (was.fate !== "rescued" && is.fate === "rescued") list.push(was.name + " is taken off the island");
      else if (was.fate !== "deserted" && is.fate === "deserted") list.push(was.name + " deserts the party");
      else if (was.fate === "deserted" && !is.fate) list.push(was.name + " returns to the party");
      else if (is.injury > was.injury && was.id !== before.heroId) list.push(was.name + " is hurt");
    }
    for (const is of now.party) if (!before.party.some(a => a.id === is.id)) list.push(is.name + " joins the party");
    if (before.heroId != null && now.heroId !== before.heroId && !g.over)
      list.push((now.party.find(a => a.id === now.heroId)?.name || "A companion") + " takes over");
    if (!before.rescue && now.rescue) list.push("the rescue boat waits, with limited room");
  }
  if (g.over) list.push(g.escaped ? "rescue at last" : "death");
  return { list, seen, nightDay };
}
// What the game says while a story or planning call is in flight, so it never looks stuck. Engine text, no extra AI call;
// the animated dots are added by the UI. kind: "open" (first call), "plan" (free text sent to the AI) or "story" (flavour after a local act).
const NEW_GROUND = { F: "Pushing into a new stretch of jungle", W: "Looking out over new water", S: "Checking out a new stretch of beach", R: "Picking a way over unfamiliar rocks", M: "Wading into the swamp", H: "Climbing into the hills", G: "Checking out the new view" };
const IDLE = ["Taking in your surroundings", "Listening to the island", "Watching the light shift"];
export function thinkingLine(ctx, g, world) {
  const kind = ctx?.kind, list = ctx?.list || [];
  if (kind === "open") return "Coming to on the shore";
  if (kind === "plan") return "Thinking it through";
  const first = list.find(m => m.startsWith("first time on "));
  if (list.some(m => m.endsWith(" dies"))) return "The island falls quiet";
  if (list.some(m => m.endsWith(" takes over"))) return "Carrying on, together";
  if (list.includes("death")) return "The island falls quiet";
  if (list.includes("rescue at last")) return "A sound carries over the water";
  if (list.includes("a new injury")) return "Checking the wound";
  if (list.includes("falling ill")) return "Feeling something turn in you";
  if (list.includes("night falls")) return "Night is closing in";
  if (first) { const code = Object.keys(Sv.TERRAIN).find(k => "first time on " + Sv.TERRAIN[k].name === first); return NEW_GROUND[code] || NEW_GROUND.G }
  if (g.warmth < 35) return "The cold is creeping in";
  if (Sv.isNight(g.time) && g.warmth < 55) return "The night is turning cold";
  if (Sv.overheating(g)) return "The heat is getting to you";
  if (g.thirst < 35) return "Your throat is dry";
  if (g.hunger < 35) return "Your stomach is growling";
  if (g.energy < 35) return "Your eyes are heavy";
  return IDLE[Math.abs(g.time | 0) % IDLE.length];
}
// The message for a story-only AI call: no plan wanted, just mood (and memory).
export const storyMessage = (g, world, list, summarize) => userMessage(g, world, "[STORY] " + (list.join(", ") || "carry on"), summarize);
// Short flavour for routine events. It never states an outcome: the engine's own log lines do that.
const FLAVOUR = {
  goto: ["The island watches you pass.", "Your footprints fill in behind you.", "Gulls wheel overhead as you walk."],
  forage: ["Leaves rustle under your hands.", "You comb through the undergrowth.", "Something small scurries away."],
  fish: ["The water laps quietly.", "You keep your eyes on the ripples.", "A breeze wrinkles the surface."],
  hunt: ["You move as softly as you can.", "A twig snaps somewhere ahead.", "You hold your breath and listen."],
  chop: ["The sound of work carries through the trees.", "Sap and salt hang in the air.", "Birds scatter at the noise."],
  gather: ["Stone knocks against stone.", "You test each one for an edge.", "Dust on your hands, weight in the pack."],
  drink: ["The water is cool on your lips.", "You kneel at the edge."],
  boil: ["Bubbles break the surface of the water.", "You wait for the water to roll."],
  fill: ["Water sloshes as it fills.", "You watch the level rise."],
  eat: ["You make the moment last.", "You sit and take stock."],
  cook: ["Smoke curls into the air.", "The smell of cooking drifts off."],
  fire: ["Dry twigs, patient hands.", "You shield the tinder from the wind."],
  stoke: ["Sparks climb as the new log catches.", "You nudge the embers back to life."],
  shelter: ["Branch by branch, a roof takes shape.", "You lash and lean and test."],
  sleep: ["The surf follows you into your dreams.", "You close your eyes to the sound of insects."],
  treat: ["You tend to yourself with care."],
  spear: ["You shave the point with a sharp stone."],
  signal: ["You look long at the empty horizon."],
  flash: ["Sunlight dances off the polished shell."],
  respects: ["The island is quiet at the cairn."],
  bed: ["You pile and flatten the leaves.", "Fern fronds make a soft layer."],
  rack: ["Poles and lashings, squared against the sky.", "The frame creaks, then holds."],
  dry: ["Strips sway in the breeze.", "Salt air and patience do the work."],
  collect: ["Dry, light, and keeping well.", "The rack gives up its store."],
  set: ["Cord, sticks and patience.", "The trap waits so he does not have to."],
  check: ["Quiet steps, held breath.", "He goes to see what the island left him."],
  search: ["Dust and old timber under your hands.", "You work through what is left, piece by piece."],
  make: ["You work the material with a sharp stone.", "Stitch by stitch it holds together."],
  repair: ["You bind and patch it back together.", "A little care buys it more life."],
  wear: ["You pull it on and shrug it into place."],
  strip: ["You peel it off and fold it away."],
  hut: ["Walls rise where a lean-to stood.", "A hide door, a thatched roof: home."],
  expand: ["A lean-to wing against the tent: room to stretch out.", "The tent grows a wing, and the party fits."],
  insulate: ["Leaves and hide packed into the walls.", "Thick walls now; the wind slides off."],
  storage: ["Cool earth and a snug lid.", "The pit is dug and lined."],
  stash: ["Food put by for leaner days.", "The lid settles over the store."],
  retrieve: ["The pit gives up its store.", "Still good, down in the cool dark."],
  firepit: ["Stone on stone, a ring against the wind.", "A hearth that will hold a fire."],
  hearth: ["Clay and brick over the old ring.", "A fireplace that keeps the weather out."],
  lookout: ["Poles lashed against the sky.", "The island spreads out below."],
  climb: ["Wind in your face, the whole island below.", "You read the island from above."],
  garden: ["Turned soil and a stick fence.", "A little plot, waiting."],
  bench: ["A flat top, squared and steady.", "Room to work, at last."],
  dig: ["Wet earth under the nails.", "The clay comes up clean."],
  plant: ["Berries pressed into dark soil.", "Now rain and patience."],
  harvest: ["Ripe berries, warm from the sun.", "The plot pays back its planting."],
  salt: ["Steam, brine and patience.", "The pot boils down to white crystals."],
  cure: ["Salt worked into every cut.", "Food put by for leaner days."],
  light: ["Flame in hand against the dark.", "The torch spits and steadies."],
  raft: ["Lashing by lashing, a way off.", "Timbers bound against the sea."],
  enlarge: ["A second deck, lashed alongside.", "Room for everyone, now."],
  launch: ["Surf, spray and open water.", "The island falls behind."],
  feed: ["A tail thumps the ground.", "Eager eyes watch your hand."],
  call: ["Paws patter somewhere close.", "A bark answers."],
  stay: ["He watches you, ears up.", "The camp keeps its guard."],
  wait: ["The tide creeps along the shore.", "Clouds drift by."]
};
export function narrate(events, g, world, rng = Sv.seeded(world.seed + g.time)) {
  const done = (events || []).filter(e => FLAVOUR[e.act]);
  const act = (done.find(e => e.act !== "goto") || done[0])?.act;
  return act ? FLAVOUR[act][Math.floor(rng() * FLAVOUR[act].length)] : "";
}

