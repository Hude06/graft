// Ingredients, recipes and the Gut Hut's upgrades.
// Ingredients come from two places: butchering monsters (meat, id = the part it grows) and picking plants (veg).
// A recipe takes 1-3 ingredients at one station. Meat recipes share the meat's id; eat one and you grow that part.

export const ITEMS = {
  // ----- meat (look = which raw model, tint = the monster's colour; flat = paint it solid in that colour) -----
  slime_body:    { name: 'Slime Jelly',     look: 'cubes',     tint: '#8ca352', flat: true },
  frog_legs:     { name: 'Frog Legs',       look: 'ham_raw',   tint: '#a9c46e' },
  frog_head:     { name: 'Frog Tongue',     look: 'steak_raw', tint: '#e58a9a', flat: true },
  fish_tail:     { name: 'Fish Tail',       look: 'steak_raw', tint: '#8fb3c9' },
  wasp_wings:    { name: 'Wasp Wings',      look: 'cubes',     tint: '#f7e08a', flat: true },
  wasp_sting:    { name: 'Wasp Stinger',    look: 'cubes',     tint: '#f0b65a', flat: true },
  bat_wings:     { name: 'Bat Wings',       look: 'ham_raw',   tint: '#86557f', flat: true },
  wolf_legs:     { name: 'Wolf Drumsticks', look: 'ham_raw' },
  wolf_head:     { name: 'Wolf Jowls',      look: 'steak_raw' },
  wolf_tail:     { name: 'Wolf Tail',       look: 'steak_raw', tint: '#c9b5a0' },
  spider_legs:   { name: 'Spider Legs',     look: 'ham_raw',   tint: '#5a5260', flat: true },
  stag_antlers:  { name: 'Antler Marrow',   look: 'steak_raw', tint: '#ecd9b0' },
  goleling_head: { name: 'Rock Skull',      look: 'cubes',     tint: '#8a8494', flat: true },
  dragon_wings:  { name: 'Dragon Wings',    look: 'steak_raw', tint: '#e0607a' },
  // ----- legendary: only from elite monsters (the big glinting ones) and the Wyrm -----
  prime_cut:     { name: 'Prime Cut',       look: 'steak_raw', tint: '#f0b65a', legend: true },
  wyrm_heart:    { name: 'Wyrm Heart',      look: 'cubes',     tint: '#dc7d45', flat: true, legend: true },
  // ----- veg: picked in the wild (see forage.js) -----
  berry:    { name: 'Berries',  veg: true, look: 'berries' },
  mushroom: { name: 'Mushroom', veg: true, look: 'mushroom' },
  carrot:   { name: 'Carrot',   veg: true, look: 'carrot' },
  tomato:   { name: 'Tomato',   veg: true, look: 'tomato' },
  onion:    { name: 'Onion',    veg: true, look: 'onion' },
  potato:   { name: 'Potato',   veg: true, look: 'potato' },
  lettuce:  { name: 'Lettuce',  veg: true, look: 'lettuce' },
};
// no prototype: ITEMS['__proto__'] / ITEMS['constructor'] are just missing (ids arrive over the network)
Object.setPrototypeOf(ITEMS, null);
export const VEG = Object.keys(ITEMS).filter(k => ITEMS[k].veg);

