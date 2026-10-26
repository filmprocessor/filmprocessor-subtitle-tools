function escapeXML(value) {
    const text = String(value);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(text)) {
        throw new Error('Text contains a character forbidden in XML 1.0');
    }
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function normalizeNewlines(value) {
    return String(value || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function positiveNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
}

const INTEROP_TICK_RATE = 250;

function parseRate(value) {
    const input = String(value ?? '').trim();
    if (!input) return null;
    const rational = input.match(/^([0-9]+(?:\.[0-9]+)?)\s*(?:\/|\s)\s*([0-9]+(?:\.[0-9]+)?)$/);
    if (rational) {
        const numerator = positiveNumber(rational[1]);
        const denominator = positiveNumber(rational[2]);
        const rate = numerator && denominator ? numerator / denominator : null;
        return Number.isFinite(rate) && rate > 0 ? rate : null;
    }
    return positiveNumber(input);
}

function attributeByLocalName(element, localName) {
    if (!element) return '';
    const direct = element.getAttribute?.(localName);
    if (direct) return direct;
    const attribute = Array.from(element.attributes || [])
        .find((item) => item.localName === localName || item.name?.split(':').pop() === localName);
    return attribute?.value || '';
}

function elementTextByLocalName(documentXml, localName) {
    return documentXml.getElementsByTagNameNS('*', localName)[0]?.textContent?.trim() || '';
}

export function resolveTTMLTimingParameters(rootElement, fallbackFrameRate) {
    for (const name of ['frameRate', 'frameRateMultiplier', 'subFrameRate', 'tickRate']) {
        const value = attributeByLocalName(rootElement, name);
        if (value && !parseRate(value)) throw new Error(`Invalid TTML ${name}`);
    }
    const declaredFrameRate = parseRate(attributeByLocalName(rootElement, 'frameRate'));
    const frameRateMultiplier = parseRate(attributeByLocalName(rootElement, 'frameRateMultiplier')) || 1;
    const frameRate = (declaredFrameRate || positiveNumber(fallbackFrameRate)) * frameRateMultiplier || null;
    const subFrameRate = parseRate(attributeByLocalName(rootElement, 'subFrameRate')) || 1;
    const declaredTickRate = parseRate(attributeByLocalName(rootElement, 'tickRate'));
    const tickRate = declaredTickRate || (declaredFrameRate ? frameRate * subFrameRate : 1);
    return { frameRate, subFrameRate, tickRate };
}

export class SubtitleFrameRateRequiredError extends Error {
    constructor() {
        super('Frame-based subtitle timing requires a declared or source frame rate');
        this.name = 'SubtitleFrameRateRequiredError';
    }
}

export function parseTTMLTimeExpression(value, timing = {}) {
    const input = String(value ?? '').trim().replace(',', '.');
    if (!input || input.length > 128) return Number.NaN;

    const frameClock = input.match(/^(\d{2,}):([0-5]\d):([0-5]\d):(\d+)(?:\.(\d+))?$/);
    if (frameClock) {
        const frameRate = positiveNumber(timing.frameRate);
        if (!frameRate) throw new SubtitleFrameRateRequiredError();
        const subFrameRate = positiveNumber(timing.subFrameRate) || 1;
        if (Number(frameClock[4]) >= Math.ceil(frameRate)
            || (frameClock[5] && Number(frameClock[5]) >= subFrameRate)) return Number.NaN;
        const baseSeconds = Number(frameClock[1]) * 3600 + Number(frameClock[2]) * 60 + Number(frameClock[3]);
        const frames = Number(frameClock[4]) + (frameClock[5] ? Number(frameClock[5]) / subFrameRate : 0);
        return baseSeconds + frames / frameRate;
    }

    const clock = input.match(/^(\d{2,}):([0-5]\d):([0-5]\d)(?:\.(\d+))?$/);
    if (clock) {
        return Number(clock[1]) * 3600
            + Number(clock[2]) * 60
            + Number(clock[3])
            + (clock[4] ? Number(`0.${clock[4]}`) : 0);
    }

    const offset = input.match(/^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(h|ms|m|s|f|t)$/);
    if (!offset) return Number.NaN;
    const amount = Number(offset[1]);
    switch (offset[2]) {
        case 'h': return amount * 3600;
        case 'm': return amount * 60;
        case 's': return amount;
        case 'ms': return amount / 1000;
        case 'f': {
            const frameRate = positiveNumber(timing.frameRate);
            if (!frameRate) throw new SubtitleFrameRateRequiredError();
            return amount / frameRate;
        }
        case 't': {
            const tickRate = positiveNumber(timing.tickRate);
            if (!tickRate) throw new Error('Tick-based subtitle timing requires a valid tick rate');
            return amount / tickRate;
        }
        default: return Number.NaN;
    }
}

export function parseTimestampToSeconds(value, frameRate) {
    return parseTTMLTimeExpression(value, { frameRate, subFrameRate: 1, tickRate: 1 });
}

export function parseSRT(content) {
    const blocks = normalizeNewlines(content).trim().split(/\n\n+/);
    const cues = [];

    for (const block of blocks) {
        const lines = block.split('\n');
        const timeLineIndex = lines.findIndex((line) => line.includes('-->'));
        if (!block.trim()) continue;
        if (timeLineIndex === -1) throw new Error('Missing subtitle timing line');

        const match = lines[timeLineIndex].match(/^(\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3})\s*-->\s*(\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3})(?:[ \t].*)?$/);
        if (!match) throw new Error('Invalid subtitle timing line');

        const start = parseTimestampToSeconds(match[1]);
        const end = parseTimestampToSeconds(match[2]);
        const text = lines.slice(timeLineIndex + 1).join('\n').trim();

        if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
            throw new Error('Invalid subtitle cue');
        }

        cues.push({ start, end, text });
    }

    return cues;
}

