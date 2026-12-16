import { CheckIcon, CloseIcon, WarningIcon } from './Icons';

export interface ToastData {
  kind: 'success' | 'error' | 'info';
  message: string;
  detail?: string;
  action?: { label: string; onClick: () => void };
}

interface ToastProps {
  toast: ToastData;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  return (
    <div className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
      <span className="toast-icon">
        {toast.kind === 'success' ? <CheckIcon size={15} /> : toast.kind === 'error' ? <WarningIcon size={15} /> : null}
      </span>
      <span className="toast-copy">
        <span className="toast-message">{toast.message}</span>
        {toast.detail ? <span className="toast-detail">{toast.detail}</span> : null}
      </span>
      {toast.action ? (
        <button type="button" className="toast-action" onClick={toast.action.onClick}>
          {toast.action.label}
        </button>
      ) : null}
      <button type="button" className="toast-close" onClick={onDismiss} aria-label="Закрыть уведомление">
        <CloseIcon size={13} />
      </button>
    </div>
  );
}
