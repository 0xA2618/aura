import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  GitCompare,
  FileDiff,
  Columns,
  FileCode,
  Eye,
  Network,
  Puzzle,
  Search,
  LucideIcon,
} from 'lucide-react';
import { CommandRegistry } from '../services/commandRegistry';
import { ContextSnapshot } from '../types';

interface CommandPaletteModalProps {
  open: boolean;
  registry: CommandRegistry;
  snapshot: ContextSnapshot;
  onClose: () => void;
  onError: (message: string) => void;
}

/** Lucide icon lookup for contributed commands (unknown names fall back to Puzzle). */
const ICON_MAP: Record<string, LucideIcon> = {
  GitCompare,
  FileDiff,
  Columns,
  FileCode,
  Eye,
  Network,
  Puzzle,
  Search,
};

interface PaletteGroup {
  category: string;
  commands: { id: string; title: string; icon?: string; sourcePlugin?: string }[];
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  registry,
  snapshot,
  onClose,
  onError,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const groups = useMemo<PaletteGroup[]>(() => {
    if (!open) return [];
    const q = query.trim().toLowerCase();
    const byCategory = new Map<string, PaletteGroup['commands']>();
    for (const cmd of registry.getPaletteCommands(snapshot)) {
      const title = (cmd.title || '').toLowerCase();
      if (q && !title.includes(q) && !(cmd.category || '').toLowerCase().includes(q)) continue;
      const category = cmd.category || (cmd.sourcePlugin ? `${cmd.sourcePlugin} (Plugin)` : 'Built-in');
      if (!byCategory.has(category)) byCategory.set(category, []);
      byCategory.get(category)!.push({
        id: cmd.command,
        title: cmd.title,
        icon: cmd.icon,
        sourcePlugin: cmd.sourcePlugin,
      });
    }
    return Array.from(byCategory.entries()).map(([category, commands]) => ({ category, commands }));
  }, [open, query, registry, snapshot]);

  const flatCount = useMemo(() => groups.reduce((n, g) => n + g.commands.length, 0), [groups]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (flatCount === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % flatCount);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + flatCount) % flatCount);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        let idx = activeIndex;
        for (const g of groups) {
          if (idx < g.commands.length) {
            const cmd = g.commands[idx];
            setActiveIndex(idx);
            registry
              .execute(cmd.id, { snapshot })
              .catch((err) => onError(err instanceof Error ? err.message : String(err)));
            onClose();
            return;
          }
          idx -= g.commands.length;
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, flatCount, activeIndex, groups, registry, snapshot, onClose, onError]);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-palette-index="${activeIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!open) return null;

  let runningIndex = -1;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-[1px] z-[60] flex flex-col items-start justify-start pt-[12vh] px-[10vw]"
      onClick={onClose}
    >
      <div
        className="w-[560px] max-w-[90vw] border rounded-lg shadow-2xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: 'var(--aura-card-bg, #252526)',
          borderColor: 'var(--aura-border, #454545)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b" style={{ borderColor: 'var(--aura-border, #333333)' }}>
          <Search size={14} className="text-[var(--aura-text-muted)] flex-shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Type a command name..."
            className="flex-1 bg-transparent outline-none text-sm text-[var(--aura-text)] placeholder-[var(--aura-text-muted)]"
          />
          <span className="text-[10px] text-[var(--aura-text-muted)] font-mono border px-1.5 py-0.5 rounded">
            Esc
          </span>
        </div>

        <div ref={listRef} className="max-h-[50vh] overflow-y-auto no-scrollbar py-1">
          {groups.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-[var(--aura-text-muted)]">
              No matching commands
            </div>
          )}
          {groups.map((group) => (
            <div key={group.category}>
              <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--aura-text-muted)]">
                {group.category}
              </div>
              {group.commands.map((cmd) => {
                runningIndex += 1;
                const itemIndex = runningIndex;
                const Icon = (cmd.icon && ICON_MAP[cmd.icon]) || Puzzle;
                const isActive = itemIndex === activeIndex;
                return (
                  <div
                    key={cmd.id}
                    data-palette-index={itemIndex}
                    onMouseEnter={() => setActiveIndex(itemIndex)}
                    onClick={() => {
                      registry
                        .execute(cmd.id, { snapshot })
                        .catch((err) => onError(err instanceof Error ? err.message : String(err)));
                      onClose();
                    }}
                    className={`flex items-center gap-2.5 px-3 py-1.5 text-xs cursor-pointer ${
                      isActive ? 'bg-[#007acc] text-white' : 'text-[var(--aura-text)] hover:bg-white/5'
                    }`}
                  >
                    <Icon size={13} className="flex-shrink-0" />
                    <span className="flex-1 truncate">{cmd.title}</span>
                    {cmd.sourcePlugin && (
                      <span className={`text-[10px] font-mono ${isActive ? 'text-white/70' : 'text-[var(--aura-text-muted)]'}`}>
                        {cmd.sourcePlugin}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
