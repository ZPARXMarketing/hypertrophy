"""Builds library.json from the public-domain free-exercise-db (github.com/yuhonas/free-exercise-db).

Usage: python3 tools/build-library.py path/to/exercises.json > library.json
Source: https://raw.githubusercontent.com/yuhonas/free-exercise-db/<COMMIT>/dist/exercises.json
Photos are served from jsDelivr at the same pinned commit (see IMG_BASE in app.js).
Exercises with no photos get our own drawings from img/ex/ (tools/draw-exercises.py).
"""
import json, os, re, sys

# free-exercise-db muscle -> our body-map region
REGION = {
    'chest': 'chest', 'shoulders': 'shoulders', 'biceps': 'biceps', 'triceps': 'triceps',
    'forearms': 'forearms', 'abdominals': 'abs', 'neck': 'neck', 'traps': 'traps',
    'middle back': 'traps', 'lats': 'lats', 'lower back': 'lowerback', 'glutes': 'glutes',
    'abductors': 'glutes', 'adductors': 'adductors', 'quadriceps': 'quads',
    'hamstrings': 'hamstrings', 'calves': 'calves',
}
# Bodyweight moves that need something to hang from or dip on.
BAR = re.compile(r'pull-?ups?|pullup|chin|muscle up|hanging|parallel bar|ring dip|dips - chest|parallel bar dip|rope climb|toes to bar|rear pull-up|v-bar pullup|gorilla|otis', re.I)
EQUIP = {
    'body only': 'bw', None: 'bw', 'dumbbell': 'db', 'barbell': 'bb', 'e-z curl bar': 'bb',
    'kettlebells': 'kb', 'cable': 'cable', 'machine': 'machine', 'bands': 'band',
    'medicine ball': 'ball', 'exercise ball': 'ball', 'other': 'other',
}
LEVEL = {'beginner': 1, 'intermediate': 2, 'expert': 3}

def uniq(xs):
    out = []
    for x in xs:
        if x and x not in out:
            out.append(x)
    return out

src = json.load(open(sys.argv[1]))
lib = []
for x in src:
    if x['category'] == 'stretching' or x['equipment'] == 'foam roll' or not x['primaryMuscles']:
        continue
    eq = EQUIP.get(x['equipment'], 'other')
    if eq in ('bw', 'other') and BAR.search(x['name']):
        eq = 'bar'
    p = uniq(REGION.get(m) for m in x['primaryMuscles'])
    s = [m for m in uniq(REGION.get(m) for m in x['secondaryMuscles']) if m not in p]
    lib.append({
        'id': x['id'], 'n': x['name'], 'e': eq, 'p': p, 's': s,
        'l': LEVEL.get(x['level'], 2), 'c': x['category'],
        'img': len(x['images']), 'how': x['instructions'],
    })
# No photos upstream: use our own drawings (tools/draw-exercises.py) when they exist.
OWN = os.path.join(os.path.dirname(__file__), '..', 'img', 'ex')
for r in lib:
    if not r['img'] and all(os.path.exists(os.path.join(OWN, r['id'], f'{n}.svg')) for n in (0, 1)):
        r['img'], r['own'] = 2, 1
lib.sort(key=lambda r: r['n'].lower())
json.dump(lib, sys.stdout, ensure_ascii=False, separators=(',', ':'))
