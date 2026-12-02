import type { CSSProperties } from 'react';
import Tbd from '@/components/Tbd';
import { clock, type Video } from '@/lib/content/videos';

/**
 * A short video in one fixed frame, so videos look the same wherever they appear: 9:16 on phones and tablets,
 * 16:9 on desktop, where a portrait video sits in the middle over a blurred copy of its poster (nothing is cropped).
 * Nothing loads until the visitor presses play (preload="none"); the file is served from this site.
 */
export default function VideoTestimonial({ video }: { video: Video }) {
  return (
    <figure className="video-testimonial">
      <div className="video-testimonial__frame" style={{ '--video-poster': `url(${video.poster})` } as CSSProperties}>
        <video controls preload="none" playsInline poster={video.poster} aria-label={`Video: ${video.title}`}>
          <source src={video.src} type="video/mp4" />
          {video.captions ? <track kind="captions" src={video.captions} srcLang="en" label="English" default /> : null}
        </video>
      </div>
      <figcaption>
        {video.caption}
        <span className="video-testimonial__meta">
          {' '}
          ({video.durationSeconds} seconds)
        </span>
        <details className="video-testimonial__transcript">
          <summary>Transcript</summary>
          {video.transcript ? (
            <ol className="video-testimonial__lines">
              {video.transcript.map((line) => (
                <li key={line.start}>
                  <span className="video-testimonial__time">{clock(line.start)}</span>{' '}
                  {line.lang === 'note' ? (
                    <em>[{line.text}]</em>
                  ) : (
                    <>
                      {line.lang === 'ur' ? <span className="video-testimonial__lang">In Urdu: </span> : null}
                      {line.text}
                    </>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p>
              <Tbd>Transcript to be confirmed</Tbd>
            </p>
          )}
        </details>
      </figcaption>
    </figure>
  );
}
