# Sounds a pack can cover

Made by `game/scripts/sound-events.mjs` from NetHack's source; don't edit by hand. 176 of NetHack's own sounds are
played somewhere in the game, plus 12 of ours and 6 instruments. Cover as few or as many as you like: anything a pack
leaves out falls back to the base pack, then to the tap or to silence. See README.md for the pack format.

Keys: NetHack's sounds use NetHack's own names (`door_open`, from `se_door_open` in include/seffects.h). Ours have a dot
(`tap.stone`). Instruments are `notes.<instrument>`.

## Ours

| key | when |
|---|---|
| `air.dungeon` | Always: the air of the dungeon, under everything. Long, even, no events in it (it's woven: played in stretches from anywhere in the file, crossfaded). Not on Dlvl 1-2 (the kept top levels have none); light on 3-4, darker deeper. |
| `air.gehennom` | Always, in Gehennom instead of air.dungeon. Played whole, as a loop. |
| `tap.stone` | The hero steps onto a square of dressed stone (a room's floor). One per square walked. The most frequent sound in the game: make it tiny. |
| `tap.dirt` | A step in a corridor (packed earth). |
| `tap.wood` | A step in a doorway (the sill). |
| `tap.cobble` | A step on Minetown's cobbles. |
| `tap.rubble` | A step in the Gnomish Mines. |
| `tap.gravel` | A step in Sokoban. |
| `tap.ice` | A step on ice. |
| `tap.act` | Any other command that takes time and has no sound of its own (search, pick up, eat, quaff, wield, wait...). One per command, even when it lasts several turns. |
| `tap.lev` | The same while levitating or flying: nothing underfoot. |
| `strike` | The hero's attack: every melee blow, hit or miss, at the moment it lands. |

## Instruments

The hero plays notes: the key is `notes.<instrument>`, and the game passes the notes (A to G, e.g. "CCC" or an
improvisation). Give one file per note (`A`...`G`), or one file the game pitches.

| key | played on |
|---|---|
| `notes.flute` | wooden flute, magic flute |
| `notes.french_horn` | tooled horn, frost horn, fire horn |
| `notes.trumpet` | bugle |
| `notes.orchestral_harp` | wooden harp, magic harp |
| `notes.tinkle_bell` | bell, Bell of Opening |
| `notes.taiko_drum` | leather drum, drum of earthquake |

## NetHack's sounds

"Volume" is what NetHack asks for there (1-100; 100 is close and loud). "Example" is the message printed next to the
call, when there is one (… is a name filled in). A sound is only played when the hero can hear (never when Deaf).

| key | places | volume | where (source) | example |
|---|---|---|---|---|
| `air_crackles` | 1 | 60 | mcastu | The air crackles around …. |
| `alarm` | 2 | 100, 80 | do, shk | An alarm sounds! |
| `angry_drone` | 2 | 100, varies | sounds | You hear an angry drone. |
| `angry_snakes` | 1 | 100 | mthrowu | The iron bars are dissolved! |
| `angry_voice` | 1 | 75 | shk | You hear an angry voice: |
| `applause` | 1 | 40 | mon | You hear the studio audience applaud! |
| `avian_screak` | 1 | varies | sounds |  |
| `bang_weapon_side` | 1 | 100 | dig | Bang!  You hit with the broad side of …! |
| `bars_clink` | 1 | varies | mthrowu |  |
| `bars_clonk` | 1 | varies | mthrowu |  |
| `bars_flapp` | 1 | varies | mthrowu |  |
| `bars_whang` | 1 | varies | mthrowu |  |
| `bars_whap` | 1 | varies | mthrowu |  |
| `bees` | 1 | 100 | sounds | You hear bees in your …bonnet! |
| `blast` | 1 | 75 | explode | You hear a blast. |
| `boing` | 2 | 40 | muse | Boing! |
| `bolt_of_lightning` | 1 | 80 | mcastu | A bolt of lightning strikes down at you from above! |
| `bone_rattle` | 1 | 60 | sounds | … rattles noisily. |
| `boomerang_klonk` | 1 | 75 | zap | Klonk! |
| `boulder_drop` | 1 | 100 | do | You hear a boulder …. |
| `bovine_bellow` | 1 | varies | sounds |  |
| `bovine_moo` | 1 | 80 | sounds |  |
| `bubble_rising` | 1 | 50 | fountain | A large bubble rises to the surface and pops. |
| `bugle_playing_reveille` | 1 | 100 | muse | You hear a bugle playing reveille! |
| `buzz` | 1 | varies | sounds |  |
| `canine_howl` | 2 | varies, 50 | sounds, were | … throws back … head and lets out a blood curdling …! |
| `canine_whine` | 1 | varies | sounds |  |
| `canine_yelp` | 1 | varies | sounds |  |
| `chain_shatters` | 1 | 25 | explode | The chain shatters! |
| `chains_rattling_gears_turning` | 1 | 75 | dbridge | You hear chains rattling and gears turning. |
| `chirp` | 1 | 60 | sounds |  |
| `clank` | 1 | 50 | worn | … can no longer hold … shield! |
| `clanking_pipe` | 1 | 50 | fountain | You hear clanking from the pipes... |
| `clash` | 1 | 40 | dig | Clash! |
| `cockatrice_hiss` | 1 | 50 | uhitm | You hear hissing. |
| `cough` | 1 | 100 | mthrowu | You hear a cough. |
| `courtly_conversation` | 1 | 30 | sounds |  |
| `cracking_sound` | 1 | 100 | worn | … breaks out of … armor! |
| `crackling_of_hellfire` | 1 | 35 | apply | You hear the crackling of hellfire. |
| `crash_door` | 2 | 40 | dokick | Crash!  … a secret door! |
| `crash_throne_destroyed` | 1 | 60 | dokick | CRASH!  You destroy it. |
| `crash_through_floor` | 1 | 100 | muse | You hear … crash through the …. |
| `crashing_boulder` | 1 | 100 | do | You hear a CRASH! beneath you. |
| `crashing_rock` | 2 | 100, 75 | dig | Crash!  The ceiling collapses around you! |
| `crashing_sound` | 1 | 100 | lock | You hear a crashing sound. |
| `croc_bellow` | 1 | varies | sounds |  |
| `crumbling_sound` | 1 | 75 | zap | The boulder falls apart. |
| `crunching_sound` | 1 | 50 | mon | You hear a crunching sound. |
| `crushing_sound` | 2 | 100, 75 | dbridge | You hear a crushing sound. |
| `deafening_roar_atmospheric` | 1 | 100 | trap | You hear a deafening roar! |
| `destroy_web` | 1 | 30 | ball | The web is destroyed! |
| `distant_thunder` | 1 | 40 | mon | You hear the rumble of distant thunder... |
| `divine_music` | 1 | 50 | pray | You hear a divine music... |
| `door_crash_open` | 1 | 50 | monmove | … smashes down a door. |
| `door_open` | 1 | 100 | monmove | … opens a door. |
| `door_unlock_and_open` | 1 | 50 | monmove | … unlocks and opens a door. |
| `drain_noises` | 1 | 50 | do | You hear loud noises coming from the drain. |
| `dry_throat_rattle` | 1 | 50 | mthrowu | You hear a dry rattle nearby. |
| `egg_cracking` | 1 | 25 | dokick | You hear a muffled …. |
| `egg_splatting` | 1 | 25 | dokick | You hear a muffled …. |
| `elephant_trumpet` | 1 | 60 | sounds |  |
| `equine_neigh` | 1 | 60 | sounds |  |
| `equine_whicker` | 1 | 60 | sounds |  |
| `equine_whinny` | 1 | 60 | sounds |  |
| `explosion` | 1 | 75 | lock | You hear a … explosion. |
| `faint_chime` | 1 | 30 | spell | You hear a faint chime... |
| `faint_sloshing` | 1 | 25 | mkobj | You hear a faint sloshing sound. |
| `faint_splashing` | 1 | 35 | apply | You hear faint splashing. |
| `feline_meow` | 1 | 80 | sounds |  |
| `feline_mew` | 1 | 60 | sounds |  |
| `feline_purr` | 1 | 40 | sounds |  |
| `feline_yelp` | 1 | varies | sounds |  |
| `feline_yowl` | 1 | 80 | sounds |  |
| `furious_bubbling` | 2 | 20 | fountain | The fountain bubbles furiously for a moment, then calms. |
| `gear_turn` | 1 | 50 | music | You hear N tumbler… click and N gear… turn. |
| `gears_turning_chains_rattling` | 1 | 100 | dbridge | You hear gears turning and chains rattling. |
| `glass_crashing` | 1 | 25 | dokick | You hear a muffled …. |
| `glass_shattering` | 1 | 25 | dokick | You hear a muffled …. |
| `groan` | 1 | 60 | sounds |  |
| `groans_and_moans` | 1 | 25 | do | You hear groans and moans everywhere. |
| `growl` | 1 | varies | sounds |  |
| `grunt` | 1 | 60 | sounds |  |
| `guards_footsteps` | 1 | 30 | sounds | You hear the footsteps of a guard on patrol. |
| `gurgle` | 1 | 60 | sounds |  |
| `gushing_sound` | 1 | 100 | dokick | You hear a gushing sound. |
| `heart_beat` | 1 | 100 | apply | You hear your heart beat. |
| `hiss` | 1 | 80 | sounds |  |
| `hollow_sound` | 1 | 100 | apply | You hear door |
| `horn_being_played` | 1 | 50 | muse | You hear a horn being played …. |
| `iron_ball_hits_you` | 1 | 25 | ball | The iron ball smacks into you! |
| `item_tumble_downwards` | 1 | 50 | do | You hear … tumble downwards. |
| `jabberwock_burble` | 1 | 60 | sounds |  |
| `kaablamm_of_mine` | 1 | 80 | trap | KAABLAMM!!!  … …… off! |
| `kaboom` | 1 | 80 | trap | KABOOM!!  … was booby-trapped! |
| `kaboom_boom_boom` | 1 | 80 | timeout | Kaboom!!!  Boom!!  Boom!! |
| `kaboom_door_explodes` | 1 | 75 | lock | KABOOM!!  You see a door explode. |
| `kadoom_boulder_falls_in` | 1 | 60 | dig | KADOOM!  The boulder falls in! |
| `kerplunk_boulder_gone` | 1 | 40 | hack | Kerplunk!  You no longer feel …. |
| `kick_door_it_crashes_open` | 1 | 50 | dokick | As you kick the door, it crashes open! |
| `kick_door_it_shatters` | 1 | 50 | dokick | As you kick the door, it shatters to pieces! |
| `klick` | 1 | 50 | lock | Klick! |
| `klunk` | 1 | 50 | lock | Klunk! |
| `klunk_pipe` | 1 | 60 | dokick | Klunk!  The pipes vibrate noisily. |
| `laughter` | 2 | 60, 40 | sounds, uhitm | You hear laughter. |
| `loud_click` | 1 | 100 | trap | You hear a loud click! |
| `loud_crash` | 2 | 100, 80 | dbridge, trap | The drawbridge disintegrates! |
| `loud_pop` | 2 | 50 | fountain | A large bubble rises to the surface and pops. |
| `loud_splash` | 1 | 100 | dbridge | The portcullis of the drawbridge falls into the …! |
| `low_buzzing` | 1 | 30 | sounds | You hear a low buzzing. |
| `low_hum` | 1 | 100 | trap | You hear a low hum. |
| `maniacal_laughter` | 1 | 50 | read | You hear … …. |
| `masticating_sound` | 1 | 50 | mon | You hear a masticating sound. |
| `mon_chugging_potion` | 1 | 25 | muse | You hear a chugging sound. |
| `monster_behind_boulder` | 1 | 50 | hack | You hear a monster behind …. |
| `mutter_imprecations` | 1 | 50 | shk | … mutters imprecations against shoplifters. |
| `mutter_incantation` | 1 | 100 | shk | You hear someone muttering an incantation. |
| `orc_grunt` | 1 | 60 | sounds |  |
| `potion_crash_and_break` | 2 | 60 | potion | Crash! |
| `ring_in_drain` | 1 | 50 | do | You hear the ring bouncing down the drainpipe. |
| `ripping_sound` | 1 | 100 | worn | … … tears apart! |
| `snarl` | 2 | varies | sounds |  |
| `roar` | 3 | varies, 100, 60 | sounds, trap | You hear the roaring of an angry bear! |
| `rumbling` | 1 | 60 | trap | You hear rumbling …. |
| `rushing_wind_noise` | 1 | 60 | mhitu | You hear a … nearby. |
| `rustling_paper` | 1 | 50 | apply | You hear the pages make an unpleasant … sound. |
| `sad_wailing` | 2 | 50, 60 | read, sounds | You hear … …. |
| `sceptor_pounding` | 1 | 100 | sounds |  |
| `scratching` | 1 | 50 | do | You hear scratching noises. |
| `scream` | 2 | 50, varies | music, sounds | You hear a scream! |
| `sewer_song` | 1 | 100 | fountain | You hear snatches of song from among the sewers... |
| `shriek` | 1 | 60 | sounds |  |
| `shrill_whistle` | 3 | 50, 80, 100 | apply, mon | You feel rushing air tickle your …. |
| `sinister_laughter` | 1 | 100 | eat | You hear sinister laughter as you fall asleep... |
| `sizzling` | 1 | 100 | do | You hear a… splash. |
| `slurping_sound` | 1 | 30 | mon | You hear a slurping sound. |
| `smashing_and_crushing` | 1 | 75 | dbridge | You hear smashing and crushing. |
| `snakes_hissing` | 1 | 75 | fountain | You hear … hissing! |
| `soft_click` | 1 | 30 | trap | You hear a soft click. |
| `soft_crackling` | 2 | 100, 30 | zap | The … freezes for a moment. |
| `someone_bowling` | 1 | 60 | trap | You hear someone bowling. |
| `someone_searching` | 1 | 30 | sounds | You hear someone searching. |
| `someone_summoning` | 1 | 100 | mcastu | You hear someone summoning something, and … …. |
| `someone_yells` | 1 | 75 | monmove | You hear someone yell: |
| `splash` | 4 | 100, 50 | dbridge, do, dothrow, mthrowu | You hear a splash. |
| `splat_egg` | 1 | 35 | mthrowu | Splat!  … is hit with … egg! |
| `squawk` | 1 | 80 | sounds |  |
| `squeak` | 1 | 80 | sounds |  |
| `squeak_A` | 1 | varies | trap |  |
| `squeak_B` | 1 | varies | trap |  |
| `squeak_B_flat` | 1 | varies | trap |  |
| `squeak_C` | 1 | varies | trap |  |
| `squeak_D` | 1 | varies | trap |  |
| `squeak_D_flat` | 1 | varies | trap |  |
| `squeak_E` | 1 | varies | trap |  |
| `squeak_E_flat` | 1 | varies | trap |  |
| `squeak_F` | 1 | varies | trap |  |
| `squeak_F_sharp` | 1 | varies | trap |  |
| `squeak_G` | 1 | varies | trap |  |
| `squeak_G_sharp` | 1 | varies | trap |  |
| `squeal` | 2 | varies | sounds |  |
| `squelch` | 1 | 30 | sit | Squelch! |
| `stone_breaking` | 1 | 100 | explode | You hear stone breaking. |
| `stone_crumbling` | 1 | 100 | explode | You hear stone crumbling. |
| `swoosh` | 1 | 25 | lock | You hear a swoosh. |
| `sword_blade_rings` | 1 | 100 | apply | Shkinng! |
| `thud` | 1 | 50 | worn | … armor falls around …! |
| `thump` | 1 | 50 | music | You hear a thump. |
| `thunderclap` | 1 | 100 | pray | You hear a nearby thunderclap. |
| `tumbler_click` | 2 | 50 | music | You hear N tumbler… click and N gear… turn. |
| `typing_noise` | 1 | 100 | apply | You hear a faint typing noise. |
| `wail` | 1 | varies | sounds |  |
| `wailing_of_the_banshee` | 1 | 75 | hack | the wailing of the Banshee... |
| `wall_of_force` | 1 | 65 | apply | A wall of force smashes down around you! |
| `yelp` | 1 | varies | sounds |  |
| `zap` | 1 | 100 | muse | You hear a … zap. |
| `zap_then_explosion` | 1 | 100 | muse | You hear a zap and an explosion …. |

## Named but never played

These are in NetHack's list but no code plays them (yet). A pack can leave them out.

`board_squeak`, `board_squeaks_loudly`, `canine_bark`, `canine_growl`, `canine_yip`, `canine_yowl`, `chant`, `clanging_sound`, `crackling`, `crash`, `crash_something_broke`, `crashed_ceiling`, `feline_yip`, `iron_ball_dragging_you`, `lid_slams_open_falls_shut`, `paranoid_confirmation`, `rumbling_of_earth`, `screech`, `sharp_crack`, `snake_rattle`, `splat_from_engulf`
