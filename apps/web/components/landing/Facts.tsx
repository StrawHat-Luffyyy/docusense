const FACTS = [
  {
    title: "One workspace, one search",
    text: "A question only searches the documents of the workspace it was asked in. Other workspaces are never looked at.",
  },
  {
    title: "PDF, Word and text",
    text: "Files can be up to 50 MB each. Page numbers come from PDFs, because Word and text files have no fixed pages.",
  },
  {
    title: "No scans yet",
    text: "A scanned PDF without a text layer is refused. DocuSense does not read text from pictures.",
  },
  {
    title: "Monthly limits",
    text: "Each workspace can ask 100 questions and process 50 documents a month.",
  },
];

export function Facts() {
  return (
    <section className="border-t border-border bg-card py-20 lg:py-28">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-[5fr_7fr] lg:gap-16 lg:px-8">
        <h2 className="max-w-[14ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-5xl">
          Know this before you upload
        </h2>
        <dl className="grid gap-x-12 gap-y-10 sm:grid-cols-2">
          {FACTS.map(({ title, text }) => (
            <div key={title}>
              <dt className="text-lg font-semibold">{title}</dt>
              <dd className="mt-2 leading-relaxed text-muted-foreground">
                {text}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
