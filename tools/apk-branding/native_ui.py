"""ZukiMix presentation applied to the audited native view layouts."""

import struct

NO_INDEX = 0xFFFFFFFF
ANDROID = "http://schemas.android.com/apk/res/android"
APP = "http://schemas.android.com/apk/res-auto"

START_TAG = 0x0102
END_TAG = 0x0103
ID_ATTR = 0x010100D0

STRING = 0x03
REFERENCE = 0x01
FLOAT = 0x04
DIMENSION = 0x05
INTEGER = 0x10
FLAGS = 0x11
BOOL = 0x12
COLOR = 0x1C

INK = 0xFFFFF9FF
MUTED = 0xFFBCAFC9
LAVENDER = 0xFFC8A8FF
PANEL = 0xFF1A1327
BORDER = 0xFF342748
MINI = 0xFF34244C

# action_bar_logo_ringo2 and ytm_logo_ringo2 are separate resource groups.
# The latter already holds our wordmark at the same density and dimensions.
TOOLBAR_WORDMARKS = {
    "res/XNN.png": "res/Zit.png",  # mdpi
    "res/AhK.png": "res/Fnx.png",  # hdpi
    "res/Fed.png": "res/s0B.png",  # xhdpi
    "res/nn6.png": "res/RaE.png",  # xxhdpi
    "res/NwV.png": "res/WGZ.png",  # xxxhdpi
}

DISCOVER_ICON = "M3,11 L12,4 L21,11 V19 Q21,20 20,20 H15 V14 H9 V20 H4 Q3,20 3,19 Z"
LIBRARY_ICON = "M4,5 V19 M9,5 V19 M14,6 L19,19"
SEARCH_ICON = "M17,10.5 A6.5,6.5 0,1 1,4 10.5 A6.5,6.5 0,1 1,17 10.5 M16,16 L20,20"
ICONS = {
    "res/VdM.xml": DISCOVER_ICON,
    "res/Fil.xml": DISCOVER_ICON,
    "res/Suz.xml": LIBRARY_ICON,
    "res/X4B.xml": LIBRARY_ICON,
    "res/xeZ.xml": SEARCH_ICON,
    "res/u2A.xml": SEARCH_ICON,
}


def attr(resource, name, kind, value, namespace=ANDROID):
    return resource, name, namespace, kind, value


def dp(value):
    return (value << 8) | 1


def sp(value):
    return (value << 8) | 2


def float_bits(value):
    return struct.unpack("<I", struct.pack("<f", value))[0]


