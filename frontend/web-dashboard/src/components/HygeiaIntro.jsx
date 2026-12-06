import { useEffect, useRef } from 'react';

/**
 * Renders `/intro-pharmacy.mp4` onto a transparent canvas, coloring the static
 * chalice/bowl jet black (#0a0d14) and the animated coiling snake crisp white (#f8fafc)
 * without color bleeding where the snake crosses in front of the chalice.
 */
export default function HygeiaIntro({ onEnded, width, height }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const bowlMaskRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return undefined;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;

    let rafId = 0;
    let active = true;

    const renderFrame = () => {
      if (!active) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }

        const w = canvas.width;
        const h = canvas.height;
        ctx.drawImage(video, 0, 0, w, h);
        const frame = ctx.getImageData(0, 0, w, h);
        const data = frame.data;

        // Capture & slightly dilate the static chalice silhouette from the initial frame
        if (!bowlMaskRef.current) {
          const raw = new Uint8Array(w * h);
          const cutoffY = Math.floor(h * 0.89);
          for (let y = 0; y < cutoffY; y += 1) {
            const row = y * w;
            for (let x = 0; x < w; x += 1) {
              const i = (row + x) * 4;
              const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
              if (lum < 200) raw[row + x] = 1;
            }
          }
          const dilated = new Uint8Array(w * h);
          for (let y = 2; y < h - 2; y += 1) {
            for (let x = 2; x < w - 2; x += 1) {
              const idx = y * w + x;
              if (raw[idx] || raw[idx - 1] || raw[idx + 1] || raw[idx - w] || raw[idx + w]) {
                dilated[idx] = 1;
              }
            }
          }
          bowlMaskRef.current = dilated;
        }

        const mask = bowlMaskRef.current;
        const isBowl = new Uint8Array(w * h);
        const queue = [];

        // Seed BFS from dark pixels on the far-left & far-right bowl rim + bottom base
        const seedRanges = [
          { y0: Math.floor(h * 0.36), y1: Math.floor(h * 0.56), x0: Math.floor(w * 0.2), x1: Math.floor(w * 0.38) },
          { y0: Math.floor(h * 0.36), y1: Math.floor(h * 0.56), x0: Math.floor(w * 0.62), x1: Math.floor(w * 0.8) },
          { y0: Math.floor(h * 0.72), y1: Math.floor(h * 0.88), x0: Math.floor(w * 0.38), x1: Math.floor(w * 0.62) },
        ];
        for (const r of seedRanges) {
          for (let y = r.y0; y < r.y1; y += 1) {
            for (let x = r.x0; x < r.x1; x += 1) {
              const p = y * w + x;
              if (mask[p] && !isBowl[p]) {
                const i = p * 4;
                if ((data[i] + data[i + 1] + data[i + 2]) / 3 < 190) {
                  isBowl[p] = 1;
                  queue.push(p);
                }
              }
            }
          }
        }

        // Flood-fill only within the bowl mask across dark pixels (stops at the white gap around the snake)
        let head = 0;
        while (head < queue.length) {
          const p = queue[head++];
          const x = p % w;
          const y = (p - x) / w;
          const neighbors = [
            x > 0 ? p - 1 : -1,
            x < w - 1 ? p + 1 : -1,
            y > 0 ? p - w : -1,
            y < h - 1 ? p + w : -1,
          ];
          for (const n of neighbors) {
            if (n >= 0 && mask[n] && !isBowl[n]) {
              const i = n * 4;
              if ((data[i] + data[i + 1] + data[i + 2]) / 3 < 190) {
                isBowl[n] = 1;
                queue.push(n);
              }
            }
          }
        }

        for (let p = 0; p < w * h; p += 1) {
          const i = p * 4;
          const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
          if (lum >= 210) {
            data[i + 3] = 0; // transparent background
          } else {
            data[i + 3] = Math.min(255, Math.round(((210 - lum) / 140) * 255));
            if (isBowl[p]) {
              // Jet black chalice (#0a0d14)
              data[i] = 10;
              data[i + 1] = 13;
              data[i + 2] = 20;
            } else {
              // Crisp white snake (#f8fafc)
              data[i] = 248;
              data[i + 1] = 250;
              data[i + 2] = 252;
            }
          }
        }
        ctx.putImageData(frame, 0, 0);
      }

      if (!video.ended) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const startLoop = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(renderFrame);
    };

    video.addEventListener('play', startLoop);
    video.addEventListener('loadeddata', renderFrame);
    video.addEventListener('seeked', renderFrame);
    video.addEventListener('ended', renderFrame);

    const tryPlay = () => {
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Autoplay blocked: jump to final frame so the white snake + chalice emblem is visible
          if (Number.isFinite(video.duration) && video.duration > 0.1) {
            video.currentTime = Math.max(0, video.duration - 0.05);
          }
        });
      }
    };

    video.addEventListener('canplay', tryPlay, { once: true });
    if (video.readyState >= 2) tryPlay();
    startLoop();

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      video.removeEventListener('play', startLoop);
      video.removeEventListener('loadeddata', renderFrame);
      video.removeEventListener('seeked', renderFrame);
      video.removeEventListener('ended', renderFrame);
      video.removeEventListener('canplay', tryPlay);
    };
  }, []);

  return (
    <div
      style={{
        position: 'relative',
        width,
        height,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'radial-gradient(circle at 50% 48%, rgba(56, 189, 248, 0.14) 0%, rgba(148, 163, 184, 0.06) 42%, transparent 72%)',
        borderRadius: '24px',
        transition: 'width 0.95s cubic-bezier(0.16, 1, 0.3, 1), height 0.95s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      <video
        ref={videoRef}
        src="/intro-pharmacy.mp4"
        autoPlay
        muted
        playsInline
        preload="auto"
        onEnded={onEnded}
        style={{ position: 'absolute', width: '1px', height: '1px', opacity: 0, pointerEvents: 'none' }}
      />
      <canvas
        ref={canvasRef}
        aria-label="Pharmacy animated emblem"
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          filter: 'drop-shadow(0 0 12px rgba(255, 255, 255, 0.28))',
        }}
      />
    </div>
  );
}
