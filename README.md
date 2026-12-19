# GRAFT

*Rip it off. Stitch it on.*

An open-world creature-grafting game for the browser, with online co-op for up to 4 players. You are a stitched mannequin on a small island. Kill a monster, rip a part off its body, and graft it onto yours: frog legs to leap cliffs, bat wings to glide, a fish tail to cross deep water, stag antlers to smash boulders. Each of the four shrine hearts needs a different body to reach. Collect all four to open the Maw, then kill the Maw Wyrm and take its wings.

## Run

```
npm install
npm start          # http://localhost:3000  (PORT env to change)
```

## Controls

| Key | Action |
| --- | --- |
| WASD | move |
| Mouse | look |
| Space | jump · hold for leg/wing powers |
| Shift | sprint |
| Click | punch |
| Q / right-click | head power (tongue, howl, charge, stone) |
| E (hold) | rip a part off a body · interact |
| Tab | graft screen (swap parts) |
| M | map · fast travel between lit bonfires |
| Esc | pause / settings / invite link |

## Co-op

Play with friends → Host gives a 4-letter code and a `/?room=CODE` invite link. Up to 4 players. The host's browser runs the creature AI; if the host leaves, another player takes over. Progress is saved per player in `localStorage`.

## Parts

| Slot | Part | Power |
| --- | --- | --- |
| Head | Frog Head | tongue grapple |
| Head | Wolf Head | bite damage, howl scares small monsters |
| Head | Stag Antlers | charge, smashes boulders |
| Head | Stone Skull | 30% less damage; Q turns you to stone for a moment |
| Back | Bat Wings | glide |
| Back | Wasp Wings | 3 air flutters |
| Back | Dragon Wings | real flight (boss drop) |
| Legs | Frog Legs | charged super-leap |
| Legs | Spider Legs | walk up cliffs |
| Legs | Wolf Legs | fast sprint |
| Legs | Slime Blob | bounce; falls spring you back up |
| Tail | Fish Tail | fast swimming, no drowning |
| Tail | Wasp Sting | poison punches |
| Tail | Wolf Tail | stamina regen |

Every monster can be ripped. Rip the same part again to level it up (I → II → III). Corpses you can still rip glint gold.

## Bodies

Pick one of six characters for a new body, or in the Play With Friends panel (you can switch there without losing progress). They are Stitch (the mannequin), Grub (orc), Smolder (demon), Clover (bunny), Hush (ninja) and Finn (astronaut). Every part grafts onto every body.

## Tech

- three.js 0.169 (served from `node_modules`) with a custom pixel renderer: a low-res render target, depth outlines, Bayer dithering, and a 38-colour OKLab palette.
- Toon shading, with every material snapped to the palette.
- Limb ripping splits a creature's skinned mesh by bone weights. The ripped part keeps playing the creature's own animations.
- Node static server plus a `ws` relay (`server/server.js`).
- Synthesised sound and generative music (WebAudio). There are no audio files.

## Credits

- Creatures, nature and ruins: [Quaternius](https://quaternius.com) (CC0), via poly.pizza.
- Stitch: "Animated Base Character" by Quaternius (CC-BY 3.0), via poly.pizza.
- Grub, Smolder, Clover, Hush, Finn: Quaternius (CC0), via poly.pizza.
- Font: Pixelify Sans (OFL).
