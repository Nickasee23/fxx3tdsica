#!/usr/bin/env python3
"""Уменьшенные копии фонов для web/public/static/design (нужен Pillow: pip install pillow).
Создаёт w1280/, w1600/, w1920/ рядом с исходниками и печатает таблицу DIMS для web/src/lib/bgsrc.js.
Исходники не изменяются."""
import glob, json, os
from PIL import Image
D = os.path.join(os.path.dirname(__file__), '..', 'web', 'public', 'static', 'design')
dims = {}
for f in sorted(glob.glob(os.path.join(D, '*.jpg'))):
    name = os.path.basename(f); im = Image.open(f); W, H = im.size; dims[name[:-4]] = [W, H]
    for w in (1280, 1600, 1920):
        if w >= W: continue
        os.makedirs(os.path.join(D, f'w{w}'), exist_ok=True)
        out = os.path.join(D, f'w{w}', name)
        if not os.path.exists(out):
            im.convert('RGB').resize((w, round(H * w / W)), Image.LANCZOS).save(out, 'JPEG', quality=85, optimize=True, progressive=True, subsampling='4:2:0')
# WebP-копии (исходник и все уменьшенные): srcset в web/src/lib/bgsrc.js ссылается на них
for f in glob.glob(os.path.join(D, '**', '*.jpg'), recursive=True):
    out = f[:-4] + '.webp'
    if not os.path.exists(out):
        Image.open(f).convert('RGB').save(out, 'WEBP', quality=80, method=6)
print('const DIMS = ' + json.dumps(dims, separators=(',', ':')) + ';')
