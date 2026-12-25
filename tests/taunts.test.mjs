import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TAUNT_CATEGORIES, LINE_BANK, TauntBook, classifyChat, cleanChatText,
  interpolate, openingCategory,
} from '../public/taunts.js';

test('every gameplay category has multiple short, ready lines', () => {
  for (const category of ALL_TAUNT_CATEGORIES) {
    const book = new TauntBook(() => 0.1);
    for (const level of ['casual', 'sharp', 'ruthless']) {
      const lines = new Set();
      for (let i = 0; i < 12; i++) lines.add(book.pick(category, { level, captured: 'knight' }));
      assert.ok(lines.size >= 2, `${category}/${level} should not repeat forever`);
      for (const line of lines) {
        assert.ok(line.length > 2, `${category} produced an empty line`);
        assert.ok(line.split(/\s+/).length <= 7, `line too long for the low-text UI: ${line}`);
        assert.equal(/\{[a-z]+\}/i.test(line), false, `unresolved placeholder in ${line}`);
      }
    }
  }
});

test('intro and thinking lines change with the chosen difficulty', () => {
  const book = new TauntBook(() => 0);
  for (const category of ['intro', 'thinking']) {
    const seen = new Set();
    for (const level of ['casual', 'sharp', 'ruthless']) {
      seen.add(JSON.stringify(LINE_BANK[category][level]));
      assert.ok(book.pick(category, { level }).length > 0);
    }
    assert.equal(seen.size, 3);
  }
  assert.notEqual(
    new TauntBook(() => 0).pick('intro', { level: 'casual' }),
    new TauntBook(() => 0).pick('intro', { level: 'ruthless' }),
  );
});

test('recent lines are not repeated until the pool is exhausted', () => {
  const book = new TauntBook(() => 0);
  const pool = LINE_BANK.aiQuiet;
  const seen = new Set();
  for (let i = 0; i < 5; i++) {
    const line = book.pick('aiQuiet');
    assert.equal(seen.has(line), false);
    seen.add(line);
  }
  assert.ok(pool.includes(book.pick('aiQuiet')), 'pool cycles once it is exhausted');
});

test('captured piece placeholder is filled from context', () => {
  const book = new TauntBook(() => 0.3);
  let line = '';
  for (let i = 0; i < 8; i++) {
    line = book.pick('aiCapture', { captured: 'knight' });
    assert.equal(line.includes('{captured}'), false);
  }
  assert.match(interpolate('{captured}? Mine.', { captured: 'knight' }), /^knight\? Mine\.$/);
});

test('chat topics classify the obvious table talk', () => {
  assert.equal(classifyChat('Any hints for me?'), 'hint');
  assert.equal(classifyChat('Roast me, Vex.'), 'roast');
  assert.equal(classifyChat('Good game, Vex'), 'gg');
  assert.equal(classifyChat('I resign'), 'resign');
  assert.equal(classifyChat('Sorry, that was a blunder'), 'apology');
  assert.equal(classifyChat('Hello there'), 'greeting');
  assert.equal(classifyChat('What a nice move'), 'praise');
  assert.equal(classifyChat('you are an idiot'), 'insult');
  assert.equal(classifyChat('the weather is mild'), 'fallback');
});

test('chat replies cover the full topic set and clean input first', () => {
  const book = new TauntBook(() => 0.2);
  for (const topic of Object.keys(LINE_BANK.chat)) {
    const line = book.replyToChat('anything', { topic });
    assert.ok(line.length > 8, `no chat reply for ${topic}`);
    assert.ok(line.split(/\s+/).length <= 7, `chat reply too long: ${line}`);
    assert.equal(/\{[a-z]+\}/i.test(line), false);
  }
  const reply = book.replyToChat('You are a rude, smug cheat!!', { level: 'sharp' });
  assert.ok(reply.length > 8);
  assert.equal(cleanChatText('  hi\u0000 there\n\tfriend  '), 'hi there friend');
  assert.equal(cleanChatText('x'.repeat(400)).length, 180);
  assert.equal(cleanChatText('abcdef', 3), 'abc');
});

test('opening classification maps the four main first moves and other moves', () => {
  assert.equal(openingCategory('e2e4'), 'opening-e4');
  assert.equal(openingCategory('d2d4'), 'opening-d4');
  assert.equal(openingCategory('g1f3'), 'opening-nf3');
  assert.equal(openingCategory('c2c4'), 'opening-c4');
  assert.equal(openingCategory('a2a3'), 'opening-other');
  assert.equal(openingCategory('g1h3'), 'opening-other');
});

test('the bank avoids markdown, HTML, unresolved templates and long lines', () => {
  const flat = [];
  for (const [category, entry] of Object.entries(LINE_BANK)) {
    if (category === 'chat') {
      for (const lines of Object.values(entry)) flat.push(...lines);
    } else if (Array.isArray(entry)) flat.push(...entry);
    else for (const lines of Object.values(entry)) flat.push(...lines);
  }
  for (const line of flat) {
    assert.equal(/[<>]/.test(line), false, `markup-looking line: ${line}`);
    assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(line), false, `emoji in line: ${line}`);
    assert.ok(line.length <= 45, `line is longer than 45 characters: ${line}`);
  }
  assert.ok(flat.length >= 120, 'the compact bank should still be varied');
});
