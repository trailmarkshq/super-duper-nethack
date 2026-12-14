# Sound packs

A sound pack gives Super-duper NetHack its sounds: a folder of audio files and a `pack.json` that says which file
plays for which sound. The game has a base pack (the air, the tap, the attack); a pack can replace any of those
and add any sound NetHack itself names: a door crashing open, a squeaky board, "You hear the footsteps of a guard
on patrol". Cover as few or as many as you like. Anything a pack leaves out falls back to the base pack, and then to
the tap or to silence.

> Status (December 2026): the game already receives every sound NetHack names (patch 0043); the pack loader that
> plays them comes next. This format is the plan for it, version 1, and may still change.

## What's here

- **EVENTS.md**: every sound a pack can cover, with when it happens and an example message. Made from NetHack's
  source by `game/scripts/sound-events.mjs`; run it again after NetHack changes.
- **template/pack.json**: all of them as empty slots. Copy the `template` folder, rename it, and fill in what you
  cover.

## The folder

```
my-pack/
  pack.json
  door_open.ogg
  door_open-2.ogg
  steps/stone-1.ogg
  ...
```

Files can be `.ogg`, `.mp3`, `.wav` or `.flac`, mono or stereo, any sample rate. Paths in `pack.json` are relative to
the folder.

## pack.json

```json
{
  "format": 1,
  "name": "Wet Stone",
  "author": "Someone",
  "license": "CC-BY-4.0",
  "credits": [
    { "file": "door_open.ogg", "title": "Old door", "author": "Someone", "source": "https://...", "license": "CC0" }
  ],
  "sounds": {
    "door_open": { "files": ["door_open.ogg", "door_open-2.ogg"], "gain_db": -2 },
    "tap.stone": { "files": ["steps/stone-1.ogg", "steps/stone-2.ogg", "steps/stone-3.ogg"] }
  }
}
```

- **files**: one or more. Several are played in turn, a little off pitch each time, so a sound doesn't repeat itself.
- **gain_db**: louder or quieter than the pack's level, in dB.
- Keys starting with `_` are notes and are ignored. Delete the slots you don't fill.

## How the game plays them

- **Level.** Each file is measured and played at the game's level for that kind of sound, so you don't need to match
  loudness by hand. Trim silence at the start of a file: the sound starts when the file does.
- **Where.** The game places the sound (left or right, near or far, through a wall) and adds the room's reverb. Give it
  dry, close recordings with no reverb of their own.
- **Quiet.** The game is meant to be hushed. The most frequent sounds (`tap.*`) must be the smallest. Long, busy or
  musical sounds wear thin fast.
- **The air** (`air.dungeon`, `air.gehennom`) is a bed under everything: even, at least 15 seconds, no events. The
  dungeon's air is played in stretches from anywhere in the file, crossfaded, so it never loops audibly.
- **Nothing gives anything away.** The game plays a sound only when NetHack names one, and only when the hero can
  hear it. A pack can't add information the game hides.

## Licences

Every file in a pack needs a licence that allows it to be shared with the game, and an entry in `credits`:

- CC0 (public domain): fine, credit appreciated.
- CC-BY: fine, with the credit filled in.
- CC-BY-NC or anything "non-commercial": not for a pack that's sold.
- Generated sounds (for example ElevenLabs): check that the service's terms allow commercial use, and say so in the
  pack's description; Steam asks for an AI disclosure.

NetHack is under the NetHack General Public License. A pack holds only audio files and this list of NetHack's sound
names, not NetHack's code.
