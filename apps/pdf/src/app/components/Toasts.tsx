import clsx from 'clsx';
import { useUiStore } from '@/app/stores/uiStore';

export function Toasts() {
  const toasts = useUiStore((s) => s.toasts);
  const dismiss = useUiStore((s) => s.dismissToast);
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-10 right-4 z-50 flex flex-col gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className={clsx(
            'pointer-events-auto max-w-sm rounded-md px-3 py-2 text-left text-[13px] text-white shadow-lg',
            t.kind === 'error'
              ? 'bg-red-600'
              : t.kind === 'success'
                ? 'bg-emerald-600'
                : 'bg-slate-800',
          )}
        >
          {t.message}
        </button>
      ))}
    </div>
  );
}
