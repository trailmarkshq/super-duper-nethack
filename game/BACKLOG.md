# Backlog

Ideas agreed as worth doing but not yet started (2026-11-20). Every idea keeps the house rules: the juice
comes from the world (light, weight, motion), and nothing on screen tells you more than NetHack does.
The bigger ones need a conversation of their own before they're built.

## Sound (parked 2026-11-22, off by default)

Built and then parked: `web/sound.js`, test page `web/sound.html`. It's off by default and can be turned on in Look → Sound
or with F8. The verdict after a long pass: the fountain, the room tone, the footsteps and the zoom work, but overall the
soundscape is disruptive.

What we learnt, to start from next time:
- **The aim is right:** a dungeon where everything tries to whisper, so as not to wake the evil out of sight or anger
  the gods. It should be almost scary how quiet it is, and loud acts (a kick, the sink) are transgressions followed by
  silence. Pulling that off is the hard part.
- **Synthesis works for air, not for things.** The room tone, steps and slow fountain bubbles landed. Blows read as wood
  or metal, a pour read as the ocean, pure tones read as "bleep bloop". Foley (flesh, doors, water) wants recordings.
- **Every sound needs individual attention, and only the user can hear it.** Next time, start from a short list ranked
  by how often each sound occurs, pick candidates by ear on one rating page, treat silence as an answer, and judge only
  a fully covered slice of play.
- **Change only what's asked.** The fountain landed when it was the first version made slower, which was the
  user's first suggestion.
- **A second take with CC0 recordings** (2026-11-23) replaced most of the synthesis and was parked too. The files are in
  `web/sounds/` (with `CREDITS.txt`) and the picker is `web/cc0.html`; git ignores both, so they exist only locally.
- **Restart point:** a "whisper" set of only the room, the steps and the fountain. Add one sound at a time and keep it
  only if the game feels better with it than without.

Still to do eventually: NetHack 5.0's own sound hooks (`sndprocs.h`, ~350 `se_*` effects) through a "sdnethack" soundlib
patch, which covers everything below.

- **"You hear…" messages as real sounds.** A fountain bubbling, coins counted, a guard's footsteps, a door
  far away. NetHack never says where a sound comes from, so it isn't panned: distant, muffled, slightly
  wrong. That's dread.
- **Squeaky boards play their note.** NetHack names it ("squeaks loudly in D flat").
- **Instruments that play real notes, and the Castle drawbridge tune.** You hear the tumblers click and
  the gears turn.
- **The basics:** a lamp hiss that sputters with the flame; footsteps by surface (Sokoban gravel, Minetown
  cobbles, splashes at fountains); a low drone per branch that matches its air. The
  Minetown temple is the one warm tone.

## Ideas parked

- **The frame grows with the world** (user, 2026-11-22, "maybe later"): elements of the game living at the screen's
  edges, e.g. vines creeping in from the sides on the green upper levels.

## Showpiece moments

- **Traps as physical things, once discovered.** (2026-11-24: pit, spiked pit, hole, trap door and web are built, `web/traps.js`; every other floor trap is a sunk piece of floor, the user's idea, in four sorts, kept small and plain; firing moments wait on the user's verdict.) A trap door opening onto the dark, a bear trap snapping on
  the leg, a rust trap's spray, a falling rock with dust, a teleport trap's shimmer. Today a trap is only
  its `^` glyph on the floor.
- **Engravings in the floor.** Elbereth scratched in the dust and smudged as you fight. Only text the hero
  has read is shown.
- **Being swallowed.** (2026-11-24: built, `web/swallow.js`, one generic wall in two stuffs; the user's verdict is pending.) A natural cinematic moment: the camera closes into a dark, wet inside.
- **The Planes and the big set pieces:** Medusa's sea mist, the Castle, Juiblex's swamp, the Astral Plane.
  Few players get there, so they'd be staged in wizard mode for the promo video.

## On hold

- **The killcam.** Built and working, switched off with `KILLCAM` in `world3d.js` (2026-11-20): the user
  isn't sure they love it. When on, the last two moves are replayed after you die, under "Moments earlier"
  (`tape.js` records what the renderer drew). It was first 7 s with a slow, swinging camera ("a bit much"),
  then cut to two moves with the camera near the normal view. If it comes back, try it as something you ask
  for (a button on the postcard) rather than something that plays every time.

## Sharing

- **Photo mode.** (2026-11-25: built and approved, `web/photo.js`.) Left out: a shot through a doorway
  (a wall has no outer face until it's been seen from that side), double exposures, reflections.

## Comedy props (deadpan)

- The Tourist's expensive camera with a real blinding flash.
- A cream pie in the face.
- The rubber chicken.
- Sitting on a throne.

## Deliberately not doing

- **Visibly rotting corpses.** NetHack doesn't tell you a corpse's age, so showing it would break
  information parity.
