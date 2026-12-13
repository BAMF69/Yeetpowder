# ---------------------------------------------------------------------------
# soundboard_events.py
# Purpose : What each game sound event is for, in plain words, and its category, for the soundboard (BAMF69 2026-12-12:
#           "I'm confused about what some of the sounds are actually used for"). Read from the code that plays each event
#           (src/game/YeetWorld.ts, ArenaWorld.ts, gunSounds.ts, ...). An event missing here falls back to its caption.
# Authored: Written with Claude (Opus 5.5, claude-opus-5-5)
# ---------------------------------------------------------------------------

CATEGORIES = ["Gunshots", "Weapon handling", "Melee and hits", "Explosions", "Operator movement", "Operator effects",
              "Pickups and health", "Crowd", "Map ambience and props", "Interface", "Announcer", "Operator barks",
              "Tutorial narration", "Music", "Other"]

# Events that always play together: the base event -> what else you hear at the same moment
CO_EVENTS = {"brrt": ["wup"]}

E = {
    # Gunshots: the cartoon shot, with a real gun layer under some (data/audio_layers.json)
    "pea": ("Gunshots", "Pea Pistol shot. The pistol's file is pre-mixed with a real-gun layer."),
    "boom": ("Gunshots", "Boomstick (shotgun) shot. Pre-mixed with a real-gun layer."),
    "krak": ("Gunshots", "Spin Doctor (sniper) and Reaper shot, the cartoon crack on top. A real rifle layer (gun_sniper) plays under it."),
    "brrt": ("Gunshots", "Gatling Copter, each bullet: the cartoon 'brrt' on top. Most of what you hear when firing is the real rifle layer (gun_copter) plus the rotor chop (wup), which play at the same time."),
    "revolver": ("Gunshots", "Sakura revolver shot. A real revolver layer (gun_revolver) plays under it."),
    "gun_pistol": ("Gunshots", "Real-gun layer for the Pea Pistol (not triggered by any code: kept for re-mixing the pistol shot)."),
    "gun_shotgun": ("Gunshots", "Real-gun layer for the Boomstick (not triggered by any code: kept for re-mixing)."),
    "gun_sniper": ("Gunshots", "Real rifle layer under every Spin Doctor / Reaper shot (plays with krak)."),
    "gun_copter": ("Gunshots", "Real rifle layer under every Gatling bullet (plays with brrt). This is the loudest part of the Gatling sound."),
    "gun_revolver": ("Gunshots", "Real revolver layer under every Sakura shot (plays with revolver)."),
    "rocket_launch": ("Gunshots", "Rocket launcher firing."),
    "rocket_backblast": ("Gunshots", "Rocket launcher exhaust blast behind the shooter."),
    "lob": ("Gunshots", "Throws: grenade, rocket and axe throws, and dummies throwing."),
    # Weapon handling
    "reload": ("Weapon handling", "Generic reload start (Pea Pistol and anything without its own reload)."),
    "loaded": ("Weapon handling", "Generic 'reload finished' click."),
    "dry": ("Weapon handling", "Empty-gun click when you fire with no ammo."),
    "reload_shotgun": ("Weapon handling", "Boomstick reload start."), "loaded_shotgun": ("Weapon handling", "Boomstick reload finished."),
    "reload_sniper": ("Weapon handling", "Spin Doctor / Reaper reload start."), "loaded_sniper": ("Weapon handling", "Spin Doctor / Reaper reload finished."),
    "reload_copter": ("Weapon handling", "Gatling reload start."), "loaded_copter": ("Weapon handling", "Gatling reload finished."),
    "reload_revolver": ("Weapon handling", "Sakura revolver reload start."), "loaded_revolver": ("Weapon handling", "Sakura reload finished."),
    "spin_up": ("Weapon handling", "Gatling barrels spinning up when you start firing."),
    "spin_down": ("Weapon handling", "Gatling barrels winding down when you stop."),
    "casing": ("Weapon handling", "Shell casings dropping after shots."),
    "pin_pull": ("Weapon handling", "Grenade pin pulled."),
    "rocket_port_open": ("Weapon handling", "Rocket reload animation: port opens."),
    "rocket_round_seat": ("Weapon handling", "Rocket reload animation: rocket slides in."),
    "rocket_port_latch": ("Weapon handling", "Rocket reload animation: port latches."),
    "shotgun_break_open": ("Weapon handling", "Boomstick reload animation (sandbox): breaks open."),
    "shotgun_shell_seat": ("Weapon handling", "Boomstick reload animation (sandbox): shell in."),
    "shotgun_break_close": ("Weapon handling", "Boomstick reload animation (sandbox): snaps shut."),
    "axe_canister_loosen": ("Weapon handling", "Axe canister reload: unscrews."),
    "axe_canister_seat": ("Weapon handling", "Axe canister reload: seats."),
    "axe_canister_lock": ("Weapon handling", "Axe canister reload: locks."),
    "holster": ("Weapon handling", "New: putting a weapon away on switch."), "draw": ("Weapon handling", "New: drawing a weapon on switch."),
    "pump": ("Weapon handling", "New: Boomstick pump."),
    # Melee and hits
    "thwack": ("Melee and hits", "Your bullet hits an operator or dummy (hit-marker sound)."),
    "bonk": ("Melee and hits", "Shield bash hit, and operators bonking into each other or walls."),
    "swish": ("Melee and hits", "Melee swing that misses (blades, shield)."),
    "shing": ("Melee and hits", "Blade melee that hits."),
    "shield_block": ("Melee and hits", "Shield blocks a shot."),
    "ouch": ("Melee and hits", "You take a hit."),
    "splat": ("Melee and hits", "Eaten by the shark, and a dummy's paint ball popping."),
    "alert": ("Melee and hits", "Practice dummy takes aim at you (warning before it fires)."),
    # Explosions
    "kaboom": ("Explosions", "Big explosions: rockets, exploding drums and trucks, and the Gatling Copter crash-landing."),
    "grenade_blast": ("Explosions", "Grenade explosion."),
    "door_smash": ("Explosions", "A door smashed apart."),
    # Operator movement
    "whistle": ("Operator movement", "Slide whistle when an operator is YEETed (launched)."),
    "thud": ("Operator movement", "Hard landing, and ragdoll body hits."),
    "land": ("Operator movement", "New: normal landing."), "land_heavy": ("Operator movement", "New: heavy landing."),
    "jump": ("Operator movement", "New: jump."), "standup": ("Operator movement", "New: getting up after a knockdown."),
    "tumble": ("Operator movement", "Operator tumbling after a launch."),
    "wup": ("Operator movement", "Gatling Copter rotor chop, plays the whole time you fire the Gatling (flying)."),
    "step_sand": ("Operator movement", "Footsteps on sand."), "step_concrete": ("Operator movement", "Footsteps on concrete."),
    "step_metal": ("Operator movement", "Footsteps on metal."), "step_scrap": ("Operator movement", "New: footsteps on scrap."),
    "wind_fall": ("Operator movement", "New: wind while falling."), "swim": ("Operator movement", "New: swimming."),
    "splash": ("Operator movement", "New: falling into water."),
    # Operator effects
    "boing": ("Operator effects", "A dummy or operator is knocked out (with the crowd cheer)."),
    "ko": ("Operator effects", "Knocked out (you or another player)."),
    "popin": ("Operator effects", "Operator or dummy pops back in (respawn, operator step-in on the picker)."),
    "fizz": ("Operator effects", "Yeetpowder fizz on a launching shot (quieter on Pea Pistol and Boomstick)."),
    "sputter": ("Operator effects", "Gatling Copter overheats: OVERYEATED! engine sputter."),
    "shark_bite": ("Operator effects", "New: shark bite on Shark Island."),
    # Pickups and health
    "pickup": ("Pickups and health", "Picking up a gun."),
    "heal_start": ("Pickups and health", "Health pack opens."), "heal_tick": ("Pickups and health", "Healing over time."),
    "heal_done": ("Pickups and health", "Healing finished."), "low_health": ("Pickups and health", "Low-health warning."),
    # Crowd
    "crowd_cheer": ("Crowd", "Crowd cheers on a knockout."), "crowd_ooh": ("Crowd", "Crowd 'ooh' when you stay airborne a long time after a launch."),
    "crowd_aww": ("Crowd", "Crowd 'aww' when you get knocked out, bonked, or eaten by the shark."),
    # Map ambience and props
    "crane_beep": ("Map ambience and props", "Industrial map crane beeping."),
    "forklift_skid": ("Map ambience and props", "Industrial map forklift skidding."),
    "tank_whoosh": ("Map ambience and props", "Tank whooshing (map prop)."),
    # Interface
    "click": ("Interface", "Menu and button clicks."),
}


