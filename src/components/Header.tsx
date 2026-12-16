import type { TimelineSummary } from '../types';
import { formatBytes } from '../lib/time';
import { ChevronDownIcon, RefreshIcon } from './Icons';

interface HeaderProps {
  files: TimelineSummary[];
  currentFile: string | null;
  summary: TimelineSummary | null;
  follow: boolean;
  loadingFiles: boolean;
  onToggleFollow: () => void;
  onSelectFile: (file: string) => void;
  onReload: () => void;
}

export function Header({
  files,
  currentFile,
  summary,
  follow,
  loadingFiles,
  onToggleFollow,
  onSelectFile,
  onReload,
}: HeaderProps) {
  const audioLabel =
    summary?.audio.source === 'local'
      ? `ЛОКАЛЬНОЕ АУДИО${summary.audio.fileName ? ` · ${summary.audio.fileName}` : ''}`
      : summary?.audio.source === 'remote'
        ? 'ВНЕШНЕЕ АУДИО'
        : summary
          ? 'НЕТ АУДИО'
          : null;

  return (
    <header className="masthead">
      <div className="masthead-top">
        <div className="title-lockup">
          <h1>Чтение вместе</h1>
          <span className="title-rule" />
          <span className="title-sub">редактор таймлайнов</span>
        </div>
        <label className="follow-toggle" htmlFor="follow-recitation">
          <input
            id="follow-recitation"
            type="checkbox"
            checked={follow}
            onChange={onToggleFollow}
          />
          <span>СЛЕДИТЬ ЗА ЧТЕНИЕМ</span>
        </label>
      </div>

      <div className="masthead-bottom">
        <div className="surah-meta">
          {summary ? (
            <>
              <span className="surah-index">СУРА {summary.id}</span>
              <span className="meta-separator">·</span>
              <span className="surah-name">{summary.name}</span>
              {summary.nameArabic ? (
                <span className="surah-name-arabic" dir="rtl" lang="ar">
                  {summary.nameArabic}
                </span>
              ) : null}
              <span className="meta-separator">·</span>
              <span>АЯТОВ: {summary.verseCount}</span>
              <span className="meta-separator">·</span>
              <span>{formatBytes(summary.sizeBytes)}</span>
              {summary.reciter && summary.reciter !== 'Не указан' ? (
                <>
                  <span className="meta-separator">·</span>
                  <span>{summary.reciter}</span>
                </>
              ) : null}
              <span className={`audio-badge${summary.audio.available ? '' : ' is-missing'}`}>
                <span className="audio-dot" />
                {audioLabel}
              </span>
            </>
          ) : (
            <span className="surah-meta-placeholder">Загрузка таймлайна…</span>
          )}
        </div>

        <div className="file-controls">
          <label className="select-shell file-select">
            <span className="micro-label">ТАЙМЛАЙН</span>
            <select
              value={currentFile ?? ''}
              onChange={(event) => onSelectFile(event.target.value)}
              disabled={!files.length || loadingFiles}
              aria-label="JSON-файл таймлайна"
              title={currentFile ?? ''}
            >
              {!files.length ? <option value="">Нет файлов</option> : null}
              {files.map((file) => (
                <option key={file.file} value={file.file}>
                  {String(file.id).padStart(3, '0')} · {file.name} · {file.file}
                </option>
              ))}
            </select>
            <ChevronDownIcon />
          </label>
          <button
            type="button"
            className="icon-button"
            onClick={onReload}
            disabled={loadingFiles}
            title="Перечитать таймлайн и список файлов с диска"
            aria-label="Перечитать с диска"
          >
            <RefreshIcon />
          </button>
        </div>
      </div>
    </header>
  );
}
