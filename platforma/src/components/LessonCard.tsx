import { Link } from 'react-router-dom';
import type { Category, LessonListItem, Progress as P } from '../lib/types';
import { formatTime, date } from '../lib/format';
import { IconCheck, IconLock, IconPlay } from './icons';

export function Thumb({ lesson, category }: { lesson: LessonListItem; category?: Category }) {
  if (lesson.thumbnail_url) return <img src={lesson.thumbnail_url} alt="" loading="lazy" width={640} height={360} />;
  // Bez slike: stilizovani grafikon u bojama sajta + naziv kategorije
  const seed = [...lesson.id].reduce((a, c) => a + c.charCodeAt(0), 0);
  const pts = Array.from({ length: 12 }, (_, i) => `${i * 30},${110 - ((seed * (i + 3)) % 60) - i * 4}`).join(' ');
  return (
    <div className="thumb-fallback">
      <svg viewBox="0 0 330 180" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={pts} fill="none" stroke="#2fd35a" strokeWidth="2" />
        <polygon points={`0,180 ${pts} 330,180`} fill="rgba(47,211,90,0.08)" />
      </svg>
      {category && <span className="badge" style={{ position: 'relative', background: 'rgba(7,9,10,.7)' }}>{category.name}</span>}
    </div>
  );
}

export function LessonCard({ lesson, category, progress, locked = false, index }: { lesson: LessonListItem; category?: Category; progress?: P; locked?: boolean; index?: number }) {
  const pct = progress?.completed ? 100 : progress && lesson.duration_sec ? Math.min(99, (progress.position_sec / lesson.duration_sec) * 100) : 0;
  const watched = !progress?.completed && pct >= 1 && !locked;
  const isNew = !progress && !locked && !!lesson.published_at && Date.now() - new Date(lesson.published_at).getTime() < 7 * 864e5;
  const href = `/edukacije/${lesson.slug}${watched ? `?t=${progress!.position_sec}` : ''}`;
  return (
    <Link to={href} className={`card card-link lesson-card ${locked ? 'locked' : ''}`} aria-label={locked ? `${lesson.title} (zaključano)` : undefined}>
      <div className="thumb">
        <Thumb lesson={lesson} category={category} />
        {watched ? (
          <span className="resume" aria-hidden="true"><IconPlay width={14} height={14} fill="currentColor" />Nastavi od {formatTime(progress!.position_sec)}</span>
        ) : <span className="play" aria-hidden="true"><IconPlay width={18} height={18} /></span>}
        {isNew && <span className="badge new-badge">Novo</span>}
        {locked && <span className="lock-overlay" aria-hidden="true"><IconLock width={22} height={22} /></span>}
        {index !== undefined && <span className="lesson-num mono">{String(index).padStart(2, '0')}</span>}
        {lesson.duration_sec > 0 && <span className="duration">{formatTime(lesson.duration_sec)}</span>}
        {progress?.completed && <span className="badge badge-green done"><IconCheck width={13} height={13} /> Završeno</span>}
        {watched && <span className="badge watched">{Math.round(pct)}% odgledano</span>}
        {watched && <span className="thumb-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>}
      </div>
      <div className="lesson-body">
        {category && lesson.thumbnail_url && <span className="kicker" style={{ fontSize: 11 }}>{category.name}</span>}
        <h3>{lesson.title}</h3>
        {lesson.description && <p className="muted small" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{lesson.description}</p>}
        {watched && <span className="sr-only">Odgledano {Math.round(pct)}%, nastavi od {formatTime(progress!.position_sec)}</span>}
        <div className="lesson-meta">
          <span>{date(lesson.published_at)}</span>
          {!lesson.is_published && <span className="badge badge-amber">Nacrt</span>}
        </div>
      </div>
    </Link>
  );
}
