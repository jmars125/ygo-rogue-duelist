"""Render offline campaign booster covers and token reference tiles."""

from functools import lru_cache
from hashlib import sha256
from shutil import copyfile

from PIL import Image, ImageDraw, ImageFont, ImageOps


def render(root, web, cards, packs, base_packs, duelists):
    font = root / 'assets/fonts/BebasNeue-Regular.ttf'
    body = root / 'assets/fonts/Spectral-Medium.ttf'
    title = ImageFont.truetype(font, 38)
    label = ImageFont.truetype(body, 17)
    pack_fonts = [ImageFont.truetype(font, size) for size in (27, 23, 19)]
    palette = {
        'Synchro': '#d9dce7', 'Xyz': '#bd9bed', 'Pendulum': '#91d7ac', 'Link': '#86b8ff',
        'Spell': '#74cece', 'Trap': '#ed9bc3', 'Effect': '#dfb479', 'Normal': '#e8c996', 'Token': '#c5c8ce',
        'Fusion': '#ee92b1', 'Ritual': '#929de5'
    }

    def image(path, name, caption, color, style):
        path.parent.mkdir(parents=True, exist_ok=True)
        tile = Image.new('RGB', (288, 420), '#141b24')
        draw = ImageDraw.Draw(tile)
        draw.rounded_rectangle((9, 9, 278, 410), radius=21, outline=color, width=3)
        draw.rounded_rectangle((18, 18, 269, 401), radius=17, outline='#3f4b5a', width=1)
        for radius in (31, 56, 83):
            draw.ellipse((144-radius, 170-radius, 144+radius, 170+radius), outline=color, width=1)
        vertices = [(144, 92), (205, 170), (144, 248), (83, 170)]
        step = style % 4
        draw.line([vertices[(step+i)%4] for i in range(5)], fill=color, width=3)
        for x, y in (vertices[step], vertices[(step+1)%4]):
            draw.ellipse((x-5, y-5, x+5, y+5), fill=color)
        words = name.split()
        lines, line = [], ''
        for word in words:
            phrase = f'{line} {word}'.strip()
            if line and draw.textlength(phrase, font=title) > 222:
                lines.append(line)
                line = word
            else:
                line = phrase
        lines.append(line)
        draw.multiline_text((144, 315-(len(lines)-1)*18), '\n'.join(lines), font=title, fill='#eff2fa',
                            align='center', anchor='mm', spacing=0)
        draw.text((144, 381), caption, font=label, fill=color, anchor='mm')
        tile.save(path, format='JPEG', quality=86, optimize=True)

    for card in cards:
        relative = f'assets/cards/{card["id"]}.jpg'
        if not (root / relative).is_file():
            kind = card['type'].split()[0]
            image(web / relative, card['name'], card['type'], palette.get(kind, '#9fc7ed'), card['id'])
    pack_dir = root/'assets/packs'
    web_dir = web/'assets/packs'
    web_dir.mkdir(parents=True, exist_ok=True)
    production_covers = {}
    for pack in base_packs:
        key = pack['name'].casefold(), pack.get('region'), pack.get('date')
        path = pack_dir/(pack['id']+'.jpg')
        if path.is_file():
            production_covers[key] = path

    by_pack = {row['pack']: row['id'] for row in duelists}
    portraits = sorted(by_pack.values())

    @lru_cache(maxsize=100)
    def product_image(path, is_card):
        with Image.open(path) as raw:
            art = raw.convert('RGBA')
        if is_card:
            w, h = art.size
            art = art.crop((round(w*.105), round(h*.196), round(w*.895), round(h*.635)))
            return ImageOps.fit(art, (236, 252), Image.Resampling.LANCZOS)
        art.thumbnail((245, 265), Image.Resampling.LANCZOS)
        return art

    for pack in packs:
        pid = pack['id']
        target = web_dir/(pid+'.jpg')
        key = pack['name'].casefold(), pack.get('region'), pack.get('date')
        supplied = pack_dir/target.name
        real_cover = supplied if supplied.is_file() else production_covers.get(key)
        if real_cover:
            copyfile(real_cover, target)
            continue

        seed = int.from_bytes(sha256(pid.encode()).digest()[:4], 'little')
        color = palette.get(pack.get('style'), tuple(palette.values())[seed % len(palette)])
        possible = dict.fromkeys([*pack.get('starter', ()), *pack['rare'], *pack['common']])
        card_paths = [path for cid in possible if (path := root/'assets/cards'/f'{cid}.jpg').is_file()]
        portrait = by_pack.get(pid)
        illustration = root/'assets/generations/boosters'/(pid+'.jpg')
        if illustration.is_file():
            art = product_image(illustration, False)
        elif portrait is not None or not card_paths:
            path = root/'assets/generations'/f'duelist-{portrait or portraits[seed % len(portraits)]}.png'
            art = product_image(path, False)
        else:
            art = product_image(card_paths[seed % len(card_paths)], True)

        foil = Image.new('RGBA', (288, 420), '#182137')
        draw = ImageDraw.Draw(foil)
        draw.rounded_rectangle((5, 5, 282, 414), radius=17, fill='#0a1323', outline=color, width=2)
        draw.rounded_rectangle((21, 42, 266, 303), radius=12, fill='#25314a', outline=color, width=2)
        foil.alpha_composite(art, ((288-art.width)//2, 301-art.height))
        draw.rectangle((21, 301, 266, 303), fill=color)
        for offset in range(0, 234, 5):
            for y in (15, 394):
                draw.line((27+offset, y, 27+offset, y+11), fill=color if offset % 3 == 0 else '#3c4659')
        for pack_title in pack_fonts:
            lines = ['']
            for word in pack['name'].split():
                phrase = f'{lines[-1]} {word}'.strip()
                if lines[-1] and draw.textlength(phrase, font=pack_title) > 224:
                    lines.append(word)
                else:
                    lines[-1] = phrase
            if len(lines) <= 3:
                break
        draw.multiline_text((144, 345), '\n'.join(lines), anchor='mm', align='center',
                            font=pack_title, fill='#f2f5ff', spacing=0)
        draw.text((144, 384), 'CAMPAIGN COVER', anchor='mm', font=label, fill=color)
        foil.convert('RGB').save(target, quality=88, optimize=True)
