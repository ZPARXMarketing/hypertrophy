// AI workout maker. Pure: no DOM, no storage, no network. Shared by app.js (the user's own key,
// straight to the provider) and worker.js (the server's key). Tested in test/ai.test.js.
// DeepSeek through OpenRouter is the default; DeepSeek direct and OpenAI are the other choices.
// All three speak the Chat Completions format and accept calls straight from a browser.
//
// The model only picks from exercises the app knows (the library filtered by the user's equipment),
// so every exercise it returns has photos, muscles and progression already. Anything else is dropped.

// json: 'schema' = strict JSON-schema output; 'object' = JSON mode, shape given in the prompt (DeepSeek's own API).
// tokens: the name of the reply-length cap each API reads.
export const PROVIDERS = {
  openrouter: { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1/chat/completions', model: 'deepseek/deepseek-v4.1-flash', json: 'schema', tokens: 'max_tokens', keys: 'openrouter.ai/keys' },
  deepseek: { name: 'DeepSeek', url: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', json: 'object', tokens: 'max_tokens', keys: 'platform.deepseek.com' },
  openai: { name: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4.1-mini', json: 'schema', tokens: 'max_completion_tokens', keys: 'platform.openai.com' },
};
export const DEFAULT_PROVIDER = 'openrouter';
export const providerOf = (id) => PROVIDERS[id] || PROVIDERS[DEFAULT_PROVIDER];
export const MAX_DESC = 1000;        // characters the user can type
export const MAX_CANDIDATES = 600;   // exercises sent to the model
export const MAX_SESSIONS = 7;
export const MAX_ITEMS = 12;

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);

// The exercises the model may use: [id, name, main muscles], for the equipment the user has.
// Cardio comes from the user's own cardio exercises (data.js starters and their own).
export function candidates(lib, equip, cardio = []) {
  const ok = new Set(['bw', ...(equip || [])]);
  const out = lib.filter((x) => ok.has(x.e)).sort((a, b) => a.l - b.l || a.n.localeCompare(b.n))
    .slice(0, MAX_CANDIDATES - cardio.length).map((x) => [x.id, x.n, x.p.join('/')]);
  return [...out, ...cardio.map((c) => [c.id, c.name, 'cardio'])];
}

// What the model must return. Strict JSON schema: every field required, nothing extra.
export const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['title', 'summary', 'days', 'weeks', 'sessions'],
  properties: {
    title: { type: 'string', description: 'Short name for this workout or plan, e.g. "Home upper/lower"' },
    summary: { type: 'string', description: 'One or two plain sentences on why it is built this way' },
    days: { type: 'array', items: { type: 'integer' }, description: 'Weekdays to train, 0=Sun..6=Sat. Empty for a one-off workout.' },
    weeks: { type: 'integer', description: 'Weeks to run it, 4-16. 0 for a one-off workout.' },
    sessions: {
      type: 'array', description: 'One session for a single workout, or one per distinct day of a plan',
      items: {
        type: 'object', additionalProperties: false, required: ['name', 'note', 'items'],
        properties: {
          name: { type: 'string' },
          note: { type: 'string', description: 'One short coaching cue for the day' },
          items: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false, required: ['id', 'sets'],
              properties: { id: { type: 'string', description: 'An id from the exercise list, exactly' }, sets: { type: 'integer' } },
            },
          },
        },
      },
    },
  },
};

const INTENSITY_TXT = { light: 'light (stop about 3 reps short of failure)', moderate: 'moderate (about 2 reps short)', hard: 'hard (about 1 rep short)' };

export function prompt({ description, equipName, unit, intensity }, list) {
  const system = [
    'You are a strength coach inside Hypertrophy, a workout logging app that handles progression itself.',
    'Build what the user describes: one workout, or a weekly plan with one session per distinct training day.',
    'Use ONLY exercise ids from the list, copied exactly. Never invent an exercise.',
    `Sets per exercise 1-6. At most ${MAX_ITEMS} exercises per session and ${MAX_SESSIONS} sessions.`,
    'Order each session big compound lifts first, isolation and core last. Balance pushing and pulling.',
    'Respect injuries, time limits and dislikes the user mentions. Do not give medical advice.',
    'Weights and reps are not needed: the app sets them from the user\'s history.',
    'If the request is not about exercise, return a sensible full-body workout and say so in the summary.',
  ].join('\n');
  const user = [
    `Request: ${clean(description, MAX_DESC)}`,
    `Equipment: ${equipName}. Units: ${unit}. Default effort: ${INTENSITY_TXT[intensity] || INTENSITY_TXT.moderate}.`,
    'Exercises (id | name | main muscles):',
    ...list.map(([id, n, m]) => `${id} | ${n} | ${m}`),
  ].join('\n');
  return { system, user };
}

// The shape, spelled out for a provider without schema output (JSON mode wants the word "json" and an example).
export const EXAMPLE = {
  title: 'Home upper / lower', summary: 'Why it is built this way, in one or two sentences.', days: [1, 3, 5], weeks: 8,
  sessions: [{ name: 'Upper A', note: 'One short cue.', items: [{ id: 'exact id from the list', sets: 3 }] }],
};

