"""Import exact-ID card scans and exact pack covers from local artwork folders."""

import argparse
from io import BytesIO
from pathlib import Path
import sys

from PIL import Image, ImageOps
from safe_write import write_bytes

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import generations


def import_images(folder, destination, ids, dimensions, aspect):
    count = 0
    for source in sorted(folder.iterdir()):
        if source.stem not in ids or source.suffix.lower() not in {'.jpg', '.jpeg', '.png', '.webp'}:
            continue
        target = destination / (source.stem + '.jpg')
        if target.is_file():
            continue
        try:
            with Image.open(source) as raw:
                image = ImageOps.exif_transpose(raw).convert('RGB')
        except OSError:
            print(f'Skipping {source.name}: unreadable image')
            continue
        if image.width < 100 or not aspect[0] < image.width / image.height < aspect[1]:
            print(f'Skipping {source.name}: unexpected scan dimensions {image.size}')
            continue
        image.thumbnail(dimensions, Image.Resampling.LANCZOS)
        encoded = BytesIO()
        image.save(encoded, format='JPEG', quality=91, optimize=True)
        write_bytes(target, encoded.getvalue())
        count += 1
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cards', type=Path, help='Folder of full card scans named by original printing ID')
    parser.add_argument('--packs', type=Path, help='Folder of covers named by the game’s pack ID')
    args = parser.parse_args()
    if not (args.cards or args.packs):
        parser.error('Supply --cards, --packs, or both.')
    if args.cards:
        cards = {str(row['id']) for row in generations.runtime_cards()} | {str(cid) for cid in generations.SKILLS}
        count = import_images(args.cards, ROOT/'assets/cards', cards, (288, 420), (.60, .79))
        print(f'Imported {count} card scans.')
    if args.packs:
        count = import_images(args.packs, ROOT/'assets/packs', set(generations.PACKS), (384, 600), (.27, .92))
        print(f'Imported {count} pack covers.')


if __name__ == '__main__':
    main()
