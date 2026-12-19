"""生成沿途记账的 PNG 图标（开发工具，可选）。

用法：python tools/generate_icons.py
依赖 Pillow 与 numpy；运行应用本身不需要它们。
"""

import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parent.parent
ICONS = Path(os.environ.get("YANTU_ICON_OUT", str(ROOT / "icons")))
FONT_PATH = Path("C:/Windows/Fonts/STZHONGS.TTF")
FONT_FALLBACKS = [
    FONT_PATH,
    Path("C:/Windows/Fonts/simsun.ttc"),
    Path("C:/Windows/Fonts/NotoSerifSC-VF.ttf"),
]

MASTER = 1024


def font(size):
    for path in FONT_FALLBACKS:
        if path.exists():
            return ImageFont.truetype(str(path), size)
    raise RuntimeError("需要一款支持中文的字体来生成图标。")


def background(size):
    y, x = np.mgrid[0:size, 0:size].astype(np.float64) / (size - 1)
    t = np.clip(0.58 * x + 0.42 * y, 0, 1)[..., None]
    start = np.array([23, 56, 46], dtype=np.float64)
    mid = np.array([37, 79, 65], dtype=np.float64)
    end = np.array([61, 107, 87], dtype=np.float64)
    a = np.clip(t * 2, 0, 1)
    b = np.clip(t * 2 - 1, 0, 1)
    rgb = start * (1 - a) + mid * a
    rgb = rgb * (1 - b) + end * b
    # 右上角暖金色微光，与应用内的深绿主视觉呼应。
    glow = np.clip(1 - np.sqrt((x - 0.85) ** 2 + (y - 0.16) ** 2) / 0.6, 0, 1) ** 2.2
    rgb = rgb + glow[..., None] * np.array([232, 189, 122]) * 0.22
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)
    return Image.fromarray(rgb, "RGB").convert("RGBA")


def overlay(base, draw_fn):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(layer))
    return Image.alpha_composite(base, layer)


def make_master(maskable=False):
    size = MASTER
    base = background(size)
    unit = size / 512

    def ornaments(d):
        if maskable:
            cx, cy, radius = 0.735 * size, 0.265 * size, 0.052 * size
            ring2 = 0.145 * size
            d.ellipse((cx - ring2, cy - ring2, cx + ring2, cy + ring2), outline=(242, 213, 159, 54), width=max(2, round(2 * unit)))
            d.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=(230, 181, 110, 245))
            return
        cx, cy = 424 * unit, 99 * unit
        for radius, alpha, width in ((91, 54, 2), (56, 70, 2)):
            r = radius * unit
            d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(242, 213, 159, alpha), width=max(2, round(width * unit)))
        r = 34 * unit
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(230, 181, 110, 245))

    base = overlay(base, ornaments)

    # 内描边给圆角图标一点书封般的层次；maskable 版本的装饰允许被系统遮罩裁切。
    base = overlay(
        base,
        lambda d: d.rounded_rectangle(
            (33 * unit, 33 * unit, size - 33 * unit, size - 33 * unit),
            radius=94 * unit,
            outline=(246, 229, 191, 42),
            width=max(2, round(2 * unit)),
        ),
    )

    # 主字「途」：单独绘制并居中，再叠一层柔和阴影。
    glyph_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glyph_layer)
    glyph_size = round(size * (0.50 if maskable else 0.525))
    glyph_font = font(glyph_size)
    box = gd.textbbox((0, 0), "途", font=glyph_font)
    gw, gh = box[2] - box[0], box[3] - box[1]
    target_cx = size * 0.5
    target_cy = size * (0.465 if maskable else 0.452)
    tx = round(target_cx - gw / 2 - box[0])
    ty = round(target_cy - gh / 2 - box[1])

    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.text((tx, ty + size * 0.014), "途", font=glyph_font, fill=(8, 29, 22, 120))
    shadow = shadow.filter(ImageFilter.GaussianBlur(size * 0.011))
    base = Image.alpha_composite(base, shadow)

    gd.text((tx, ty), "途", font=glyph_font, fill=(251, 236, 205, 255))
    base = Image.alpha_composite(base, glyph_layer)

    # 一笔蜿蜒的金色小路和一枚陶土色起点，呼应「沿途」。
    path_scale = 0.88 if maskable else 1.0

    def route(d):
        p0 = np.array([256 - 102 * path_scale, 417 - 8 * (1 - path_scale)])
        p1 = np.array([256 - 35 * path_scale, 391])
        p2 = np.array([256 + 31 * path_scale, 431])
        p3 = np.array([256 + 102 * path_scale, 401 - 8 * (1 - path_scale)])
        points = []
        for i in range(41):
            t = i / 40
            mt = 1 - t
            p = mt**3 * p0 + 3 * mt**2 * t * p1 + 3 * mt * t**2 * p2 + t**3 * p3
            points.append((p[0] * unit, p[1] * unit))
        d.line(points, fill=(226, 177, 109, 245), width=round(9 * unit), joint="curve")
        r = 7.5 * unit
        d.ellipse((points[-1][0] - r, points[-1][1] - r, points[-1][0] + r, points[-1][1] + r), fill=(226, 177, 109, 245))
        r = 11 * unit
        d.ellipse((points[0][0] - r, points[0][1] - r, points[0][0] + r, points[0][1] + r), fill=(217, 124, 91, 255))

    base = overlay(base, route)

    mask = Image.new("L", (size, size), 0)
    if maskable:
        ImageDraw.Draw(mask).rectangle((0, 0, size, size), fill=255)
    else:
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, size, size), radius=round(116 * unit), fill=255)
    base.putalpha(mask)
    return base


def save_resized(master, name, size):
    image = master.resize((size, size), Image.Resampling.LANCZOS)
    image.save(ICONS / name, "PNG", optimize=True)


def main():
    ICONS.mkdir(exist_ok=True)
    any_master = make_master(maskable=False)
    mask_master = make_master(maskable=True)
    save_resized(any_master, "icon-512.png", 512)
    save_resized(any_master, "icon-192.png", 192)
    save_resized(any_master, "favicon-32.png", 32)
    # Apple 主屏图标会自行加圆角，使用满版底图避免出现两层圆角。
    full = any_master.copy()
    full.putalpha(255)
    save_resized(full, "apple-touch-icon.png", 180)
    save_resized(mask_master, "icon-maskable-512.png", 512)
    print("已生成图标：", ", ".join(sorted(p.name for p in ICONS.glob("*.png"))))


if __name__ == "__main__":
    main()
