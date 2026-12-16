// Intent patterns (plan.md R4.3): the tables and regexes plain commands are matched against —
// places, clothes, act phrases (English and Hinglish), quantities. First match wins; each
// pattern must cover the whole clause.
import Sv from "../index.js";

export const PLACES = {
  water: "water", lake: "water", shore: "water", river: "water", pond: "water", forest: "forest", woods: "forest", trees: "forest",
  rocks: "rocks", swamp: "swamp", marsh: "swamp", hills: "hills", hill: "hills", sand: "sand", beach: "sand", grass: "grass", fire: "fire", campfire: "fire", shelter: "shelter", camp: "shelter", "drying rack": "rack", rack: "rack", trap: "trap", traps: "trap", snare: "trap", hut: "hut", "storage pit": "storage", chest: "storage", storehouse: "storage", "fire pit": "firepit", firepit: "firepit", hearth: "firepit", lookout: "lookout", platform: "lookout", garden: "garden", plot: "garden", "garden plot": "garden", bench: "bench", workbench: "bench", "work bench": "bench", raft: "raft", "my raft": "raft", dog: "dog", puppy: "dog", grave: "remains", remains: "remains", "old camp": "remains", cairn: "remains",
  wreck: "wreck", shipwreck: "wreck", boat: "wreck", cave: "cave", cavern: "cave", spring: "spring",
  // Hinglish and a few more names
  jungle: "forest", van: "forest", pani: "water", paani: "water", nadi: "water", jheel: "water", talab: "water", samundar: "water", kinara: "water", kinaare: "water",
  pahad: "hills", pahadi: "hills", ret: "sand", chattan: "rocks", chattaan: "rocks", daldal: "swamp", ghas: "grass", aag: "fire", ghar: "shelter"
};
export const some = "(?: a| an| the| my| some| more)?";
// Clothes by the names a player might type. "coat" alone is left to the AI: it could mean either coat.
export const CLOTHES = {
  "shirt": "shirt", "suit": "suit", "office suit": "suit", "scrubs": "scrubs", "jacket": "jacket", "oilskin": "oilskin", "oilskin coat": "oilskin",
  "leaf cloak": "leafcloak", "cloak": "leafcloak", "feather cloak": "feathercloak", "hide coat": "hidecoat", "hide cap": "hidecap", "cap": "hidecap", "hat": "hidecap"
};
export const garment = "(" + Object.keys(CLOTHES).sort((a, b) => b.length - a.length).join("|") + ")";
export const boar = "(?: the| a| that)? (?:wild )?(?:boar|pig)";
// First match wins. Each pattern must cover the whole clause. Hinglish phrases sit next to their English ones.
export const ACTS = [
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
  ["expand", `(?:expand|enlarge|extend|widen|make bigger)${some} (?:tent|shelter|hut|lean-to)|add${some} (?:a )?(?:wing|lean-to|room)(?: to${some} (?:tent|shelter|hut))?|make${some} (?:tent|shelter|hut) bigger`],
  ["insulate", `(?:insulate|line|daub|warm up)${some} (?:tent|shelter|hut|lean-to)(?: walls)?|(?:insulate|line|daub)${some} walls|insulation|line${some} walls`],
  ["enlarge", `(?:enlarge|expand|upgrade|widen|make bigger|build bigger)${some} raft|make${some} raft bigger`],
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
export const GOTO = new RegExp("^(?:go|head|walk|return|run|sneak|hurry)(?: back)?(?: to)?(?: the| my| a)? (" + Object.keys(PLACES).join("|") + ")$");
export const GOTO_HI = new RegExp("^(?:(?:the |my )?(" + Object.keys(PLACES).join("|") + ") (?:ko )?(?:jao|chalo|ja)|(?:chalo|jao) (" + Object.keys(PLACES).join("|") + ") (?:ko|tak))$");
export const MAKE = new RegExp("^(?:make|sew|craft|stitch)" + some + " " + garment + "$");
export const MAKE_BOX = new RegExp("^(?:make|craft|build|twist)" + some + " (bamboo flask|flask|clay pot|pot|stone axe|axe|stone knife|knife|fishing line|line|hammer|saw|shovel|fishing rod|rod|bow|sewing kit|needle|mortar|arrows|arrow|medicine|clay bricks|bricks|brick|rope|torch|raft parts|raft part|signal mirror|mirror)$");
export const BOX_ITEM = { flask: "flask", pot: "pot", axe: "axe", knife: "knife", line: "line", hammer: "hammer", saw: "saw", shovel: "shovel", rod: "rod", bow: "bow", needle: "needle", kit: "needle", mortar: "mortar", arrows: "arrows", arrow: "arrows", medicine: "medicine", bricks: "bricks", brick: "bricks", rope: "rope", torch: "torch", parts: "raftpart", part: "raftpart", mirror: "mirror" };
export const REPAIR = new RegExp("^(?:repair|mend|fix)" + some + " (spear|stone axe|axe|stone knife|knife|fishing line|line|hammer|saw|shovel|fishing rod|rod|bow|sewing kit|needle|mortar|" + garment.slice(1, -1) + "|clothes)$|^(?:repair|mend|fix)(?: my)? (?:tools|gear)$");
export const WEAR = new RegExp("^(?:wear|put on|don)" + some + " " + garment + "$|^put" + some + " " + garment + " on$");
export const STRIP = new RegExp("^(?:take off|remove)" + some + " (?:" + garment + "|(clothes|headgear))$|^take" + some + " " + garment + " off$");
export const LEAD = /^(?:(?:ok|okay|please|now|lets|let's|i'll|i will|i want to|i wanna|i'd like to|i|try to|go and) )+/;

// ---- Quantities: "gather 6 wood", "catch 3 more fish", "fish until I have 3" ----
export const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20 };
export const NUM = "(\\d+|" + Object.keys(NUMBERS).join("|") + ")";
export const ITEM = Object.fromEntries(Object.entries(Sv.ITEMS).flatMap(([k, it]) => it.words.map(w => [w, k])));
export const itemRe = "(" + Object.keys(ITEM).join("|") + ")";
export const FROM = Object.fromEntries(Object.entries(Sv.ITEMS).map(([k, it]) => [k, it.from]));
export const COUNT = new RegExp("^(?:go )?(?:gather|collect|chop|cut|get|find|pick|catch|hunt|forage|fetch)(?: for| up)? " + NUM + "(?: more)?(?: pieces of| units of)? " + itemRe + "$");
export const UNTIL = new RegExp("^(.+?) (?:until|till) (?:i have|i've got|i got|you have|we have|there (?:is|are)) " + NUM + "(?: " + itemRe + ")?$");
export const num = v => NUMBERS[v] || Number(v);
export const enough = (act, item, n, total) => (Sv.YIELDS[act] || []).includes(item) && n >= 1 && n <= Sv.MAX_WANT ? { act, want: { item, n, total } } : null;

