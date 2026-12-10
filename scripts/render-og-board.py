"""Render web/public/og-board.png, the link preview image for shared board links.

Usage: python3 scripts/render-og-board.py   (needs Pillow and the Inter font)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "public" / "og-board.png"
FONT_DIR = Path("/usr/share/fonts/opentype/inter")
W, H = 1200, 630
S = 2  # render at 2x, then downsample for smooth edges

BG = (11, 18, 32)
PANEL = (19, 28, 47)
PANEL2 = (24, 35, 58)
LINE = (44, 60, 92)
TEXT = (232, 237, 246)
MUTED = (141, 154, 177)
GREEN = (34, 197, 94)
GREEN_DARK = (13, 42, 26)
GREEN_LINE = (29, 92, 55)
GREEN_TEXT = (134, 239, 172)


def font(weight, size):
    return ImageFont.truetype(str(FONT_DIR / f"Inter-{weight}.otf"), size * S)


def rr(d, box, r, fill, outline=None, width=1):
    x0, y0, x1, y1 = box
    d.rounded_rectangle((x0 * S, y0 * S, x1 * S, y1 * S), r * S, fill=fill, outline=outline, width=width * S)


img = Image.new("RGB", (W * S, H * S), BG)

# soft green glow behind the board
glow = Image.new("RGB", img.size, BG)
gd = ImageDraw.Draw(glow)
gd.ellipse((700 * S, 60 * S, 1240 * S, 600 * S), fill=(18, 64, 40))
glow = glow.filter(ImageFilter.GaussianBlur(120 * S))
img = Image.blend(img, glow, 0.9)
d = ImageDraw.Draw(img)

# brand
icon = Image.open(ROOT / "web" / "public" / "icon-512.png").convert("RGBA").resize((64 * S, 64 * S), Image.LANCZOS)
img.paste(icon, (64 * S, 58 * S), icon)
d.text((146 * S, 70 * S), "GotSquares", font=font("Bold", 34), fill=TEXT)

# pill
rr(d, (64, 158, 284, 200), 21, GREEN_DARK, GREEN_LINE, 2)
d.text((86 * S, 168 * S), "YOU'RE INVITED", font=font("ExtraBold", 19), fill=GREEN_TEXT)

# headline and sub
d.text((62 * S, 222 * S), "Grab a square.", font=font("ExtraBold", 74), fill=TEXT)
sub = font("Regular", 28)
d.text((64 * S, 330 * S), "Tap the link, pick your squares", font=sub, fill=MUTED)
d.text((64 * S, 368 * S), "and type your name. No app needed.", font=sub, fill=MUTED)
d.text((64 * S, 538 * S), "gotsquares.com", font=font("Bold", 26), fill=GREEN)

# board
bx, by, cell, gap = 700, 110, 64, 7
rr(d, (bx - 22, by - 22, bx + 6 * (cell + gap) + 14, by + 6 * (cell + gap) + 14), 22, PANEL, LINE, 2)
names = [
    ["Mike", "", "Tony", "", "Dana"],
    ["", "Ray", "", "Kelly", ""],
    ["Nina", "", "+", "", "Sam"],
    ["", "Priya", "", "Rob", ""],
    ["Jess", "", "Lena", "", ""],
]
qfont = font("ExtraBold", 25)
nfont = font("SemiBold", 15)
pfont = font("Bold", 40)
for i in range(5):
    x = bx + (i + 1) * (cell + gap)
    rr(d, (x, by, x + cell, by + cell), 12, PANEL2, LINE, 2)
    d.text(((x + cell / 2) * S, (by + cell / 2) * S), "?", font=qfont, fill=MUTED, anchor="mm")
    y = by + (i + 1) * (cell + gap)
    rr(d, (bx, y, bx + cell, y + cell), 12, PANEL2, LINE, 2)
    d.text(((bx + cell / 2) * S, (y + cell / 2) * S), "?", font=qfont, fill=MUTED, anchor="mm")
for r in range(5):
    for c in range(5):
        x = bx + (c + 1) * (cell + gap)
        y = by + (r + 1) * (cell + gap)
        n = names[r][c]
        if n == "+":
            rr(d, (x, y, x + cell, y + cell), 12, GREEN, GREEN, 2)
            d.text(((x + cell / 2) * S, (y + cell / 2 - 2) * S), "+", font=pfont, fill=(5, 46, 22), anchor="mm")
        elif n:
            rr(d, (x, y, x + cell, y + cell), 12, PANEL2, LINE, 2)
            d.text(((x + cell / 2) * S, (y + cell / 2) * S), n, font=nfont, fill=(203, 213, 225), anchor="mm")
        else:
            rr(d, (x, y, x + cell, y + cell), 12, BG, LINE, 2)
            d.text(((x + cell / 2) * S, (y + cell / 2 - 2) * S), "+", font=font("Medium", 26), fill=(70, 86, 116), anchor="mm")

img.resize((W, H), Image.LANCZOS).save(OUT, optimize=True)
print(f"wrote {OUT.relative_to(ROOT)}")
