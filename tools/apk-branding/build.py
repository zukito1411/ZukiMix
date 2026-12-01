#!/usr/bin/env python3
"""Apply ZukiMix branding and native layouts to the audited APK."""

import argparse
import hashlib
from io import BytesIO
from pathlib import Path
import re
import shutil
import struct
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from PIL import Image, ImageDraw, ImageFont, ImageOps

from native_ui import native_layouts

ROOT = Path(__file__).resolve().parents[2]
INPUT_SHA256 = "bc1fabe15884f5d6065aecf654dcb82f7990afe42fe6ca436849a9d99f1f8add"

# Resource IDs for the audited input. Values are straight ARGB from the ZukiMix palette.
COLORS = {
    0x7F060119: 0xFF100C19,  # general_background_black4
    0x7F0605F3: 0xFF100C19,  # header_color
    0x7F06060B: 0xFFC8A8FF,  # inline_time_bar_progress_color
    0x7F060917: 0xFF342748,  # music_navigation_button_outline_border_background_color
    0x7F060918: 0xFF1A1327,  # music_navigation_button_solid_background_color
    0x7F060919: 0xFF594079,  # music_navigation_button_solid_stroke_color
    0x7F060BE7: 0xFF100C19,  # theme_main_window_background
    0x7F060FB8: 0xFFA87CFF,  # ytm_color_blue_01
    0x7F060FB9: 0xFFC8A8FF,  # ytm_color_blue_02
    0x7F060FF6: 0xFFC8A8FF,  # ytm_icon_color_active
    0x7F060FFF: 0xFFFFF9FF,  # ytm_text_color_primary
    0x7F060FCE: 0xFF251937,  # ytm_color_grey_11
    0x7F060FCF: 0xFF1A1327,  # ytm_color_grey_12
    0x7F061001: 0xFFBCAFC9,  # ytm_text_color_secondary
    0x7F061007: 0xFF100C19,  # ytm_theme_main_color_dark
    0x7F061009: 0xFF1A1327,  # ytm_theme_main_color_primary
    0x7F06100B: 0xFF251937,  # ytm_theme_main_color_secondary
    0x7F061013: 0xFF100C19,  # morphe_theme_color_dark
    0x7F061014: 0xF2100C19,  # morphe_theme_color_dark_opacity_F2
    0x7F061015: 0xFA100C19,  # morphe_theme_color_dark_opacity_FA
    0x7F061016: 0xCC100C19,  # morphe_theme_color_dark_opacity_CC
}
DEFAULT_ONLY = {0x7F140791, 0x7F061013, 0x7F061014, 0x7F061015, 0x7F061016, 0x7F060FCE, 0x7F060FCF}

HEADER_IMAGES = {
    "res/VDM.png", "res/zpw.png", "res/CxZ.png", "res/-sn.png", "res/6L9.png",
    "res/Zit.png", "res/Fnx.png", "res/s0B.png", "res/RaE.png", "res/WGZ.png",
}
LEGACY_ICONS = {"res/MmC.png", "res/tVe.png", "res/HMU.png", "res/dk_.png", "res/bRF.png"}
ADAPTIVE_ICONS = {"res/mipmap-anydpi/morphe_launcher_black.xml", "res/IVr.xml"}
DEX_ENTRY = "classes7.dex"


def chunk_header(data, offset):
    kind, header, size = struct.unpack_from("<HHI", data, offset)
    if not 8 <= header <= size <= len(data) - offset:
        raise ValueError("Malformed Android resource chunk")
    return kind, header, size


def append_string_pool(data, start, strings):
    kind, header, size = chunk_header(data, start)
    count, styles, flags, strings_start, styles_start = struct.unpack_from("<5I", data, start + 8)
    if kind != 1 or flags != 0x100 or strings_start != header + 4 * (count + styles):
        raise ValueError("Unexpected resource string pool format")
    string_end = styles_start or size
    contents = bytearray(data[start + strings_start:start + string_end])
    offsets = bytearray()
    for value in strings:
        encoded = value.encode("ascii")
        offsets.extend(struct.pack("<I", len(contents)))
        contents.extend(bytes((len(value), len(encoded))) + encoded + b"\0")
    contents.extend(b"\0" * (-len(contents) % 4))
    new_start = strings_start + len(offsets)
    new_styles = new_start + len(contents) if styles_start else 0
    pool = bytearray(data[start:start + header])
    pool.extend(data[start + header:start + header + 4 * count])
    pool.extend(offsets)
    pool.extend(data[start + header + 4 * count:start + strings_start])
    pool.extend(contents)
    pool.extend(data[start + string_end:start + size])
    struct.pack_into("<II", pool, 4, len(pool), count + len(strings))
    struct.pack_into("<II", pool, 20, new_start, new_styles)
    return pool, count, start + size


