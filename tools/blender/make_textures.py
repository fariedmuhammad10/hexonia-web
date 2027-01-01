"""
Generates crisp, anti-aliased 512x512 Hexonia-style chibi face textures
for planar-front UV projection in Blender 5.3 -> glTF (.glb).
Back-of-head vertices sample pixel (10, 10) which is pure uniform base skin tone.
"""
import os
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "textures")
os.makedirs(OUT_DIR, exist_ok=True)
S = 256


def draw_chibi_face(
    filename,
    skin=(251, 215, 183),
    brow=(56, 36, 26),
    eye=(17, 24, 39),
    iris=(56, 118, 200),
    blush=(244, 134, 152),
    mouth=(138, 72, 62),
    fierce=False,
    mask_color=None,
    mystic_glow=None,
    beard_color=None,
):
    # Supersample 2x for buttery anti-aliasing
    W = S * 2
    img = Image.new("RGBA", (W, W), skin + (255,))
    d = ImageDraw.Draw(img, "RGBA")

    # Subtle radial warm shading on cheeks/forehead (keep corners pure base skin for back-of-head UV!)
    cx, cy = W // 2, int(W * 0.54)

    # Soft rosy cheeks
    if not mask_color:
        cheeks = Image.new("RGBA", (W, W), (0, 0, 0, 0))
        cd = ImageDraw.Draw(cheeks, "RGBA")
        for sx in (-1, 1):
            bx = cx + sx * 205
            by = cy + 68
            cd.ellipse((bx - 64, by - 36, bx + 64, by + 36), fill=blush + (115,))
        cheeks = cheeks.filter(ImageFilter.GaussianBlur(18))
        img = Image.alpha_composite(img, cheeks)
        d = ImageDraw.Draw(img, "RGBA")

    # Optional mystical forehead emblem (Oracle / Priest / Priestess)
    if mystic_glow:
        mx, my = cx, cy - 165
        d.polygon(
            [(mx, my - 38), (mx + 26, my), (mx, my + 38), (mx - 26, my)],
            fill=mystic_glow + (235,),
        )
        d.ellipse((mx - 10, my - 10, mx + 10, my + 10), fill=(255, 255, 255, 240))

    # Eyes (chunky glossy Hexonia chibi ovals!)
    for sx in (-1, 1):
        ex = cx + sx * 132
        ey = cy - 10
        rx, ry = 54, 66

        # Subtle upper eyelid shadow
        d.ellipse((ex - rx - 6, ey - ry - 8, ex + rx + 6, ey + ry + 2), fill=(30, 20, 18, 45))

        if mystic_glow and not mask_color:
            # Radiant glowing eyes
            d.ellipse((ex - rx, ey - ry, ex + rx, ey + ry), fill=eye + (255,))
            d.ellipse((ex - rx + 12, ey - ry + 18, ex + rx - 12, ey + ry - 10), fill=mystic_glow + (220,))
            d.ellipse((ex - 18, ey - 32, ex + 8, ey - 6), fill=(255, 255, 255, 255))
        else:
            # Outer glossy dark pupil/eye
            d.ellipse((ex - rx, ey - ry, ex + rx, ey + ry), fill=eye + (255,))
            # Subtle rich iris crescent at bottom
            d.ellipse((ex - rx + 12, ey + 6, ex + rx - 12, ey + ry - 8), fill=iris + (170,))
            # Primary big upper specular catchlight
            d.ellipse((ex - sx * 16 - 20, ey - 42, ex - sx * 16 + 16, ey - 6), fill=(255, 255, 255, 255))
            # Secondary tiny lower sparkle
            d.ellipse((ex + sx * 18 - 8, ey + 18, ex + sx * 18 + 8, ey + 34), fill=(255, 255, 255, 215))

        # Expressive stylized eyebrows
        by = ey - ry - 34
        if fierce:
            p1 = (ex - sx * 52, by + 18)
            p2 = (ex + sx * 56, by - 16)
        else:
            p1 = (ex - sx * 46, by + 4)
            p2 = (ex + sx * 52, by - 12)
        d.line([p1, p2], fill=brow + (255,), width=24)
        for px, py in (p1, p2):
            d.ellipse((px - 12, py - 12, px + 12, py + 12), fill=brow + (255,))

    # Cute subtle cartoon nose dot
    if not mask_color:
        d.ellipse((cx - 14, cy + 44, cx + 14, cy + 62), fill=(max(0, skin[0] - 32), max(0, skin[1] - 36), max(0, skin[2] - 36), 175))

    # Optional heroic stylized beard / mustache (for veteran / knight feel)
    if beard_color:
        d.chord((cx - 150, cy + 60, cx + 150, cy + 250), start=0, end=180, fill=beard_color + (255,))
        # Cute mouth smile on beard
        d.arc((cx - 46, cy + 88, cx + 46, cy + 132), start=15, end=165, fill=(255, 240, 230, 230), width=10)
    elif not mask_color:
        # Confident tiny smile
        d.arc((cx - 48, cy + 74, cx + 48, cy + 130), start=18, end=162, fill=mouth + (255,), width=12)

    # Optional Assassin cloth face-wrap scarf
    if mask_color:
        d.rectangle((0, cy + 36, W, W), fill=mask_color + (255,))
        # Diagonal scarf folds
        fold = (max(0, mask_color[0] - 35), max(0, mask_color[1] - 25), max(0, mask_color[2] - 25), 220)
        for offset in (65, 130, 200):
            d.line([(0, cy + offset), (W, cy + offset + 35)], fill=fold, width=10)
        # Keep top-left corner clean for back-of-head sampling (dark hood color)
        d.rectangle((0, 0, 48, 48), fill=(30, 41, 59, 255))

    out = img.resize((S, S), Image.Resampling.LANCZOS).convert("RGB")
    path = os.path.join(OUT_DIR, filename)
    out.save(path, "PNG", optimize=True)
    return path


def main():
    files = [
        draw_chibi_face("face_hero.png", skin=(251, 215, 183), iris=(56, 132, 224), fierce=True),
        draw_chibi_face("face_arabis.png", skin=(222, 168, 118), brow=(38, 22, 14), iris=(196, 128, 36), fierce=True),
        draw_chibi_face("face_katumba.png", skin=(204, 142, 92), brow=(28, 20, 14), iris=(16, 185, 129), fierce=True),
        draw_chibi_face("face_ragnar.png", skin=(252, 224, 202), brow=(180, 108, 42), iris=(56, 189, 248), fierce=True, beard_color=(188, 102, 34)),
        draw_chibi_face("face_noble.png", skin=(252, 218, 188), iris=(124, 77, 255), beard_color=(72, 46, 32)),
        draw_chibi_face("face_assassin.png", skin=(222, 168, 118), brow=(20, 20, 28), iris=(245, 158, 11), fierce=True, mask_color=(153, 27, 27)),
        draw_chibi_face("face_mystic.png", skin=(251, 219, 192), brow=(52, 42, 62), mystic_glow=(56, 189, 248)),
        draw_chibi_face("face_priestess.png", skin=(252, 222, 198), brow=(45, 25, 28), mystic_glow=(52, 211, 153)),
        draw_chibi_face("face_genie.png", skin=(34, 211, 238), brow=(14, 116, 144), eye=(255, 255, 255), iris=(224, 242, 254), blush=(103, 232, 249), mouth=(255, 255, 255), mystic_glow=(250, 204, 21)),
    ]
    print(f"[OK] Generated {len(files)} chibi face textures in {OUT_DIR}")


if __name__ == "__main__":
    main()
