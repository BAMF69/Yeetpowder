# ---------------------------------------------------------------------------
# social_pack.py
# Purpose : Assembles the social media pack from the captures: 1280x720 stills, two composites (phone beside the TV,
#           operator lineup) and short clips as MP4 and GIF.
# Usage   : python tools/film/social_pack.py   writes captures/social/pack/ and yeetpowder_social_pack.zip beside it
# Notes   : Needs the takes (capture.mjs with socialShots.mjs, and the reel's copter_tp) and the app screens
#           (screens.mjs, menus.mjs). Frame numbers below were picked by eye from those takes. ffmpeg on PATH.
# Authored: Written with Claude (Sonnet 5.5, claude-sonnet-5-5)
# ---------------------------------------------------------------------------
import os
import shutil
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = "captures/social/pack"
TAKES, SCREENS, REEL = "captures/social/takes", "captures/social/screens", "captures/film/v3"
SIZE = (1280, 720)

STILLS = {
    "01_launch_boomstick": f"{TAKES}/launch/f_00024.jpg",
    "02_launch_rocket_jump": f"{TAKES}/rocket_jump/f_00020.jpg",
    "03_launch_gatling_copter": f"{REEL}/copter_tp/f_00095.jpg",
    "04_fail_wall_bonk": f"{TAKES}/bonk_fp/f_00042.jpg",
    "05_fail_coliseum_tumble": f"{TAKES}/tumble/f_00042.jpg",
    "06a_fail_shark_incoming": f"{TAKES}/shark/f_00088.jpg",
    "06b_fail_shark_leap": f"{TAKES}/shark/f_00138.jpg",
    "07a_hud_hero": f"{TAKES}/hud/f_00018.jpg",
    "07b_hud_knockout_feed": f"{TAKES}/hud/f_00060.jpg",
    "08_couch_4_player": f"{SCREENS}/couch_2.png",
    "10a_yeet_of_the_match": f"{SCREENS}/yotm.png",
    "10b_winner": f"{SCREENS}/replay_wins.png",
    "11_operator_picker": f"{SCREENS}/picker.png",
    "13_operator_viking": f"{SCREENS}/op_samurai-titan.png",
    "13_operator_alien": f"{SCREENS}/op_alien-t-pose.png",
    "13_operator_robot": f"{SCREENS}/op_t-pose-robot.png",
    "13_operator_ninja": f"{SCREENS}/op_ninja.png",
    "13_operator_samurai": f"{SCREENS}/op_samurai-warrior.png",
    "14a_title_burst": f"{SCREENS}/burst_2.png",
    "14b_title": f"{SCREENS}/title_press.png",
    "15_join_over_live_match": f"{SCREENS}/join_29.png",
    "16_main_menu": f"{SCREENS}/menu.png",
}
# name: (frames folder, first, last)
CLIPS = {
    "launch_boomstick": (f"{TAKES}/launch", 6, 105),
    "launch_rocket_jump": (f"{TAKES}/rocket_jump", 0, 41),
    "launch_gatling_copter": (f"{REEL}/copter_tp", 0, 149),
    "fail_wall_bonk": (f"{TAKES}/bonk_fp", 6, 89),
    "fail_coliseum_tumble": (f"{TAKES}/tumble", 4, 133),
    "fail_shark": (f"{TAKES}/shark", 54, 173),
}


def font(px):
    return ImageFont.truetype("C:/Windows/Fonts/impact.ttf", px)


def fit(path):
    return Image.open(path).convert("RGB").resize(SIZE, Image.LANCZOS)


def rounded(im, radius):
    mask = Image.new("L", im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, *im.size), radius, fill=255)
    return mask


