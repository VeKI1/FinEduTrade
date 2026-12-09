export type Role = 'admin' | 'client';
export type Status = 'pending' | 'active' | 'blocked';

export interface Profile {
  id: string; email: string; full_name: string; bio: string; avatar_url: string | null;
  role: Role; status: Status; created_at: string; approved_at: string | null; last_seen_at: string | null;
}

export interface Category { id: string; name: string; slug: string; description: string; sort_order: number }

export interface Chapter { t: number; label: string }

export interface Lesson {
  id: string; title: string; slug: string; description: string; category_id: string | null;
  video_provider: 'bunny' | 'url'; video_id?: string | null; video_url?: string | null; thumbnail_url: string | null;
  duration_sec: number; position: number; transcript: string; chapters: Chapter[]; is_published: boolean; published_at: string | null;
  index_status: 'none' | 'pending' | 'ok' | 'error'; index_error: string | null; indexed_at: string | null;
  created_at: string; updated_at: string;
}

/** Sva polja lekcije koja član sme da čita (bez linka do videa). */
export const LESSON_FIELDS = 'id, title, slug, description, category_id, video_provider, thumbnail_url, duration_sec, position, transcript, chapters, is_published, published_at, index_status, index_error, indexed_at, created_at, updated_at';

/** Polja za liste (bez transkripta). */
export const LESSON_LIST_FIELDS = 'id, title, slug, description, category_id, thumbnail_url, duration_sec, position, published_at, is_published';
export type LessonListItem = Pick<Lesson, 'id' | 'title' | 'slug' | 'description' | 'category_id' | 'thumbnail_url' | 'duration_sec' | 'position' | 'published_at' | 'is_published'>;

export interface Progress { lesson_id: string; position_sec: number; completed: boolean; last_viewed_at: string; view_count: number }

export interface Notification { id: string; kind: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string }

export interface ForumCategory { id: string; name: string; slug: string; description: string; sort_order: number }
export interface Thread {
  id: string; category_id: string; author_id: string | null; title: string; body: string; image_paths: string[];
  is_pinned: boolean; is_locked: boolean; reply_count: number; like_count: number; created_at: string; last_activity_at: string;
}
export interface Post { id: string; thread_id: string; parent_id: string | null; author_id: string | null; body: string; image_paths: string[]; like_count: number; created_at: string }
export interface Member { id: string; full_name: string; avatar_url: string | null; role: Role; bio: string }

export interface AiSource { lesson_id: string; title: string; slug: string; duration_sec: number; start_sec: number; end_sec: number }
export interface AiMessage { id?: number; role: 'user' | 'assistant'; content: string; sources: AiSource[]; answered?: boolean | null; created_at?: string }
export interface AiConversation { id: string; title: string; updated_at: string }

export interface SectionState { category_id: string; total: number; done: number; unlocked: boolean }
