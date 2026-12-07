// Parsiranje transkripta i deljenje na delove za AI pretragu.
// Čist TypeScript bez zavisnosti: koristi ga i server (Deno) i admin panel (pregled pre čuvanja).
//
// Podržani formati:
//  • WebVTT / SRT:            00:04:15,000 --> 00:04:20,000  (pa tekst)
//  • Oznaka na početku reda:  [04:15] tekst   ·   04:15 tekst   ·   (1:02:03) - tekst
//  • Oznake usred teksta:     ... [04:15] tekst ... [05:30] tekst
//  • Bez oznaka:              vreme se procenjuje ravnomerno po dužini videa

export interface Segment { start: number; text: string }
export interface Chunk { index: number; start: number; end: number; text: string }

const TS = String.raw`(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,]\d{1,3})?`;

export function parseTime(s: string): number | null {
  const m = new RegExp(`^\\s*${TS}\\s*$`).exec(s);
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0, min = Number(m[2]), sec = Number(m[3]);
  if (sec > 59 || (m[1] && min > 59)) return null;
  return h * 3600 + min * 60 + sec;
}

export function formatTime(total: number): string {
  const t = Math.max(0, Math.round(total));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const clean = (t: string) => t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function parseTranscript(raw: string, durationSec = 0): Segment[] {
  const text = (raw || '').replace(/\r\n?/g, '\n').replace(/^﻿/, '').trim();
  if (!text) return [];

  // 1) WebVTT / SRT
  const cueRe = new RegExp(`^\\s*(${TS})\\s*-->\\s*(${TS})`);
  const lines = text.split('\n');
  if (lines.some((l) => cueRe.test(l))) {
    const out: Segment[] = [];
    let cur: Segment | null = null;
    for (const line of lines) {
      const m = cueRe.exec(line);
      if (m) {
        if (cur && cur.text) out.push(cur);
        cur = { start: parseTime(m[1]) ?? 0, text: '' };
      } else if (cur && line.trim() && !/^\d+$/.test(line.trim()) && !/^WEBVTT/i.test(line)) {
        cur.text = clean(cur.text + ' ' + line);
      }
    }
    if (cur && cur.text) out.push(cur);
    return mergeSameStart(out);
  }

  // 2) i 3) oznake vremena na početku reda ili usred teksta
  const markRe = new RegExp(`(?:^|\\s|\\n)[\\[(]?(${TS})[\\])]?\\s*[-–—:]?\\s+`, 'g');
  const marks: { at: number; end: number; t: number }[] = [];
  for (let m; (m = markRe.exec(text)); ) {
    const t = parseTime(m[1]);
    if (t !== null) marks.push({ at: m.index, end: m.index + m[0].length, t });
  }
  if (marks.length >= 1 && marks.filter((m, i) => i === 0 || m.t >= marks[i - 1].t).length >= marks.length * 0.8) {
    const out: Segment[] = [];
    const lead = clean(text.slice(0, marks[0].at));
    if (lead) out.push({ start: 0, text: lead });
    marks.forEach((m, i) => {
      const body = clean(text.slice(m.end, i + 1 < marks.length ? marks[i + 1].at : text.length));
      if (body) out.push({ start: m.t, text: body });
    });
    return mergeSameStart(out);
  }

  // 4) bez oznaka: rečenice raspoređene po trajanju
  const sentences = text.split(/(?<=[.!?…])\s+|\n{2,}/).map(clean).filter(Boolean);
  const totalChars = sentences.reduce((a, s) => a + s.length, 0) || 1;
  const dur = durationSec > 0 ? durationSec : Math.round(totalChars / 15); // ~15 znakova u sekundi govora
  let pos = 0;
  return sentences.map((s) => {
    const seg = { start: Math.round((pos / totalChars) * dur), text: s };
    pos += s.length;
    return seg;
  });
}

function mergeSameStart(segs: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segs.sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && last.start === s.start) last.text = clean(last.text + ' ' + s.text);
    else out.push({ ...s });
  }
  return out;
}

/** Spaja segmente u delove od ~targetSec sekundi (i najviše maxChars znakova). */
export function chunkSegments(segs: Segment[], durationSec = 0, targetSec = 75, maxChars = 1400): Chunk[] {
  const chunks: Chunk[] = [];
  let cur: { start: number; parts: string[]; chars: number } | null = null;
  const flush = (endAt: number) => {
    if (!cur) return;
    chunks.push({ index: chunks.length, start: cur.start, end: Math.max(endAt, cur.start + 1), text: cur.parts.join(' ') });
    cur = null;
  };
  segs.forEach((s, i) => {
    const next = segs[i + 1];
    // dugi segmenti bez oznaka se seku po rečenicama
    const pieces = s.text.length > maxChars ? s.text.match(new RegExp(`[\\s\\S]{1,${maxChars}}(?=\\s|$)`, 'g')) ?? [s.text] : [s.text];
    for (const p of pieces) {
      if (cur && (cur.chars + p.length > maxChars || s.start - cur.start >= targetSec)) flush(s.start);
      if (!cur) cur = { start: s.start, parts: [], chars: 0 };
      cur.parts.push(p.trim());
      cur.chars += p.length + 1;
    }
    if (!next) flush(durationSec > s.start ? durationSec : s.start + Math.max(15, Math.round(s.text.length / 15)));
  });
  return chunks;
}

/** Vremenske oznake (poglavlja) iz teksta „04:15 Naziv“ po redu. */
export function parseChapters(raw: string): { t: number; label: string }[] {
  return (raw || '').split('\n').map((line) => {
    const m = new RegExp(`^\\s*[\\[(]?(${TS})[\\])]?\\s*[-–—:]?\\s*(.+)$`).exec(line);
    if (!m) return null;
    const t = parseTime(m[1]);
    const label = m[m.length - 1].trim();
    return t === null || !label ? null : { t, label: label.slice(0, 120) };
  }).filter((x): x is { t: number; label: string } => !!x).sort((a, b) => a.t - b.t);
}
