// What a piece of work is made of, for the progress bubble: one entry per action, no AI call, no state.
// Each action is a list of stages in order. A stage is { v: [wordings], opt?: true }: one wording is picked per run, and when the work is short the
// optional stages drop out first. `win` and `fail` are the closing stage when the act worked or did not. The pick is seeded, so a run always looks
// the same when replayed, but two campfires rarely read alike. An action with no entry here shows its plain label as one stage.
// stagesFor(act, { seed, ticks, ok }) -> [{ label, a, b }] with a..b the share of the bar each stage takes (0..1, in order, ending at 1).
// stageAt(stages, p) -> the index of the stage at progress p.
(function () {
  "use strict";
  const S = (v, opt) => opt ? { v, opt: true } : { v };
  const TABLE = {
    forage: { stages: [S(["Scanning the undergrowth", "Reading the ground", "Pushing through the brush"]), S(["Turning over the leaves", "Parting the branches", "Checking under the bushes"]), S(["Picking what is ripe", "Sorting the good from the bad", "Filling your hands"], true)], win: ["Bundling the haul", "Tucking it into the pack"], fail: ["Finding little worth taking", "Coming up nearly empty"] },
    fish: { stages: [S(["Finding a still spot", "Reading the water", "Watching for ripples"]), S(["Baiting the line", "Setting the hook", "Readying the line"], true), S(["Casting out", "Dropping the line in", "Wading in quietly"]), S(["Waiting for a bite", "Holding perfectly still", "Feeling for a tug"])], win: ["Hauling it in", "Landing the catch"], fail: ["The line goes slack", "Watching it slip away"] },
    hunt: { stages: [S(["Reading the tracks", "Checking the wind", "Looking for signs"]), S(["Creeping closer", "Moving without a sound", "Stalking through the trees"]), S(["Steadying your aim", "Waiting for the moment", "Crouching low"], true), S(["Closing in", "Making the move", "Taking the shot"])], win: ["Dressing the kill", "Cutting the meat"], fail: ["It bolts into the trees", "The trail goes cold"] },
    chop: { stages: [S(["Picking the right tree", "Choosing a good trunk", "Sizing up the wood"]), S(["Swinging at the trunk", "Chopping steadily", "Hacking through the bark"]), S(["Splitting the logs", "Trimming off the branches", "Breaking it down"], true), S(["Stacking the wood", "Gathering the pieces", "Bundling the logs"])], win: ["Hefting the load", "Loading up the wood"], fail: ["The wood is too stubborn", "Little to show for it"] },
    gather: { stages: [S(["Scanning the rocks", "Looking for loose stone", "Reading the outcrop"]), S(["Testing an edge", "Knocking stones together", "Sorting the good ones"], true), S(["Filling your hands", "Stacking the best pieces"])], win: ["Hefting the load", "Stowing the stones"], fail: ["Nothing worth carrying", "Only crumbling rock"] },
    repair: { stages: [S(["Looking it over", "Finding the weak spot", "Laying out the pieces"]), S(["Binding it tight", "Patching and stitching", "Working the repair"], true), S(["Testing the mend", "Tugging it firm"])], win: ["As good as new", "Holding fast"], fail: ["It will not hold", "The mend gives way"] },
    drink: { stages: [S(["Kneeling at the water", "Finding clear water", "Crouching down"]), S(["Cupping your hands", "Scooping up water", "Drinking deeply"]) ], win: ["Wiping your mouth", "Catching your breath"], fail: ["Spitting it out", "It tastes wrong"] },
    fill: { stages: [S(["Kneeling at the water", "Finding clear water", "Holding it under"]), S(["Filling it up", "Watching it fill", "Topping it off"])], win: ["Corking it tight", "Hefting the weight"], fail: ["Nothing to fill from", "It is already full"] },
    boil: { stages: [S(["Filling the pot", "Scooping the water", "Fetching water"]), S(["Setting it over the flames", "Balancing the pot", "Hanging it over the fire"]), S(["Waiting for the boil", "Watching the surface", "Letting it roll"]), S(["Letting it cool a little", "Blowing on it", "Skimming the top"], true)], win: ["Drinking it safe", "Sipping the clean water"], fail: ["The fire is too weak", "It never quite boils"] },
    eat: { stages: [S(["Unwrapping the food", "Choosing a bite", "Sitting down"]), S(["Eating slowly", "Taking a bite", "Chewing it over"])], win: ["Feeling stronger", "Settling your stomach"], fail: ["It sits badly", "Pushing it down"] },
    cook: { stages: [S(["Cleaning the catch", "Skewering the meat", "Preparing the food"]), S(["Holding it to the flames", "Turning it over the coals", "Setting it on the embers"]), S(["Letting it sizzle", "Watching it brown", "Waiting for the smell"]) ], win: ["Testing it is done", "Pulling it off the fire"], fail: ["Burning a little", "Scorching the edges"] },
    fire: { stages: [S(["Drying the twigs", "Sorting the driest tinder", "Shaving curls of dry bark"]), S(["Digging out the fire base", "Scraping a fire pit", "Clearing a ring of ground"]), S(["Stacking the kindling", "Building a tinder nest", "Leaning twigs into a tent"], true), S(["Rubbing life into a spark", "Coaxing a spark", "Working the fire stick"])], win: ["Blowing the flame up", "Feeding the first flames"], fail: ["The tinder will not catch", "The spark dies away"] },
    stoke: { stages: [S(["Parting the embers", "Raking the coals", "Checking the fire"]), S(["Laying on a log", "Setting the wood on", "Feeding the fire"])], win: ["Watching it flare up", "Standing back as it grows"], fail: ["The wood smokes and sulks", "The fire stays low"] },
    shelter: { stages: [S(["Choosing the ground", "Clearing the spot", "Marking out a place"]), S(["Setting the frame", "Driving in the posts", "Lashing the poles"]), S(["Weaving in the boughs", "Laying the branches", "Binding the roof"]), S(["Packing the gaps", "Making the floor", "Sealing the walls"], true)], win: ["Testing the roof", "Crawling in to check"], fail: ["It leans and gives way", "The frame will not hold"] },
    sleep: { stages: [S(["Settling down", "Finding a comfortable spot", "Lying back"]), S(["Drifting off", "Closing your eyes", "Slowing your breathing"]), S(["Sleeping deeply", "Dreaming of home", "Resting soundly"]), S(["Stirring awake", "Waking with the light", "Stretching stiffly"], true)], win: ["Rested", "Feeling restored"], fail: ["A restless night", "Tossing and turning"] },
    treat: { stages: [S(["Crushing the herbs", "Mashing the leaves", "Preparing the herbs"]), S(["Cleaning the wound", "Washing it clean", "Tending the sore"])], win: ["Binding it up", "Wrapping it snugly"], fail: ["It does little good", "The herbs are too weak"] },
    signal: { stages: [S(["Climbing the rocks", "Heading up high", "Choosing the high ground"]), S(["Piling the wood", "Building the stack", "Stacking dry wood"]), S(["Dropping in green boughs", "Adding wet leaves for smoke", "Banking it for smoke"], true), S(["Striking the spark", "Lighting the pile", "Putting a flame to it"])], win: ["Watching the smoke climb", "A thick column rises"], fail: ["The flame will not take", "Only a thin wisp"] },
    spear: { stages: [S(["Choosing a straight branch", "Picking a sturdy pole", "Testing the wood"]), S(["Stripping the bark", "Smoothing the shaft", "Trimming the knots"]), S(["Sharpening the point", "Whittling a tip", "Fire-hardening the end"])], win: ["Testing the balance", "Weighing it in your hand"], fail: ["It splits along the grain", "The point snaps off"] },
    bed: { stages: [S(["Clearing the ground", "Raking away the stones", "Smoothing a patch"]), S(["Laying the leaves", "Spreading the leaves", "Piling the soft leaves"]), S(["Tamping it down", "Fluffing it up", "Testing the softness"], true)], win: ["Lying down to try it", "A fair bed"], fail: ["The leaves blow away", "It is lumpy and thin"] },
    rack: { stages: [S(["Choosing straight poles", "Sorting the wood", "Picking the spot"]), S(["Driving in the posts", "Setting the uprights", "Digging the holes"]), S(["Lashing the crossbar", "Binding the frame", "Testing the wobble"], true)], win: ["A sturdy rack", "Standing back to check"], fail: ["It leans and gives way", "The frame will not hold"] },
    dry: { stages: [S(["Slicing the strips", "Cutting it thin", "Preparing the food"]), S(["Hanging it on the rack", "Spacing the strips", "Tying it up"])], win: ["Left to the sun and wind", "Hanging in the breeze"], fail: ["It slips off the bar", "Nothing worth hanging"] },
    set: { stages: [S(["Choosing the run", "Reading the tracks", "Picking the spot"]), S(["Bending the springy wood", "Weaving the basket", "Tying the cord"]), S(["Baiting it lightly", "Covering your tracks", "Testing the trigger"], true)], win: ["Set and waiting", "Left to do its work"], fail: ["It will not hold", "Nothing set here"] },
    check: { stages: [S(["Creeping up quietly", "Looking for signs", "Easing closer"]), S(["Lifting the cover", "Peering in", "Checking the loop"])], win: ["A catch", "Something for the pack"], fail: ["Empty this time", "Nothing there"] },
    search: { stages: [S(["Picking a way in", "Looking it over", "Checking the shadows"]), S(["Turning things over", "Feeling along the edges", "Working through the debris"], true), S(["Gathering what is useful", "Hauling it out"])], win: ["Something worth keeping", "A good find"], fail: ["Nothing left to take", "Picked clean"] },
    collect: { stages: [S(["Checking the rack", "Feeling for dryness", "Looking it over"]), S(["Taking it down", "Gathering the strips", "Untying the food"])], win: ["Stowing it in the pack", "A good store"], fail: ["Still damp to the touch", "Not ready yet"] },
    make: { stages: [S(["Laying out the pieces", "Sorting the material", "Cutting to size"]), S(["Piercing the edges", "Making holes with a thorn", "Working the needle"]), S(["Stitching it together", "Binding the seams", "Lashing with fibre"]), S(["Trying it on", "Tugging it into shape"], true)], win: ["Pulling it on", "A decent fit"], fail: ["The seams come apart", "It falls to pieces"] },
    wear: { stages: [S(["Shaking it out", "Picking it up", "Checking it over"]), S(["Pulling it on", "Slipping it on", "Settling it on you"])], win: ["Straightening it", "Fastening it"], fail: ["It will not sit right", "A poor fit"] },
    strip: { stages: [S(["Loosening it", "Unfastening it", "Working it free"]), S(["Taking it off", "Pulling it off", "Setting it down"])], win: ["Folding it away", "Stowing it"], fail: ["It sticks to you", "Stuck fast"] },
    hut: { stages: [S(["Raising the walls", "Setting the corner posts", "Framing the hut"]), S(["Weaving the walls", "Packing the gaps", "Lashing the frame"]), S(["Thatching the roof", "Laying the roof leaves", "Binding the thatch"], true), S(["Hanging the hide door", "Fitting the door flap"])], win: ["A proper hut", "Solid and dry inside"], fail: ["It leans and gives way", "The walls will not hold"] },
    storage: { stages: [S(["Choosing dry ground", "Marking out the pit", "Testing the soil"]), S(["Digging the pit", "Deepening the hole", "Lining it with stones"]), S(["Laying the wood lining", "Fitting the lid", "Sealing the edges"], true)], win: ["A cool, dry pit", "The lid sits snug"], fail: ["The sides cave in", "It fills with damp"] },
    stash: { stages: [S(["Sorting the food", "Checking what keeps", "Opening the pit"]), S(["Packing it in", "Layering it down", "Sealing the lid"])], win: ["Stowed away safe", "It will keep down there"], fail: ["No room left", "Nothing worth storing"] },
    retrieve: { stages: [S(["Opening the pit", "Lifting the lid", "Peering in"]), S(["Lifting the food out", "Gathering the store", "Checking it over"])], win: ["Still good to eat", "A welcome store"], fail: ["The pit is empty", "Nothing left down there"] },
    firepit: { stages: [S(["Gathering flat stones", "Choosing the spot", "Clearing the ground"]), S(["Ringing the stones", "Stacking the wall", "Fitting stone to stone"]), S(["Digging out the centre", "Lining it with ash"], true)], win: ["A deep stone ring", "Sheltered from the wind"], fail: ["The stones topple", "It will not sit level"] },
    lookout: { stages: [S(["Choosing straight poles", "Sorting the timber", "Marking the legs"]), S(["Raising the legs", "Lashing the cross-braces", "Hauling the frame up"]), S(["Laying the platform", "Binding the rails", "Fitting the ladder"], true), S(["Testing the climb", "Checking the view"])], win: ["The whole island below", "A fine lookout"], fail: ["It sways and gives", "The lashings slip"] },
    climb: { stages: [S(["Taking the ladder", "Climbing the poles", "Hauling yourself up"]), S(["Scanning the island", "Reading the sign below", "Watching the sky"])], win: ["Coming back down", "The view stays with you"], fail: ["Too dark to see far", "Nothing to make out"] },
    garden: { stages: [S(["Clearing the plot", "Turning the soil", "Raking it level"]), S(["Fencing it with sticks", "Laying the leaf mulch", "Marking the rows"], true)], win: ["A tidy little plot", "Ready for planting"], fail: ["The soil is too poor", "It washes away"] },
    plant: { stages: [S(["Opening the rows", "Digging the holes", "Sorting the berries"]), S(["Setting them in", "Covering them over", "Patting the soil down"])], win: ["Left to grow", "Rain will hurry them"], fail: ["Nothing takes", "The birds get there first"] },
    harvest: { stages: [S(["Checking the bushes", "Parting the leaves", "Finding the ripe ones"]), S(["Picking the berries", "Filling your hands", "Gathering the crop"])], win: ["A good harvest", "Berries for days"], fail: ["Not ripe yet", "The crop is spoiled"] },
    bench: { stages: [S(["Choosing straight poles", "Sorting the timber", "Marking the legs"]), S(["Levelling the top", "Lashing the frame", "Fitting the cross-braces"], true), S(["Smoothing the surface", "Testing it with a lean"])], win: ["A flat, sturdy bench", "Room to work at last"], fail: ["It wobbles and gives", "The top will not sit level"] },
    dig: { stages: [S(["Testing the mud", "Finding the clay seam", "Clearing the wet sand"]), S(["Digging it out", "Working the spade in", "Scooping with your hands"], true), S(["Knocking off the grit", "Rolling it into lumps"])], win: ["Good, clean clay", "A heavy lump of clay"], fail: ["Only grit and mud", "The seam runs out"] },
    salt: { stages: [S(["Filling the pot with seawater", "Scooping up seawater", "Fetching seawater"]), S(["Setting it over the flames", "Balancing the pot", "Watching it boil down"]), S(["Scraping up the salt", "Letting the last water steam off"], true)], win: ["White salt in the pot", "Salt for the pack"], fail: ["It spills into the sand", "Only brine left"] },
    cure: { stages: [S(["Laying out the raw food", "Sorting the portions", "Opening the salt"]), S(["Rubbing in the salt", "Packing it in salt", "Working salt into every cut"])], win: ["Salted and keeping", "It will keep for weeks"], fail: ["Not enough salt", "It has already turned"] },
    light: { stages: [S(["Wrapping the torch head", "Checking the binding", "Shielding it from the wind"]), S(["Striking a spark", "Coaxing the flame up", "Blowing it alight"])], win: ["The torch flares up", "Flame in hand"], fail: ["It will not catch", "Only smoke"] },
    raft: { stages: [S(["Laying out the timbers", "Sorting the raft parts", "Choosing the spot on the sand"]), S(["Lashing the frame", "Binding it with rope", "Fitting the deck"]), S(["Testing every lashing", "Hauling it straight"], true)], win: ["A raft on the shore", "She floats, or will"], fail: ["The lashings slip", "Not enough parts"] },
    launch: { stages: [S(["Loading food and water", "Checking the lashings", "Watching the surf"]), S(["Pushing out through the surf", "Hauling her into deep water"]), S(["Paddling beyond the breakers", "Raising the sail"], true)], win: ["Open sea ahead", "The island falls behind"], fail: ["Thrown back on the shore", "The sea says no"] },
    wait: { stages: [S(["Watching the sky", "Listening to the island", "Keeping still"]), S(["Letting time pass", "Resting your eyes", "Waiting it out"], true), S(["Watching the light shift", "Counting the breeze", "Marking the hour"])], win: ["Time passes", "The moment passes"], fail: ["Time drags", "It drags on"] }
  };

  // A small seeded generator (the same one as the world's, kept local so this file stands alone).
  const rngOf = seed => { let a = (Math.floor(Number(seed) || 1) >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } };
  const pick = (list, rng) => list[Math.floor(rng() * list.length)];

  // How many stages a job shows: a short job shows few, a long one more, never more than the table has.
  const MIN = 2, MAX = 5;
  function stagesFor(act, { seed = 1, ticks = 1, ok = true, label = "" } = {}) {
    const row = Object.hasOwn(TABLE, act) ? TABLE[act] : null;
    if (!row) return [{ label: label || "Working", a: 0, b: 1 }];
    const rng = rngOf(seed), want = Math.max(MIN, Math.min(MAX, Math.round(ticks) + 1));
    let keep = row.stages.map((s, i) => i);
    // The closing stage counts as one of the wanted number; drop optional stages first, then the stages in the middle.
    const room = want - 1;
    while (keep.length > room) {
      const opt = keep.filter(i => row.stages[i].opt);
      keep.splice(keep.indexOf(opt.length ? opt[Math.floor(rng() * opt.length)] : keep[Math.floor(keep.length / 2)]), 1);
    }
    const labels = keep.map(i => pick(row.stages[i].v, rng));
    labels.push(pick(ok ? row.win : row.fail, rng));
    // Stages are not all the same length: a little give either way, never lopsided.
    const w = labels.map(() => 0.75 + rng() * 0.5), sum = w.reduce((n, x) => n + x, 0);
    let at = 0;
    return labels.map((l, i) => { const a = at; at += w[i] / sum; return { label: l, a, b: i == labels.length - 1 ? 1 : at } });
  }
  function stageAt(stages, p) {
    if (!stages || !stages.length) return 0;
    for (let i = 0; i < stages.length; i++) if (p < stages[i].b) return i;
    return stages.length - 1;
  }
  const api = { stagesFor, stageAt, ACTS: Object.keys(TABLE), MIN, MAX };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Steps = api;
})();
