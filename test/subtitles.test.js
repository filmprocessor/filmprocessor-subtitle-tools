import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import * as s from '../src/index.js';
const xmlOptions = { DOMParser };
const ttml = (body, attrs = '') =>
  `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ${attrs}><body><div>${body}</div></body></tt>`;
const outputOptions = {
  cues: [{ startFrame: 25, endFrame: 50, text: 'A & B <i>literal</i>\nשלום ✓' }],
  timeCodeRate: 25,
  subtitleId: 'urn:uuid:00000000-0000-4000-8000-000000000001',
  title: 'Example & <title>',
  language: 'en',
  issueDate: '2026-01-01T00:00:00Z',
  layout: { horizontalAlign: 'center', verticalAlign: 'bottom', verticalPosition: 10 },
};

test('SRT preserves cue order, Unicode, multiline text and literal markup', () => {
  assert.deepEqual(
    s.parseSRT(
      '1\r\n00:00:01,250 --> 00:00:02,500\r\n<i>Hello</i>\r\n世界\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nNext',
    ),
    [
      { start: 1.25, end: 2.5, text: '<i>Hello</i>\n世界' },
      { start: 3, end: 4, text: 'Next' },
    ],
  );
});
test('SRT refuses malformed, empty, reversed and frame-clock cues', () => {
  for (const text of [
    'bad',
    '00:00:01,000 --> 00:00:01,000\na',
    '00:00:02,000 --> 00:00:01,000\na',
    '00:61:01,000 --> 00:62:01,000\na',
    '00:00:01:12 --> 00:00:02:00\na',
    '00:00:01,000 --> 00:00:02,000',
  ])
    assert.throws(() => s.parseSRT(text));
  assert.deepEqual(s.parseSRT(''), []);
});
test('WebVTT handles header metadata, IDs, omitted hours, settings and noncue blocks', () => {
  const input =
    '\ufeffWEBVTT example\nLanguage: en\n\nNOTE comment\nignore\n\nSTYLE\n::cue {color:red}\n\nREGION\nid:a\n\ncue-a\n01:02.500 --> 01:04.000 align:start\nHello\n\n01:00:00.000 --> 01:00:01.000\nLater';
  assert.deepEqual(s.parseVTT(input), [
    { start: 62.5, end: 64, text: 'Hello' },
    { start: 3600, end: 3601, text: 'Later' },
  ]);
  assert.deepEqual(s.parseVTT('WEBVTT\n'), []);
  assert.throws(() => s.parseVTT('00:00:00.000 --> 00:00:01.000\nX'));
  assert.throws(() => s.parseVTT('WEBVTT\n00:00:00.000 --> 00:00:01.000\nX'));
});
test('timing expressions support hours, minutes, milliseconds, frames, subframes and ticks', () => {
  const timing = { frameRate: 30000 / 1001, subFrameRate: 2, tickRate: 100 };
  for (const [text, expected] of [
    ['1.5h', 5400],
    ['2m', 120],
    ['250ms', 0.25],
    ['1.5s', 1.5],
    ['50t', 0.5],
    ['30f', 1.001],
    ['00:00:01:15.1', 1.5171833333333333],
  ])
    assert.ok(Math.abs(s.parseTTMLTimeExpression(text, timing) - expected) < 1e-10);
  assert.throws(() => s.parseTTMLTimeExpression('1f'), s.SubtitleFrameRateRequiredError);
  assert.throws(() => s.parseTTMLTimeExpression('1t'));
  assert.ok(Number.isNaN(s.parseTTMLTimeExpression('invalid')));
});
test('TTML respects declared rate and multiplier, spans, br, CDATA and decoded entities', () => {
  const input = ttml(
    '<p begin="30f" dur="30f">One <span>two</span><br/><![CDATA[<three>]]> &amp; four</p>',
    'ttp:frameRate="30" ttp:frameRateMultiplier="1000 1001"',
  );
  const [cue] = s.parseTTML(input, { ...xmlOptions, frameRate: 24 });
  assert.ok(Math.abs(cue.start - 1.001) < 1e-10);
  assert.ok(Math.abs(cue.end - 2.002) < 1e-10);
  assert.equal(cue.text, 'One two\n<three> & four');
  assert.equal(cue.textFormat, 'plain');
});
test('TTML explicit fallback rate works and missing rate is not guessed', () => {
  const input = ttml('<p begin="00:00:01:12" end="00:00:02:00">X</p>');
  assert.throws(() => s.parseTTML(input, xmlOptions), s.SubtitleFrameRateRequiredError);
  assert.equal(s.parseTTML(input, { ...xmlOptions, frameRate: 24 })[0].start, 1.5);
  assert.equal(
    s.parseTTML(ttml('<p begin="25t" end="50t">X</p>', 'ttp:tickRate="25"'), xmlOptions)[0].start,
    1,
  );
});
test('unsupported TTML timing fails explicitly', () => {
  for (const input of [
    ttml('<p begin="1s" end="2s">X</p>', 'ttp:timeBase="clock"'),
    ttml('<p begin="1s" end="2s">X</p>', 'ttp:dropMode="dropNTSC"'),
    ttml('<div begin="1s"><p begin="1s" end="2s">X</p></div>'),
    ttml('<div timeContainer="seq"><p begin="1s" end="2s">X</p></div>'),
    ttml('<p begin="1s" end="2s"><span begin="1s">X</span></p>'),
    ttml('<p begin="1s" end="2s" dur="1s">X</p>'),
    ttml('<p begin="1s" end="2s">X</p>', 'xml:space="preserve"'),
    ttml('<p begin="1s" end="2s">X</p>', 'ttp:frameRate="bad"'),
    ttml('<p begin="2s" end="1s">X</p>'),
  ])
    assert.throws(() => s.parseTTML(input, xmlOptions));
});
test('Interop tick timing is fixed at 250 ticks per second', () => {
  const input =
    '<DCSubtitle><Subtitle TimeIn="00:00:01:125" TimeOut="00:00:02:000"><Text>A &amp; B</Text><Text>&lt;i&gt;literal&lt;/i&gt;</Text></Subtitle></DCSubtitle>';
  assert.deepEqual(s.parseDCSubtitleXML(input, { ...xmlOptions, frameRate: 24 }), [
    { start: 1.5, end: 2, text: 'A & B\n<i>literal</i>', textFormat: 'plain' },
  ]);
});
test('SMPTE cinema timing uses declared TimeCodeRate', () => {
  const input =
    '<SubtitleReel><TimeCodeRate>25</TimeCodeRate><EditRate>24 1</EditRate><Subtitle TimeIn="00:00:01:12" TimeOut="00:00:02:00"><Text>X</Text></Subtitle></SubtitleReel>';
  assert.equal(s.parseDCSubtitleXML(input, xmlOptions)[0].start, 1.48);
  assert.throws(() =>
    s.parseDCSubtitleXML(
      input.replace('<TimeCodeRate>', '<StartTime>01:00:00:00</StartTime><TimeCodeRate>'),
      xmlOptions,
    ),
  );
});
test('XML refuses malformed input, multiple roots, DTD and custom entities', () => {
  for (const input of [
    '<tt><body></tt>',
    '<tt/><tt/>',
    '<!DOCTYPE tt [<!ENTITY x "value">]><tt/>',
    '<!DOCTYPE tt SYSTEM "https://example.invalid/x"><tt/>',
    '<tt>&unknown;</tt>',
  ])
    assert.throws(() => s.parseTTML(input, xmlOptions));
  assert.throws(() => s.parseTTML(' '.repeat(8 * 1024 * 1024 + 1), xmlOptions));
});
test('dispatch uses actual XML root rather than text contents', () => {
  const input = ttml('<p begin="1s" end="2s">DCSubtitle SubtitleReel</p>');
  assert.equal(
    s.parseSubtitleContent(input, 'example.xml', xmlOptions)[0].text,
    'DCSubtitle SubtitleReel',
  );
  assert.equal(s.parseSubtitleContent(input, 'example.DFXP', xmlOptions).length, 1);
  assert.throws(() => s.parseSubtitleContent('', 'file.unknown'));
});
test('conversion never silently rounds fractional frames or rates', () => {
  assert.equal(s.secondsToFrames(0.01, 25), 0.25);
  assert.ok(Math.abs(s.framesToSeconds(30, 30000 / 1001) - 1.001) < 1e-10);
  assert.equal(s.formatFrameTimecode(90061, 25), '01:00:02:11');
  for (const fn of [
    () => s.secondsToFrames(-1, 24),
    () => s.framesToSeconds(2, 0),
    () => s.formatFrameTimecode(1.5, 24),
    () => s.formatFrameTimecode(24, 24000 / 1001),
  ])
    assert.throws(fn);
});
test('plain cinema XML round-trips caller-selected frame times and text', () => {
  const xml = s.generateDCSubtitleXML(outputOptions);
  assert.match(xml, /A &amp; B &lt;i&gt;literal&lt;\/i&gt;&#10;/);
  assert.deepEqual(s.parseDCSubtitleXML(xml, xmlOptions), [
    { start: 1, end: 2, text: outputOptions.cues[0].text, textFormat: 'plain' },
  ]);
  assert.equal(
    new DOMParser()
      .parseFromString(xml, 'application/xml')
      .getElementsByTagName('ContentTitleText')[0].textContent,
    outputOptions.title,
  );
});
test('writer requires explicit inputs and rejects malformed or lossy output requests', () => {
  for (const options of [
    { ...outputOptions, layout: undefined },
    { ...outputOptions, timeCodeRate: 23.976 },
    { ...outputOptions, subtitleId: 'bad' },
    { ...outputOptions, language: 'en" broken="x' },
    { ...outputOptions, issueDate: 'today' },
    { ...outputOptions, cues: [] },
    { ...outputOptions, cues: [{ startFrame: 1.5, endFrame: 2, text: 'X' }] },
    { ...outputOptions, cues: [{ startFrame: 2, endFrame: 1, text: 'X' }] },
    { ...outputOptions, cues: [{ startFrame: 1, endFrame: 2, text: '\u0001' }] },
    { ...outputOptions, cues: [{ startFrame: 1, endFrame: 2, text: '\ud800' }] },
  ])
    assert.throws(() => s.generateDCSubtitleXML(options));
});
