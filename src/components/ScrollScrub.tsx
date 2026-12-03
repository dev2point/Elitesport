'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import NextImage from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'motion/react';

const FRAME_COUNT = 30;
const FIRST_FRAME = 0;
const POSTER_FRAME = Math.floor(FRAME_COUNT * 0.55);
const LOAD_CONCURRENCY = 6;

function frameSrc(index: number): string {
  const number = String(index + 1).padStart(3, '0');
  return `/scroll-scrub/frame-${number}.webp`;
}

function isDrawable(image: HTMLImageElement | undefined): image is HTMLImageElement {
  return Boolean(image && image.complete && image.naturalWidth > 0);
}

function paintFrame(canvas: HTMLCanvasElement, image: HTMLImageElement): void {
  const context = canvas.getContext('2d');
  if (!context) {
    return;
  }

  const scale = Math.max(
    canvas.width / image.naturalWidth,
    canvas.height / image.naturalHeight
  );
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    image,
    (canvas.width - width) / 2,
    (canvas.height - height) / 2,
    width,
    height
  );
}

export function ScrollScrub() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imagesRef = useRef<Array<HTMLImageElement | undefined>>([]);
  const currentIndexRef = useRef(0);
  const startedRef = useRef(false);
  const [firstFrameReady, setFirstFrameReady] = useState(false);
  const reduceMotion = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end end'],
  });
  const frameProgress = useTransform(
    scrollYProgress,
    [0, 1],
    [0, FRAME_COUNT - 1]
  );

  const drawFrame = useCallback((rawIndex: number) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const index = Math.max(0, Math.min(FRAME_COUNT - 1, Math.round(rawIndex)));
    const images = imagesRef.current;

    for (let offset = 0; offset < FRAME_COUNT; offset += 1) {
      const before = index - offset;
      const after = index + offset;

      if (before >= 0 && isDrawable(images[before])) {
        paintFrame(canvas, images[before]);
        return;
      }
      if (after < FRAME_COUNT && isDrawable(images[after])) {
        paintFrame(canvas, images[after]);
        return;
      }
    }
  }, []);

  useMotionValueEvent(frameProgress, 'change', (latest) => {
    currentIndexRef.current = latest;
    drawFrame(latest);
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!canvas || !container) {
      return;
    }

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const rect = container.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width * ratio));
      canvas.height = Math.max(1, Math.round(rect.height * ratio));
      drawFrame(currentIndexRef.current);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [drawFrame, reduceMotion]);

  useEffect(() => {
    let cancelled = false;
    const images: Array<HTMLImageElement | undefined> = [];
    imagesRef.current = images;

    const loadFrame = (index: number) =>
      new Promise<void>((resolve) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => {
          if (!cancelled) {
            images[index] = image;
            if (index === FIRST_FRAME) {
              setFirstFrameReady(true);
            }
            drawFrame(currentIndexRef.current);
          }
          resolve();
        };
        image.onerror = () => resolve();
        image.src = frameSrc(index);
        images[index] = image;
      });

    const start = () => {
      if (startedRef.current) {
        return;
      }
      startedRef.current = true;

      const queue = Array.from({ length: FRAME_COUNT }, (_, index) => index)
        .filter((index) => index !== FIRST_FRAME && index !== POSTER_FRAME);
      queue.unshift(POSTER_FRAME);

      void loadFrame(FIRST_FRAME).then(async () => {
        const workers = Array.from({ length: LOAD_CONCURRENCY }, async () => {
          while (!cancelled) {
            const next = queue.shift();
            if (next === undefined) {
              return;
            }
            await loadFrame(next);
          }
        });
        await Promise.all(workers);
      });
    };

    const target = sectionRef.current;
    if (!target) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          start();
        }
      },
      { rootMargin: '200px 0px' }
    );
    observer.observe(target);

    return () => {
      cancelled = true;
      startedRef.current = false;
      observer.disconnect();
    };
  }, [drawFrame]);

  const heading = (
    <>
      <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#32CD75] sm:text-xs">
        Le geste
      </p>
      <h2
        id="scrub-heading"
        className="mt-3 font-hero text-4xl font-extrabold leading-[0.98] tracking-[-0.03em] text-white text-balance sm:text-6xl lg:text-7xl"
      >
        Du premier pas au penalty.
      </h2>
    </>
  );

  const cta = (
    <Link
      href="/reserver"
      className="inline-flex min-h-[46px] shrink-0 items-center gap-2 rounded-full bg-[#32CD75] px-5 py-2.5 font-hero text-sm font-extrabold text-[#123D2B] transition-colors hover:bg-[#29B866] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-base"
    >
      <span>Réserver un créneau</span>
      <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </Link>
  );

  if (reduceMotion) {
    return (
      <section
        ref={sectionRef}
        aria-labelledby="scrub-heading"
        className="relative h-[70svh] min-h-[420px] w-full overflow-hidden bg-[#0A2116]"
      >
        <NextImage
          src={frameSrc(POSTER_FRAME)}
          alt="Joueur d’Élite Sport Godomey au moment de frapper un penalty"
          fill
          priority
          sizes="100vw"
          className="object-cover"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A2116]/95 via-[#0A2116]/30 to-[#0A2116]/45"
        />
        <div className="relative z-10 mx-auto flex h-full max-w-[1600px] flex-col justify-end px-4 py-10 sm:px-8 lg:px-12 lg:py-16">
          <div className="max-w-3xl">
            {heading}
            <p className="mt-4 max-w-xl font-body text-sm leading-relaxed text-white/85 sm:text-base lg:text-lg">
              L’élan, l’appui, la frappe. Le terrain d’Élite Sport Godomey est
              prêt pour ton prochain match.
            </p>
            <div className="mt-7">{cta}</div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={sectionRef}
      aria-labelledby="scrub-heading"
      className="relative h-[200vh] bg-[#0A2116]"
    >
      <div className="sticky top-0 h-[100svh] w-full overflow-hidden">
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`absolute inset-0 h-full w-full transition-opacity duration-500 ${
            firstFrameReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A2116]/95 via-[#0A2116]/25 to-[#0A2116]/55"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 z-20 h-1 bg-white/15"
        >
          <motion.div
            style={{ scaleX: scrollYProgress }}
            className="h-full origin-left bg-[#32CD75]"
          />
        </div>
        <div className="absolute inset-0 z-10 mx-auto flex max-w-[1600px] flex-col justify-end px-4 pb-12 sm:px-8 sm:pb-16 lg:px-12 lg:pb-20">
          <p className="mb-4 font-body text-sm text-white/80 sm:hidden">
            Fais défiler pour suivre l’action.
          </p>
          <p className="absolute right-4 top-6 hidden font-body text-sm text-white/75 sm:right-8 sm:top-8 lg:right-12 lg:top-10 lg:block">
            Fais défiler pour suivre l’action.
          </p>
          <div className="max-w-3xl">
            {heading}
            <p className="mt-4 max-w-xl font-body text-sm leading-relaxed text-white/85 sm:text-base lg:text-lg">
              Trente images du terrain, déroulées au rythme de ton scroll.
            </p>
            <div className="mt-7">{cta}</div>
          </div>
        </div>
      </div>
    </section>
  );
}
