STARFALL
A space shooter I made with HTML canvas and plain JavaScript.
No libraries, no build step. Just open index.html or serve the folder.

HOW TO PLAY
  Move    WASD / arrows, or the mouse, or drag on touch screens
  Fire    hold Space or mouse button (auto-fire on mobile)
  Focus   hold Shift - move slower, more precise
  Bomb    B key or the BOMB button on mobile
  Pause   P or Esc
  Mute    M
  A gamepad works too: stick or d-pad to steer, A / RT fire,
  B bomb, Start pause.

  On mobile there are two steering styles, DRAG and FOLLOW.
  You can switch on the start screen.

RUN SETUP (start screen)
  Mode       Endless, Daily (same seeded run all day, with a
             share button at game over), Boss Rush (a boss
             every wave), Sprint (3 minutes, score attack)
  Difficulty Rookie, Veteran, Insane (Insane: no bomb, but the
             combo climbs twice as fast; score pays x2.5)
  Weapon     Cannon, Spread or Homing - see below
  Your picks are saved between sessions.

WEAPONS
  Cannon  straight bolts. Gun levels add shots (see below).
  Spread  a fan of short-range pellets, more at higher levels.
  Homing  missiles that steer onto the nearest enemy.
  Every weapon has an evolved form with new art and more power.
  Evolution is a permanent unlock in the Hangar (800 salvage
  per weapon), not something you earn mid-run.

SCORING
  Every enemy has a base score. Kills build a combo multiplier
  (up to x8) as long as you keep killing - if about 2.5 seconds
  pass with no kill, the combo resets.
  Flying close past enemy bullets (graze) gives points too.
  At game over you get a rank: S, A, B, C or D.
  Best score is saved in the browser (localStorage).

BOMB
  Charges up from kills and grazes. When full, press B to clear
  every enemy bullet on screen and damage everything.
  Against a boss the damage is capped so you cant skip the fight.
  The bomb bay upgrade lets you store more than one charge.

POWERUPS
  Dropped by enemies sometimes, bosses always drop one.
  H  heal 25 HP
  W  weapon up (max level 3). At level 3 it gives OVERCHARGE
     (piercing laser bolts) for 10 seconds instead.
  S  shield, 8 seconds
  R  rapid fire, 10 seconds
  D  a drone that follows you and shoots (max 2)
  +1 extra life (rare)

  Weapon levels: 1 = single shot, 2 = twin shots,
  3 = three shots, the middle one pierces.

ENEMIES
  basic, fast, tank - the normal ones
  diver     waits, then dives at you
  sniper    stays at the top, fires aimed bursts of 3
  splitter  breaks into 2 fast enemies when it dies
  minelayer drops mines that explode when you get close
  carrier   big ship (wave 7 onwards), launches small drones
            and shoots big fireballs. Leaves after 40 seconds.
  Some enemies have shields. Enemies also come in formations:
  V shape, snake, line, pincer, escort, dive squad.

BOSSES
  Every 3rd wave. Three of them, they rotate:
  WARDEN - fans and rings of bullets
  LANCER - aimed bursts and charge attacks
  HIVE   - spawns minis, fires homing missiles
  At half health a boss enrages and gets faster.
  Every time a boss comes back it is one tier stronger.

WAVES AND SECTORS
  Each wave has a theme with a different enemy mix.
  The background sector changes every 3 waves (8 sectors).
  The last four sectors have hazards:
    Singularity - a black hole that pulls your ship and bends
                  enemy bullets toward it
    The Belt    - telegraphed meteor storms
    Solar Storm - flares that speed up enemy bullets
    Derelict    - laser gates with one gap to slip through
  Asteroids float around from wave 2, they block your shots.
  Big ones split into small ones when destroyed.
  All scenery is drawn from the model art in sprites/ - the
  sector planet, one galaxy, and the moon drifting by as a
  small distant planet. Nothing is code-drawn.

HANGAR
  Kills also give Salvage. Salvage is saved between runs and
  buys ships, upgrades and finishes in the Hangar (button on
  the start screen).
  5 ships: Vanguard (free), Dart 600, Bulwark 1200,
  Phantom 3000, Lance 1800.
  Each ship has different hull/speed/fire rate and its own bullet.
  5 upgrade tracks, 7 levels each: hull, cannon damage,
  fire rate, speed, bomb bay.
  Enemy hulls and damage grow with every wave, so the stock
  ship stops being enough around wave 9-10 - the Hangar is
  how you keep up.
  Weapon evolution unlocks live here too (800 salvage each).
  Finishes (ship skins): Stock, Crimson 400, Gold 700, Void 1000.
  They also change the engine trail colour.

MISSIONS
  8 long-term goals on the Missions screen (total kills, bosses,
  grazes, best wave and more). Each pays salvage once, and the
  progress is saved between runs.

FILES
  index.html - page, HUD and menus
  style.css  - styling
  game.js    - the whole game
  sprites/   - the model art: ships, enemies, bullets, planets.
               Scenery is only ever drawn from this art.

NOTES
  Add ?debug to the URL to get window.__sf in the console,
  I used that for testing.
