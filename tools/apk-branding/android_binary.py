"""Helpers for the audited Android binary resource files."""

import struct


def chunk_header(data, offset):
    kind, header, size = struct.unpack_from("<HHI", data, offset)
    if not 8 <= header <= size <= len(data) - offset:
        raise ValueError("Malformed Android resource chunk")
    return kind, header, size


def append_string_pool(data, start, strings):
    kind, header, size = chunk_header(data, start)
    count, styles, flags, strings_start, styles_start = struct.unpack_from("<5I", data, start + 8)
    if kind != 1 or flags not in (0, 0x100) or strings_start != header + 4 * (count + styles):
        raise ValueError("Unexpected resource string pool format")
    string_end = styles_start or size
    contents = bytearray(data[start + strings_start:start + string_end])
    offsets = bytearray()
    for value in strings:
        offsets.extend(struct.pack("<I", len(contents)))
        if flags == 0x100:
            encoded = value.encode("ascii")
            contents.extend(bytes((len(value), len(encoded))) + encoded + b"\0")
        else:
            encoded = value.encode("utf-16le")
            contents.extend(struct.pack("<H", len(encoded) // 2) + encoded + b"\0\0")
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
