import { PageSheet } from "@/components/ui/PageSheet";
import { citationNumberClass } from "@/components/ui/Mark";
import { Answer } from "./Answer";
import { CHUNK_SIZE } from "./demo";
import { Passage } from "./Passage";
import { ScrollScene } from "./ScrollScene";

const FOUND = CHUNK_SIZE.citations.map(({ chunkIndex }) => chunkIndex);

const STEPS = [
  {
    title: "It starts with a page",
    text: "DocuSense reads your file page by page, so it always knows which page a sentence is on.",
    figure: (
      <PageSheet
        page={5}
        sizes="(min-width: 1600px) 36rem, 24rem"
        className="max-w-sm"
      />
    ),
  },
  {
    title: "Pages become passages",
    text: "Each passage repeats the end of the one before it. A thought that crosses a cut stays whole in one of them.",
    figure: (
      <div className="grid max-w-md gap-3">
        <Passage
          index={7}
          sizes="(min-width: 1600px) 36rem, 24rem"
          className="mr-10"
        />
        <Passage
          index={8}
          sizes="(min-width: 1600px) 36rem, 24rem"
          className="ml-10"
        />
      </div>
    ),
  },
  {
    title: "A question finds three",
    text: "The search compares meaning, not only words. The three closest passages go to the model.",
    figure: (
      <div className="max-w-md">
        <p className="text-lg font-medium">{CHUNK_SIZE.question}</p>
        <div className="mt-4 grid grid-cols-3 items-start gap-3">
          {FOUND.map((index, i) => (
            <div key={index}>
              <Passage index={index} sizes="9rem" />
              <span className={`mt-2 ${citationNumberClass}`}>{i + 1}</span>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    title: "The answer names its sources",
    text: "Every number in the answer belongs to one passage.",
    figure: (
      <div className="max-w-md border-l-2 border-foreground pl-4 text-lg">
        <Answer demo={CHUNK_SIZE} linked={false} />
      </div>
    ),
  },
  {
    title: "Each number leads back",
    text: "Open it and you are on the page, at the lines the answer came from.",
    figure: (
      <PageSheet
        page={CHUNK_SIZE.page}
        marks={CHUNK_SIZE.marks}
        sizes="(min-width: 1600px) 36rem, 24rem"
        className="max-w-sm"
      />
    ),
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-16">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 scene:hidden">
        <h2 className="max-w-[18ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-5xl">
          From a page to an answer, and back
        </h2>
        <ol className="mt-12 grid gap-16">
          {STEPS.map(({ title, text, figure }) => (
            <li key={title} className="grid gap-6 md:grid-cols-2 md:gap-12">
              <div>
                <h3 className="text-xl font-semibold">{title}</h3>
                <p className="mt-2 max-w-[46ch] leading-relaxed text-muted-foreground">
                  {text}
                </p>
              </div>
              {figure}
            </li>
          ))}
        </ol>
      </div>
      <ScrollScene
        captions={STEPS.map(({ title, text }) => ({ title, text }))}
      />
    </section>
  );
}
