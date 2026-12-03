#!/usr/bin/env python3
"""Crop an icon on a dark background to its subject, with uniform padding, and resize it.

Generated icons come out with the subject at very different sizes. This finds the subject's
bounding box, centres it in a square in which it fills a set fraction, and resizes that square,
so a set of icons reads as one family at small sizes.

Usage: normalise_art.py SOURCE DEST --size 256 --fill 0.62
"""
import argparse

from PIL import Image


def median(values):
    ordered = sorted(values)
    return ordered[len(ordered) // 2]


def normalise(source, dest, size, fill):
    image = Image.open(source).convert("RGB")
    width, height = image.size

    # The background is whatever colour the border of the image is.
    border = [image.getpixel((x, y)) for x in range(0, width, 6) for y in (2, height - 3)]
    border += [image.getpixel((x, y)) for y in range(0, height, 6) for x in (2, width - 3)]
    background = tuple(median([pixel[channel] for pixel in border]) for channel in range(3))
    background_luminance = (background[0] * 299 + background[1] * 587 + background[2] * 114) // 1000

    # The subject is everything clearly brighter than the background (the soft glow is not).
    threshold = background_luminance + 48
    box = image.convert("L").point(lambda value: 255 if value > threshold else 0).getbbox()
    if box is None:
        image.resize((size, size), Image.LANCZOS).save(dest)
        return

    left, top, right, bottom = box
    side = round(max(right - left, bottom - top) / fill)
    centre_x, centre_y = (left + right) / 2, (top + bottom) / 2
    square = Image.new("RGB", (side, side), background)
    square.paste(image, (round(side / 2 - centre_x), round(side / 2 - centre_y)))
    square.resize((size, size), Image.LANCZOS).save(dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source")
    parser.add_argument("dest")
    parser.add_argument("--size", type=int, default=256)
    parser.add_argument("--fill", type=float, default=0.62, help="fraction of the square the subject fills")
    args = parser.parse_args()
    normalise(args.source, args.dest, args.size, args.fill)