function expandVTTTimestamp(value) {
    return /^\d{2,}:[0-5]\d[.,]\d+$/.test(value) ? `00:${value}` : value;
}

export function parseVTT(content) {
    const text = normalizeNewlines(content).replace(/^\uFEFF/, '');
    if (!/^WEBVTT(?:[ \t][^\n]*)?(?:\n|$)/.test(text)) throw new Error('Missing WEBVTT header');
    const separator = text.indexOf('\n\n');
    if (separator === -1) {
        if (text.includes('-->')) throw new Error('Missing blank line after WEBVTT header');
        return [];
    }
    const blocks = text.slice(separator + 2)
        .split(/\n\n+/)
        .filter((block) => !/^(NOTE|STYLE|REGION)(?:[ \t\n]|$)/.test(block.trim()))
        .map((block) => block.replace(
            /^([^\n]*?)(\S+)(\s*-->\s*)(\S+)/m,
            (_match, lead, start, arrow, end) => `${lead}${expandVTTTimestamp(start)}${arrow}${expandVTTTimestamp(end)}`,
        ));
    return parseSRT(blocks.join('\n\n'));
}

export function parseDCSubtitleXML(content, options = {}) {
    const { frameRate } = options;
    const documentXml = parseXML(content, options);
    if (!['DCSubtitle', 'SubtitleReel'].includes(documentXml.documentElement.localName)) {
        throw new Error('Expected DCSubtitle or SubtitleReel');
    }

    const interop = documentXml.documentElement?.localName === 'DCSubtitle';
    if (!interop && elementTextByLocalName(documentXml, 'StartTime')
        && !/^00:00:00:0+$/.test(elementTextByLocalName(documentXml, 'StartTime'))) {
        throw new Error('Nonzero StartTime is outside this reader subset');
    }
    const documentFrameRate = interop ? INTEROP_TICK_RATE : parseRate(elementTextByLocalName(documentXml, 'TimeCodeRate'))
        || parseRate(elementTextByLocalName(documentXml, 'EditRate'))
        || positiveNumber(frameRate);
    const timing = { frameRate: documentFrameRate, subFrameRate: 1, tickRate: 1 };
    const subtitles = Array.from(documentXml.getElementsByTagNameNS('*', 'Subtitle'));
    return subtitles.map((subtitle) => {
        const start = parseTTMLTimeExpression(subtitle.getAttribute('TimeIn'), timing);
        const end = parseTTMLTimeExpression(subtitle.getAttribute('TimeOut'), timing);
        const textNodes = Array.from(subtitle.getElementsByTagNameNS('*', 'Text'));
        const text = textNodes
            .map((node) => normalizeNewlines(node.textContent || '').trim())
            .filter(Boolean)
            .join('\n')
            .trim();

        if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
            throw new Error('Invalid cinema subtitle cue');
        }
        return { start, end, text, textFormat: 'plain' };
    });
}

