import Image from 'next/image';

interface BrandLogoProps {
  variant?: 'hero' | 'solid';
  size?: 'sm' | 'md';
  showWordmark?: boolean;
}

export function BrandLogo({
  variant = 'solid',
  size = 'md',
  showWordmark = true,
}: BrandLogoProps) {
  const isHero = variant === 'hero';
  const iconSize = size === 'sm' ? 32 : 40;
  const horizontalHeight = size === 'sm' ? 32 : 40;
  const horizontalWidth = Math.round((horizontalHeight * 430) / 120);

  if (showWordmark) {
    return (
      <span className="inline-flex items-center shrink-0">
        <Image
          src={
            isHero
              ? '/logos/elite-sport-concept5-horizontal-light.svg'
              : '/logos/elite-sport-concept5-horizontal.svg'
          }
          alt="Élite Sport"
          width={horizontalWidth}
          height={horizontalHeight}
          priority
          className={`w-auto shrink-0 ${size === 'sm' ? 'h-8' : 'h-9 sm:h-10'}`}
        />
      </span>
    );
  }

  return (
    <span className="inline-flex items-center shrink-0">
      <Image
        src="/logos/elite-sport-concept5-icon.svg"
        alt="Élite Sport"
        width={iconSize}
        height={iconSize}
        priority
        className="shrink-0 h-8 w-8 sm:h-10 sm:w-10"
      />
    </span>
  );
}
