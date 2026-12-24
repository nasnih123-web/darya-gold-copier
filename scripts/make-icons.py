"""Own icons for DaryaGold Smart Copier (navy tile, turquoise copy glyph). Run: python3 scripts/make-icons.py"""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "extensions", "shared", "icons")
os.makedirs(OUT, exist_ok=True)
for size in (16, 32, 48, 128):
    S = size * 8
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=(13, 24, 48, 255))
    w = int(S * 0.075)
    teal = (34, 211, 197, 255)
    # back card
    d.rounded_rectangle([int(S * .22), int(S * .20), int(S * .62), int(S * .60)], radius=int(S * .07), outline=(90, 120, 170, 255), width=w)
    # front card
    d.rounded_rectangle([int(S * .38), int(S * .38), int(S * .78), int(S * .78)], radius=int(S * .07), fill=(13, 24, 48, 255), outline=teal, width=w)
    # arrow inside front card
    cx, cy = S * .58, S * .58
    d.line([(cx - S * .1, cy), (cx + S * .08, cy)], fill=teal, width=w)
    d.polygon([(cx + S * .11, cy), (cx + S * .03, cy - S * .07), (cx + S * .03, cy + S * .07)], fill=teal)
    im.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, f"icon-{size}.png"))
print("ok")
