import type { ReactNode } from 'react';

export interface RibbonGroupProps {
  label: string;
  children: ReactNode;
}

/** A labelled cluster of ribbon buttons, separated from its neighbours by a hairline. */
export function RibbonGroup({ label, children }: RibbonGroupProps) {
  return (
    <div className="flex h-full shrink-0 flex-col border-r border-slate-200 px-1.5 last:border-r-0">
      <div className="flex flex-1 items-start gap-0.5 pt-1">{children}</div>
      <div className="pb-0.5 text-center text-[11px] leading-none text-slate-500">{label}</div>
    </div>
  );
}

/** Stacks up to three small buttons vertically inside a group. */
export function RibbonStack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col justify-start gap-0.5 pt-0.5">{children}</div>;
}