function ttmlParagraphText(paragraph) {
    if (!paragraph.childNodes) return normalizeNewlines(paragraph.textContent || '').trim();
    const walk = (node) => Array.from(node.childNodes).map((child) => {
        if (child.nodeType === 3 || child.nodeType === 4) return child.nodeValue.replace(/[ \t\r\n]+/g, ' ');
        if (child.nodeType !== 1) return '';
        return child.localName === 'br' ? '\n' : walk(child);
    }).join('');
    return walk(paragraph).split('\n').map((line) => line.trim()).join('\n').trim();
}

export function parseTTML(content, options = {}) {
    const { frameRate } = options;
    const documentXml = parseXML(content, options);
    validateFlatTTML(documentXml);

    const timing = resolveTTMLTimingParameters(documentXml.documentElement, frameRate);
    const paragraphs = Array.from(documentXml.getElementsByTagNameNS('*', 'p'));
    const cues = [];

    for (const paragraph of paragraphs) {
        const begin = paragraph.getAttribute('begin');
        const end = paragraph.getAttribute('end');
        const dur = paragraph.getAttribute('dur');
        const start = parseTTMLTimeExpression(begin, timing);
        const endValue = end
            ? parseTTMLTimeExpression(end, timing)
            : start + parseTTMLTimeExpression(dur, timing);
        const text = ttmlParagraphText(paragraph);

        if (!text || !Number.isFinite(start) || !Number.isFinite(endValue) || endValue <= start) {
            throw new Error('Invalid TTML cue');
        }

        cues.push({ start, end: endValue, text, textFormat: 'plain' });
    }

    return cues;
}

export function parseSubtitleContent(content, filename, options = {}) {
    const normalized = normalizeNewlines(content);
    const extension = String(filename || '').split('.').pop().toLowerCase();

    if (extension === 'vtt') {
        return parseVTT(normalized);
    }

    if (extension === 'xml') {
        const rootName = parseXML(normalized, options).documentElement.localName;
        if (rootName === 'SubtitleReel' || rootName === 'DCSubtitle') {
            return parseDCSubtitleXML(normalized, options);
        }
        return parseTTML(normalized, options);
    }

    if (extension === 'ttml' || extension === 'dfxp') {
        return parseTTML(normalized, options);
    }

    if (extension === 'srt') return parseSRT(normalized);
    throw new Error('Unsupported subtitle extension');
}

function parseXML(content, options) {
    const text = String(content);
    if (text.length > 8 * 1024 * 1024) throw new Error('XML input exceeds 8 Mi characters');
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) throw new Error('DTD and custom entities are unsupported');
    const Parser = options.DOMParser || globalThis.DOMParser;
    if (!Parser) throw new Error('XML parsing requires DOMParser; supply options.DOMParser in Node.js');
    const parser = new Parser({ onError() { throw new Error('Invalid subtitle XML'); } });
    const documentXml = parser.parseFromString(text, 'application/xml');
    if (!documentXml.documentElement || documentXml.getElementsByTagNameNS('*', 'parsererror').length) {
        throw new Error('Invalid subtitle XML');
    }
    const pending = [[documentXml.documentElement, 1]];
    while (pending.length) {
        const [node, depth] = pending.pop();
        if (depth > 256) throw new Error('XML nesting exceeds 256 levels');
        for (const child of Array.from(node.childNodes)) {
            if (child.nodeType === 1) pending.push([child, depth + 1]);
        }
    }
    return documentXml;
}

function validateFlatTTML(documentXml) {
    const root = documentXml.documentElement;
    if (root.localName !== 'tt') throw new Error('Expected TTML tt root');
    const timeBase = attributeByLocalName(root, 'timeBase');
    if (timeBase && timeBase !== 'media') throw new Error('Only TTML media timeBase is supported');
    const dropMode = attributeByLocalName(root, 'dropMode');
    if (dropMode && dropMode !== 'nonDrop') throw new Error('Drop-frame timing is unsupported');
    for (const node of Array.from(documentXml.getElementsByTagNameNS('*', '*'))) {
        if (attributeByLocalName(node, 'space') === 'preserve') throw new Error('xml:space preserve is unsupported');
        const container = attributeByLocalName(node, 'timeContainer');
        if (container && container !== 'par') throw new Error('Sequential timing is unsupported');
        if (node.localName !== 'p' && ['begin', 'end', 'dur'].some(name => node.hasAttribute(name))) {
            throw new Error('Timed ancestors and inline elements are unsupported');
        }
        if (node.localName === 'p' && node.hasAttribute('end') && node.hasAttribute('dur')) {
            throw new Error('Specify either end or dur in this TTML subset');
        }
    }
}

