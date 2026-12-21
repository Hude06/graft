# GRAFT

*Hunt it. Cook it. Serve it. Eat the leftovers.*

An open-world cooking game for the browser, with one shared online world (or solo). You are a chef on an island full of monsters, and you run the Gut Hut, an open-air diner next to camp.

- **Day:** hunt monsters and butcher them for meat. Pick berries, mushrooms and wild veg (carrots, potatoes, onions, tomatoes, lettuce). Carry it all home in your sack, open the fridge and unpack it (click an item, or Q for everything).
- **Night:** ring the dinner bell. Customers sit down and their orders appear as tickets along the top of the screen. Serving one goes like this:
  1. Open the fridge: the camera zooms in, the doors open, and the shelves show what you really have (meat up top, veg in the crisper). The panel lists orders first; take the ingredients with a click or keys 1–9. It also shows what you're one ingredient short of, and where to get it.
  2. Put them on the grill, pot or chopping board and **hold E** to cook. Cooking only progresses while you stay at the station.
  3. Plate the dish (this needs a clean plate) and carry it to their table.
  4. They eat, pay, leave a star review, and leave a dirty plate behind. Take it to the sink and hold E to wash it.
  5. If something is out of stock (you burned the last one, or someone asked for a monster you haven't hunted), serve them something else at half price, or hold E at their table to apologise. Customers who wait too long walk out and leave a 1★ review. Your rating changes how busy the next night is.
- **You are what you eat:** eat a monster dish yourself and you grow that monster's part. Frog legs let you leap cliffs, bat wings let you glide, a fish tail lets you cross deep water, and stag antlers smash boulders. Each of the four shrine hearts needs a different body to reach. Collect all four to open the Maw, then kill the Maw Wyrm and eat its wings.

## Run

Play online at **https://apps.judemakes.dev/graft/**, or locally:

```
npm install
npm start          # http://localhost:3000  (PORT env to change)
```

`node scripts/build.mjs` writes `dist/site` (static files that work from any subfolder) and `dist/app` (the relay on its own).

## Controls

| Key | Action |
| --- | --- |
| WASD | move |
| Mouse | look |
| Space | jump · hold for leg/wing powers |
| Shift | sprint |
| C | roll (dodge: brief invulnerability) |
| Click | punch |
| Q / right-click | head power (tongue, howl, charge, stone) · eat the plate you're holding |
| / | chat (Enter sends, Esc closes). Mute someone from the pause menu; turn chat off in settings |
| E | pick veg · open the fridge · put food on a station · plate · serve · bus plates · ring the bell |
| E (hold) | butcher a corpse · cook / stir / chop · wash dishes · apologise to a customer |
| Tab | inventory: your sack and grown parts (wear them, roast and eat food by a fire) |
| M | map · fast travel between lit bonfires |
| Esc | pause / settings / invite link |

## Co-op

**Play online** → you land in the shared world with everyone else who's on. No codes. A world holds 8 chefs; when it's full the next player starts another, and newcomers always fill the busiest world first. The longest-present player's browser runs the creature AI and their Gut Hut is the one everyone cooks in; if they leave, the next player takes over. A host whose tab is hidden for 15 s steps out (hidden tabs freeze the world) and rejoins when they come back. **Play solo** → the same game, offline. Progress is saved per player in `localStorage`.

If your connection drops, the game rejoins the same world by itself (or the busiest one, if yours closed).

### Security

The relay is the only part strangers can reach, so it trusts nothing:

- It only passes on known message types. Players can't fake server messages (`welcome`, `left`…), and world and kitchen updates are only accepted from the world's host.
- Every connection has a message and byte budget. Floods are dropped, then disconnected. Messages over 32 KB close the socket.
- It limits total connections, connections per address, and worlds.
- Chat is built by the server, never passed on as sent. It strips control, invisible and direction-flip characters and stacked accents, cuts messages to 120 characters, masks slurs, and attaches the sender's real name. It allows a burst of 3 messages, then one every 1.5 s; spammers are paused for a minute. The game shows chat as plain text only, and players can mute each other.
- Connections from other websites are refused (origin check). A socket that hasn't joined a world after 10 s is closed.
- Names are cleaned on the server to letters, digits and `. _ - '`, max 14 characters.

The browser checks everything again. Ids must be real recipes, items, parts or creatures, numbers must be finite and in range, and any text that reaches the page is escaped. A modified host can't inject HTML or crash your game. The page ships with a strict Content-Security-Policy (only our own files; the import map is allowed by its hash), and the font is self-hosted, so nothing loads from third parties.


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

Every monster can be butchered. Eat the same part's dish again to level it up (I → II → III).

## Kitchen

| Station | Dishes |
| --- | --- |
| Grill (hold E to cook) | burgers, frog legs & fries, fish & chips, skewers, wings, roast potatoes, onion rings, the Wyrm Wing Feast |
| Pot (hold E to stir) | soups and stews (mushroom, carrot, wobble jelly, jowl stew, antler broth, rock candy…) |
| Chopping board (hold E to chop) | garden salad, berry bowl. Never burns. |
| Sink (hold E to wash) | dirty plates → clean plates |

Grill and pot dishes burn if you leave them sitting after they're done. Monster dishes need veg on the side (e.g. Frog Legs + Potato), so every trip is a hunt plus a forage. There are 21 recipes, all listed on the menu board. Veg dishes heal you when you eat them. Upgrades add tables, a second grill and pot, more plates, a bigger sack, hotter burners, nicer lanterns (more patience) and fancy plates (higher prices).

## Chefs

Four chefs: Sir Loin, Brisket, Saffron and Pepper. Each wears an apron in their own colour, a toque in the kitchen and a bush hat out in the wild. Every part grows on every chef. Customers are the same cast without the whites.

## Tech

- three.js 0.169 (served from `node_modules`) with a custom pixel renderer: a low-res render target, depth outlines, Bayer dithering, and a 38-colour OKLab palette.
- Toon shading, with every material snapped to the palette.
- Grown parts are real creature limbs: the skinned mesh is split by bone weights, and the part keeps playing the creature's own animations.
- The restaurant is host-authoritative: friends send requests and get snapshots back.
- Node static server plus a `ws` relay (`server/server.js`). In production nginx serves the files and the relay runs in a locked-down systemd sandbox: no outbound connections, no other programs, and it sees only its own code.
- Synthesised sound and generative music (WebAudio). There are no audio files.

## Credits

- Creatures, nature, ruins, berry bush and mushroom: [Quaternius](https://quaternius.com) (CC0), via poly.pizza.
- Chefs: KayKit "Adventurers" character pack by [Kay Lousberg](https://kaylousberg.com) (CC0).
- Kitchen, ingredients and dishes: KayKit "Restaurant Bits" by Kay Lousberg (CC0), via poly.pizza.
- Font: Pixelify Sans (OFL).