// st: grill (burns), pot (burns), board (chop by holding E, never burns)
// look: how the finished dish is drawn (foodmesh.js); soup colour for bowls
export const RECIPES = {
  // veg dishes: cheap, quick, heal you when eaten
  salad:       { name: 'Garden Salad',   st: 'board', needs: ['lettuce', 'tomato'], price: 9,  look: 'salad' },
  berry_bowl:  { name: 'Berry Bowl',     st: 'board', needs: ['berry'],            price: 5,  look: 'berry_bowl' },
  fries:       { name: 'Roast Potatoes',   st: 'grill', needs: ['potato'],           price: 6,  look: 'fries' },
  rings:       { name: 'Onion Rings',    st: 'grill', needs: ['onion'],            price: 6,  look: 'rings' },
  shroom_soup: { name: 'Mushroom Soup',  st: 'pot',   needs: ['mushroom'],         price: 7,  look: 'soup', soup: '#ad7e4f', garnish: 'mushroom' },
  carrot_soup: { name: 'Carrot Soup',    st: 'pot',   needs: ['carrot'],           price: 7,  look: 'soup', soup: '#e08a3c', garnish: 'carrot_cut' },
  veg_burger:  { name: 'Veggie Burger',  st: 'grill', needs: ['potato', 'lettuce'], price: 11, look: 'vegburger' },
  // monster dishes: worth more, and eating one grows the part
  slime_body:    { name: 'Wobble Jelly',      st: 'pot',   needs: ['slime_body', 'berry'],    price: 15,  look: 'soup', soup: '#8ca352', garnish: 'berries' },
  frog_legs:     { name: 'Frog Legs & Fries', st: 'grill', needs: ['frog_legs', 'potato'],    price: 18,  look: 'ham_fries' },
  frog_head:     { name: 'Tongue Burger',     st: 'grill', needs: ['frog_head', 'lettuce'],   price: 18,  look: 'burger' },
  fish_tail:     { name: 'Fish & Chips',      st: 'grill', needs: ['fish_tail', 'potato'],    price: 17,  look: 'fish_chips' },
  wasp_wings:    { name: 'Candied Wings',     st: 'pot',   needs: ['wasp_wings', 'berry'],    price: 24,  look: 'soup', soup: '#f0b65a', garnish: 'berries' },
  wasp_sting:    { name: 'Stinger Skewer',    st: 'grill', needs: ['wasp_sting', 'onion'],    price: 24,  look: 'skewer' },
  bat_wings:     { name: 'Hot Bat Wings',     st: 'grill', needs: ['bat_wings', 'tomato'],    price: 30,  look: 'wings' },
  wolf_legs:     { name: 'Drumstick Platter', st: 'grill', needs: ['wolf_legs', 'potato'],    price: 36,  look: 'ham_fries' },
  wolf_head:     { name: 'Jowl Stew',         st: 'pot',   needs: ['wolf_head', 'carrot'],    price: 36,  look: 'stew' },
  wolf_tail:     { name: 'Wolftail Soup',     st: 'pot',   needs: ['wolf_tail', 'onion'],     price: 34,  look: 'soup', soup: '#b34a37', garnish: 'carrot_cut' },
  spider_legs:   { name: 'Spider Burger',     st: 'grill', needs: ['spider_legs', 'mushroom'], price: 40, look: 'burger' },
  stag_antlers:  { name: 'Antler Broth',      st: 'pot',   needs: ['stag_antlers', 'mushroom'], price: 46, look: 'soup', soup: '#c9a06a', garnish: 'mushroom' },
  goleling_head: { name: 'Rock Candy',        st: 'pot',   needs: ['goleling_head', 'berry'], price: 50,  look: 'soup', soup: '#7d5bb0', garnish: 'cubes' },
  dragon_wings:  { name: 'Wyrm Wing Feast',   st: 'grill', needs: ['dragon_wings', 'tomato', 'onion'], price: 300, look: 'feast', legend: true },
  // legendary dishes: rare meat, huge prices, and people talk about them (more customers next night)
  prime_steak:   { name: 'Prime Steak Frites', st: 'grill', needs: ['prime_cut', 'potato'], price: 90, look: 'ham_fries', meat: 'prime_cut', legend: true },
  prime_stew:    { name: 'Golden Stew',        st: 'pot',   needs: ['prime_cut', 'carrot', 'mushroom'], price: 110, look: 'stew', meat: 'prime_cut', legend: true },
  heartfire:     { name: 'Heartfire Broth',    st: 'pot',   needs: ['wyrm_heart', 'onion', 'tomato'], price: 260, look: 'soup', soup: '#dc7d45', garnish: 'carrot_cut', meat: 'wyrm_heart', legend: true },
  // secret recipes: not in the book until you invent them (mix ingredients in the fridge, cook the mix)
  garden_stew:   { name: 'Garden Stew',       st: 'pot',   needs: ['carrot', 'onion', 'potato'], price: 16, look: 'stew', secret: true, hint: 'Three roots in a pot.' },
  shroom_skewer: { name: 'Shroom Skewer',     st: 'grill', needs: ['mushroom', 'onion'], price: 12, look: 'skewer', secret: true, hint: 'Something from the forest floor, grilled with something that makes you cry.' },
  loaded_spuds:  { name: 'Loaded Spuds',      st: 'grill', needs: ['onion', 'potato', 'tomato'], price: 15, look: 'fries', secret: true, hint: 'Potatoes, but more. Grilled.' },
  jelly_salad:   { name: 'Jelly Salad',       st: 'board', needs: ['lettuce', 'slime_body'], price: 22, look: 'salad', meat: 'slime_body', secret: true, hint: 'Chop something green with something that wobbles.' },
  sting_sorbet:  { name: 'Stinger Sorbet',    st: 'board', needs: ['berry', 'wasp_sting'], price: 32, look: 'berry_bowl', meat: 'wasp_sting', secret: true, hint: 'Chopped, sweet, and it fights back.' },
  swamp_soup:    { name: 'Swamp Soup',        st: 'pot',   needs: ['frog_legs', 'mushroom', 'onion'], price: 30, look: 'soup', soup: '#6f8a3c', garnish: 'mushroom', meat: 'frog_legs', secret: true, hint: 'Pond legs, a mushroom and an onion, in a pot.' },
  bat_broth:     { name: 'Bat Broth',         st: 'pot',   needs: ['bat_wings', 'carrot'], price: 38, look: 'soup', soup: '#86557f', garnish: 'carrot_cut', meat: 'bat_wings', secret: true, hint: 'Wings and something orange, in a pot.' },
  wolf_burger:   { name: 'Big Bad Burger',    st: 'grill', needs: ['lettuce', 'tomato', 'wolf_head'], price: 48, look: 'burger', meat: 'wolf_head', secret: true, hint: 'A wolf\'s face in a bun, with the works.' },
  surf_turf:     { name: 'Surf & Turf',       st: 'grill', needs: ['fish_tail', 'wolf_legs'], price: 60, look: 'ham_fries', meat: 'wolf_legs', secret: true, hint: 'One from the water, one from the woods. Grilled.' },
  monster_mash:  { name: 'Monster Mash',      st: 'pot',   needs: ['frog_head', 'slime_body', 'spider_legs'], price: 70, look: 'stew', meat: 'spider_legs', secret: true, hint: 'A tongue, a jelly and eight legs. Don\'t ask.' },
  // what a failed experiment turns into. Nobody orders it, but it's food
  slop:          { name: 'Mystery Slop',      st: 'any',   needs: [], price: 3, look: 'soup', soup: '#82797f', garnish: 'cubes', nomenu: true },
};
Object.setPrototypeOf(RECIPES, null);
export const COOK_T = { grill: 4, pot: 5, board: 2.5 };   // seconds of holding E at the station
export const BURN_T = 10;                                 // seconds a finished dish survives on the heat (grill/pot)

