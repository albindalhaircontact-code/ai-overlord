"""Generate radial gradient placeholder PNG icons for the Chrome companion."""
import struct, zlib, pathlib

OUT = pathlib.Path(__file__).parent
SIZES = [16, 32, 48, 128]


def png_bytes(size: int) -> bytes:
    cx = cy = size / 2
    rmax = size * 0.65
    rows = []
    for y in range(size):
        row = b"\x00"
        for x in range(size):
            dx, dy = x - cx, y - cy
            r = (dx * dx + dy * dy) ** 0.5 / rmax
            t = min(1.0, max(0.0, r))
            R = int(124 * (1 - t) + 181 * t)
            G = int(209 * (1 - t) + 140 * t)
            B = int(255 * (1 - t) + 255 * t)
            A = int(255 * max(0.0, min(1.0, 1.2 - t)))
            row += bytes([R, G, B, A])
        rows.append(row)
    raw = b"".join(rows)
    sig = b"\x89PNG\r\n\x1a\n"

    def chunk(t: bytes, d: bytes) -> bytes:
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(raw)
    return sig + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


if __name__ == "__main__":
    for s in SIZES:
        (OUT / f"icon-{s}.png").write_bytes(png_bytes(s))
    print("icons written")
