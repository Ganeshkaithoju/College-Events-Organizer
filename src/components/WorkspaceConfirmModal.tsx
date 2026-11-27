import { AlertTriangle, Loader2, X } from 'lucide-react';

export interface WorkspaceConfirmAction {
  title: string;
  description: string;
  items?: string[];
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

interface WorkspaceConfirmModalProps {
  action: WorkspaceConfirmAction | null;
  isExecuting: boolean;
  onCancel: () => void;
  onExecute: () => void;
}

export default function WorkspaceConfirmModal({
  action,
  isExecuting,
  onCancel,
  onExecute,
}: WorkspaceConfirmModalProps) {
  if (!action) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-confirm-title"
    >
      <div className="bg-white rounded-xl max-w-md w-full p-6 card-shadow border border-slate-200">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="workspace-confirm-title" className="text-lg font-bold text-slate-900">
                {action.title}
              </h3>
              <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                {action.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isExecuting}
            aria-label="Cancel confirmation dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {action.items && action.items.length > 0 && (
          <div className="mt-4 bg-slate-50 border border-slate-200 rounded-lg p-3 max-h-40 overflow-y-auto">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              Affected Records ({action.items.length})
            </p>
            <ul className="space-y-1 text-xs text-slate-700">
              {action.items.map((item, idx) => (
                <li key={`${item}-${idx}`} className="truncate">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isExecuting}
            aria-label="Cancel action"
            className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onExecute}
            disabled={isExecuting}
            aria-label={action.confirmLabel}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            {isExecuting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{isExecuting ? 'Processing...' : action.confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
