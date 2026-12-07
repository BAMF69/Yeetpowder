# contact sheet with real frame numbers: python tools/film/sheet.py <shot> <step used at capture> [from] [cols]
import glob, os, sys
from PIL import Image, ImageDraw
shot, step = sys.argv[1], int(sys.argv[2]); start = int(sys.argv[3]) if len(sys.argv) > 3 else 0
cols = int(sys.argv[4]) if len(sys.argv) > 4 else 5
src = shot if os.path.isdir(shot) else f"captures/trailer/{shot}"  # a take name, or any folder of frames
fs = [f for f in sorted(glob.glob(f"{src}/f_*.jpg")) if int(f[-9:-4]) * step >= start]
w, h = 384, 216
im = Image.new("RGB", (cols * w, ((len(fs) + cols - 1) // cols) * h)); d = ImageDraw.Draw(im)
for i, f in enumerate(fs):
    x, y = (i % cols) * w, (i // cols) * h
    im.paste(Image.open(f).resize((w, h)), (x, y)); d.text((x + 5, y + 200), str(int(f[-9:-4]) * step), fill=(255, 0, 0))
im.save(f"{src}.png")