def entry_offsets(data, start, header, flags, count):
    indexes = start + header
    if flags == 0:
        for index, (offset,) in enumerate(struct.iter_unpack("<I", data[indexes:indexes + 4 * count])):
            if offset != 0xFFFFFFFF:
                yield index, offset
    elif flags == 1:
        for index, offset in struct.iter_unpack("<HH", data[indexes:indexes + 4 * count]):
            yield index, 4 * offset
    else:
        raise ValueError(f"Unexpected resource index flags {flags}")


def style_resources(arsc):
    data = bytearray(arsc)
    _, header, _ = chunk_header(data, 0)
    pool, label, package = append_string_pool(data, header, ("ZukiMix", "Discover", "ZukiMix settings"))
    kind, package_header, size = chunk_header(data, package)
    if kind != 0x200 or struct.unpack_from("<I", data, package + 8)[0] != 0x7F:
        raise ValueError("Unexpected Android resource package")
    edits = {resource: (0x1C, color) for resource, color in COLORS.items()}
    edits.update({
        0x7F080BF5: (0x01, 0x7F080C2B),  # Use our PNG header in the alternate logo slot.
        0x7F07006E: (0x05, 0x00003E01),  # 62 dp toolbar.
        0x7F070B5C: (0x05, 0x00003C01),  # 60 dp mini-player.
        0x7F070D9A: (0x05, 0x00001401),  # 20 dp Now Playing side padding.
        0x7F140152: (0x03, label),        # Activity label.
        0x7F140153: (0x03, label),        # In-app product label.
        0x7F140DA9: (0x03, label),        # Application label.
        0x7F140791: (0x03, label + 1),    # Default Home tab.
        0x7F140B6C: (0x03, label + 2),    # Settings toolbar label.
    })
    seen = set()
    chunk = package + package_header
    while chunk < package + size:
        kind, header_size, chunk_size = chunk_header(data, chunk)
        if kind == 0x201:
            type_id, flags, _, count, values, config_size = struct.unpack_from("<BBHIII", data, chunk + 8)
            configured = any(data[chunk + 24:chunk + 20 + config_size])
            for index, offset in entry_offsets(data, chunk, header_size, flags, count):
                resource_id = 0x7F000000 | (type_id << 16) | index
                if resource_id not in edits or (configured and resource_id in DEFAULT_ONLY):
                    continue
                entry = chunk + values + offset
                entry_size, entry_flags = struct.unpack_from("<HH", data, entry)
                if entry_flags & 0x09 or entry_size != 8:
                    raise ValueError(f"Expected a simple resource at {resource_id:#x}")
                value_type, value = edits[resource_id]
                struct.pack_into("<BBI", data, entry + entry_size + 2, 0, value_type, value)
                seen.add(resource_id)
        chunk += chunk_size
    if seen != edits.keys():
        raise ValueError(f"Missing branding resources: {edits.keys() - seen}")
    data = data[:struct.unpack_from("<H", data, 2)[0]] + pool + data[package:]
    struct.pack_into("<I", data, 4, len(data))
    return data


