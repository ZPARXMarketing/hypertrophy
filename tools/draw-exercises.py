"""Draws start and finish illustrations for exercises that have no photos.

Usage: python3 tools/draw-exercises.py   (writes img/ex/<id>/0.svg and 1.svg)

Every drawing is the same side-on figure, colours and 850x567 frame (the photos'
size), so the set reads as one family: navy body, far-side limbs in grey, gear in
the app's accent blue, furniture in light grey. Poses are built from joint angles
with fixed limb lengths (figure space, floor at y=520), or solved from where the
hands and feet are planted (`reach`).
"""
import math
import os

W, H = 850, 567
INK, FAR, BG = '#2b3a55', '#9aa5ba', '#f4f6fa'
GEAR, GEAR_DK, GEAR_HI = '#0b57d0', '#083f99', '#6f9ff0'
FURN, FURN_DK = '#c9d0dc', '#aeb7c6'
FLOOR = 520

TORSO, NECK, HEAD_D, UARM, FARM, THIGH, SHIN, FOOT = 140, 32, 66, 82, 80, 97, 92, 62
OFF = (-10, -2)  # where the far-side limbs sit, for depth


# ---------- geometry ----------
def at(p, ang, length):
    a = math.radians(ang)
    return (p[0] + length * math.cos(a), p[1] + length * math.sin(a))


def angle(a, b):
    return math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))


def reach(a, c, l1, l2, bend=1):
    """Two-link IK: the joint between a and c (elbow or knee). bend picks the side."""
    dx, dy = c[0] - a[0], c[1] - a[1]
    d = min(math.hypot(dx, dy), l1 + l2 - 0.01)
    base = math.atan2(dy, dx)
    cos_a = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)
    off = math.acos(max(-1, min(1, cos_a)))
    t = base - bend * off
    return (a[0] + l1 * math.cos(t), a[1] + l1 * math.sin(t))


def apex(a, b, la, lb, side=-1):
    """The point la from a and lb from b (a triangle's third corner); side picks above/below."""
    d = math.hypot(b[0] - a[0], b[1] - a[1])
    x = (la * la - lb * lb + d * d) / (2 * d)
    y = math.sqrt(max(0, la * la - x * x))
    ux, uy = (b[0] - a[0]) / d, (b[1] - a[1]) / d
    return (a[0] + ux * x - side * uy * y, a[1] + uy * x + side * ux * y)


def shift(p, o=OFF):
    return (p[0] + o[0], p[1] + o[1])


# ---------- a pose ----------
def body(hip, torso, face=1, tilt=0, nose=True):
    """Trunk from the hip at `torso` degrees (-90 is straight up). face=1 looks to the
    torso's right-hand side (forward when standing), -1 the other way."""
    sh = at(hip, torso, TORSO)
    return dict(hip=hip, sh=sh, neck=at(sh, torso + tilt, NECK), head=at(sh, torso + tilt, HEAD_D),
                look=(torso + tilt + 90 * face) if nose else None)


def leg(hip, thigh, shin, foot):
    kn = at(hip, thigh, THIGH)
    an = at(kn, shin, SHIN)
    return dict(kn=kn, an=an, toe=at(an, foot, FOOT))


def leg_to(hip, an, foot, bend=1):
    return dict(kn=reach(hip, an, THIGH, SHIN, bend), an=an, toe=at(an, foot, FOOT))


def arm(sh, upper, fore):
    el = at(sh, upper, UARM)
    return dict(el=el, ha=at(el, fore, FARM))


def arm_to(sh, ha, bend=1):
    return dict(el=reach(sh, ha, UARM, FARM, bend), ha=ha)


def far(d):
    return {k: shift(v) for k, v in d.items() if isinstance(v, tuple)}


def stand(hip=(418, 322), torso=-84):
    """Standing trunk and legs, feet flat."""
    p = body(hip, torso)
    p.update(leg_to(hip, (422, 510), 0))
    return p


# ---------- drawing ----------
def line(a, b, w, c):
    return f'<line x1="{a[0]:.0f}" y1="{a[1]:.0f}" x2="{b[0]:.0f}" y2="{b[1]:.0f}" stroke="{c}" stroke-width="{w}" stroke-linecap="round"/>'


def rect(x, y, w, h, c=FURN, r=6):
    return f'<rect x="{x:.0f}" y="{y:.0f}" width="{w:.0f}" height="{h:.0f}" rx="{r}" fill="{c}"/>'


