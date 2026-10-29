import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";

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
    <div className="pointer-events-none fixed right-5 bottom-12 z-50 flex flex-col items-end gap-2">
      <AnimatePresence>
        {error && (
          <motion.div
            key="toast-error"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.12 }}
            role="alert"
            className="pointer-events-auto flex max-w-[420px] items-center gap-2.5 rounded-[4px] border border-[#e06c75]/50 bg-[#251b20] px-3.5 py-2 text-[12px] text-[#abb2bf] shadow-none"
          >
            <AlertTriangle size={14} className="shrink-0 text-[#e06c75]" />
            <span className="min-w-0 flex-1 leading-snug text-[#f3d2d6]">{error}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="ml-1 rounded-[3px] p-0.5 text-[#7f848e] transition-colors hover:bg-white/10 hover:text-[#d7dae0]"
              aria-label="Dismiss error"
            >
              <X size={13} />
            </button>
          </motion.div>
        )}

        {notice && (
          <motion.div
            key="toast-notice"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.12 }}
            className="pointer-events-auto flex items-center gap-2 rounded-[4px] border border-[#98c379]/50 bg-[#1c2420] px-3.5 py-2 text-[12px] text-[#abb2bf] shadow-none"
          >
            <CheckCircle2 size={14} className="shrink-0 text-[#98c379]" />
            <span className="font-medium text-[#d9f2c8]">{notice}</span>
            <button
              type="button"
              onClick={onDismissNotice}
              className="ml-1 rounded-[3px] p-0.5 text-[#7f848e] transition-colors hover:bg-white/10 hover:text-[#d7dae0]"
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
