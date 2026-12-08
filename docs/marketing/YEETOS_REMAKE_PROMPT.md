# Handoff prompt: remake the Yeetos ad in a semi-realistic cel-shaded style, with ammo for puffs

> Written 2026-12-08. Paste the block below into a session that can generate images (BAMF69's imagegen agent, or Claude Code
> with an image tool). The cloud session that made the flat version cannot generate images: it only draws vector art in
> HTML and renders it with Chromium. Current flat version: `docs/marketing/assets/yeetos-ad-4x5.png` (and `-square`,
> `-vertical`), sources `yeetos-ad-*.src.html`.

```
Task: remake the "Yeetos" parody product-warning ad for the Yeetpowder game (developer: BAMF69, use that name). Repo:
claude/exciting-heisenberg-muxg98 (git fetch origin, git lfs pull). Read CLAUDE.md, docs/marketing/CAMPAIGN.md (section 2,
the "Warning: Contains Yeetpowder" voice) and look at docs/marketing/assets/yeetos-ad-4x5.png. That is the layout and copy to
keep; the art style and the puffs change.

NEW LOOK
- Style: semi-realistic cel shading. Realistic proportions and materials (foil-film snack bag with crinkles, crimped
  top and bottom seals, real reflections), drawn with clean dark ink outlines, 3 to 4 flat shading steps, hard-edged
  highlights and a rim light in hot pink. Think game key art, not a flat vector sticker and not a photo.
- Palette and mood: gunmetal bag, hot pink (#ff2fa6) powder and flash, cream (#f6ecd6) type, dark scratched metal
  background. Same brand look as docs/marketing/assets/title.png and loading-key-art.png.
- The puffs become AMMO. Replace the pink bead clusters with snack-puffs shaped like ammunition: shotgun shells, bullets
  and brass casings with a puffy, crunchy, pink-powder-dusted surface, so each reads as a "bullet-shaped snack".
  A few spilling out of the bag, a few flying past in a pink powder burst. Keep it cartoon-safe: no real-gun details beyond
  generic shells and bullets, no blood, no people, no weapons being pointed at anything.
- The bag still reads YEETOS, with "CRUNCHY FLIGHT PUFFS" (consider "CRUNCHY AMMO PUFFS" and show both options), a
  "40% PINKER" sticker, "EXTRA HOT YEETPOWDER" and "NET WT 1 LAUNCH".

COPY (keep exactly)
- Top: "NEW! EXTRA PINK!" and "THE SNACK THAT KICKS BACK".
- Warning label across the bottom: "WARNING" then "Contains yeetpowder. Side effects include flight, wall bonks, and
  regret." and small: "Not a real snack. It's a boomer shooter physics game. Play free: yeetpowder.com".
- Generated image text is often wrong: generate the art WITHOUT text where possible and set all the text in code or an editor
  with the bundled fonts (Black Ops One, Saira Stencil One, Teko in src/shell/fonts/, all OFL). Check every letter.

HARD LIMITS (legal and platform)
- Do NOT copy Cheetos or any real brand: no orange-and-yellow bag, no Cheetos-style script logo, no cheetah mascot, no
  copy of their bag layout. The bag is an original Yeetpowder design that only shares generic snack-bag conventions.
- No real people, no real names, no player names or room codes, no other brand logos.
- It must stay clearly fiction and clearly a game ad (the "Not a real snack ... game" line stays).

DELIVERABLES (PNG, write into docs/marketing/assets/, keep the old flat files)
- yeetos-ad-cel-4x5.png 1080x1350 (Instagram, X)
- yeetos-ad-cel-square.png 1080x1080
- yeetos-ad-cel-vertical.png 1080x1920 (Reels, TikTok, Shorts: keep key text inside the middle, about 250 px clear at the
  top and 320 px at the bottom)
- Save the best prompt and the model/tool used next to them in a short yeetos-ad-cel.md.

PROCESS
1. Make 3 quick style tests of the bag alone first (cel shading strength, ammo puff shape). Show me them and wait for my pick.
2. Build the full ad at 4:5, show it, wait for my yes, then make the square and vertical.
3. Look at every image yourself first (letters, shell shapes, outlines) before showing it.
4. Log the images in docs/ASSET_LOG.md (new rows: AI-assisted art, tool, date, owner BAMF69, "marketing only, not in the
   game build"). The AI-generated art needs the AI label on X (Typefully "made with AI"), Instagram, TikTok and YouTube.
5. Commit and push to the branch. Never post or schedule anything: posting is a separate step I approve.

Also open from the campaign: Vinish credit (CC BY 4.0) before any X post with those title videos; A-0008 and A-0009
placeholders; the X account display name reads "Yeetpower".
Keep answers short. Say what you did not verify.
```
