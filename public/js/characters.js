// Playable bodies. Each is a real rigged model; parts graft onto its bones.
// clips: avatar state → clip name in that model. sockets: where each slot attaches.
// hides: bone subtrees masked away when a part replaces them. hideMeshes: held props we drop.

const STITCH_CLIPS = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', jumpStart: 'Jump_Start', air: 'Jump_Loop',
  land: 'Jump_Land', punch: 'Punch_Jab', punch2: 'Punch_Cross', hit: 'Hit_Chest', death: 'Death01', swim: 'Swim_Fwd_Loop',
  swimIdle: 'Swim_Idle_Loop', rip: 'PickUp_Table', crouch: 'Crouch_Idle_Loop', dance: 'Dance_Loop', glide: 'Jump_Loop',
};
// Quaternius character rig (Orc, Demon, Bunny, Ninja, Astronaut share it)
const Q_CLIPS = {
  idle: 'Idle', walk: 'Walk', run: 'Run', sprint: 'Run', jumpStart: 'Jump', air: 'Jump_Idle', land: 'Jump_Land',
  punch: 'Punch', punch2: 'Punch', hit: 'HitReact', death: 'Death', swim: 'Walk', swimIdle: 'Idle', rip: 'Duck',
  crouch: 'Duck', dance: 'Wave', glide: 'Jump_Idle',
};
const Q_SOCKETS = { head: 'Head', back: 'Torso', legs: 'Hips', tail: 'Hips' };
const Q_HIDES = { head: ['Head'], legs: ['UpperLeg.L', 'UpperLeg.R', 'Foot.L', 'Foot.R'] };

export const CHARACTERS = [
  {
    id: 'stitch', name: 'Stitch', model: 'body', blurb: 'A mannequin with too many seams. Takes a graft well.',
    facing: Math.PI, height: 1.75, clips: STITCH_CLIPS,
    sockets: { head: 'DEF-head', back: 'DEF-spine.003', legs: 'DEF-hips', tail: 'DEF-hips' },
    hides: { head: ['DEF-head'], legs: ['DEF-thigh.L', 'DEF-thigh.R'] },
    colors: { M_Main: '#d6cdb3', M_Joints: '#3b3342' },
  },
  { id: 'orc', name: 'Grub', model: 'orc', blurb: 'An orc who lost an argument with a frog.', facing: 0, height: 1.7, clips: Q_CLIPS, sockets: Q_SOCKETS, hides: Q_HIDES, hideMeshes: ['Orc_Weapon'] },
  { id: 'demon', name: 'Smolder', model: 'demon', blurb: 'Small, blue, and furious about it.', facing: 0, height: 1.6, clips: Q_CLIPS, sockets: Q_SOCKETS, hides: Q_HIDES },
  { id: 'bunny', name: 'Clover', model: 'bunny', blurb: 'Ears first. Questions never.', facing: 0, height: 1.8, clips: Q_CLIPS, sockets: Q_SOCKETS, hides: Q_HIDES, hideMeshes: ['Carrot'] },
  { id: 'ninja', name: 'Hush', model: 'ninja', blurb: 'Very quiet. Very stitched.', facing: 0, height: 1.65, clips: Q_CLIPS, sockets: Q_SOCKETS, hides: Q_HIDES },
  { id: 'astronaut', name: 'Finn', model: 'astronaut', blurb: 'Crash-landed. Suit is mostly patches now.', facing: 0, height: 1.7, clips: Q_CLIPS, sockets: Q_SOCKETS, hides: Q_HIDES, hideMeshes: ['Pistol'] },
];
export const CHAR_IDS = CHARACTERS.map(c => c.id);
// old saves stored a skin index; everything maps to a valid character id
export const charOf = (id) => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];
