# ADR 0014: In-game text chat, filtered by the room

- **Status:** Accepted (BAMF69, 2026-12-16: wanted text chat with basic censorship of obscenities and personal
  information such as addresses and phone numbers; took the proposed defaults).

## Context
Rooms already carry voice. Text chat is public text between strangers, so it needs two protections from the start: no
obscenities, and no personal information a player (often a child or a streamer) might type without thinking.

## Decision
- One rule set, `src/net/chatFilter.ts` (word lists in `data/chat_filter.json`), run by `Room.say()` in the HOST of
  every room: the match server and the browser-hosted `PeerHost`. A sender's browser is never trusted to filter.
- Wire: client `{t:"chat", text}` (raw); server `{t:"chat", slot, name, text}` to every player and spectator, and
  `{t:"chatNote", text}` to the sender alone ("Slow down.", "Personal information was removed...").
  Sent as one-off messages, not in the 30-per-second snapshots.
- Receivers filter again (`incomingChat`): a room hosted in a modified browser cannot put unfiltered text on others' screens.
- Who talks: seated humans in online rooms. Spectators read only, bots never talk. No chat in offline play, local
  couch / split screen (same room) or TV-couch phones (controllers).
- Limits: 120 characters, a burst of 3 lines then one per 1.5 s, the same line twice within 10 s dropped
  (`CHAT` in chatFilter.ts).
- On by default; each player can turn it off (pause menu "Chat: On/Off", stored locally). Enter opens the box
  (T is push-to-talk), Esc cancels, a "Chat" chip on touch screens.

## Consequences
- The filter is basic: it catches common disguises, not every one, and a few ordinary phrases are hidden by mistake
  (listed in the file header). BAMF69 reviews `data/chat_filter.json` before public release.
- Not done: spectators do not see the feed yet (they receive the lines; the spectator view has no panel), no
  mute-one-player, no report button, no mention of chat in the Gamepad flow, names are not run through the word list.

## Addendum (2026-12-16): bots talk
BAMF69 asked for bots that chat like players: greetings ("glhf", "lets go") when play starts, "gg" at the end and
trash talk after a knockout ("pwned", "ez", "git gud"), sometimes with typos. `src/core/yeet/botChat.ts` (lines and
numbers in `data/bot_chat.json`) picks the lines, seeded; `Room` triggers them and `Room.takeChat()` hands due lines
to the host, which sends them like a human's line (match server, PeerHost, and the offline LocalParty). Bot lines go
through `filterChat` too. Pacing: a chance per event, a typing delay, a 12 s cooldown per bot, one line per 1.5 s
across the room, no line repeated while it is recent. Offline rooms now show the chat feed read-only (no box, no chip),
so solo players see the banter; split screens still have no chat.