export const isVeg = (id) => !!(ITEMS[id] && ITEMS[id].veg);
// the part a dish grows when you eat it (monster dishes share the meat's id; secret ones say which meat)
export const meatOf = (rid) => (RECIPES[rid] ? RECIPES[rid].meat || (ITEMS[rid] && !ITEMS[rid].veg ? rid : null) : null);
// which dish a handful of ingredients makes on this station (same ingredients, any order); null = slop
export function matchMix(mix, st) {
  const key = mix.slice().sort().join('+');
  for (const [rid, r] of Object.entries(RECIPES)) if (r.st === st && r.needs.length && r.needs.slice().sort().join('+') === key) return rid;
  return null;
}
// a recipe customers can order (and the fridge lists): no slop, secret ones only once discovered
export const onMenu = (rid, known) => !!RECIPES[rid] && !RECIPES[rid].nomenu && (!RECIPES[rid].secret || (known || []).includes(rid));
export const itemName = (id) => (ITEMS[id] ? ITEMS[id].name : 'something');
export const dishName = (id) => (RECIPES[id] ? RECIPES[id].name : 'something');
export const needsText = (rid) => RECIPES[rid].needs.map(itemName).join(' + ');
export const canMake = (stock, rid) => {
  if (!RECIPES[rid]) return false;
  const c = {}; for (const n of RECIPES[rid].needs) c[n] = (c[n] || 0) + 1;
  return Object.entries(c).every(([k, n]) => (stock[k] || 0) >= n);
};
export const takeFrom = (stock, rid) => { for (const n of RECIPES[rid].needs) { stock[n]--; if (stock[n] <= 0) delete stock[n]; } };
export const giveBack = (stock, rid) => { for (const n of RECIPES[rid].needs) stock[n] = (stock[n] || 0) + 1; };
// every recipe that could be cooked right now from this stock
export const menuOf = (stock, known) => Object.keys(RECIPES).filter(r => onMenu(r, known) && canMake(stock, r));
// how many dishes this stock can make in total (greedy, meat dishes first)
export function dishCount(stock, known) {
  const s = { ...stock }; let n = 0;
  const order = Object.keys(RECIPES).filter(r => onMenu(r, known)).sort((a, b) => RECIPES[b].needs.length - RECIPES[a].needs.length);
  for (let guard = 0; guard < 200; guard++) { const r = order.find(k => canMake(s, k)); if (!r) break; takeFrom(s, r); n++; }
  return n;
}