def figure(p, f=None, back='', mid='', front=''):
    """p: near-side joints. f: far-side joints (defaults to p, set back a little)."""
    f = {**far(p), **(f or {})}
    o = [back]
    o.append(line(f['hip'], f['kn'], 40, FAR) + line(f['kn'], f['an'], 30, FAR) + line(f['an'], f['toe'], 17, FAR))
    o.append(line(f['sh'], f['el'], 27, FAR) + line(f['el'], f['ha'], 22, FAR))
    o.append(mid)
    o.append(line(p['hip'], p['sh'], 68, INK) + line(p['sh'], p['neck'], 24, INK))
    hx, hy = p['head']
    o.append(f'<circle cx="{hx:.0f}" cy="{hy:.0f}" r="34" fill="{INK}" stroke="{BG}" stroke-width="4"/>')
    if p.get('look') is not None:  # a small nose shows which way the face looks
        a = p['look']
        tip, l, r = at(p['head'], a, 43), at(p['head'], a - 22, 31), at(p['head'], a + 18, 31)
        o.append(f'<path d="M{l[0]:.0f},{l[1]:.0f} L{tip[0]:.0f},{tip[1]:.0f} L{r[0]:.0f},{r[1]:.0f} z" fill="{INK}"/>')
    o.append(line(p['hip'], p['kn'], 42, INK) + line(p['kn'], p['an'], 31, INK) + line(p['an'], p['toe'], 18, INK))
    for w, c in ((37, BG), (28, INK)):
        o.append(line(p['sh'], p['el'], w, c))
    for w, c in ((32, BG), (23, INK)):
        o.append(line(p['el'], p['ha'], w, c))
    o.append(front)
    xs = [v[0] for k, v in p.items() if isinstance(v, tuple) and k != 'look']
    shadow = f'<ellipse cx="{(min(xs) + max(xs)) / 2:.0f}" cy="{FLOOR + 1}" rx="{(max(xs) - min(xs)) / 2 + 40:.0f}" ry="10" fill="#cfd6e2"/>'
    return shadow + ''.join(o)


