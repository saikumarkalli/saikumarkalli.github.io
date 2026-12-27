"""Turn the raw files from render.mjs into web images. Needs Pillow.

python pack.py <raw folder> <raw width> <site images folder>
"""
import sys
from pathlib import Path
from PIL import Image

raw, width, out = Path(sys.argv[1]), int(sys.argv[2]), Path(sys.argv[3])
height, size = round(width / 2.4), (2048, 853)
out.mkdir(parents=True, exist_ok=True)

for i, name in enumerate(["dawn", "day", "sunset", "moonlight", "overcast"]):
    image = Image.frombytes("RGB", (width, height), (raw / f"{i}.rgb").read_bytes())
    image.resize(size, Image.LANCZOS).save(out / f"{name}.webp", quality=80, method=6)

# Four grey layers stacked top to bottom: land, water, distance, where snow settles
layers = Image.frombytes("RGBA", (width, height), (raw / "masks.rgba").read_bytes()).split()
stack = Image.new("L", (size[0], size[1] * 4))
for i, layer in enumerate(layers):
    stack.paste(layer.resize(size, Image.BOX), (0, size[1] * i))
stack.convert("RGB").save(out / "masks.webp", quality=82, method=6)

falls = Image.frombytes("L", (width, height), (raw / "falls.gray").read_bytes()).resize(size, Image.BOX)
falls.convert("RGB").save(out / "falls.webp", quality=85, method=6)

# Smaller pictures with a see-through sky, for browsers without WebGL
small = (1280, 533)
(out / "backup").mkdir(exist_ok=True)
for name in ["dawn", "day", "sunset", "moonlight", "overcast"]:
    image = Image.open(out / f"{name}.webp").convert("RGB").resize(small, Image.LANCZOS)
    image.putalpha(layers[0].resize(small, Image.BOX))
    image.save(out / "backup" / f"{name}.webp", quality=74, method=6)
