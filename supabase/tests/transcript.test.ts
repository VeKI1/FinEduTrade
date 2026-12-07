import assert from 'node:assert/strict';
import { parseTranscript, chunkSegments, parseTime, formatTime, parseChapters } from '../functions/_shared/transcript.ts';

assert.equal(parseTime('04:15'), 255);
assert.equal(parseTime('1:02:03'), 3723);
assert.equal(parseTime('00:04:15,500'), 255);
assert.equal(parseTime('4:75'), null);
assert.equal(formatTime(255), '04:15');
assert.equal(formatTime(3723), '1:02:03');

// VTT
const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:04.000
Dobrodošli.

2
00:04:15.000 --> 00:04:20.000
Lot je jedinica
veličine pozicije.`;
const v = parseTranscript(vtt);
assert.deepEqual(v, [{ start: 1, text: 'Dobrodošli.' }, { start: 255, text: 'Lot je jedinica veličine pozicije.' }]);

// Oznake na početku reda
const lines = parseTranscript('[00:00] Uvod u lekciju\n04:15 - Šta je lot\n(07:50) Primer na grafikonu');
assert.deepEqual(lines.map((s) => s.start), [0, 255, 470]);
assert.equal(lines[1].text, 'Šta je lot');

// Oznake usred teksta
const inline = parseTranscript('[00:00] Uvod. [04:15] Lot je jedinica veličine pozicije na Forex tržištu.');
assert.deepEqual(inline.map((s) => s.start), [0, 255]);

// Bez oznaka → procena po trajanju
const plain = parseTranscript('Prva rečenica ovde. Druga rečenica je tu. Treća i poslednja.', 60);
assert.equal(plain[0].start, 0);
assert.ok(plain[2].start > plain[1].start && plain[2].start < 60);

// Broj "1.5" i "100 €" ne smeju da se tumače kao vreme
const notTime = parseTranscript('Lot od 1.5 je velik. Uloži 100 € i prati 20 pipa.', 30);
assert.equal(notTime.length, 2); assert.equal(notTime[0].start, 0);

// Delovi
const segs = Array.from({ length: 20 }, (_, i) => ({ start: i * 20, text: `Deo ${i} `.repeat(10) }));
const chunks = chunkSegments(segs, 420, 75);
assert.ok(chunks.length >= 5 && chunks.length <= 7, 'broj delova ' + chunks.length);
assert.equal(chunks[0].start, 0);
assert.equal(chunks[0].end, chunks[1].start);
assert.equal(chunks.at(-1)!.end, 420);
chunks.forEach((c) => assert.ok(c.text.length <= 1500));

// Dugačak segment se seče
const long = chunkSegments([{ start: 0, text: 'reč '.repeat(1000) }], 300);
assert.ok(long.length >= 3);

assert.deepEqual(parseChapters('00:00 Uvod\n04:15 – Šta je lot?\nbez vremena\n07:50: Primer'),
  [{ t: 0, label: 'Uvod' }, { t: 255, label: 'Šta je lot?' }, { t: 470, label: 'Primer' }]);
console.log('transcript: svi testovi prošli');
