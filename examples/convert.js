import { parseSRT, generateDCSubtitleXML } from '../src/index.js';
const cues = parseSRT('1\n00:00:01,000 --> 00:00:02,000\nHello & welcome');
const frames = cues.map((cue) => ({
  startFrame: cue.start * 24,
  endFrame: cue.end * 24,
  text: cue.text,
}));
const xml = generateDCSubtitleXML({
  cues: frames,
  timeCodeRate: 24,
  subtitleId: 'urn:uuid:00000000-0000-4000-8000-000000000001',
  title: 'Synthetic example',
  language: 'en',
  issueDate: '2026-01-01T00:00:00Z',
  layout: { horizontalAlign: 'center', verticalAlign: 'bottom', verticalPosition: 10 },
});
console.log(xml);