class AndroidXml:
    def __init__(self, data, chunk_header, append_string_pool):
        kind, header, size = chunk_header(data, 0)
        if (kind, header, size) != (3, 8, len(data)):
            raise ValueError("Expected an Android binary XML document")
        self.data = data
        self.append_string_pool = append_string_pool
        self.strings = []
        self.count = struct.unpack_from("<I", data, 16)[0]
        self.indexes = {}
        self.names = {}
        _, pool_header, pool_size = chunk_header(data, header)
        utf8 = bool(struct.unpack_from("<I", data, header + 16)[0] & 0x100)
        data_start = header + struct.unpack_from("<I", data, header + 20)[0]
        for index in range(self.count):
            offset = data_start + struct.unpack_from("<I", data, header + pool_header + 4 * index)[0]
            start = offset + 2
            # Only short attribute and element names need to be indexed.
            if utf8:
                end = start + data[offset + 1]
                if data[offset] >= 128 or data[offset + 1] >= 128 or not data[start:end].isascii():
                    continue
                name = data[start:end].decode("ascii")
            else:
                length = struct.unpack_from("<H", data, offset)[0]
                if length >= 0x8000:
                    continue
                name = data[start:start + 2 * length].decode("utf-16le")
            self.indexes.setdefault(name, index)
            self.names[index] = name
        offset = header + pool_size
        map_kind, map_header, map_size = chunk_header(data, offset)
        self.resources = []
        if map_kind == 0x180:
            self.resources = [value for (value,) in struct.iter_unpack("<I", data[offset + map_header:offset + map_size])]
            offset += map_size
        self.nodes = []
        while offset < len(data):
            _, _, node_size = chunk_header(data, offset)
            self.nodes.append(data[offset:offset + node_size])
            offset += node_size

    def string(self, value, resource=0):
        index = self.indexes.get(value)
        if index is not None and not resource:
            return index
        if resource and resource in self.resources:
            return self.resources.index(resource)
        index = self.count + len(self.strings)
        self.strings.append(value)
        self.indexes[value] = index
        self.names[index] = value
        if resource:
            self.resources.extend([0] * (index + 1 - len(self.resources)))
            self.resources[index] = resource
        return index

    def typed_attributes(self, values):
        mapped = {}
        for resource, name, namespace, kind, value in values:
            name_index = self.string(name, resource)
            namespace_id = self.string(namespace) if namespace else NO_INDEX
            raw = self.string(value) if kind == STRING else NO_INDEX
            mapped[resource] = struct.pack("<IIIHBBI", namespace_id, name_index, raw, 8, 0, kind, raw if kind == STRING else value)
        return mapped

    def node_at(self, target):
        for index, node in enumerate(self.nodes):
            if struct.unpack_from("<H", node)[0] != START_TAG:
                continue
            if target is None:
                return index
            if isinstance(target, str):
                tag = struct.unpack_from("<I", node, 20)[0]
                if self.names.get(tag) == target:
                    return index
                continue
            for name, value in self.node_attributes(node):
                if name == ID_ATTR and struct.unpack_from("<I", value, 16)[0] == target:
                    return index
        raise ValueError(f"Missing XML target {target!r}")

    def node_attributes(self, node):
        start, width, count = struct.unpack_from("<3H", node, 24)
        if start != 20 or width != 20 or len(node) != 36 + width * count:
            raise ValueError("Unexpected Android XML attributes")
        for offset in range(36, len(node), width):
            name = struct.unpack_from("<I", node, offset + 4)[0]
            resource = self.resources[name] if name < len(self.resources) else 0
            yield resource, node[offset:offset + width]

    def set(self, target, *values):
        index = self.node_at(target)
        node = self.nodes[index]
        replacements = self.typed_attributes(values)
        old_attrs = list(self.node_attributes(node))
        all_attrs = [(resource, value) for resource, value in old_attrs if resource not in replacements]
        all_attrs.extend(replacements.items())
        # Compiled Android attributes are ordered by resource ID. Unmapped attributes such as style follow.
        ordered = sorted(all_attrs, key=lambda item: item[0] or NO_INDEX)
        prefix = bytearray(node[:36])
        struct.pack_into("<I", prefix, 4, 36 + 20 * len(ordered))
        struct.pack_into("<H", prefix, 28, len(ordered))
        for offset in (30, 32, 34):  # idIndex, classIndex, styleIndex
            ordinal = struct.unpack_from("<H", node, offset)[0]
            if ordinal:
                old = old_attrs[ordinal - 1]
                struct.pack_into("<H", prefix, offset, ordered.index(old) + 1)
        self.nodes[index] = bytes(prefix) + b"".join(value for _, value in ordered)

    def add_child(self, target, tag, *values):
        index = self.node_at(target)
        attrs = self.typed_attributes(values)
        element = self.string(tag)
        start = struct.pack("<HHIIIII6H", START_TAG, 16, 36 + 20 * len(attrs), 0, NO_INDEX, NO_INDEX, element, 20, 20, len(attrs), 0, 0, 0)
        end = struct.pack("<HHIIIII", END_TAG, 16, 24, 0, NO_INDEX, NO_INDEX, element)
        self.nodes[index + 1:index + 1] = [start + b"".join(attrs[key] for key in sorted(attrs)), end]

    def add_player_title(self, parent_id):
        self.add_child(parent_id, "TextView",
            attr(0x01010095, "textSize", DIMENSION, sp(13)),
            attr(0x01010097, "textStyle", FLAGS, 1),
            attr(0x01010098, "textColor", COLOR, LAVENDER),
            attr(0x010100AF, "gravity", FLAGS, 17),
            attr(0x010100F4, "layout_width", INTEGER, NO_INDEX),
            attr(0x010100F5, "layout_height", INTEGER, NO_INDEX - 1),
            attr(0x010100F8, "layout_marginTop", DIMENSION, dp(2)),
            attr(0x0101014F, "text", STRING, "Now playing"),
            attr(0x01010580, "accessibilityHeading", BOOL, NO_INDEX),
        )

    def build(self):
        pool, _, _ = self.append_string_pool(self.data, 8, self.strings)
        resource_map = struct.pack("<HHI", 0x180, 8, 8 + len(self.resources) * 4)
        resource_map += struct.pack(f"<{len(self.resources)}I", *self.resources)
        body = pool + resource_map + b"".join(self.nodes)
        return struct.pack("<HHI", 3, 8, len(body) + 8) + body


