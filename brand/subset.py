"""Subset the local variable CJK font files for the text of this page."""
from base64 import b64encode
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from io import BytesIO
import json
import sys

root = Path('../node_modules/@fontsource-variable/noto-sans-sc')
text = {ord(c) for c in sys.stdin.read() if ord(c) > 255}
for shard, ranges in json.loads((root/'unicode.json').read_text()).items():
    keep = set()
    for item in ranges.split(','):
        pair = item.strip()[2:].split('-')
        first, last = int(pair[0],16), int(pair[-1],16)
        keep.update(cp for cp in text if first <= cp <= last)
    if not keep:
        continue
    font = TTFont(root/'files'/('noto-sans-sc-'+shard.strip('[]')+'-wght-normal.woff2'))
    keep.intersection_update(font.getBestCmap())
    if not keep:
        continue
    sub = subset.Subsetter()
    sub.populate(unicodes=keep)
    sub.subset(font)
    buf = BytesIO()
    font.save(buf)
    print('@font-face{font-family:BitSC;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,' + b64encode(buf.getvalue()).decode() + ') format("woff2");unicode-range:' + ','.join('U+%X'%u for u in sorted(keep)) + '}')
    text -= keep
if any(0x4e00 <= cp <= 0x9fff for cp in text):
    raise ValueError('Missing Chinese glyphs: ' + ''.join(map(chr, sorted(text))))
