// Starter library and routines. Everything here is editable in Settings.

const lift = (id, name, muscle, repMin, repMax, inc = 5, rest = 120, bw = false) => ({ id, name, muscle, kind: 'weight', repMin, repMax, inc, rest, bw });
const cardio = (id, name) => ({ id, name, muscle: 'Cardio', kind: 'cardio', rest: 0 });

export const EXERCISES = [
  lift('bench', 'Bench press', 'Chest', 6, 10, 5, 150),
  lift('incline-db', 'Incline dumbbell press', 'Chest', 8, 12),
  lift('cable-fly', 'Cable fly', 'Chest', 10, 15, 2.5, 90),
  lift('dip', 'Dip', 'Chest', 6, 12, 5, 120, true),
  lift('row', 'Barbell row', 'Back', 6, 10, 5, 150),
  lift('pulldown', 'Lat pulldown', 'Back', 8, 12),
  lift('pullup', 'Pull-up', 'Back', 5, 10, 5, 120, true),
  lift('cs-row', 'Chest-supported row', 'Back', 8, 12),
  lift('cable-row', 'Seated cable row', 'Back', 10, 15),
  lift('ohp', 'Overhead press', 'Shoulders', 6, 10, 5, 150),
  lift('db-press', 'Seated dumbbell press', 'Shoulders', 8, 12),
  lift('lateral', 'Lateral raise', 'Shoulders', 12, 20, 2.5, 60),
  lift('face-pull', 'Face pull', 'Shoulders', 12, 20, 2.5, 60),
  lift('curl', 'Barbell curl', 'Biceps', 8, 12, 5, 90),
  lift('hammer', 'Hammer curl', 'Biceps', 10, 15, 5, 60),
  lift('incline-curl', 'Incline dumbbell curl', 'Biceps', 10, 15, 2.5, 60),
  lift('pushdown', 'Triceps pushdown', 'Triceps', 10, 15, 5, 60),
  lift('oh-ext', 'Overhead triceps extension', 'Triceps', 10, 15, 5, 60),
  lift('skull', 'Skull crusher', 'Triceps', 8, 12, 5, 90),
  lift('squat', 'Back squat', 'Quads', 5, 8, 5, 180),
  lift('leg-press', 'Leg press', 'Quads', 8, 12, 10, 120),
  lift('hack', 'Hack squat', 'Quads', 8, 12, 10, 120),
  lift('split-squat', 'Bulgarian split squat', 'Quads', 8, 12),
  lift('leg-ext', 'Leg extension', 'Quads', 10, 15, 5, 60),
  lift('rdl', 'Romanian deadlift', 'Hamstrings', 6, 10, 5, 150),
  lift('leg-curl', 'Lying leg curl', 'Hamstrings', 10, 15, 5, 60),
  lift('seated-curl', 'Seated leg curl', 'Hamstrings', 10, 15, 5, 60),
  lift('deadlift', 'Deadlift', 'Back', 3, 6, 10, 180),
  lift('hip-thrust', 'Hip thrust', 'Glutes', 8, 12, 10, 120),
  lift('calf', 'Standing calf raise', 'Calves', 10, 15, 5, 60),
  lift('seated-calf', 'Seated calf raise', 'Calves', 12, 20, 5, 60),
  lift('cable-crunch', 'Cable crunch', 'Abs', 10, 15, 5, 60),
  lift('leg-raise', 'Hanging leg raise', 'Abs', 8, 15, 5, 60, true),
  cardio('incline-walk', 'Incline walk'),
  cardio('bike', 'Bike'),
  cardio('rower', 'Rower'),
  cardio('stairs', 'Stair climber'),
  cardio('run', 'Run'),
];

const r = (id, name, items) => ({ id, name, items: items.map(([exId, sets]) => ({ exId, sets })) });

export const ROUTINES = [
  r('upper-a', 'Upper A', [['bench', 3], ['row', 3], ['ohp', 3], ['pulldown', 3], ['lateral', 3], ['pushdown', 2], ['curl', 2]]),
  r('lower-a', 'Lower A', [['squat', 3], ['rdl', 3], ['leg-press', 3], ['leg-curl', 3], ['calf', 3], ['cable-crunch', 2]]),
  r('upper-b', 'Upper B', [['incline-db', 3], ['cs-row', 3], ['db-press', 3], ['pullup', 3], ['cable-fly', 2], ['face-pull', 2], ['hammer', 2], ['oh-ext', 2]]),
  r('lower-b', 'Lower B', [['split-squat', 3], ['hip-thrust', 3], ['leg-ext', 3], ['seated-curl', 3], ['seated-calf', 3], ['leg-raise', 2]]),
  r('cardio', 'Cardio', [['incline-walk', 1]]),
];
