import { test } from 'node:test';
import assert from 'node:assert/strict';
import { disposable, limits, aiBlock, mailOn, verifyEmail } from '../guard.js';

test('throwaway domains and their subdomains are refused; normal ones pass', () => {
  assert.ok(disposable('a@mailinator.com'));
  assert.ok(disposable('A@YopMail.com'));
  assert.ok(disposable('a@x.guerrillamail.com'));
  assert.ok(!disposable('a@gmail.com'));
  assert.ok(!disposable('a@notmailinator.com'));
  assert.ok(!disposable('bad'));
});

test('limits have safe defaults, read variables, and 0 turns a cap off', () => {
  assert.deepEqual(limits({}), { perUser: 20, perIp: 40, global: 300, signupsPerIp: 3, resendsPerHour: 3 });
  const l = limits({ AI_DAILY_LIMIT: '5', AI_IP_DAILY_LIMIT: '0', AI_GLOBAL_DAILY_LIMIT: 'junk', SIGNUP_IP_DAILY_LIMIT: '1' });
  assert.equal(l.perUser, 5); assert.equal(l.perIp, 0); assert.equal(l.global, 300); assert.equal(l.signupsPerIp, 1);
  assert.equal(limits({ AI_DAILY_LIMIT: '0' }).perUser, 1); // the per-account cap can't be switched off
});

test('aiBlock: global, then network, then account', () => {
  const l = limits({});
  assert.equal(aiBlock(l, { user: 0, ip: 0, all: 0 }), null);
  assert.match(aiBlock(l, { user: 0, ip: 0, all: 300 }).error, /everyone/);
  assert.match(aiBlock(l, { user: 0, ip: 40, all: 10 }).error, /network/);
  assert.match(aiBlock(l, { user: 20, ip: 20, all: 10 }).error, /20 free/);
  assert.equal(aiBlock({ ...l, perIp: 0, global: 0 }, { user: 1, ip: 999, all: 9999 }), null);
});

test('email confirmation is on only with a mail key and a sender', () => {
  assert.equal(mailOn({}), false);
  assert.equal(mailOn({ RESEND_API_KEY: 'k' }), false);
  assert.equal(mailOn({ RESEND_API_KEY: 'k', MAIL_FROM: 'A <a@b.com>' }), true);
  assert.match(verifyEmail('https://x/api/verify?t=abc').html, /href="https:\/\/x\/api\/verify\?t=abc"/);
});
