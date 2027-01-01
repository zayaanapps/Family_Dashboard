import {Heart, Sprout, TreePine} from 'lucide-react';
import {useState} from 'react';

const ZAYAAN_THUMB = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;

type BranchSide = 'paternal' | 'maternal' | 'root';

interface LineageInfo {
  id: string;
  name: string;
  relation: string;
  detail: string;
  side: BranchSide;
}

const LINEAGE_DETAILS: Record<string, LineageInfo> = {
  ainuddin_fatema: {
    id: 'ainuddin_fatema',
    name: 'Ainuddin Mondol & Fatema',
    relation: 'Paternal Great-Grandparents',
    detail: 'Parents of Md. Ejabul Haque',
    side: 'paternal',
  },
  ejabul: {
    id: 'ejabul',
    name: 'Md. Ejabul Haque',
    relation: 'Paternal Grandfather',
    detail: 'Son of Ainuddin Mondol & Fatema · Father of Abdullahil Kuafi',
    side: 'paternal',
  },
  noimuddin_lalmon: {
    id: 'noimuddin_lalmon',
    name: 'Noimuddin Mondol & Lalmon Nesa',
    relation: 'Paternal Great-Grandparents',
    detail: 'Parents of Firoza Begum',
    side: 'paternal',
  },
  firoza: {
    id: 'firoza',
    name: 'Firoza Begum',
    relation: 'Paternal Grandmother',
    detail: 'Daughter of Noimuddin Mondol & Lalmon Nesa · Mother of Abdullahil Kuafi',
    side: 'paternal',
  },
  sadikul: {
    id: 'sadikul',
    name: 'Md. Sadikul Islam',
    relation: 'Maternal Grandfather',
    detail: 'Father of Zamila Khatun',
    side: 'maternal',
  },
  zobaida: {
    id: 'zobaida',
    name: 'Mst. Zobaida Khatun',
    relation: 'Maternal Grandmother',
    detail: 'Mother of Zamila Khatun',
    side: 'maternal',
  },
  kuafi: {
    id: 'kuafi',
    name: 'Abdullahil Kuafi',
    relation: 'Father',
    detail: 'Son of Md. Ejabul Haque & Firoza Begum',
    side: 'paternal',
  },
  zamila: {
    id: 'zamila',
    name: 'Zamila Khatun',
    relation: 'Mother',
    detail: 'Daughter of Md. Sadikul Islam & Mst. Zobaida Khatun',
    side: 'maternal',
  },
  zayaan: {
    id: 'zayaan',
    name: 'Habibullah Zayaan',
    relation: 'Son · 12 November 2025',
    detail: 'Son of Abdullahil Kuafi & Zamila Khatun',
    side: 'root',
  },
};