def device(canvas, screen, box, bezel, radius):
    """A screen in a plain dark frame with a drop shadow, at box = (x, y, w, h)."""
    x, y, w, h = box
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((x - bezel, y - bezel + 14, x + w + bezel, y + h + bezel + 14), radius, fill=(0, 0, 0, 170))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(14)))
    ImageDraw.Draw(canvas).rounded_rectangle((x - bezel, y - bezel, x + w + bezel, y + h + bezel), radius, fill=(18, 18, 20, 255), outline=(90, 90, 96, 255), width=2)
    inner = screen.resize((w, h), Image.LANCZOS)
    canvas.paste(inner, (x, y), rounded(inner, max(2, radius - bezel)))


def phone_and_tv():
    back = fit(f"{SCREENS}/burst_4.png").filter(ImageFilter.GaussianBlur(6)).convert("RGBA")
    device(back, Image.open(f"{SCREENS}/tv_match_0.png").convert("RGB"), (60, 70, 940, 529), 16, 22)
    ImageDraw.Draw(back).rectangle((470, 615, 590, 640), fill=(18, 18, 20, 255))
    ImageDraw.Draw(back).rounded_rectangle((380, 638, 680, 652), 7, fill=(40, 40, 44, 255))
    phone = Image.open(f"{SCREENS}/phone.png").convert("RGB")
    device(back, phone, (760, 450, 470, round(470 * phone.height / phone.width)), 14, 36)
    return back.convert("RGB")


def lineup():
    cast = [("samurai-titan", "VIKING"), ("alien-t-pose", "ALIEN"), ("t-pose-robot", "ROBOT"), ("samurai-warrior", "SAMURAI"), ("ninja", "NINJA")]
    out = Image.new("RGB", SIZE)
    for i, (op, name) in enumerate(cast):
        src = Image.open(f"{SCREENS}/op_{op}.png").convert("RGB")
        k = src.width / 1280
        column = src.crop((round(540 * k), round(75 * k), round(740 * k), round(500 * k)))
        out.paste(column.resize((256, 544), Image.LANCZOS), (i * 256, 60))
        d = ImageDraw.Draw(out)
        d.text((i * 256 + 128, 650), name, font=font(40), anchor="mm", fill=(243, 228, 200), stroke_width=3, stroke_fill=(160, 20, 90))
        if i:
            d.line((i * 256, 60, i * 256, 604), fill=(255, 46, 136), width=3)
    return out


def encode(name, folder, first, last):
    with tempfile.TemporaryDirectory() as tmp:
        for n, i in enumerate(range(first, last + 1)):
            fit(f"{folder}/f_{i:05d}.jpg").save(f"{tmp}/{n:05d}.png", compress_level=1)
        source = ["-framerate", "60", "-i", f"{tmp}/%05d.png"]
        subprocess.run(["ffmpeg", "-y", "-v", "error", *source, "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
                        "-movflags", "+faststart", f"{OUT}/clips/{name}.mp4"], check=True)
    gif(name)


def gif(name):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", f"{OUT}/clips/{name}.mp4", "-vf",
                    "fps=20,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
                    "-loop", "0", f"{OUT}/gifs/{name}.gif"], check=True)


def main():
    shutil.rmtree(OUT, ignore_errors=True)
    for sub in ("stills", "clips", "gifs"):
        os.makedirs(f"{OUT}/{sub}")
    for name, path in STILLS.items():
        fit(path).save(f"{OUT}/stills/{name}.png")
    phone_and_tv().save(f"{OUT}/stills/09_phone_and_tv.png")
    lineup().save(f"{OUT}/stills/12_operator_lineup.png")
    for name, clip in CLIPS.items():
        encode(name, *clip)
    # the title burst, from the recorded video: from just before the blast until the wordmark has settled
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", os.environ.get("TITLE_AT", "4.4"), "-i", f"{SCREENS}/title.webm", "-t", "4.8",
                    "-r", "30", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-an", f"{OUT}/clips/title_burst.mp4"], check=True)
    gif("title_burst")
    shutil.make_archive("captures/social/yeetpowder_social_pack", "zip", OUT)


if __name__ == "__main__":
    main()

# ---------------------------------------------------------------------------
# end of social_pack.py
# ---------------------------------------------------------------------------