export function secondsToFrames(seconds, frameRate) {
    if (!Number.isFinite(seconds) || seconds < 0 || !positiveNumber(frameRate)) throw new RangeError('Invalid time or frame rate');
    const result = seconds * Number(frameRate);
    if (!Number.isFinite(result) || result > Number.MAX_SAFE_INTEGER) throw new RangeError('Frame count is out of range');
    return result;
}

export function framesToSeconds(frames, frameRate) {
    if (!Number.isFinite(frames) || frames < 0 || frames > Number.MAX_SAFE_INTEGER || !positiveNumber(frameRate)) throw new RangeError('Invalid frames or frame rate');
    const result = frames / Number(frameRate);
    if (!Number.isFinite(result)) throw new RangeError('Time is out of range');
    return result;
}

export function formatFrameTimecode(frame, timeCodeRate) {
    if (!Number.isSafeInteger(frame) || frame < 0 || !Number.isSafeInteger(timeCodeRate) || timeCodeRate <= 0) {
        throw new RangeError('Frame and timeCodeRate must be nonnegative/positive safe integers');
    }
    const seconds = Math.floor(frame / timeCodeRate);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, frame % timeCodeRate]
        .map(value => String(value).padStart(2, '0')).join(':');
}

export function generateDCSubtitleXML(options) {
    const { cues, timeCodeRate, subtitleId, title, language, issueDate, layout } = options;
    formatFrameTimecode(0, timeCodeRate);
    if (!Array.isArray(cues) || !cues.length) throw new Error('At least one cue is required');
    for (const value of [subtitleId, title, language, issueDate]) {
        if (typeof value !== 'string' || !value.trim()) throw new Error('Explicit subtitleId, title, language and issueDate are required');
    }
    if (!/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(subtitleId)) throw new Error('subtitleId must be a UUID URN');
    if (!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(language)) throw new Error('Invalid language tag');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(issueDate) || !Number.isFinite(Date.parse(issueDate))) throw new Error('issueDate must be an ISO timestamp with timezone');
    if (!layout || !['left', 'center', 'right'].includes(layout.horizontalAlign)
        || !['top', 'center', 'bottom'].includes(layout.verticalAlign)
        || !Number.isFinite(layout.verticalPosition) || layout.verticalPosition < 0 || layout.verticalPosition > 100) {
        throw new Error('Explicit horizontalAlign, verticalAlign and verticalPosition (0–100) are required');
    }
    const subtitles = cues.map((cue, index) => {
        const start = formatFrameTimecode(cue.startFrame, timeCodeRate);
        const end = formatFrameTimecode(cue.endFrame, timeCodeRate);
        if (cue.endFrame <= cue.startFrame || typeof cue.text !== 'string' || !cue.text.trim()) throw new Error('Invalid output cue');
        return `    <Subtitle SpotNumber="${index + 1}" TimeIn="${start}" TimeOut="${end}"><Text Halign="${layout.horizontalAlign}" Valign="${layout.verticalAlign}" Vposition="${layout.verticalPosition}">${escapeXML(cue.text).replace(/\r\n|\r|\n/g, '&#10;')}</Text></Subtitle>`;
    }).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<SubtitleReel xmlns="http://www.smpte-ra.org/schemas/428-7/2014/DCST">
  <Id>${escapeXML(subtitleId)}</Id>
  <ContentTitleText>${escapeXML(title)}</ContentTitleText>
  <IssueDate>${escapeXML(issueDate)}</IssueDate>
  <ReelNumber>1</ReelNumber>
  <Language>${escapeXML(language)}</Language>
  <EditRate>${timeCodeRate} 1</EditRate>
  <TimeCodeRate>${timeCodeRate}</TimeCodeRate>
  <StartTime>00:00:00:00</StartTime>
  <SubtitleList>
${subtitles}
  </SubtitleList>
</SubtitleReel>`;
}
