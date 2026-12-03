"""Draws start and finish illustrations for library exercises that have no photos.

Usage: python3 tools/draw-exercises.py   (writes img/ex/<id>/0.svg and 1.svg)
Each pose lists joint positions for a side-on figure facing right, in figure space
(floor at y=520). The same figure, colours and frame are used for every drawing so
the set looks like one family. Same 850x567 frame as the free-exercise-db photos.
"""
import os

W, H = 850, 567
INK, FAR, SKIN_FAR = '#2b3a55', '#9aa5ba', '#9aa5ba'
BELL, BELL_DK, BELL_HI = '#0b57d0', '#083f99', '#6f9ff0'
BG = '#f4f6fa'

# Standing lower body and trunk shared by every pose.
BASE = dict(toe=(482, 520), heel=(410, 520), ankle=(422, 510), knee=(430, 418), hip=(418, 322),
            shoulder=(432, 182), neck=(436, 150), head=(442, 116))


def line(a, b, w, c):
    return f'<line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}" stroke="{c}" stroke-width="{w}" stroke-linecap="round"/>'


def bell(grip, up, back=0):
    """A kettlebell held by the horns at `grip`; `up` puts the bell above the hands."""
    gx, gy = grip
    d = -1 if up else 1
    cx, cy = gx - back, gy + d * 44
    hy = cy - d * 18
    handle = (f'<path d="M{cx - 17},{hy} C{cx - 19},{gy - d * 2} {gx - 16},{gy} {gx},{gy} '
              f'C{gx + 16},{gy} {cx + 19},{gy - d * 2} {cx + 17},{hy}" fill="none" stroke="{BELL_DK}" stroke-width="8" stroke-linecap="round"/>')
    ball = (f'<circle cx="{cx}" cy="{cy}" r="27" fill="{BELL}"/>'
            f'<ellipse cx="{cx - 9}" cy="{cy - 9}" rx="8" ry="5" fill="{BELL_HI}" opacity=".55" transform="rotate(-35 {cx - 9} {cy - 9})"/>'
            f'<rect x="{cx - 20}" y="{cy + d * 22 - (3 if d > 0 else 3)}" width="40" height="6" rx="3" fill="{BELL_DK}"/>')
    return handle + ball


def figure(elbow, hand, grip_up, bell_behind_head=False, back=0):
    j = BASE
    out = []
    # far leg and far arm, lighter and set back, for depth
    off = (-10, -2)
    sh = lambda p: (p[0] + off[0], p[1] + off[1])
    out.append(line(sh(j['hip']), sh(j['knee']), 40, FAR))
    out.append(line(sh(j['knee']), sh(j['ankle']), 30, FAR))
    out.append(line(sh(j['heel']), sh(j['toe']), 17, FAR))
    out.append(line(sh(j['shoulder']), sh(elbow), 27, FAR))
    out.append(line(sh(elbow), sh(hand), 22, FAR))
    if bell_behind_head:
        out.append(bell(hand, grip_up, back))
    # trunk, neck, head
    out.append(line(j['hip'], j['shoulder'], 68, INK))
    out.append(line(j['shoulder'], j['neck'], 24, INK))
    hx, hy = j['head']
    out.append(f'<circle cx="{hx}" cy="{hy}" r="34" fill="{INK}" stroke="{BG}" stroke-width="4"/>')
    out.append(f'<path d="M{hx + 31},{hy - 2} l10,8 l-9,3 z" fill="{INK}"/>')
    # near leg
    out.append(line(j['hip'], j['knee'], 42, INK))
    out.append(line(j['knee'], j['ankle'], 31, INK))
    out.append(line(j['heel'], j['toe'], 18, INK))
    # near arm (outlined so it reads over the head)
    for w, c in ((37, BG), (28, INK)):
        out.append(line(j['shoulder'], elbow, w, c))
    for w, c in ((32, BG), (23, INK)):
        out.append(line(elbow, hand, w, c))
    if not bell_behind_head:
        out.append(bell(hand, grip_up, back))
    return ''.join(out)


def svg(body, title):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-label="{title}">
<title>{title}</title>
<defs><radialGradient id="g" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="{BG}"/></radialGradient></defs>
<rect width="{W}" height="{H}" fill="url(#g)"/>
<rect y="520" width="{W}" height="47" fill="#e6eaf1"/>
<ellipse cx="438" cy="521" rx="120" ry="9" fill="#cfd6e2"/>
<g transform="translate(64 76) scale(.85)">{body}</g>
</svg>
'''


# Arm poses: (elbow, hand, bell above hands?, bell behind head?)
CHEST = ((458, 262), (490, 196), True, False)        # bell upside down in front of the chest
BEHIND = ((484, 118), (402, 138), True, True)        # elbows forward by the face, bell behind the head
PRESS_UP = ((438, 98), (444, 18), True, False)       # arms straight up, bell upside down on top
OH_STRAIGHT = ((436, 98), (432, 18), False, True, 30)   # arms straight up, bell hanging behind the hands
OH_BENT = ((450, 100), (384, 140), False, True)      # upper arms by the head, bell lowered behind it

EXERCISES = {
    'Kettlebell_Halo': ('Kettlebell halo', CHEST, BEHIND),
    'Kettlebell_Halo_With_Overhead_Extension': ('Kettlebell halo with overhead extension', BEHIND, PRESS_UP),
    'Kettlebell_Overhead_Triceps_Extension': ('Kettlebell overhead triceps extension', OH_STRAIGHT, OH_BENT),
}

if __name__ == '__main__':
    root = os.path.join(os.path.dirname(__file__), '..', 'img', 'ex')
    for ex_id, (name, start, finish) in EXERCISES.items():
        os.makedirs(os.path.join(root, ex_id), exist_ok=True)
        for n, (pose, label) in enumerate(((start, 'start'), (finish, 'finish'))):
            with open(os.path.join(root, ex_id, f'{n}.svg'), 'w') as f:
                f.write(svg(figure(*pose), f'{name}: {label} position'))
    print('drew', len(EXERCISES) * 2, 'images')
