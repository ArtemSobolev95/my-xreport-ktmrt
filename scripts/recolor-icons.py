#!/usr/bin/env python3
"""Варианты иконки сайта под цветовые гаммы (lib/palette.ts).

Берёт исходные (янтарные) иконки из public/ и для каждой гаммы сдвигает
оттенок цветных пикселей к акценту гаммы; насыщенность и яркость не
меняются, белый лист и серые линии (почти без насыщенности) остаются как
есть. Результат: public/icons/<гамма>/<имя файла>.

Запуск после замены исходной иконки:  python3 scripts/recolor-icons.py
Нужны Pillow и numpy.
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
SOURCES = ["icon-192.png", "favicon-32.png", "apple-touch-icon.png"]

# Акцент гаммы (Tailwind *-400, как в styles/globals.css) — по нему
# считается целевой оттенок. amber — исходный цвет иконки.
SOURCE_ACCENT = "#ffb900"  # amber-400
PALETTES = {
    "emerald": "#00d492",
    "sky": "#00bcff",
    "violet": "#a684ff",
    "rose": "#ff637e",
}


def hsv_of(hex_color: str) -> tuple[float, float]:
    """Оттенок и насыщенность цвета (0..1)."""
    rgb = np.array([[[int(hex_color[i:i + 2], 16) for i in (1, 3, 5)]]], dtype=np.uint8)
    h, s, _ = np.asarray(Image.fromarray(rgb, "RGB").convert("HSV"))[0, 0] / 255.0
    return float(h), float(s)


def recolor(img: Image.Image, shift: float, sat_scale: float) -> Image.Image:
    rgba = img.convert("RGBA")
    alpha = rgba.getchannel("A")
    hsv = np.asarray(rgba.convert("RGB").convert("HSV")).astype(np.float32) / 255.0
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    # Доля сдвига: 0 у серых пикселей, 1 у хоть немного цветных (плавно
    # между) — иначе слабо окрашенные края свечения оставались янтарными.
    weight = np.clip((s - 0.04) / 0.10, 0.0, 1.0)
    new_h = (h + shift * weight) % 1.0
    # Насыщенность — пропорционально насыщенности акцента гаммы (фиолетовый
    # и розовый мягче янтарного; без этого фиолетовый выходил синим).
    new_s = s * (1.0 + (sat_scale - 1.0) * weight)
    out = np.stack([new_h, new_s, v], axis=-1)
    rgb = Image.fromarray((out * 255).round().astype(np.uint8), "HSV").convert("RGB")
    rgb.putalpha(alpha)
    return rgb


def main() -> None:
    src_hue, src_sat = hsv_of(SOURCE_ACCENT)
    for name, accent in PALETTES.items():
        hue, sat = hsv_of(accent)
        shift = (hue - src_hue) % 1.0
        out_dir = PUBLIC / "icons" / name
        out_dir.mkdir(parents=True, exist_ok=True)
        for file in SOURCES:
            img = Image.open(PUBLIC / file)
            result = recolor(img, shift, sat / src_sat)
            if img.mode != "RGBA":  # apple-touch-icon — без прозрачности
                result = result.convert("RGB")
            result.save(out_dir / file, optimize=True)
            print(f"{out_dir.relative_to(ROOT) / file}")


if __name__ == "__main__":
    main()