// Upgrades bought at the menu board. lv = how many bought; cost[lv] = price of the next one.
export const UPGRADES = {
  hut:    { name: 'Expand the Hut', desc: 'Build the deck out. More room for tables, and space in the kitchen for machines.', cost: [180, 450], lvNames: ['Bigger Deck', 'The Grand Gut Hut'] },
  tables: { name: 'Another Table', desc: 'One more customer at a time.', cost: [40, 90, 160, 240, 330, 430, 560, 700] },
  grill2: { name: 'Second Grill', desc: 'Cook two grill dishes at once.', cost: [70] },
  pot2:   { name: 'Second Pot', desc: 'Cook two pot dishes at once.', cost: [90] },
  bag:    { name: 'Bigger Sack', desc: 'Carry more home per trip.', cost: [30, 70, 150] },
  heat:   { name: 'Hotter Burners', desc: 'Grill and pot cook 20% faster.', cost: [80, 170] },
  decor:  { name: 'Nice Lanterns', desc: 'Customers wait 25% longer.', cost: [50, 120] },
  rack:   { name: 'More Plates', desc: 'Two more clean plates in the rack.', cost: [35, 80, 140] },
  plates: { name: 'Fancy Plates', desc: 'Every dish sells for 20% more.', cost: [100, 220] },
  // machines: need the bigger deck
  shelf:  { name: 'Warming Shelf', desc: 'Park up to 3 plated dishes. They stay hot until you need them.', cost: [120], hut: 1 },
  scrub:  { name: 'Auto-Scrubber', desc: 'The sink washes a plate by itself every few seconds.', cost: [150], hut: 1 },
  slimey: { name: 'Slime Busboy', desc: 'A friendly slime clears dirty plates to the sink.', cost: [220], hut: 1 },
};
Object.setPrototypeOf(UPGRADES, null);
export const upLv = (save, k) => (save.up && save.up[k]) || 0;
export const bagCap = (save) => [10, 15, 22, 30][upLv(save, 'bag')];
export const HUT_TABLES = [4, 7, 10];                     // most tables each hut size has room for
export const hutLv = (up) => Math.min(2, (up && up.hut) || 0);
export const tablesOf = (up) => Math.min(HUT_TABLES[hutLv(up)], 2 + ((up && up.tables) || 0));
// can this upgrade be bought right now? ('' = yes, otherwise why not)
export function upBlock(up, k) {
  const U = UPGRADES[k]; if (!U) return 'unknown';
  if (U.hut && hutLv(up) < U.hut) return 'Needs a bigger hut';
  if (k === 'tables' && 2 + ((up && up.tables) || 0) >= HUT_TABLES[hutLv(up)]) return hutLv(up) < 2 ? 'No room: expand the hut' : '';
  return '';
}
export const bagCount = (bag) => Object.values(bag || {}).reduce((a, b) => a + b, 0);
