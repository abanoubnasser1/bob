"""Draws the installer's pictures from Bob's own art: python scripts/make-installer-art.py (needs Pillow)"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parent.parent
bob = Image.open(root / "assets/bob.png").convert("RGBA")
noga = Image.open(root / "assets/noga.png").convert("RGBA")
font = str(root / "assets/fonts/PixelAE-Bold.ttf")

# Welcome and finish pages: 164 x 314
im = Image.new("RGB", (164, 314), "#1d1a2e")
d = ImageDraw.Draw(im)
for x, y, c in ((20, 96, 0), (140, 20, 1), (118, 92, 0), (60, 12, 1), (150, 150, 1), (10, 160, 0), (88, 108, 1), (152, 70, 0)):
    d.rectangle((x, y, x + 1, y + 1), fill=("#bdb6d4", "#ffcb47")[c])
d.text((14, 26), "Bob", font=ImageFont.truetype(font, 30), fill="#ffcb47")
d.text((14, 62), "and", font=ImageFont.truetype(font, 15), fill="#f4efe6")
d.text((46, 54), "Noga", font=ImageFont.truetype(font, 30), fill="#ff9ec7")
n = noga.resize((72, 72), Image.LANCZOS)
b = bob.resize((112, 112), Image.LANCZOS)
im.paste(n, (88, 126), n)
im.paste(b, (8, 182), b)
d.rectangle((0, 294, 164, 314), fill="#9c6a3c")
d.rectangle((0, 294, 164, 296), fill="#c08a52")
im.save(root / "build/installerSidebar.bmp")
im.save(root / "build/uninstallerSidebar.bmp")

# The strip on top of the other pages: 150 x 57, drawn on the right
im = Image.new("RGB", (150, 57), "#1d1a2e")
b = bob.resize((48, 48), Image.LANCZOS)
im.paste(b, (96, 5), b)
im.save(root / "build/installerHeader.bmp")
