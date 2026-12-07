export { formatTime, parseTime } from '../../../supabase/functions/_shared/transcript.ts';

export function minutes(sec: number): string {
  if (!sec) return '—';
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')} min`;
}

const dateFmt = new Intl.DateTimeFormat('sr-Latn-RS', { day: 'numeric', month: 'long', year: 'numeric' });
export const date = (iso: string | null) => (iso ? dateFmt.format(new Date(iso)) : '—');

export function ago(iso: string): string {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'upravo';
  const m = Math.round(s / 60); if (m < 60) return `pre ${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `pre ${h} h`;
  const d = Math.round(h / 24); if (d < 7) return `pre ${d} ${d === 1 ? 'dan' : 'dana'}`;
  return date(iso);
}

export const initials = (name: string) =>
  (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

/** "Šta je lot?" → "sta-je-lot" */
export function slugify(s: string): string {
  const map: Record<string, string> = { č: 'c', ć: 'c', š: 's', ž: 'z', đ: 'dj', Č: 'c', Ć: 'c', Š: 's', Ž: 'z', Đ: 'dj' };
  return s.replace(/[čćšžđČĆŠŽĐ]/g, (c) => map[c]).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