function Monogram({
  initials,
  side,
}: {
  initials: string;
  side: 'paternal' | 'maternal';
}) {
  const palette =
    side === 'paternal'
      ? 'bg-[#dcece9] text-[#0f5c55] border-[#b9d9d3]'
      : 'bg-[#efe4ea] text-[#6c3650] border-[#dfc8d4]';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[9.5px] font-bold tracking-tight ${palette}`}
    >
      {initials}
    </span>
  );
}

function GrandparentUnit({
  id,
  initials,
  name,
  role,
  parentsId,
  parentsNames,
  side,
  selectedId,
  onSelect,
}: {
  id: string;
  initials: string;
  name: string;
  role: string;
  parentsId?: string;
  parentsNames?: {primary: string; spouse: string};
  side: 'paternal' | 'maternal';
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const isSelected = selectedId === id;
  const isParentsSelected = parentsId ? selectedId === parentsId : false;
  const borderClass =
    side === 'paternal'
      ? isSelected
        ? 'border-[#0f766e] bg-[#eef7f5] shadow-xs'
        : 'border-line bg-surface hover:border-[#0f766e]/45'
      : isSelected
        ? 'border-[#6c3650] bg-[#faf4f7] shadow-xs'
        : 'border-line bg-surface hover:border-[#6c3650]/45';

  return (
    <div className="w-full overflow-hidden rounded-xl border border-line bg-surface shadow-2xs transition-all">
      {parentsId && parentsNames && (
        <button
          type="button"
          onClick={() => onSelect(parentsId)}
          className={`w-full border-b border-line-subtle px-2 py-1.5 text-center transition-colors cursor-pointer ${
            isParentsSelected
              ? 'bg-[#e6f2f0]/75 text-ink'
              : 'bg-canvas/80 hover:bg-surface-muted/70'
          }`}
        >
          <p className="text-[8.5px] font-semibold uppercase tracking-wider text-ink-soft">
            Parents
          </p>
          <p className="mt-0.5 text-[10px] font-semibold leading-tight text-ink-muted">
            {parentsNames.primary}
          </p>
          <p className="text-[9.5px] leading-tight text-ink-soft">
            &amp; {parentsNames.spouse}
          </p>
        </button>
      )}

      <button
        type="button"
        onClick={() => onSelect(id)}
        className={`flex w-full items-center gap-2 px-2 py-2 text-left transition-colors cursor-pointer ${borderClass} border-0 rounded-none`}
      >
        <Monogram initials={initials} side={side} />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold leading-snug text-ink">{name}</p>
          <p className="text-[9.5px] font-medium leading-tight text-ink-soft">{role}</p>
        </div>
      </button>
    </div>
  );
}

function ParentCard({
  id,
  initials,
  name,
  role,
  side,
  selectedId,
  onSelect,
}: {
  id: string;
  initials: string;
  name: string;
  role: string;
  side: 'paternal' | 'maternal';
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const isSelected = selectedId === id;
  const ringStyle =
    side === 'paternal'
      ? isSelected
        ? 'border-[#0f766e] bg-[#e6f2f0]/80 ring-1 ring-[#0f766e]/30'
        : 'border-[#b9d9d3] bg-gradient-to-b from-surface to-[#f2f9f7] hover:border-[#0f766e]/60'
      : isSelected
        ? 'border-[#6c3650] bg-[#efe4ea]/70 ring-1 ring-[#6c3650]/30'
        : 'border-[#dfc8d4] bg-gradient-to-b from-surface to-[#faf5f8] hover:border-[#6c3650]/60';

  const roleColor = side === 'paternal' ? 'text-[#0f766e]' : 'text-[#6c3650]';

  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      className={`flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left shadow-2xs transition-all active:scale-[0.99] cursor-pointer ${ringStyle}`}
    >
      <Monogram initials={initials} side={side} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold leading-tight text-ink">{name}</p>
        <p className={`mt-0.5 text-[10px] font-semibold leading-none ${roleColor}`}>
          {role}
        </p>
      </div>
    </button>
  );
}

export function FamilyTree() {
  const [selectedId, setSelectedId] = useState<string | null>('zayaan');

  const handleSelect = (id: string) => {
    setSelectedId((prev) => (prev === id ? null : id));
  };

  const activeInfo = selectedId ? LINEAGE_DETAILS[selectedId] : null;

  return (
    <section
      aria-label="Family Tree"
      className="overflow-hidden rounded-2xl border border-line bg-gradient-to-b from-surface via-surface to-[#f7faf9] shadow-sm"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-line-subtle bg-gradient-to-r from-[#eef7f5] via-surface to-[#faf4f7] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent">
            <TreePine className="h-3.5 w-3.5" strokeWidth={2.2} />
          </span>
          <div>
            <h2 className="font-display text-xs font-bold tracking-tight text-ink">
              Family Lineage
            </h2>
            <p className="text-[10px] text-ink-soft">4 Generations · Tap anyone to trace</p>
          </div>
        </div>
        <Sprout className="h-4 w-4 text-accent/70" strokeWidth={2} />
      </div>

      <div className="px-2.5 pt-3 pb-2.5 sm:px-3.5">
        {/* Two converging ancestral branches: Paternal (left) & Maternal (right) */}
        <div className="grid grid-cols-2 items-stretch gap-2.5">
          {/* Paternal branch */}
          <div className="flex flex-col items-center">
            <div className="mb-2 flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0f766e]" aria-hidden="true" />
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#0f5c55]">
                Paternal
              </span>
            </div>

            <div className="w-full space-y-1.5">
              <GrandparentUnit
                id="ejabul"
                initials="EH"
                name="Md. Ejabul Haque"
                role="Grandfather"
                parentsId="ainuddin_fatema"
                parentsNames={{primary: 'Ainuddin Mondol', spouse: 'Fatema'}}
                side="paternal"
                selectedId={selectedId}
                onSelect={handleSelect}
              />

              <div aria-hidden="true" className="flex items-center justify-center gap-1 py-0.5">
                <span className="h-px w-5 bg-[#b9d9d3]" />
                <Heart className="h-2.5 w-2.5 fill-[#dcece9] text-[#0f766e]" />
                <span className="h-px w-5 bg-[#b9d9d3]" />
              </div>

              <GrandparentUnit
                id="firoza"
                initials="FB"
                name="Firoza Begum"
                role="Grandmother"
                parentsId="noimuddin_lalmon"
                parentsNames={{primary: 'Noimuddin Mondol', spouse: 'Lalmon Nesa'}}
                side="paternal"
                selectedId={selectedId}
                onSelect={handleSelect}
              />
            </div>

            {/* Stem to Father */}
            <div aria-hidden="true" className="flex flex-1 flex-col items-center py-0.5 min-h-[14px]">
              <span className="h-full w-[1.5px] bg-gradient-to-b from-[#b9d9d3] to-[#0f766e]/60" />
            </div>

            <ParentCard
              id="kuafi"
              initials="AK"
              name="Abdullahil Kuafi"
              role="Father"
              side="paternal"
              selectedId={selectedId}
              onSelect={handleSelect}
            />
          </div>

          {/* Maternal branch */}
          <div className="flex flex-col items-center">
            <div className="mb-2 flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#6c3650]" aria-hidden="true" />
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#6c3650]">
                Maternal
              </span>
            </div>

            <div className="flex w-full flex-1 flex-col justify-center">
              <div className="w-full space-y-1.5">
                <GrandparentUnit
                  id="sadikul"
                  initials="SI"
                  name="Md. Sadikul Islam"
                  role="Grandfather"
                  side="maternal"
                  selectedId={selectedId}
                  onSelect={handleSelect}
                />

                <div aria-hidden="true" className="flex items-center justify-center gap-1 py-0.5">
                  <span className="h-px w-5 bg-[#dfc8d4]" />
                  <Heart className="h-2.5 w-2.5 fill-[#efe4ea] text-[#6c3650]" />
                  <span className="h-px w-5 bg-[#dfc8d4]" />
                </div>

                <GrandparentUnit
                  id="zobaida"
                  initials="ZK"
                  name="Mst. Zobaida Khatun"
                  role="Grandmother"
                  side="maternal"
                  selectedId={selectedId}
                  onSelect={handleSelect}
                />
              </div>
            </div>

            {/* Stem aligning Mother level with Father */}
            <div aria-hidden="true" className="flex flex-1 flex-col items-center py-0.5 min-h-[14px]">
              <span className="h-full w-[1.5px] bg-gradient-to-b from-[#dfc8d4] to-[#6c3650]/55" />
            </div>

            <ParentCard
              id="zamila"
              initials="ZK"
              name="Zamila Khatun"
              role="Mother"
              side="maternal"
              selectedId={selectedId}
              onSelect={handleSelect}
            />
          </div>
        </div>

        {/* Curved SVG connector merging Father & Mother into Habibullah Zayaan */}
        <div aria-hidden="true" className="relative mx-auto w-full px-[18%]">
          <svg
            viewBox="0 0 200 32"
            className="block h-8 w-full overflow-visible"
            fill="none"
          >
            <path
              d="M 16 0 C 16 18, 100 10, 100 32"
              stroke="#0f766e"
              strokeOpacity="0.45"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
            <path
              d="M 184 0 C 184 18, 100 10, 100 32"
              stroke="#6c3650"
              strokeOpacity="0.45"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
            <circle
              cx="100"
              cy="17"
              r="3.2"
              fill="#ffffff"
              stroke="#c98b2c"
              strokeWidth="1.75"
            />
          </svg>
        </div>

        {/* Focal Root Card: Habibullah Zayaan */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => handleSelect('zayaan')}
            className={`flex w-full max-w-[270px] items-center gap-3 rounded-2xl border-2 px-3 py-2 text-left transition-all active:scale-[0.99] cursor-pointer ${
              selectedId === 'zayaan'
                ? 'border-accent bg-gradient-to-r from-[#eef7f5] via-[#faf6ee] to-[#eef7f5] shadow-xs'
                : 'border-accent/45 bg-[#f7faf9] hover:border-accent'
            }`}
          >
            <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full border-2 border-[#c98b2c]/55 bg-[#f6f1e4] shadow-2xs">
              <img
                src={ZAYAAN_THUMB}
                alt="Habibullah Zayaan"
                className="h-full w-full object-cover object-top"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-bold leading-tight text-ink">
                Habibullah Zayaan
              </p>
              <p className="mt-0.5 text-[10.5px] font-semibold leading-tight text-accent">
                Son · 12 November 2025
              </p>
            </div>
          </button>
        </div>

        {/* Subtle interactive lineage caption */}
        {activeInfo && (
          <div className="mt-2.5 rounded-xl border border-line-subtle bg-canvas/75 px-3 py-2 text-center">
            <p className="text-[11px] font-semibold text-ink">
              {activeInfo.name}{' '}
              <span className="font-medium text-accent">· {activeInfo.relation}</span>
            </p>
            <p className="mt-0.5 text-[10px] text-ink-muted">{activeInfo.detail}</p>
          </div>
        )}
      </div>
    </section>
  );
}