def edit_layout(name, layout):
    background = lambda kind, value: attr(0x010100D4, "background", kind, value)
    text_color = lambda value: attr(0x01010098, "textColor", COLOR, value)
    text_size = lambda value: attr(0x01010095, "textSize", DIMENSION, sp(value))
    weight = attr(0x01010097, "textStyle", FLAGS, 1)
    margin = (attr(0x010103B5, "layout_marginStart", DIMENSION, dp(9)),
              attr(0x010103B6, "layout_marginEnd", DIMENSION, dp(9)))
    card_radius = lambda value: attr(0x7F040119, "cardCornerRadius", DIMENSION, dp(value), APP)
    card_color = lambda value: attr(0x7F040118, "cardBackgroundColor", COLOR, value, APP)

    if name == "res/6eT.xml":  # Main player and conventional mini-player.
        layout.add_player_title(0x7F0B095C)
        layout.set(0x7F0B07AE, *margin, background(REFERENCE, 0x7F08080C))
        layout.set(0x7F0B0EB6, card_radius(18))
        layout.set(0x7F0B0D96, weight, text_size(24), text_color(INK))
        layout.set(0x7F0B0124, text_color(MUTED))
    elif name == "res/mKt.xml":  # Swipeable mini-player.
        layout.set(0x7F0B0210, *margin, card_radius(12), card_color(MINI))
        layout.set(0x7F0B0CD8, card_radius(8))
        layout.set(0x7F0B0CD9, weight, text_color(INK))
        layout.set(0x7F0B0CD6, text_color(MUTED))
    elif name == "res/msd.xml":  # Bottom navigation.
        layout.set(None, background(COLOR, 0xFF140E1E),
                   attr(0x7F0407D8, "tabIndicatorFullWidth", BOOL, 0, APP),
                   attr(0x7F0407DA, "tabIndicatorHeight", DIMENSION, dp(3), APP),
                   attr(0x7F0407D7, "tabIndicatorColor", COLOR, LAVENDER, APP))
    elif name == "res/gAx.xml":  # Queue and lyrics sheet.
        layout.set(None, background(COLOR, PANEL))
    elif name == "res/layout/morphe_settings_with_toolbar.xml":
        layout.set("LinearLayout", background(COLOR, 0xFF100C19))
        for view in (0x7F0B0F09, 0x7F0B0F0A):
            layout.set(view, background(COLOR, PANEL))
    elif name == "res/ZjZ.xml":  # Discover and Library carousel cards.
        layout.set(0x7F0B0E0C, background(REFERENCE, 0x7F08080C))
        layout.set(0x7F0B0D96, weight, text_color(INK))
        layout.set(0x7F0B0CAB, text_color(MUTED))
    elif name == "res/3OE.xml":  # Discover and Library shelf headings.
        layout.set(0x7F0B021E, weight, text_size(22), text_color(INK))
        layout.set(0x7F0B021C, text_color(MUTED))
    elif name == "res/UCN.xml":  # Search result card.
        layout.set(0x7F0B0D96, weight, text_color(INK))
        layout.set(0x7F0B0CAB, text_color(MUTED))
    elif name in {"res/XS7.xml", "res/nPL.xml"}:  # Search field variants.
        layout.set(0x7F0B0B31, text_color(INK),
                   attr(0x0101009A, "textColorHint", COLOR, MUTED),
                   background(REFERENCE, 0x7F080811))
    elif name == "res/qbr.xml":  # Native transport.
        layout.set(0x7F0B093B, background(REFERENCE, 0x7F080565),
                   attr(0x01010121, "tint", COLOR, 0xFF2C1449))
    elif name in {"res/clo.xml", "res/p9g.xml", "res/V5M.xml", "res/TJT.xml"}:
        layout.set("corners", attr(0x010101A8, "radius", DIMENSION, dp(12)))
        layout.set("solid", attr(0x010101A5, "color", COLOR, PANEL if name != "res/TJT.xml" else 0xFF251937))
        if name == "res/clo.xml":
            layout.add_child("shape", "stroke", attr(0x01010159, "width", DIMENSION, dp(1)), attr(0x010101A5, "color", COLOR, BORDER))
    elif name == "res/mA1.xml":  # Round lavender transport background.
        layout.add_child("shape", "solid", attr(0x010101A5, "color", COLOR, 0xFFDFC7FF))
    elif name == "res/LVH.xml":  # Alternate transport badge.
        layout.set("solid", attr(0x010101A5, "color", COLOR, 0xFFDFC7FF))
    elif name == "res/d9P.xml":  # Lower player gradient.
        layout.set("gradient", attr(0x0101019D, "startColor", COLOR, 0xFF110D1A),
                   attr(0x0101020B, "centerColor", COLOR, 0x66251337),
                   attr(0x0101019E, "endColor", COLOR, 0x001B1329))
    elif name in ICONS:
        layout.set("path", attr(0x01010404, "fillColor", COLOR, 0),
                   attr(0x01010405, "pathData", STRING, ICONS[name]),
                   attr(0x01010406, "strokeColor", COLOR, INK),
                   attr(0x01010407, "strokeWidth", FLOAT, float_bits(1.8)),
                   attr(0x0101040B, "strokeLineCap", INTEGER, 1),
                   attr(0x0101040C, "strokeLineJoin", INTEGER, 1))


