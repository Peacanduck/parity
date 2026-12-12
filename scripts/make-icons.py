"""
Draws Parity's icons with Pillow: python scripts/make-icons.py [preview <file.png>]

The mark is a P whose bowl's lower stroke and an amber bar make an equals sign, because Parity prices every
issuer's token per real share so they can be compared like for like. Amber is the colour the app keeps for
"lowest price per share". Everything is drawn at 4x and scaled down for smooth edges.

Without arguments it writes the app's images, the notification icon, and the icon the API serves to wallets.
"""

import os
import sys

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES = os.path.join(ROOT, 'apps', 'mobile', 'assets', 'images')
API_ASSETS = os.path.join(ROOT, 'services', 'api', 'public')

NAVY = (12, 19, 31, 255)  # --background, dark
INK = (232, 238, 246, 255)  # --foreground, dark
AMBER = (245, 181, 61, 255)  # --warning, dark
WHITE = (255, 255, 255, 255)
CLEAR = (0, 0, 0, 0)
SS = 4  # supersampling

# Proportions of the mark, as fractions of its width.
STROKE = 0.2
BOWL = 0.68  # height of the bowl
GAP = 0.14  # between the bowl and the amber bar
TAIL = 0.22  # how far the stem runs below the amber bar
HEIGHT = BOWL + GAP + STROKE + TAIL


def mark(size, scale, ink, amber):
    """The P, centred on a transparent square of `size`, `scale` of the square wide."""
    width = size * scale
    t, bowl, gap = STROKE * width, BOWL * width, GAP * width
    left, top = (size - width) / 2, (size - HEIGHT * width) / 2
    layer = Image.new('RGBA', (size, size), CLEAR)
    draw = ImageDraw.Draw(layer)
    right_side = (False, True, True, False)
    draw.rounded_rectangle((left, top, left + width, top + bowl), radius=bowl / 2 - 1, fill=ink, corners=right_side)
    draw.rounded_rectangle(
        (left + t, top + t, left + width - t, top + bowl - t), radius=(bowl - 2 * t) / 2 - 1, fill=CLEAR,
        corners=right_side,
    )
    draw.rounded_rectangle(
        (left, top, left + t, top + HEIGHT * width), radius=t / 2 - 1, fill=ink, corners=(False, False, True, True)
    )
    bar_top = top + bowl + gap
    draw.rounded_rectangle((left + t + gap, bar_top, left + width, bar_top + t), radius=t / 2 - 1, fill=amber)
    return layer


def render(size, background, scale, ink, amber, rounded=0.0):
    big = size * SS
    image = Image.new('RGBA', (big, big), CLEAR)
    if background != CLEAR:
        ImageDraw.Draw(image).rounded_rectangle((0, 0, big - 1, big - 1), radius=big * rounded, fill=background)
    image.alpha_composite(mark(big, scale, ink, amber))
    return image.resize((size, size), Image.LANCZOS)


def solid(size, colour):
    return Image.new('RGBA', (size, size), colour)


# Launchers crop the adaptive icon to a circle 66/108 of its width. The mark's corners must stay inside it.
ADAPTIVE = 0.36


def outputs():
    return {
        # Full icon: Android 7 and older, and store listings.
        os.path.join(IMAGES, 'icon.png'): render(1024, NAVY, 0.42, INK, AMBER),
        os.path.join(IMAGES, 'android-icon-foreground.png'): render(512, CLEAR, ADAPTIVE, INK, AMBER),
        os.path.join(IMAGES, 'android-icon-background.png'): solid(512, NAVY),
        # Themed icons (Android 13+): the launcher tints this, so one colour on transparent.
        os.path.join(IMAGES, 'android-icon-monochrome.png'): render(432, CLEAR, ADAPTIVE, WHITE, WHITE),
        # Splash: drawn on the navy background set in app.json.
        os.path.join(IMAGES, 'splash-icon.png'): render(512, CLEAR, 0.62, INK, AMBER),
        os.path.join(IMAGES, 'favicon.png'): render(48, NAVY, 0.5, INK, AMBER, rounded=0.2),
        # Price alert notifications: Android draws only the shape, in white, so it must be one colour.
        os.path.join(IMAGES, 'notification-icon.png'): render(96, CLEAR, 0.62, WHITE, WHITE),
        # Wallets show this next to "Parity" when asking to connect or sign.
        os.path.join(API_ASSETS, 'icon.png'): render(256, NAVY, 0.44, INK, AMBER, rounded=0.22),
    }


def write_all():
    os.makedirs(API_ASSETS, exist_ok=True)
    for path, image in outputs().items():
        image.save(path, optimize=True)
        print(os.path.relpath(path, ROOT), image.size)


def preview(path):
    """One sheet: full icon, launcher icon, themed icon, notification icon, wallet icon."""
    tile = 300
    sheet = Image.new('RGBA', (tile * 5 + 60, tile + 40), (238, 241, 244, 255))
    adaptive = Image.alpha_composite(solid(512, NAVY), render(512, CLEAR, ADAPTIVE, INK, AMBER))
    pieces = [
        render(tile, NAVY, 0.42, INK, AMBER),
        circle(adaptive.resize((tile, tile), Image.LANCZOS)),
        circle(themed(render(tile, CLEAR, ADAPTIVE, WHITE, WHITE))),
        on_dark(render(96, CLEAR, 0.62, WHITE, WHITE), tile),
        render(tile, NAVY, 0.44, INK, AMBER, rounded=0.22),
    ]
    for i, piece in enumerate(pieces):
        sheet.alpha_composite(piece, (20 + i * (tile + 10), 20))
    sheet.save(path)
    print(path)


def circle(image):
    mask = Image.new('L', image.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, image.size[0] - 1, image.size[1] - 1), fill=255)
    out = Image.new('RGBA', image.size, CLEAR)
    out.paste(image, (0, 0), mask)
    return out


def themed(mono):
    """Roughly how Android 13 tints a themed icon: pale background, dark tinted mark."""
    background = solid(mono.size[0], (211, 227, 253, 255))
    background.paste(Image.new('RGBA', mono.size, (4, 30, 73, 255)), (0, 0), mono.split()[3])
    return background


def on_dark(icon, tile):
    background = solid(tile, (32, 33, 36, 255))
    background.alpha_composite(icon, ((tile - icon.size[0]) // 2, (tile - icon.size[1]) // 2))
    return background


if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[1] == 'preview':
        preview(sys.argv[2])
    else:
        write_all()
