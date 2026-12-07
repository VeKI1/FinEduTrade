import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { callFunction } from '../lib/supabase';
import { IconLock } from './icons';

export interface PlayerHandle { seek: (sec: number) => void }
interface Props { lessonId: string; startAt?: number; onTime?: (sec: number) => void; onEnded?: () => void }
type Src = { type: 'bunny' | 'youtube' | 'file'; url: string };

declare global { interface Window { playerjs?: { Player: new (el: HTMLIFrameElement) => PlayerJs } } }
interface PlayerJs { on(ev: string, cb: (d?: { seconds: number; duration: number }) => void): void; setCurrentTime(s: number): void; play(): void }

let playerJsLoading: Promise<void> | null = null;
function loadPlayerJs(): Promise<void> {
  if (window.playerjs) return Promise.resolve();
  playerJsLoading ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://assets.mediadelivery.net/playerjs/player-0.1.0.min.js';
    s.onload = () => res(); s.onerror = () => rej(new Error('player.js'));
    document.head.appendChild(s);
  });
  return playerJsLoading;
}

/** Privatni video: link se dobija sa servera tek posle provere naloga i ističe za 4 sata. */
export const VideoPlayer = forwardRef<PlayerHandle, Props>(function VideoPlayer({ lessonId, startAt = 0, onTime, onEnded }, ref) {
  const [src, setSrc] = useState<Src | null>(null);
  const [error, setError] = useState('');
  const [ytStart, setYtStart] = useState(startAt);
  const iframe = useRef<HTMLIFrameElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const pj = useRef<PlayerJs | null>(null);
  const pendingSeek = useRef<number>(startAt);
  const cb = useRef({ onTime, onEnded });
  cb.current = { onTime, onEnded };

  useEffect(() => {
    let alive = true;
    setSrc(null); setError('');
    callFunction<Src>('video-url', { lesson_id: lessonId })
      .then((s) => alive && setSrc(s))
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [lessonId]);

  // Bunny: player.js za premotavanje i praćenje pozicije
  useEffect(() => {
    if (src?.type !== 'bunny' || !iframe.current) return;
    let alive = true;
    loadPlayerJs().then(() => {
      if (!alive || !iframe.current || !window.playerjs) return;
      const p = new window.playerjs.Player(iframe.current);
      p.on('ready', () => {
        pj.current = p;
        p.on('timeupdate', (d) => d && cb.current.onTime?.(d.seconds));
        p.on('ended', () => cb.current.onEnded?.());
        if (pendingSeek.current > 0) { p.setCurrentTime(pendingSeek.current); pendingSeek.current = 0; }
      });
    }).catch(() => { /* bez premotavanja, video i dalje radi */ });
    return () => { alive = false; pj.current = null; };
  }, [src]);

  useImperativeHandle(ref, () => ({
    seek(sec: number) {
      if (src?.type === 'bunny') {
        if (pj.current) { pj.current.setCurrentTime(sec); pj.current.play(); } else pendingSeek.current = sec;
      } else if (src?.type === 'file' && video.current) {
        video.current.currentTime = sec; void video.current.play();
      } else if (src?.type === 'youtube') {
        setYtStart(sec + 0.001); // promena src-a premotava
      }
      iframe.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      video.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
  }), [src]);

  if (error) return (
    <div className="player"><div className="player-msg"><IconLock width={28} height={28} /><p>{error}</p></div></div>
  );
  if (!src) return <div className="player skeleton" aria-label="Učitavanje videa" />;

  return (
    <div className="player">
      {src.type === 'bunny' && (
        <iframe ref={iframe} src={src.url} title="Video edukacija" loading="lazy"
          allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
      )}
      {src.type === 'youtube' && (
        <iframe ref={iframe} key={ytStart} title="Video edukacija" allowFullScreen
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
          src={`${src.url}&start=${Math.floor(ytStart)}${ytStart > 0 && ytStart !== startAt ? '&autoplay=1' : ''}`} />
      )}
      {src.type === 'file' && (
        <video ref={video} src={src.url} controls controlsList="nodownload" preload="metadata"
          onLoadedMetadata={(e) => { if (startAt > 0) e.currentTarget.currentTime = startAt; }}
          onTimeUpdate={(e) => onTime?.(e.currentTarget.currentTime)} onEnded={() => onEnded?.()} />
      )}
    </div>
  );
});
