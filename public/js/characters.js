// Playable bodies. Each is a real rigged model; the parts you eat grow on its bones.
// clips: avatar state → clip name in that model. sockets: where each slot attaches.
// hides: bone subtrees masked away when a part replaces them. hideMeshes: held props we drop.

// KayKit Adventurers rig (Kay Lousberg, CC0): big heads, stubby legs, all four share one skeleton
const K_CLIPS = {
  idle: 'Unarmed_Idle', walk: 'Walking_A', run: 'Running_A', sprint: 'Running_A', jumpStart: 'Jump_Start', air: 'Jump_Idle',
  land: 'Jump_Land', punch: 'Unarmed_Melee_Attack_Punch_A', punch2: 'Unarmed_Melee_Attack_Punch_B', hit: 'Hit_A', death: 'Death_A',
  swim: 'Walking_A', swimIdle: 'Idle', rip: 'PickUp', crouch: 'Jump_Idle', dance: 'Cheer', glide: 'Jump_Idle', sit: 'Sit_Chair_Idle', interact: 'Interact', throw: 'Throw',
};
const K_RATES = { run: 1.6, walk: 1.2 };   // short legs: play the strides faster so feet don't skate
const K_ARMS = [['upperarm.l', 'lowerarm.l', 'wrist.l'], ['upperarm.r', 'lowerarm.r', 'wrist.r']];
const K_SOCKETS = { head: 'head', back: 'chest', legs: 'hips', tail: 'hips' };
const K_HIDES = { head: ['head'], legs: ['upperleg.l', 'upperleg.r'] };
const chef = (id, name, blurb, apron, extra = {}) => ({
  id, name, model: 'chefs/' + id, blurb, facing: 0, height: 1.6, clips: K_CLIPS, rates: K_RATES, arms: K_ARMS, sockets: K_SOCKETS, hides: K_HIDES, apron, ...extra,
});

export const CHARACTERS = [
  chef('knight', 'Sir Loin', 'Polishes the pans like armour. Burns the toast anyway.', '#3f6fb5'),
  chef('barbarian', 'Brisket', 'Tenderises meat with his forehead.', '#c0453a'),
  chef('mage', 'Saffron', 'Can summon fire. Uses it exclusively for searing.', '#7d5bb0'),
  chef('rogue', 'Pepper', 'Steals ingredients from the monsters that were going to eat her.', '#4f9a5a'),
];
export const CHAR_IDS = CHARACTERS.map(c => c.id);
// old saves stored a skin index or a retired body; everything maps to a valid chef
export const charOf = (id) => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];