// The reply-length cap. Generous, so a reasoning model that thinks first still has room for the JSON.
export const MAX_TOKENS = 8000;

// The Chat Completions body for a provider, set up so the reply is always parseable JSON.
export function request(input, list, { provider = DEFAULT_PROVIDER, model = '' } = {}) {
  const p = providerOf(provider);
  const { system, user } = prompt(input, list);
  const body = { model: clean(model, 80) || p.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  if (p.json === 'schema') {
    body.response_format = { type: 'json_schema', json_schema: { name: 'workout', strict: true, schema: SCHEMA } };
  } else {
    body.messages[0].content += `\nReply with one JSON object only, exactly this shape (days: 0=Sun..6=Sat, empty with weeks 0 for a one-off workout):\n${JSON.stringify(EXAMPLE)}`;
    body.response_format = { type: 'json_object' };
  }
  body[p.tokens] = MAX_TOKENS;
  if (p === PROVIDERS.openrouter) {
    // DeepSeek V4.x thinks before it answers by default; the thinking used up the reply cap and left the
    // answer empty ("The AI sent back nothing"). Picking from a list needs no thinking, so turn it off for
    // the default model (a custom model is left as its owner set it), and only route to hosts that honour
    // the JSON format.
    if (body.model === p.model) body.reasoning = { enabled: false };
    body.provider = { require_parameters: true };
  }
  return body;
}

// Pull the model's text out of a Chat Completions response, or say why there isn't any.
export function replyText(res) {
  const c = res?.choices?.[0], m = c?.message;
  if (m?.refusal) throw new Error('The AI declined that request. Try describing it differently.');
  const text = typeof m?.content === 'string' ? m.content
    : Array.isArray(m?.content) ? m.content.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('') : '';
  if (text.trim()) return text;
  if (c?.finish_reason === 'length') throw new Error('The AI ran out of room before it finished. Try again, or ask for fewer days.');
  if (c?.finish_reason === 'content_filter') throw new Error('The AI declined that request. Try describing it differently.');
  throw new Error('The AI sent back nothing. Try again.');
}

// Turn the model's JSON into something the app can save, keeping only known exercises.
// Returns { title, summary, days, weeks, sessions: [{ name, note, items: [{ ref, sets }] }], dropped }.
export function parse(text, validIds) {
  let d;
  try { d = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw new Error('The AI sent back something unreadable. Try again.'); }
  const ok = validIds instanceof Set ? validIds : new Set(validIds);
  let dropped = 0;
  const sessions = (Array.isArray(d?.sessions) ? d.sessions : []).slice(0, MAX_SESSIONS).map((s, i) => {
    const seen = new Set();
    const items = (Array.isArray(s?.items) ? s.items : []).filter((it) => {
      const id = String(it?.id ?? '');
      if (!ok.has(id) || seen.has(id)) { dropped++; return false; }
      seen.add(id); return true;
    }).slice(0, MAX_ITEMS).map((it) => ({ ref: String(it.id), sets: Math.max(1, Math.min(6, Math.round(Number(it.sets)) || 3)) }));
    return { name: clean(s?.name, 40) || `Session ${i + 1}`, note: clean(s?.note, 200), items };
  }).filter((s) => s.items.length);
  if (!sessions.length) throw new Error('The AI didn’t pick any exercises the app knows. Try again, or describe it differently.');
  const days = [...new Set((Array.isArray(d.days) ? d.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b);
  const weeks = Math.round(Number(d.weeks)) || 0;
  return {
    title: clean(d.title, 60) || (sessions.length > 1 ? 'AI plan' : sessions[0].name),
    summary: clean(d.summary, 400),
    days, weeks: days.length ? Math.max(4, Math.min(16, weeks || 8)) : 0,
    sessions, dropped,
  };
}

// Whether a signed-in email may use the server's key: only the owner's (Worker secret OWNER_EMAIL;
// several may be listed, separated by commas or spaces). Unset means nobody can.
export function isOwner(email, ownerVar) {
  const e = String(email || '').trim().toLowerCase();
  return !!e && String(ownerVar || '').toLowerCase().split(/[\s,]+/).filter(Boolean).includes(e);
}

// The request body /api/ai/workout accepts. Checked on the server before any key is spent.
export function checkBody(b) {
  const description = clean(b?.description, MAX_DESC);
  if (description.length < 3) return { error: 'Describe the workout you want.' };
  const list = (Array.isArray(b?.candidates) ? b.candidates : []).slice(0, MAX_CANDIDATES)
    .filter((c) => Array.isArray(c) && c.length === 3).map((c) => c.map((v) => clean(v, 80)));
  if (!list.length) return { error: 'No exercises to choose from.' };
  return {
    input: { description, equipName: clean(b?.equipName, 80) || 'Bodyweight', unit: b?.unit === 'kg' ? 'kg' : 'lb', intensity: clean(b?.intensity, 10) },
    list,
  };
}
