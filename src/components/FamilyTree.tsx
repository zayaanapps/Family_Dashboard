import {GitFork} from 'lucide-react';

function NodeCard({
  name,
  role,
  tone = 'default',
}: {
  name: string;
  role?: string;
  tone?: 'default' | 'subtle' | 'parent' | 'child';
}) {
  const styles =
    tone === 'child'
      ? 'border-2 border-accent bg-accent-soft/80 px-4 py-2 text-center shadow-2xs'
      : tone === 'parent'
        ? 'border border-accent/40 bg-surface px-2.5 py-1.5 text-center shadow-2xs'
        : tone === 'subtle'
          ? 'border border-line-subtle bg-canvas/70 px-2 py-1 text-center'
          : 'border border-line bg-surface px-2 py-1.5 text-center';

  return (
    <div className={`rounded-xl ${styles}`}>
      <p
        className={`leading-tight ${
          tone === 'child'
            ? 'font-display text-sm font-bold text-ink'
            : tone === 'parent'
              ? 'text-xs font-bold text-ink'
              : tone === 'subtle'
                ? 'text-[10.5px] font-medium text-ink-muted'
                : 'text-[11px] font-semibold text-ink'
        }`}
      >
        {name}
      </p>
      {role && (
        <p
          className={`mt-0.5 leading-none ${
            tone === 'child'
              ? 'text-[10px] font-semibold text-accent'
              : 'text-[9.5px] font-medium text-ink-soft'
          }`}
        >
          {role}
        </p>
      )}
    </div>
  );
}

export function FamilyTree() {
  return (
    <section
      aria-label="Family Tree"
      className="overflow-hidden rounded-2xl border border-line bg-surface shadow-2xs"
    >
      <div className="flex items-center gap-1.5 border-b border-line-subtle px-3 py-2">
        <GitFork className="h-3.5 w-3.5 text-accent" strokeWidth={2.2} />
        <h2 className="text-xs font-bold tracking-tight text-ink">Family Tree</h2>
      </div>

      <div className="px-2.5 py-3 sm:px-3.5">
        {/* Two converging ancestral branches: Paternal (left) & Maternal (right) */}
        <div className="grid grid-cols-2 items-end gap-2.5">
          {/* Paternal branch */}
          <div className="flex flex-col items-center">
            <span className="mb-1.5 text-[9px] font-semibold uppercase tracking-wider text-ink-soft">
              Paternal
            </span>

            <div className="w-full space-y-1.5">
              {/* Grandfather Ejabul + his parents */}
              <div className="flex flex-col items-center">
                <div className="w-full rounded-xl border border-line-subtle bg-canvas/70 px-1.5 py-1 text-center">
                  <p className="text-[9.5px] font-medium leading-tight text-ink-muted">
                    Ainuddin Mondol
                  </p>
                  <p className="text-[9px] leading-tight text-ink-soft">&amp; Fatema</p>
                </div>
                <span aria-hidden="true" className="h-2 w-px bg-line" />
                <div className="w-full">
                  <NodeCard name="Md. Ejabul Haque" role="Grandfather" />
                </div>
              </div>

              {/* Grandmother Firoza + her parents */}
              <div className="flex flex-col items-center">
                <div className="w-full rounded-xl border border-line-subtle bg-canvas/70 px-1.5 py-1 text-center">
                  <p className="text-[9.5px] font-medium leading-tight text-ink-muted">
                    Noimuddin Mondol
                  </p>
                  <p className="text-[9px] leading-tight text-ink-soft">&amp; Lalmon Nesa</p>
                </div>
                <span aria-hidden="true" className="h-2 w-px bg-line" />
                <div className="w-full">
                  <NodeCard name="Firoza Begum" role="Grandmother" />
                </div>
              </div>
            </div>

            <span aria-hidden="true" className="h-2.5 w-px bg-line" />
            <div className="w-full">
              <NodeCard name="Abdullahil Kuafi" role="Father" tone="parent" />
            </div>
          </div>

          {/* Maternal branch */}
          <div className="flex flex-col items-center">
            <span className="mb-1.5 text-[9px] font-semibold uppercase tracking-wider text-ink-soft">
              Maternal
            </span>

            <div className="w-full space-y-1.5">
              <NodeCard name="Md. Sadikul Islam" role="Grandfather" />
              <NodeCard name="Mst. Zobaida Khatun" role="Grandmother" />
            </div>

            <span aria-hidden="true" className="h-2.5 w-px bg-line" />
            <div className="w-full">
              <NodeCard name="Zamila Khatun" role="Mother" tone="parent" />
            </div>
          </div>
        </div>

        {/* T-connector merging Father & Mother into Habibullah Zayaan */}
        <div aria-hidden="true" className="mx-auto flex w-1/2 flex-col items-center">
          <div className="flex w-full">
            <div className="h-2.5 w-1/2 border-l border-b border-line" />
            <div className="h-2.5 w-1/2 border-r border-b border-line" />
          </div>
          <span className="h-2.5 w-px bg-accent/50" />
        </div>

        <div className="flex justify-center">
          <NodeCard name="Habibullah Zayaan" role="Son · 12 Nov 2025" tone="child" />
        </div>
      </div>
    </section>
  );
}