def info(event):
    """(category, usage) for a game event; announcer lines are vo_*."""
    if event in E:
        return E[event]
    if event.startswith("vo_"):
        return "Announcer", f"Announcer line ({event[3:].replace('_', ' ')})."
    if event.startswith("amb_"):
        return "Map ambience and props", "New: ambience loop for a map."
    return "Other", ""


# How the game repeats an event, so the board can play the mix you hear in a match ("in game" button), and the same mix
# with a candidate swapped in. Each scenario is a list of [event, start s, every s (0 = once), until s, db]. The event's
# layers (data/audio_layers.json), pitch and volume spread, cooldown and voice cap from data/audio_events.json apply as
# in src/shell/audioPlayer.ts. Rates from src/core/yeet/tuning.ts (weapon cooldowns) and gunSounds.ts (casings, spin).
SCENARIOS = {
    "brrt": ("Hold the Gatling trigger for 3 s", [["spin_up", 0, 0, 0, -6], ["brrt", 0, 0.06, 3, 0],
                                                    ["spin_down", 3.3, 0, 0, -6]]),
    "pea": ("Pea Pistol, 5 quick shots", [["pea", 0, 0.3, 1.3, 0], ["casing", 0.28, 0.3, 1.6, -8]]),
    "boom": ("Boomstick, both barrels", [["boom", 0, 0.75, 0.8, 0]]),
    "krak": ("Spin Doctor, 3 shots", [["krak", 0, 1.1, 2.3, 0], ["casing", 0.45, 1.1, 2.8, -7]]),
    "revolver": ("Sakura, 6 shots", [["revolver", 0, 0.2, 1.05, 0]]),
    "rocket_launch": ("Rocket shot", [["rocket_launch", 0, 0, 0, -3], ["rocket_backblast", 0, 0, 0, 0]]),
    "step_sand": ("Running on sand, 3 s", [["step_sand", 0, 0.32, 3, 0]]),
    "step_concrete": ("Running on concrete, 3 s", [["step_concrete", 0, 0.32, 3, 0]]),
    "step_metal": ("Running on metal, 3 s", [["step_metal", 0, 0.32, 3, 0]]),
    "heal_tick": ("Healing", [["heal_start", 0, 0, 0, 0], ["heal_tick", 0.4, 0.5, 2.4, 0], ["heal_done", 2.8, 0, 0, 0]]),
}