def svg(drawing, title):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-label="{title}">
<title>{title}</title>
<defs><radialGradient id="g" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="{BG}"/></radialGradient></defs>
<rect width="{W}" height="{H}" fill="url(#g)"/>
<rect y="518" width="{W}" height="49" fill="#e6eaf1"/>
<g transform="translate(64 76) scale(.85)">{drawing}</g>
</svg>
'''


# ---------- gear and furniture ----------
def bell(grip, up, back=0):
    """A kettlebell held by the horns at `grip`; `up` puts the bell above the hands."""
    gx, gy = grip
    d = -1 if up else 1
    cx, cy = gx - back, gy + d * 44
    hy = cy - d * 18
    handle = (f'<path d="M{cx - 17:.0f},{hy:.0f} C{cx - 19:.0f},{gy - d * 2:.0f} {gx - 16:.0f},{gy:.0f} {gx:.0f},{gy:.0f} '
              f'C{gx + 16:.0f},{gy:.0f} {cx + 19:.0f},{gy - d * 2:.0f} {cx + 17:.0f},{hy:.0f}" fill="none" stroke="{GEAR_DK}" stroke-width="8" stroke-linecap="round"/>')
    ball = (f'<circle cx="{cx:.0f}" cy="{cy:.0f}" r="27" fill="{GEAR}"/>'
            f'<ellipse cx="{cx - 9:.0f}" cy="{cy - 9:.0f}" rx="8" ry="5" fill="{GEAR_HI}" opacity=".55" transform="rotate(-35 {cx - 9:.0f} {cy - 9:.0f})"/>'
            f'<rect x="{cx - 20:.0f}" y="{cy + d * 22 - 3:.0f}" width="40" height="6" rx="3" fill="{GEAR_DK}"/>')
    return handle + ball


def towel(a, b, twisted=False):
    t = line(a, b, 16, GEAR) + line(a, b, 6, GEAR_HI)
    if twisted:  # wrung: dark bands across the roll
        for i in range(1, 6):
            m = (a[0] + (b[0] - a[0]) * i / 6, a[1] + (b[1] - a[1]) * i / 6)
            ang = angle(a, b) + 60
            t += line(at(m, ang, -9), at(m, ang, 9), 4, GEAR_DK)
    return t


def step(x0, x1, top):
    return rect(x0, top, x1 - x0, FLOOR - top + 4, FURN, 4) + rect(x0, top, x1 - x0, 8, FURN_DK, 3)


def post(x, top=-60):
    return rect(x, top, 26, FLOOR - top + 4, FURN, 4)


def table(x0, x1, top):
    return (rect(x0, top, x1 - x0, 18, FURN_DK, 5) + rect(x0 + 14, top + 12, 16, FLOOR - top - 8, FURN, 4)
            + rect(x1 - 30, top + 12, 16, FLOOR - top - 8, FURN, 4))


def bench(x0, x1, top):
    return rect(x0, top, x1 - x0, 20, FURN_DK, 6) + rect(x0 + 12, top + 14, 16, FLOOR - top - 10, FURN, 4) + rect(x1 - 28, top + 14, 16, FLOOR - top - 10, FURN, 4)


def mat(x0, x1):
    return rect(x0, FLOOR - 6, x1 - x0, 8, '#dde3ec', 4)


# ---------- the exercises ----------
def kb(arm_pose):
    """The kettlebell poses: standing, with explicit elbow and hand points."""
    el, ha, up, behind, *back = arm_pose
    p = stand()
    p.update(el=el, ha=ha)
    b = bell(ha, up, back[0] if back else 0)
    return figure(p, mid=b if behind else '', front='' if behind else b)


KB_CHEST = ((458, 262), (490, 196), True, False)
KB_BEHIND = ((484, 118), (402, 138), True, True)
KB_PRESS = ((438, 98), (444, 18), True, False)
KB_OH = ((436, 98), (432, 18), False, True, 30)
KB_OH_BENT = ((450, 100), (384, 140), False, True)


def calf(on_toes, one_leg=False):
    toe = (482, 449)
    foot = 38 if on_toes else -14
    an = at(toe, foot + 180, FOOT)
    kn = at(an, -88, SHIN)
    hip = at(kn, -95, THIGH)
    p = body(hip, -84)
    p.update(kn=kn, an=an, toe=toe)
    rail = (600, p['sh'][1] + 70)
    p.update(arm_to(p['sh'], rail, -1))
    f = None
    if one_leg:  # the free leg tucked behind
        fh = shift(hip)
        fk = at(fh, 100, THIGH)
        fa = at(fk, 160, SHIN)
        f = dict(hip=fh, kn=fk, an=fa, toe=at(fa, 100, FOOT))
    return figure(p, f, back=step(380, 520, 458) + post(600, 120))


def towel_curl(up):
    p = stand()
    p.update(arm(p['sh'], 92, -62 if up else 82))
    return figure(p, front=towel(p['ha'], (452, 516)))


def door_row(pulled):
    an = (520, 505)
    # Start: hanging back from the frame on straight arms. Finish: the body pivots on
    # the heels as one plank and the chest comes up to the hands, elbows driven back
    # and down past the ribs (bend=-1), never flared up over the shoulder.
    lean = -96 if pulled else -116
    hip = at(an, lean, THIGH + SHIN)
    p = body(hip, lean + 2)
    p.update(leg_to(hip, an, -4))
    grip = (556, 232)
    p.update(arm_to(p['sh'], grip, -1))
    return figure(p, f=dict(ha=shift(grip, (-4, -2))), back=post(560, -70))


def table_row(pulled):
    an = (720, 497)
    a = 22 if pulled else 5
    hip = at(an, 180 + a, THIGH + SHIN)
    p = body(hip, 180 + a)
    p.update(leg_to(hip, an, a - 92))
    grip = (382, 316)
    p.update(arm_to(p['sh'], grip, -1))
    return figure(p, f=dict(ha=shift(grip, (-6, 0))), back=table(110, 396, 300))


def prone(chest, arms, legs, towel_under=False):
    hip = (450, 487)
    p = body(hip, 180 + chest, face=-1)
    p.update(leg(hip, -legs + 3, -legs + 2, -legs + 12))
    p.update(arm(p['sh'], 180 + arms - 8, 180 + arms - 8))
    back = mat(150, 800)
    if towel_under:
        back += rect(p['head'][0] - 52, FLOOR - 16, 70, 18, GEAR, 6)
    return figure(p, back=back)


def wring(twisted):
    p = stand()
    p.update(arm(p['sh'], 96, 4))
    a, b = at(p['ha'], 35, -26), at(p['ha'], 35, 30)
    return figure(p, front=towel(a, b, twisted))


def copenhagen(up):
    el, sh = (232, 506), (246, 426)
    an = (556, 396)
    if up:
        hip = at(sh, angle(sh, an), TORSO)
    else:
        hip = at(sh, 22, TORSO)
    p = body(hip, angle(hip, sh), nose=False)
    p.update(leg_to(hip, an, -60, 1), el=el, ha=(176, 512))
    fh = shift(hip)
    fl = leg_to(fh, (550, 444), 10, 1) if up else leg(fh, 8, 4, -60)
    f = dict(hip=fh, sh=shift(sh), **fl, **arm_to(shift(sh), shift(hip, (-24, -10)), -1))
    return figure(p, f, back=mat(120, 470) + bench(520, 700, 412))


def sumo(down):
    if not down:
        p = stand()
    else:
        an = (422, 510)
        kn = at(an, -62, SHIN)
        hip = at(kn, 186, THIGH)
        p = body(hip, -74)
        p.update(kn=kn, an=an, toe=at(an, 0, FOOT))
    hands = at(p['sh'], 28, 88)
    p.update(arm_to(p['sh'], hands, -1))
    f = {**far(p), 'kn': shift(p['kn'], (-26, 6)), 'an': shift(p['an'], (-18, 0)), 'toe': shift(p['toe'], (-30, 0))}
    return figure(p, f)


def pike(down):
    hand, an = (250, 512), (505, 494)
    if down:  # hips stay high, head comes down between the hands
        hip = (430, 322)
        sh = at(hip, 125, TORSO)
    else:  # arms straight, body an upside-down V
        hip = apex(hand, an, TORSO + UARM + FARM - 0.5, THIGH + SHIN - 2, side=-1)
        sh = at(hip, angle(hip, hand), TORSO)
    p = body(hip, angle(hip, sh), face=-1)
    p.update(leg_to(hip, an, 32, -1))
    els = [reach(sh, hand, UARM, FARM, b) for b in (1, -1)]
    p.update(el=min(els, key=lambda e: e[1]), ha=hand)  # elbow off the floor
    return figure(p, back=mat(150, 680))


EXERCISES = {
    'Kettlebell_Halo': ('Kettlebell halo', kb(KB_CHEST), kb(KB_BEHIND)),
    'Kettlebell_Halo_With_Overhead_Extension': ('Kettlebell halo with overhead extension', kb(KB_BEHIND), kb(KB_PRESS)),
    'Kettlebell_Overhead_Triceps_Extension': ('Kettlebell overhead triceps extension', kb(KB_OH), kb(KB_OH_BENT)),
    'x-calf-raise': ('Bodyweight calf raise', calf(False), calf(True)),
    'x-single-calf': ('Single-leg calf raise', calf(False, True), calf(True, True)),
    'x-towel-curl': ('Towel curl', towel_curl(False), towel_curl(True)),
    'x-door-row': ('Doorframe row', door_row(False), door_row(True)),
    'x-table-row': ('Table row', table_row(False), table_row(True)),
    'x-superman': ('Superman', prone(0, 0, 0), prone(14, 22, 14)),
    'x-ytw': ('Prone Y-T-W raise', prone(0, 0, 0, True), prone(4, 24, 0, True)),
    'x-towel-wring': ('Towel wring', wring(False), wring(True)),
    'x-copenhagen': ('Copenhagen side plank', copenhagen(False), copenhagen(True)),
    'x-sumo-squat': ('Bodyweight sumo squat', sumo(False), sumo(True)),
    'x-pike-push': ('Pike push-up', pike(False), pike(True)),
}

if __name__ == '__main__':
    root = os.path.join(os.path.dirname(__file__), '..', 'img', 'ex')
    for ex_id, (name, start, finish) in EXERCISES.items():
        os.makedirs(os.path.join(root, ex_id), exist_ok=True)
        for n, (drawing, label) in enumerate(((start, 'start'), (finish, 'finish'))):
            with open(os.path.join(root, ex_id, f'{n}.svg'), 'w') as fh:
                fh.write(svg(drawing, f'{name}: {label} position'))
    print('drew', len(EXERCISES) * 2, 'images')
