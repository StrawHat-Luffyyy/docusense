import Image from "next/image";
import { PASSAGES } from "./demo";

/** Where the text of a demo page starts and how wide it is, in percent */
export const TEXT_LEFT = 8;
export const TEXT_WIDTH = 84;

/**
 * One passage, cut out of the picture of its page. It fills its parent, which
 * needs the passage's shape.
 */
export function PassageImage({
  index,
  sizes,
}: {
  index: number;
  sizes: string;
}) {
  const [page, top, height] = PASSAGES[index];
  return (
    <Image
      src={`/demo/pages/${page}.webp`}
      alt=""
      width={1120}
      height={1587}
      sizes={sizes}
      className="absolute h-auto max-w-none dark:brightness-90"
      style={{
        width: `${(100 / TEXT_WIDTH) * 100}%`,
        left: `${(-TEXT_LEFT / TEXT_WIDTH) * 100}%`,
        top: `${(-top / height) * 100}%`,
      }}
    />
  );
}

/** A passage that takes its height from its width. */
export function Passage({
  index,
  sizes,
  className = "",
}: {
  index: number;
  sizes: string;
  className?: string;
}) {
  const [, , height] = PASSAGES[index];
  return (
    <div
      className={`relative overflow-hidden border border-paper-border bg-white ${className}`}
      style={{ aspectRatio: (TEXT_WIDTH * 1120) / (height * 1587) }}
    >
      <PassageImage index={index} sizes={sizes} />
    </div>
  );
}
