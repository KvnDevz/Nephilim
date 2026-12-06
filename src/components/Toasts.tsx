import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, Check, X } from "lucide-react";

export function Toasts({
  error,
  notice,
  onDismissError,
  onDismissNotice,
}: {
  error: string | null;
  notice: string | null;
  onDismissError: () => void;
  onDismissNotice: () => void;
}) {
  return (
    <div className="pointer-events-none fixed right-4 bottom-12 z-50 flex flex-col items-end gap-2">
      <AnimatePresence>
        {error && (
          <motion.div
            key="toast-error"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
            role="alert"
            className="pointer-events-auto flex max-w-[400px] items-center gap-2.5 rounded-[9px] border border-[var(--border-popover)] bg-[var(--bg-popover)] px-3.5 py-2 text-[12.5px] text-[var(--fg-primary)] shadow-[0_14px_36px_rgba(0,0,0,0.65)] backdrop-blur-md"
          >
            <AlertTriangle
              size={14}
              className="shrink-0 text-[var(--accent-danger-soft)]"
            />
            <span className="min-w-0 flex-1 leading-snug text-[var(--fg-primary)]">
              {error}
            </span>
            <button
              type="button"
              onClick={onDismissError}
              className="ml-1 grid h-5 w-5 shrink-0 place-items-center rounded-[5px] text-[var(--fg-muted)] transition-colors hover:bg-white/[0.08] hover:text-[var(--fg-primary)]"
              aria-label="Dismiss error"
            >
              <X size={12} />
            </button>
          </motion.div>
        )}

        {notice && (
          <motion.div
            key="toast-notice"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
            role="status"
            className="pointer-events-auto flex items-center gap-2 rounded-[9px] border border-[var(--border-popover)] bg-[var(--bg-popover)] px-3.5 py-2 text-[12.5px] text-[var(--fg-primary)] shadow-[0_14px_36px_rgba(0,0,0,0.6)] backdrop-blur-md"
          >
            <Check
              size={14}
              className="shrink-0 text-[var(--accent-live-soft)]"
            />
            <span className="font-medium text-[var(--fg-primary)]">
              {notice}
            </span>
            <button
              type="button"
              onClick={onDismissNotice}
              className="ml-1 grid h-5 w-5 shrink-0 place-items-center rounded-[5px] text-[var(--fg-muted)] transition-colors hover:bg-white/[0.08] hover:text-[var(--fg-primary)]"
              aria-label="Dismiss notification"
            >
              <X size={12} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
