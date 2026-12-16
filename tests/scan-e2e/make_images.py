# Builds the three test photographs used by the CORTEXA Scan browser tests (needs Pillow). Output: /tmp/scan
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
os.makedirs('/tmp/scan', exist_ok=True)
def letter(w=900, h=1200, shadow=False, yellow=False):
    im = Image.new('RGB', (w, h), (232, 222, 180) if yellow else (238, 236, 228)); d = ImageDraw.Draw(im); f = ImageFont.load_default()
    d.text((60, 60), 'FEDERAL CAPITAL TERRITORY ADMINISTRATION', fill=(20, 20, 30), font=f)
    for i in range(30): d.text((60, 120 + i * 28), 'Reference FCTA/DEV/2026/%04d  Lorem ipsum dolor sit amet, consectetur' % i, fill=(30, 30, 40), font=f)
    d.ellipse((560, 900, 780, 1120), outline=(30, 60, 160), width=6); d.line((100, 1100, 300, 1060, 380, 1110), fill=(20, 20, 120), width=3)
    if shadow:
        px = im.load()
        for y in range(h):
            for x in range(w):
                k = 0.55 + 0.45 * (x / w); r, g, b = px[x, y]; px[x, y] = (int(r * k), int(g * k), int(b * k))
    return im
pg = letter(); desk = Image.new('RGB', (2000, 1600), (38, 28, 22))
desk.paste(pg.rotate(8, expand=True, resample=Image.BICUBIC), (450, 120), Image.new('L', pg.size, 255).rotate(8, expand=True)); desk.save('/tmp/scan/tilted_on_desk.jpg', quality=90)
letter(700, 1500, shadow=True, yellow=True).save('/tmp/scan/shadowed.jpg', quality=88)
ex = Image.Exif(); ex[0x010F] = 'TestPhone'; g = ex.get_ifd(0x8825); g[1] = 'N'; g[2] = (9.0, 4.0, 30.0); g[3] = 'E'; g[4] = (7.0, 29.0, 0.0)
letter(700, 1500, shadow=True, yellow=True).save('/tmp/scan/shadowed_gps.jpg', quality=88, exif=ex)  # carries location data, which export must strip
letter(400, 520).filter(ImageFilter.GaussianBlur(3)).save('/tmp/scan/blurry_small.jpg', quality=80)
