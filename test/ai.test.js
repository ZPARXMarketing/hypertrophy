import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { candidates, request, parse, replyText, checkBody, isOwner, SCHEMA, MAX_CANDIDATES, MAX_TOKENS, PROVIDERS } from '../ai.js';

const LIB = JSON.parse(readFileSync(new URL('../library.json', import.meta.url)));

test('candidates only include exercises the equipment allows, plus cardio', () => {
  const list = candidates(LIB, ['bw'], [{ id: 'run', name: 'Run' }]);
  const byId = Object.fromEntries(LIB.map((x) => [x.id, x]));
  assert.ok(list.length > 10);
  for (const [id] of list.slice(0, -1)) assert.equal(byId[id].e, 'bw');
  assert.deepEqual(list.at(-1), ['run', 'Run', 'cardio']);
  assert.ok(candidates(LIB, LIB.map((x) => x.e)).length <= MAX_CANDIDATES);
});

const IN = { description: 'push day', equipName: 'Bodyweight', unit: 'lb', intensity: 'hard' };
const LIST = [['Pushups', 'Pushups', 'chest']];

test('OpenRouter running DeepSeek is the default, with strict structured output', () => {
  const body = request(IN, LIST);
  assert.equal(body.model, 'deepseek/deepseek-v4.1-flash');
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(body.max_tokens, MAX_TOKENS);
  assert.deepEqual(body.reasoning, { enabled: false });
  assert.deepEqual(body.provider, { require_parameters: true });
});

test('DeepSeek direct: JSON mode with the shape spelled out in the prompt', () => {
  const body = request(IN, LIST, { provider: 'deepseek' });
  assert.equal(body.model, 'deepseek-chat');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.match(body.messages[0].content, /JSON/);
  const shape = JSON.parse(body.messages[0].content.split('\n').at(-1));
  assert.deepEqual(Object.keys(shape).sort(), Object.keys(SCHEMA.properties).sort());
  assert.match(body.messages[1].content, /Pushups \| Pushups \| chest/);
  assert.match(body.messages[1].content, /1 rep short/);
});

test('OpenAI uses strict structured output; a model can be named', () => {
  const body = request(IN, LIST, { provider: 'openai', model: 'm1' });
  assert.equal(body.model, 'm1');
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(request(IN, LIST, { provider: 'openai' }).model, PROVIDERS.openai.model);
  assert.equal(request(IN, LIST, { provider: 'nope' }).model, PROVIDERS.openrouter.model);
  assert.equal(body.max_completion_tokens, MAX_TOKENS);
  assert.equal(body.reasoning, undefined);
});

test('every object in the schema is strict (all fields required, none extra)', () => {
  const walk = (s) => {
    if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort()); Object.values(s.properties).forEach(walk); }
    if (s.type === 'array') walk(s.items);
  };
  walk(SCHEMA);
});

test('parse keeps known exercises, drops unknown and duplicate ones, clamps sets', () => {
  const out = parse(JSON.stringify({
    title: 'Push', summary: 'Chest focus.', days: [5, 1, 9, 1], weeks: 40,
    sessions: [{ name: 'Push A', note: 'Go', items: [{ id: 'a', sets: 9 }, { id: 'zzz', sets: 3 }, { id: 'a', sets: 2 }, { id: 'b', sets: 0 }] },
      { name: 'Empty', note: '', items: [{ id: 'nope', sets: 3 }] }],
  }), ['a', 'b']);
  assert.deepEqual(out.sessions, [{ name: 'Push A', note: 'Go', items: [{ ref: 'a', sets: 6 }, { ref: 'b', sets: 3 }] }]);
  assert.deepEqual(out.days, [1, 5]);
  assert.equal(out.weeks, 16);
  assert.equal(out.dropped, 3);
});

test('a one-off workout has no days or weeks', () => {
  const out = parse({ title: '', summary: '', days: [], weeks: 6, sessions: [{ name: 'Legs', note: '', items: [{ id: 'a', sets: 3 }] }] }, ['a']);
  assert.equal(out.weeks, 0);
  assert.equal(out.title, 'Legs');
});

test('parse refuses junk and replies with no usable exercise', () => {
  assert.throws(() => parse('not json', ['a']), /unreadable/);
  assert.throws(() => parse({ sessions: [{ name: 'x', items: [{ id: 'q', sets: 3 }] }] }, ['a']), /didn’t pick/);
});

test('replyText reads the message or explains a refusal', () => {
  assert.equal(replyText({ choices: [{ message: { content: '{}' } }] }), '{}');
  assert.throws(() => replyText({ choices: [{ message: { refusal: 'no' } }] }), /declined/);
  assert.throws(() => replyText({}), /nothing/);
  assert.equal(replyText({ choices: [{ message: { content: [{ type: 'text', text: '{"a"' }, { type: 'text', text: ':1}' }] } }] }), '{"a":1}');
  assert.throws(() => replyText({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }), /ran out of room/);
  assert.throws(() => replyText({ choices: [{ message: { content: '  ' } }] }), /nothing/);
});

test('checkBody validates what the server will spend its key on', () => {
  assert.ok(checkBody({ description: 'hi' }).error);
  assert.ok(checkBody({ description: 'leg day', candidates: [] }).error);
  const c = checkBody({ description: 'leg day', unit: 'kg', candidates: [['a', 'A', 'quads'], ['bad']] });
  assert.equal(c.list.length, 1);
  assert.equal(c.input.unit, 'kg');
});

test('only the owner email may use the server key', () => {
  assert.equal(isOwner('Me@Example.com', 'me@example.com'), true);
  assert.equal(isOwner('b@x.co', 'a@x.co, b@x.co'), true);
  assert.equal(isOwner('c@x.co', 'a@x.co,b@x.co'), false);
  assert.equal(isOwner('me@example.com', ''), false);
  assert.equal(isOwner('me@example.com', undefined), false);
  assert.equal(isOwner('', 'me@example.com'), false);
});