def native_layouts(apk, chunk_header, append_string_pool):
    names = ("6eT", "mKt", "msd", "ZjZ", "3OE", "UCN", "XS7", "nPL", "qbr", "clo", "p9g", "V5M", "TJT", "mA1", "LVH", "gAx", "d9P")
    result = {}
    for filename in [*(f"res/{name}.xml" for name in names), *ICONS, "res/layout/morphe_settings_with_toolbar.xml"]:
        layout = AndroidXml(apk.read(filename), chunk_header, append_string_pool)
        edit_layout(filename, layout)
        result[filename] = layout.build()
    return result


def signed_in_home_resources(apk, chunk_header, append_string_pool):
    """Style the signed-in browse templates without changing their view hierarchy."""
    background = attr(0x010100D4, "background", COLOR, PANEL)
    side_padding = (
        attr(0x010103B3, "paddingStart", DIMENSION, dp(16)),
        attr(0x010103B4, "paddingEnd", DIMENSION, dp(16)),
    )
    section_title = (
        attr(0x01010095, "textSize", DIMENSION, sp(22)),
        attr(0x01010097, "textStyle", FLAGS, 1),
        attr(0x01010098, "textColor", COLOR, INK),
    )
    edits = {
        "res/dqN.xml": {0x7F0B0118: (background,)},  # Top-level browse app bar.
        "res/khK.xml": {0x7F0B0118: (background,)},  # Alternate browse app bar.
        "res/ZdA.xml": {0x7F0B0118: (background,)},  # Unlimited browse app bar.
        "res/0q-.xml": {"gradient": (  # Backdrop above the first shelf.
            attr(0x0101019D, "startColor", COLOR, 0xE8301C46),
            attr(0x0101019E, "endColor", COLOR, 0xFF100C19),
        )},
        "res/K-X.xml": {0x7F0B024E: side_padding},  # Filter strip.
        "res/k21.xml": {0x7F0B0211: side_padding, 0x7F0B0212: side_padding},  # Shelf rails.
        "res/42v.xml": {0x7F0B0D96: section_title},  # Shelf title.
        "res/msd.xml": {None: (  # Bottom tabs.
            attr(0x7F0407E7, "tabSelectedTextColor", COLOR, LAVENDER, APP),
            attr(0x7F0407EB, "tabTextColor", COLOR, MUTED, APP),
        )},
    }
    resources = {destination: apk.read(source) for destination, source in TOOLBAR_WORDMARKS.items()}
    for filename, targets in edits.items():
        layout = AndroidXml(apk.read(filename), chunk_header, append_string_pool)
        for target, values in targets.items():
            layout.set(target, *values)
        resources[filename] = layout.build()
    return resources
