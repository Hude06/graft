// Who eats at the Gut Hut. Most guests are passing adventurers; some come back.
// Regulars remember you: serve them well and they warm up (and slip you a secret recipe), let them down and they cool off.

export const GUEST_BODIES = ['knight', 'barbarian', 'mage', 'rogue'];

// likes: dishes they order when the fridge can make them. gift: the secret recipe they hand over at 3 hearts.
export const REGULARS = [
  { id: 'gristle', name: 'Old Gristle', ch: 'barbarian', likes: ['wolf_head', 'wolf_legs', 'wolf_tail', 'stag_antlers', 'fries'], gift: 'garden_stew',
    hi: 'Same as last time. Bigger.', yum: 'Now that is a meal.', mad: 'I\'m too old to wait this long.' },
  { id: 'mags', name: 'Mags', ch: 'mage', likes: ['shroom_soup', 'carrot_soup', 'wolf_tail', 'stag_antlers'], gift: 'swamp_soup',
    hi: 'Evening, love. Soup, if you\'ve got it.', yum: 'You\'re wasted on monsters, dear.', mad: 'I\'ll take my custom to the swamp.' },
  { id: 'crumb', name: 'Sir Crumb', ch: 'knight', likes: ['frog_legs', 'fish_tail', 'fries', 'rings'], gift: 'loaded_spuds',
    hi: 'A knight requires fried things.', yum: 'Huzzah. Crumbs everywhere.', mad: 'A disgrace to the realm.' },
  { id: 'tibbs', name: 'Tibbs', ch: 'rogue', likes: ['bat_wings', 'wasp_sting', 'spider_legs', 'wasp_wings'], gift: 'bat_broth',
    hi: 'Anything that used to fly. Or crawl.', yum: 'Don\'t tell anyone I eat here.', mad: 'Fine. I\'ll steal my dinner.' },
  { id: 'wendel', name: 'Big Wendel', ch: 'barbarian', likes: ['frog_head', 'spider_legs', 'veg_burger'], gift: 'wolf_burger',
    hi: 'Burger. Two hands. Go.', yum: 'BURGER.', mad: 'No burger. No Wendel.' },
  { id: 'nana', name: 'Nana Bones', ch: 'mage', likes: ['berry_bowl', 'wasp_wings', 'goleling_head', 'salad', 'slime_body'], gift: 'sting_sorbet',
    hi: 'Something sweet for an old skeleton.', yum: 'Oh, that rattled my bones.', mad: 'I\'ve been dead for less time than this.' },
];
export const REG_IDS = REGULARS.map(r => r.id);
export const regOf = (id) => REGULARS.find(r => r.id === id) || null;

export const REVIEWS = {
  5: ['The {d} slapped.', 'Chef\'s kiss. The chef actually kissed it.', 'Best {d} on the island. Only {d} on the island, but still.', 'I would fight a wolf for this {d}.'],
  4: ['Solid {d}. Bit of a wait.', 'Good {d}. Chef looked stressed.', 'Would eat again.'],
  3: ['Not what I ordered, but I ate it.', 'Fine. It was fine.', 'The {d} was lukewarm, like my love life.'],
  2: ['They said sorry. Nice of them, I guess.', 'Left hungry but not angry.', 'Came for {d}, got an apology.'],
  1: ['Waited forever. Nobody came.', 'Zero stars if I could.', 'I\'d rather be eaten by the monsters.'],
};
// the critic writes differently
export const CRITIC_REVIEWS = {
  5: ['"The {d} is a quiet triumph. Go. Go now." (Island Eats)', '"I have eaten {d} in four kingdoms. This one wins." (Island Eats)'],
  4: ['"A confident {d}. The service could be quicker." (Island Eats)', '"Rough around the edges, like the chef. Recommended." (Island Eats)'],
  3: ['"The {d} exists. So do I." (Island Eats)', '"Adequate. A word I do not use kindly." (Island Eats)'],
  2: ['"I was offered an apology instead of dinner." (Island Eats)', '"Disappointing. The monsters ate better than I did." (Island Eats)'],
  1: ['"I waited. And waited. Avoid." (Island Eats)', '"One star, for the lanterns." (Island Eats)'],
};
// waited in the queue outside and never got a table
export const LINE_REVIEWS = ['Never even got a table.', 'Stood outside for ages. Smelled amazing. Didn\'t eat.', 'The line was longer than my patience.', 'Get more tables.'];
