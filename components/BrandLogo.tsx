import Image from "next/image";
import { FestiveHat } from "@/components/FestiveBits";

/** The Dogwise Academy logo: navy wordmark in light mode, a light wordmark in dark mode (public/brand-logo-dark.png). */
export function BrandLogo({ width, height, priority = true }: { width: number; height: number; priority?: boolean }) {
  return (
    <span className="relative inline-block leading-none">
      <Image src="/brand-logo.png" alt="Dogwise Academy" width={width} height={height} priority={priority} className="dark:hidden" />
      <Image src="/brand-logo-dark.png" alt="Dogwise Academy" width={width} height={height} priority={priority} className="hidden dark:block" />
      {/* December: a hat on the logo dog, placed from where its head is in the artwork (percentages, so it fits every size) */}
      <FestiveHat className="left-[1.6%] top-[-21%] w-[12.8%] origin-[54%_74%] [transform:scaleX(-1)_rotate(6deg)]" />
    </span>
  );
}
