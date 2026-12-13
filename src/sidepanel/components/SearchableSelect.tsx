import { useEffect, useRef, useState } from 'preact/hooks';
import { IconCheck, IconChevronDown, IconSearch, IconX } from './Icons';

export interface SelectOption {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  value: string;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

export function SearchableSelect({
  value,
  options,
  placeholder = 'Pilih...',
  searchPlaceholder = 'Cari...',
  emptyText = 'Tidak ditemukan',
  disabled = false,
  onChange,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value);
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? options.filter((o) => o.label.toLowerCase().includes(normalizedQuery))
    : options;

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const idx = options.findIndex((o) => o.value === value);
    setHighlightIdx(idx >= 0 ? idx : 0);
    window.setTimeout(() => inputRef.current?.focus(), 0);

    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open, options, value]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  const choose = (opt: SelectOption) => {
    onChange(opt.value);
    setOpen(false);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) =>
        filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[highlightIdx];
      if (target) choose(target);
    }
  };

  return (
    <div class="ss-root" ref={rootRef}>
      <button
        type="button"
        class={`ss-trigger ${open ? 'open' : ''}`}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span class="ss-trigger-label">{selected ? selected.label : placeholder}</span>
        <IconChevronDown size={13} />
      </button>

      {open && (
        <div class="ss-popover" onKeyDown={handleKeyDown}>
          <div class="ss-search-box">
            <IconSearch size={12} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              placeholder={searchPlaceholder}
              onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
            />
            {query && (
              <button
                type="button"
                class="ss-clear-btn"
                title="Hapus pencarian"
                onClick={() => setQuery('')}
              >
                <IconX size={11} />
              </button>
            )}
          </div>
          <div class="ss-list">
            {filtered.length === 0 ? (
              <div class="ss-empty">{emptyText}</div>
            ) : (
              filtered.map((opt, idx) => (
                <button
                  key={opt.value}
                  type="button"
                  class={`ss-option ${opt.value === value ? 'selected' : ''} ${
                    idx === highlightIdx ? 'highlighted' : ''
                  }`}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => choose(opt)}
                >
                  <span class="ss-option-label">{opt.label}</span>
                  {opt.value === value && <IconCheck size={12} />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
