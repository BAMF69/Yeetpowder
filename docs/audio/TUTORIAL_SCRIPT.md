# Rex tutorial lines per device

Recorded 2026-12-09 (A-0054). Voice, tags and format follow
`assets_src/voice/tutorial/rex-lines.json`. Button names are the default bindings.

| Line id | Keyboard and mouse (`.kbm`) | Gamepad (`.pad`) | Mobile (`.touch`) |
|---|---|---|---|
| pistol | Pea Pistol. Left-click to fire. Brace for the kick! | Pea Pistol. Press right trigger to fire. Brace for the kick! | Pea Pistol. Tap Fire to shoot. Brace for the kick! |
| pistol-aim | Hold right-click to aim and reduce kickback. Left-click to break this sign. | Hold left trigger to aim and reduce kickback. Press right trigger to break this sign. | Tap Aim to aim and reduce kickback. Tap Fire to break this sign. |
| launch | Stand in the yellow ring. Equip the Boomstick with 2 or the scroll wheel. Face away from the ledge and look down at the white dot. Left-click to launch backwards onto the ledge. | Stand in the yellow ring. Equip the Boomstick with the left or right bumper. Face away from the ledge and look down at the white dot. Press right trigger to launch backwards onto the ledge. | Stand in the yellow ring. Equip the Boomstick with the weapon picker. Face away from the ledge and look down at the white dot. Tap Fire to launch backwards onto the ledge. |
| dummy | Left-click to shoot the dummy off the ledge! | Press right trigger to shoot the dummy off the ledge! | Tap Fire to shoot the dummy off the ledge! |
| board_axe | Equip the Boomstick with 2 or the scroll wheel, then shoot this sign. | Equip the Boomstick with the left or right bumper, then shoot this sign. | Equip the Boomstick with the weapon picker, then shoot this sign. |
| equip-pea-pistol | Equip the Pea Pistol with 1 or the scroll wheel. | Equip the Pea Pistol with the left or right bumper. | Equip the Pea Pistol with the weapon picker. |
| equip-sakura | Equip the Sakura with 6 or the scroll wheel. | Equip the Sakura with the left or right bumper. | Equip the Sakura with the weapon picker. |
| equip-reaper | Equip the Reaper with 5 or the scroll wheel. | Equip the Reaper with the left or right bumper. | Equip the Reaper with the weapon picker. |
| equip-kaboomerax | Equip the Kaboomerax with 8 or the scroll wheel. | Equip the Kaboomerax with the left or right bumper. | Equip the Kaboomerax with the weapon picker. |
| heal | Press V to heal. Stay alive while the health pack takes effect. | Press Y to heal. Stay alive while the health pack takes effect. | Tap the plus button to heal. Stay alive while the health pack takes effect. |
| sakura-lunge | Sakura. Press F. Left-click during the swing to lunge. | Sakura. Press X. Press right trigger during the swing to lunge. | Sakura. Tap Slash. Tap Fire during the swing to lunge. |
| sakura-combo | Sakura combos. Chain two lunges. Press F, then Left-click during the swing. Repeat both right away. | Sakura combos. Chain two lunges. Press X, then Press right trigger during the swing. Repeat both right away. | Sakura combos. Chain two lunges. Tap Slash, then Tap Fire during the swing. Repeat both right away. |
| sakura-dash | Sakura dash. Hold F until the blade reverses. Left-click to chain up to six dashes. | Sakura dash. Hold X until the blade reverses. Press right trigger to chain up to six dashes. | Sakura dash. Hold Slash until the blade reverses. Tap Fire to chain up to six dashes. |
| sakura-ultra | Release F while dashing to unload your remaining ammo and perform an ULTRASLASH! | Release X while dashing to unload your remaining ammo and perform an ULTRASLASH! | Release Slash while dashing to unload your remaining ammo and perform an ULTRASLASH! |
| reaper-flip | Reaper's Kick. Look down. Left-click for a big backflip, then press F right after the shot for a Reap-slash. | Reaper's Kick. Look down. Press right trigger for a big backflip, then press X right after the shot for a Reap-slash. | Reaper's Kick. Look down. Tap Fire for a big backflip, then tap Slash right after the shot for a Reap-slash. |
| reaper-hook | Reaper. Hold F near the dummy to hook it. | Reaper. Hold X near the dummy to hook it. | Reaper. Hold Slash near the dummy to hook it. |
| reaper-drag | Reaper. Move to drag the dummy. Left-click while hooked to execute Yeetreap. | Reaper. Move to drag the dummy. Press right trigger while hooked to execute Yeetreap. | Reaper. Move to drag the dummy. Tap Fire while hooked to execute Yeetreap. |
| reaper-cartwheel | Reaper. Strafe with A and D. Left-click while moving sideways to cartwheel. | Reaper. Strafe with the left stick. Press right trigger while moving sideways to cartwheel. | Reaper. Strafe with the move stick. Tap Fire while moving sideways to cartwheel. |
| axe-rocket | Kaboomerax. Left-click from the hip to rocket jump. Right-click and left-click sends the rocket forward. | Kaboomerax. Press right trigger from the hip to rocket jump. Hold left trigger and fire to send the rocket forward. | Kaboomerax. Tap Fire from the hip to rocket jump. Aim and fire to send the rocket forward. |
| axe-grenade | Kaboomerax. Hold F. Left-click to surge forward and launch a grenade behind you. | Kaboomerax. Hold X. Press right trigger to surge forward and launch a grenade behind you. | Kaboomerax. Hold Slash. Tap Fire to surge forward and launch a grenade behind you. |
| axe-shake | (never plays) | (never plays) | Kaboomerax. Shake any direction for grenade flip. Tap Fire to rocket jump. |

`axe-shake` is touch-only and already recorded. The other 17 recorded lines name no buttons or are touch-only.

PlayStation pads have their own take (`.ps`) of the 8 lines that name X or Y, saying Square and Triangle. A pad of
unknown make plays the neutral take of those lines. A rebound strafe key plays the neutral cartwheel line.

New or changed line: edit `assets_src/voice/tutorial/rex-lines.json`, delete that id's WAV, get a yes on the credit
cost, run `python tools/audio/tutorial_tts.py --only <id>`, and add a new id to `data/tutorial_voice.json`.
