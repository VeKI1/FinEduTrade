import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Category, Progress, SectionState } from './types';

let catCache: Category[] | null = null;
export function invalidateCategories() { catCache = null; }

export function useCategories(): { categories: Category[]; byId: Map<string, Category>; loading: boolean } {
  const [list, setList] = useState<Category[]>(catCache ?? []);
  const [loading, setLoading] = useState(!catCache);
  useEffect(() => {
    if (catCache) return;
    supabase.from('categories').select('*').order('sort_order').then(({ data }) => {
      catCache = (data as Category[]) ?? []; setList(catCache); setLoading(false);
    });
  }, []);
  return { categories: list, byId: new Map(list.map((c) => [c.id, c])), loading };
}

export async function loadProgressMap(): Promise<Map<string, Progress>> {
  const { data } = await supabase.from('lesson_progress').select('lesson_id, position_sec, completed, last_viewed_at, view_count');
  return new Map(((data as Progress[]) ?? []).map((p) => [p.lesson_id, p]));
}

export async function loadSavedSet(): Promise<Set<string>> {
  const { data } = await supabase.from('saved_lessons').select('lesson_id');
  return new Set((data ?? []).map((r: { lesson_id: string }) => r.lesson_id));
}

export async function toggleSaved(userId: string, lessonId: string, saved: boolean): Promise<void> {
  const q = saved
    ? supabase.from('saved_lessons').delete().eq('user_id', userId).eq('lesson_id', lessonId)
    : supabase.from('saved_lessons').insert({ user_id: userId, lesson_id: lessonId });
  const { error } = await q;
  if (error) throw error;
}

/** Stanje sekcija za prijavljenog člana (otključano / završeno). */
export async function loadSections(): Promise<Map<string, SectionState>> {
  const { data } = await supabase.rpc('my_sections');
  return new Map(((data as SectionState[]) ?? []).map((s) => [s.category_id, s]));
}

/** Da li je lekcija zaključana (lekcije bez sekcije su uvek otvorene). */
export const isLocked = (sections: Map<string, SectionState>, categoryId: string | null) =>
  !!categoryId && sections.get(categoryId)?.unlocked === false;
