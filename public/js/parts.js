// Every graftable part: which creature, which bones get ripped, where it sits on you, what it does.
// size = longest dimension of the ripped piece in metres. rot = orientation fix (radians, XYZ).
// anims maps avatar states (idle/move/sprint/air/glide/swim/ability) to the source creature's own clips.
export const SLOTS = ['head', 'back', 'legs', 'tail'];
export const SLOT_NAMES = { head: 'HEAD', back: 'BACK', legs: 'LEGS', tail: 'TAIL' };
export const SLOT_SOCKET = { head: 'DEF-head', back: 'DEF-spine.003', legs: 'DEF-hips', tail: 'DEF-hips' };
export const SLOT_HIDES = { head: ['DEF-head'], legs: ['DEF-thigh.L', 'DEF-thigh.R'], back: [], tail: [] };

export const PARTS = {
  frog_legs: {
    slot: 'legs', name: 'Frog Legs', from: 'frog', bones: ['BackHip.L', 'BackHip.R'], anchor: ['BackHip.L', 'BackHip.R'],
    size: 1.5, rot: [1.1, 0, 0], offset: [0, 0, -0.05], legs: true,
    anims: { idle: ['Frog_Idle', 0.6], move: ['Frog_Jump', 1.4], air: ['Frog_Jump', 0.5], charge: ['Frog_Idle', 2.2] },
    power: 'Hold SPACE to charge a huge leap.', stat: 'jump',
  },
  spider_legs: {
    slot: 'legs', name: 'Spider Legs', from: 'spider',
    bones: ['FrontLeg.L', 'MidFrontLeg.L', 'MidBackLeg.L', 'BackLeg.L', 'FrontLeg.R', 'MidFrontLeg.R', 'MidBackLeg.R', 'BackLeg.R'],
    anchor: ['FrontLeg.L', 'BackLeg.R', 'FrontLeg.R', 'BackLeg.L'], size: 2.0, rot: [0, 0, 0], offset: [0, 0, 0], legs: true,
    anims: { idle: ['Spider_Idle', 1], move: ['Spider_Walk', 1.8], air: ['Spider_Jump', 1], climb: ['Spider_Walk', 2.4] },
    power: 'Walk straight up cliffs and walls.', stat: 'climb',
  },
  wolf_legs: {
    slot: 'legs', name: 'Wolf Legs', from: 'wolf', bones: ['BackShoulder.L', 'BackShoulder.R'], anchor: ['BackShoulder.L', 'BackShoulder.R'],
    size: 1.0, rot: [0, 0, 0], offset: [0, 0, 0], legs: true,
    anims: { idle: ['Idle', 1], move: ['Walk', 1.4], sprint: ['Gallop', 1.3], air: ['Gallop_Jump', 0.8] },
    power: 'Hold SHIFT to sprint like a beast. Longer jumps.', stat: 'speed',
  },
  slime_body: {
    slot: 'legs', name: 'Slime Blob', from: 'slime', bones: ['Body', 'Head'], anchor: ['Head3'],
    size: 1.05, rot: [0, 0, 0], offset: [0, 0, 0], legs: true,
    anims: { idle: ['Idle', 1], move: ['Walk', 1.6], sprint: ['Walk', 2.3], air: ['Jump', 1] },
    power: 'You bounce. Fall from high up and you spring back higher.', stat: 'bounce',
  },
  bat_wings: {
    slot: 'back', name: 'Bat Wings', from: 'bat', bones: ['Shoulder.L', 'Shoulder.R'], anchor: ['Shoulder.L', 'Shoulder.R'],
    size: 1.65, rot: [0, 0, 0], offset: [0, 0.05, -0.12], tint: { Main: '#57386a' },
    anims: { idle: ['Bat_Flying', 0.12], move: ['Bat_Flying', 0.25], glide: ['Bat_Flying', 1.1], air: ['Bat_Flying', 0.6] },
    power: 'Hold SPACE in the air to glide.', stat: 'glide',
  },
  wasp_wings: {
    slot: 'back', name: 'Wasp Wings', from: 'wasp', bones: ['Wing.L', 'Wing.R'], anchor: ['Wing.L', 'Wing.R'],
    size: 1.0, rot: [0, 0, 0], offset: [0, 0.05, -0.1],
    anims: { idle: ['Wasp_Flying', 0.08], move: ['Wasp_Flying', 0.15], air: ['Wasp_Flying', 1.6], glide: ['Wasp_Flying', 2] },
    power: 'Press SPACE in the air to buzz upward (3 times).', stat: 'flutter',
  },
  dragon_wings: {
    slot: 'back', name: 'Dragon Wings', from: 'dragon', bones: ['Wing1.L', 'Wing1.R'], anchor: ['Wing1.L', 'Wing1.R'],
    size: 3.4, rot: [0, 0, 0], offset: [0, 0.05, -0.15],
    anims: { idle: ['Flying_Idle', 0.25], move: ['Flying_Idle', 0.4], air: ['Fast_Flying', 1], glide: ['Fast_Flying', 1.4] },
    power: 'Hold SPACE in the air to truly fly.', stat: 'fly',
  },
  stag_antlers: {
    slot: 'head', name: 'Stag Antlers', from: 'stag', bones: [], meshes: ['Stag_Horns'], anchor: null,
    size: 0.95, rot: [0, 0, 0], offset: [0, -0.06, -0.02], headTop: true,
    anims: {},
    power: 'Press Q to charge. Smashes boulders and monsters.', stat: 'charge',
  },
  frog_head: {
    slot: 'head', name: 'Frog Head', from: 'frog', bones: ['Head'], anchor: ['Head'], replaceHead: true,
    size: 0.62, rot: [0, 0, 0], offset: [0, -0.02, 0.04],
    anims: { idle: ['Frog_Idle', 1], ability: ['Frog_Attack', 1.5] },
    power: 'Press Q to fire your tongue and swing to what it hits.', stat: 'tongue',
  },
  goleling_head: {
    slot: 'head', name: 'Stone Skull', from: 'goleling', bones: ['Neck'], anchor: ['Neck'], replaceHead: true,
    size: 0.66, rot: [0, 0, 0], offset: [0, 0.02, 0.02],
    anims: { idle: ['Flying_Idle', 0.5], ability: ['Headbutt', 1.4] },
    power: 'Rock skull: take 30% less damage. Q: turn to stone for a moment.', stat: 'armor',
  },
  wolf_head: {
    slot: 'head', name: 'Wolf Head', from: 'wolf', bones: ['Neck3'], anchor: ['Neck3'], replaceHead: true,
    size: 0.62, rot: [0, 0, 0], offset: [0, -0.06, 0.02],
    anims: { idle: ['Idle', 1], ability: ['Attack', 1.3] },
    power: 'Your punches become bites (+60% damage). Q: howl to scare small monsters.', stat: 'bite',
  },
  fish_tail: {
    slot: 'tail', name: 'Fish Tail', from: 'fish', bones: ['Spine2'], anchor: ['Spine2'],
    size: 0.95, rot: [0, Math.PI, 0], offset: [0, 0.05, -0.18],
    anims: { idle: ['Swim', 0.5], move: ['Swim', 1], swim: ['Swim', 2.2] },
    power: 'Swim fast and never tire in deep water.', stat: 'swim',
  },
  wasp_sting: {
    slot: 'tail', name: 'Wasp Stinger', from: 'wasp', bones: ['Abdomen'], anchor: ['Abdomen'],
    size: 0.8, rot: [0, 0, 0], offset: [0, 0.05, -0.12],
    anims: { idle: ['Wasp_Flying', 0.2], ability: ['Wasp_Attack', 1.6] },
    power: 'Punches poison: damage over time.', stat: 'poison',
  },
  wolf_tail: {
    slot: 'tail', name: 'Wolf Tail', from: 'wolf', bones: ['Tail1'], anchor: ['Tail1'],
    size: 0.75, rot: [0, 0, 0], offset: [0, 0.05, -0.12],
    anims: { idle: ['Idle', 1], move: ['Walk', 1.4], sprint: ['Gallop', 1.3] },
    power: 'Balance: +15% move speed, faster stamina regen.', stat: 'agile',
  },
};
Object.setPrototypeOf(PARTS, null);

// Tier bonuses: harvesting a part you own upgrades it (I → II → III).
export const TIER_NAMES = ['', 'I', 'II', 'III'];
export const partLabel = (id, tier) => `${PARTS[id].name} ${TIER_NAMES[tier] || ''}`.trim();
