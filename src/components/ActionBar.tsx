import { WarningIcon } from './Icons';

interface ActionBarProps {
  file: string | null;
  dirtyCount: number;
  dirty: boolean;
  pendingDraft: boolean;
  saving: boolean;
  saveError: string | null;
  onSave: () => void;
  onDiscard: () => void;
}

export function ActionBar({
  file,
  dirtyCount,
  dirty,
  pendingDraft,
  saving,
  saveError,
  onSave,
  onDiscard,
}: ActionBarProps) {
  const showDirty = dirty || pendingDraft;
  const status = saving
    ? 'СОХРАНЕНИЕ…'
    : dirty
      ? dirtyCount > 0
        ? `НЕ СОХРАНЕНО: ${dirtyCount}`
        : 'НЕСОХРАНЁННЫЕ ИЗМЕНЕНИЯ'
      : pendingDraft
        ? 'ВРЕМЯ НЕ ПРИМЕНЕНО'
        : 'ВСЁ СОХРАНЕНО';

  return (
    <footer className={`action-bar${showDirty ? ' is-dirty' : ''}`}>
      <div className="action-status">
        <span className="correction-badge" role="status" aria-live="polite">
          {status}
        </span>
        <span className="action-file">{file ? `output/${file}` : '—'}</span>
        {saveError ? (
          <span className="save-error" role="alert">
            <WarningIcon size={14} />
            {saveError}
          </span>
        ) : null}
      </div>
      <div className="action-buttons">
        <button
          type="button"
          className="save-button"
          disabled={!showDirty || saving}
          onClick={onSave}
          title="Записать исправленные тайминги в JSON-файл (⌘S)"
          aria-label="Сохранить и перезаписать JSON-файл"
        >
          {saving ? <span className="button-spinner" /> : null}
          {saving ? (
            'Сохранение…'
          ) : (
            <>
              <span className="save-label-full">Сохранить и перезаписать файл</span>
              <span className="save-label-short">Сохранить</span>
            </>
          )}
        </button>
        <button
          type="button"
          className="discard-button"
          disabled={!showDirty || saving}
          onClick={onDiscard}
          title="Отменить все несохранённые правки"
        >
          Сбросить
        </button>
      </div>
    </footer>
  );
}
