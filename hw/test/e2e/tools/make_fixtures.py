"""Generate and verify all test images for the RoadCount D4/D5 suite.

Usage: python tools/make_fixtures.py [out_dir]
Default out_dir: hw/test/.work/fixtures (git-ignored, regenerated on every run).
Real images are checked for pixel size (and byte size for G2); the deliberately
broken files are checked for having no JPEG/PNG magic bytes.
"""
import io
import struct
import sys
import zlib
from pathlib import Path

from PIL import Image, UnidentifiedImageError

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / ".work" / "fixtures"
OUT.mkdir(parents=True, exist_ok=True)
GREY = (90, 90, 90)
EXPECT: dict[str, tuple[int, int, int | None]] = {}  # name -> (w, h, exact bytes or None)


def jpg(name: str, w: int = 640, h: int = 640) -> None:
    path = OUT / name
    if not path.exists():
        Image.new("RGB", (w, h), GREY).save(path, "JPEG", quality=85)
    EXPECT[name] = (w, h, None)


def png_exact(name: str, size_bytes: int, w: int = 640, h: int = 640) -> None:
    """PNG whose file size is exactly size_bytes (pads with a tEXt chunk before IEND)."""
    buf = io.BytesIO()
    Image.new("RGB", (w, h), GREY).save(buf, "PNG")
    base = buf.getvalue()
    iend = base.rindex(b"IEND") - 4
    pad = size_bytes - len(base) - 12
    data = b"pad\x00" + b"x" * (pad - 4)
    chunk = struct.pack(">I", len(data)) + b"tEXt" + data
    chunk += struct.pack(">I", zlib.crc32(b"tEXt" + data) & 0xFFFFFFFF)
    out = base[:iend] + chunk + base[iend:]
    (OUT / name).write_bytes(out)
    EXPECT[name] = (w, h, size_bytes)


# R1-R3, R2 low T, G7, mock, contract (640 x 640)
for n in ["c15_b0_t0", "c16_b0_t0", "c17_b0_t0", "c30_b0_t0", "c31_b0_t0", "c32_b0_t0",
          "c7_b3_t0", "c6_b4_t0", "c5_b5_t0", "c9_b0_t7", "c8_b0_t8", "c7_b0_t9",
          "c0_b0_t0", "c0_b1_t0", "c0_b0_t8", "c12_b1_t3"]:
    jpg(f"{n}.jpg")
jpg("photo.jpg")
# R4 real sizes and decoys (name says one size, real image is another)
jpg("c5_b0_t0_h319.jpg", 640, 319)
jpg("c5_b0_t0_h320.jpg", 640, 320)
jpg("c5_b0_t0_h321.jpg", 640, 321)
jpg("c5_b0_t0_w319.jpg", 319, 640)
jpg("c5_b0_t0_h320_decoy.jpg", 640, 319)
jpg("c5_b0_t0_h319_decoy.jpg", 640, 320)
jpg("c2_b0_t8_h319.jpg", 640, 319)
# G1 and general batches
for i in range(1, 32):
    jpg(f"c5_b0_t0_{i:02d}.jpg")
for i in range(1, 330):
    jpg(f"c5_b0_t0_p{i:03d}.jpg")
# G2
png_exact("c5_b0_t0_s5242879.png", 5 * 1024 * 1024 - 1)
png_exact("c5_b0_t0_s5242880.png", 5 * 1024 * 1024)
png_exact("c5_b0_t0_s5242881.png", 5 * 1024 * 1024 + 1)
(OUT / "c5_b0_t0_fake.jpg").write_text("this is not an image")
Image.new("RGB", (640, 640)).save(OUT / "c5_b0_t0.gif", "GIF")
# G3 / G4 / G5 / G8
for i in range(1, 11):
    jpg(f"c5_b0_t0_n{i:02d}.jpg")
    jpg(f"c5_b0_t0_u{i:02d}.jpg")
for n in ["c5_b0_t0_fail2", "c5_b0_t0_poison", "c5_b0_t0_t1", "c5_b0_t0_t2", "c16_b0_t0_w",
          "c5_b0_t0_poison_k01", "c31_b0_t0_k01", "c5_b0_t0_d1", "c5_b0_t0_d2"]:
    jpg(f"{n}.jpg")
# G9-G11
for i in range(1, 143):
    jpg(f"c5_b0_t0_k{i:03d}.jpg")
for i in range(1, 62):
    jpg(f"c16_b0_t0_k{i:02d}.jpg")
for i in range(1, 6):
    jpg(f"c5_b0_t0_h319_k{i:02d}.jpg", 640, 319)

# ---- verification -------------------------------------------------------
errors = []
for name, (w, h, size) in EXPECT.items():
    path = OUT / name
    with Image.open(path) as im:
        if im.size != (w, h):
            errors.append(f"{name}: size {im.size} != {(w, h)}")
    if size is not None and path.stat().st_size != size:
        errors.append(f"{name}: bytes {path.stat().st_size} != {size}")
fake = (OUT / "c5_b0_t0_fake.jpg").read_bytes()
if len(fake) != 20 or fake[:3] == b"\xff\xd8\xff" or fake[:4] == b"\x89PNG":
    errors.append("fake.jpg: must be 20 bytes without JPEG/PNG magic")
try:
    Image.open(OUT / "c5_b0_t0_fake.jpg")
    errors.append("fake.jpg: Pillow could open it")
except UnidentifiedImageError:
    pass
if (OUT / "c5_b0_t0.gif").read_bytes()[:4] != b"GIF8":
    errors.append("gif: missing GIF8 magic")
if errors:
    print("\n".join(errors))
    sys.exit(1)
print(f"fixtures ok: {len(EXPECT) + 2} files in {OUT}")