def icon_layer(mark, backdrop, size, foreground_only):
    dimension = round(min(size) * (0.52 if foreground_only else 0.62))
    icon = Image.new("RGBA", size) if foreground_only else ImageOps.fit(backdrop, size)
    symbol = ImageOps.contain(mark, (dimension, dimension), Image.Resampling.LANCZOS)
    icon.alpha_composite(symbol, ((size[0] - symbol.width) // 2, (size[1] - symbol.height) // 2))
    return icon


def header_image(mark, backdrop, size, typeface):
    width, height = size
    artwork = Image.new("RGBA", size)
    draw = ImageDraw.Draw(artwork)
    badge_size = round(height * 0.84)
    badge = icon_layer(mark, backdrop, (badge_size, badge_size), False)
    mask = Image.new("L", badge.size)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, badge_size - 1, badge_size - 1), radius=badge_size // 5, fill=255)
    artwork.paste(badge, (0, (height - badge_size) // 2), mask)
    x = badge_size + max(3, round(height * 0.19))
    font = ImageFont.truetype(typeface, size=max(9, round(height * 0.71)))
    while draw.textlength("ZukiMix", font=font) > width - x:
        font = font.font_variant(size=font.size - 1)
    text_top = draw.textbbox((0, 0), "ZukiMix", font=font)
    draw.text((x, (height - (text_top[3] - text_top[1])) // 2 - text_top[1]), "ZukiMix", font=font, fill="#fff9ff")
    return artwork


def artwork_replacements(apk, typeface):
    art = ROOT / "android" / "assets" / "art"
    with Image.open(art / "zuki-mark.png") as icon, Image.open(art / "violet-note.webp") as surface:
        mark = icon.crop(icon.getbbox())
        backdrop = surface.convert("RGBA")
    replacements = {}
    adaptive = apk.read("res/mipmap-anydpi/morphe_launcher_custom.xml")
    monochrome_id = struct.pack("<I", 0x7F080BEE)
    if adaptive.count(monochrome_id) != 1:
        raise ValueError("Unexpected adaptive icon monochrome reference")
    adaptive = adaptive.replace(monochrome_id, struct.pack("<I", 0x7F110031))
    for name in ADAPTIVE_ICONS:
        replacements[name] = adaptive
    for name in apk.namelist():
        is_header = name in HEADER_IMAGES or name.endswith("/morphe_header_custom_dark.png")
        is_foreground = name.endswith("/morphe_adaptive_foreground_custom.png")
        is_background = name.endswith("/morphe_adaptive_background_custom.png")
        if not (is_header or is_foreground or is_background or name in LEGACY_ICONS):
            continue
        with Image.open(BytesIO(apk.read(name))) as existing:
            size = existing.size
        if is_header:
            artwork = header_image(mark, backdrop, size, typeface)
        elif is_background:
            artwork = ImageOps.fit(backdrop, size)
        else:
            artwork = icon_layer(mark, backdrop, size, is_foreground)
        png = BytesIO()
        artwork.save(png, format="PNG", optimize=True)
        replacements[name] = png.getvalue()
    return replacements


def build(original, output, args):
    with TemporaryDirectory(prefix="zukimix-apk-") as temporary, ZipFile(original) as apk:
        work = Path(temporary)
        original_dex = work / DEX_ENTRY
        clean_dex = work / "clean.dex"
        original_dex.write_bytes(apk.read(DEX_ENTRY))
        audit = ROOT / "tools" / "liteapks-audit" / "CheckRemoval.java"
        subprocess.run(["java", "-cp", f"{args.audit_jars.resolve()}/*", str(audit), str(original_dex), str(clean_dex)], check=True)
        replacements = artwork_replacements(apk, str(args.font))
        replacements.update(native_layouts(apk, chunk_header, append_string_pool))
        replacements["resources.arsc"] = style_resources(apk.read("resources.arsc"))
        replacements[DEX_ENTRY] = clean_dex.read_bytes()
        unsigned = work / "unsigned.apk"
        with ZipFile(unsigned, "w") as archive:
            for entry in apk.infolist():
                if re.fullmatch(r"META-INF/[^/]+\.(?:RSA|DSA|EC|SF|MF)", entry.filename, re.IGNORECASE):
                    continue
                data = replacements.get(entry.filename)
                if data is None:
                    data = apk.read(entry)
                if b"liteapks" in data.lower() or "liteapks".encode("utf-16le") in data.lower():
                    raise ValueError(f"Found a remaining LiteAPKs marker in {entry.filename}")
                archive.writestr(entry, data)
        aligned = work / "aligned.apk"
        subprocess.run([args.build_tools / "zipalign", "-P", "16", "-f", "4", unsigned, aligned], check=True)
        subprocess.run([args.build_tools / "zipalign", "-c", "-P", "16", "4", aligned], check=True)
        output.parent.mkdir(parents=True, exist_ok=True)
        with output.open("xb") as target, aligned.open("rb") as source:
            shutil.copyfileobj(source, target)
        print(f"Applied ZukiMix branding and removed LiteAPKs endpoints: {output}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path, help="Path for the aligned unsigned APK")
    parser.add_argument("--audit-jars", type=Path, required=True)
    parser.add_argument("--build-tools", type=Path, required=True)
    parser.add_argument("--font", type=Path, default=Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"))
    args = parser.parse_args()
    original, output = args.input.resolve(), args.output.resolve()
    if original == output or output.exists():
        parser.error("Choose a new output path")
    with original.open("rb") as app:
        if hashlib.file_digest(app, "sha256").hexdigest() != INPUT_SHA256:
            parser.error("Input must match the audited APK")
    build(original, output, args)


if __name__ == "__main__":
    main()
