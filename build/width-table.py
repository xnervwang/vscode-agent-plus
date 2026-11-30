#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
"""Writes the table of wide characters in shared/host/text-width.js from this Python's unicodedata.

    python3 build/width-table.py           rewrite the table and its Unicode version
    python3 build/width-table.py --check   exit 1 if the file does not hold this Python's table

Run it with the newest Python at hand: an older one knows fewer characters, and the table it writes counts the
characters assigned since as narrow.
"""
import os
import re
import sys
import unicodedata

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "shared", "host", "text-width.js")
START, END = "// width-table: start", "// width-table: end"


def ranges():
    out = []
    for cp in range(sys.maxunicode + 1):
        if unicodedata.east_asian_width(chr(cp)) in ("W", "F"):
            if out and out[-1][1] == cp - 1:
                out[-1][1] = cp
            else:
                out.append([cp, cp])
    return out


def block():
    pairs = ["[0x%x, 0x%x]" % (a, b) for a, b in ranges()]
    lines, line = [], ""
    for p in pairs:
        if len(line) + len(p) + 2 > 118:
            lines.append(line.rstrip())
            line = ""
        line += p + ", "
    lines.append(line.rstrip())
    return "\n".join([START, "const UNICODE = '%s';" % unicodedata.unidata_version, "const WIDE = ["]
                     + ["  " + l for l in lines] + ["];", END])


def main():
    text = open(FILE, encoding="utf-8").read()
    pattern = re.compile(re.escape(START) + r".*?" + re.escape(END), re.S)
    if not pattern.search(text):
        sys.exit("text-width.js has no %r ... %r block" % (START, END))
    new = pattern.sub(lambda _: block(), text)
    if "--check" in sys.argv[1:]:
        if new != text:
            sys.exit("text-width.js does not hold the table of Unicode %s" % unicodedata.unidata_version)
        return
    with open(FILE, "w", encoding="utf-8", newline="\n") as f:
        f.write(new)


if __name__ == "__main__":
    main()
