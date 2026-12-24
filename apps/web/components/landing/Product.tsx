import Image from "next/image";

const SHOTS = [
  { src: "/product-light.webp", className: "dark:hidden" },
  { src: "/product-dark.webp", className: "hidden dark:block" },
];

export function Product() {
  return (
    <section
      id="product"
      className="scroll-mt-16 border-t border-border py-20 lg:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 className="max-w-[20ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-5xl">
          Read the answer and its page together
        </h2>
        <p className="mt-4 max-w-[52ch] text-lg leading-relaxed text-muted-foreground">
          Open a source and the document appears beside the answer, at the cited
          page. Your files stay in the library on the left.
        </p>
        {SHOTS.map(({ src, className }) => (
          <Image
            key={src}
            src={src}
            alt="DocuSense with a document library, an answer with numbered sources, and the cited page of the PDF open beside it"
            width={2880}
            height={1620}
            sizes="(min-width: 1280px) 76rem, 100vw"
            className={`mt-12 h-auto w-full border border-border ${className}`}
          />
        ))}
      </div>
    </section>
  );
}
