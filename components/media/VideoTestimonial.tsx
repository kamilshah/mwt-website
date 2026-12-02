import Tbd from '@/components/Tbd';
import type { Video } from '@/lib/content/videos';

/**
 * A short portrait video in a fixed 9:16 frame, so videos look the same wherever they appear.
 * Nothing loads until the visitor presses play (preload="none"); the file is served from this site.
 */
export default function VideoTestimonial({ video }: { video: Video }) {
  return (
    <figure className="video-testimonial">
      <div className="video-testimonial__frame">
        <video controls preload="none" playsInline poster={video.poster} aria-label={`Video: ${video.title}`}>
          <source src={video.src} type="video/mp4" />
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
          {video.transcript ? <p>{video.transcript}</p> : <p><Tbd>Transcript to be confirmed</Tbd></p>}
        </details>
      </figcaption>
    </figure>
  );
}
