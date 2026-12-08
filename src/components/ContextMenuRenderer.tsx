import React, { useEffect } from 'react';
import { Puzzle, GitCompare, FileDiff, Columns, Rows, FileCode, Eye, Network, FileText, LucideIcon } from 'lucide-react';
import { CommandRegistry, ResolvedMenuItem, MenuLocation } from '../services/commandRegistry';
import { ContextSnapshot } from '../types';

interface ContextMenuRendererProps {
  /** Menu location: explorer/context, editor/context, editor/title ... */
  location: MenuLocation;
  snapshot: ContextSnapshot;
  registry: CommandRegistry;
  /** Called with the command id when a contributed item is clicked. */
  onExecute: (commandId: string) => void;
  /** Render items only (insert into an existing menu container) vs. a standalone dropdown. */
  embedded?: boolean;
  /** Standalone mode position. */
  x?: number;
  y?: number;
  /** Standalone mode: called when the menu is dismissed. */
  onClose?: () => void;
}

/** Lucide icons usable by contributed menu items (unknown names fall back to Puzzle). */
const MENU_ICONS: Record<string, LucideIcon> = {
  GitCompare,
  FileDiff,
  Columns,
  Rows,
  FileCode,
  Eye,
  Network,
  FileText,
};

/**
 * Renders command contributions for one menu location, VSCode style:
 * `when`-filtered, grouped (navigation first), @order sorted, separators between groups.
 */
export const ContextMenuRenderer: React.FC<ContextMenuRendererProps> = ({
  location,
  snapshot,
  registry,
  onExecute,
  embedded = true,
  x = 0,
  y = 0,
  onClose,
}) => {
  const items = registry.getMenuItems(location, snapshot);

  useEffect(() => {
    if (!embedded && items.length === 0) {
      onClose?.();
    }
  }, [embedded, items.length, onClose]);

  if (items.length === 0) {
    return null;
  }

  // Group items with separators between different (non-empty) groups.
  const rendered: React.ReactNode[] = [];
  let lastGroup = '';
  items.forEach((item, idx) => {
    const group = (item.group || '').trim();
    if (idx > 0 && group && group !== lastGroup) {
      rendered.push(
        <div
          key={`sep-${idx}`}
          className="my-1 border-t"
          style={{ borderColor: 'var(--aura-border, #333333)' }}
        />
      );
    }
    lastGroup = group;
    const Icon = item.icon ? MENU_ICONS[item.icon] : undefined;
    rendered.push(
      <div
        key={`${item.commandId}-${item.title}-${idx}`}
        onClick={(e) => {
          e.stopPropagation();
          onExecute(item.commandId);
        }}
        className={`flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer transition-colors ${
          item.alt
            ? 'text-[var(--aura-text-muted)] hover:bg-white/5'
            : 'text-[var(--aura-text)] hover:bg-[#007acc]/20 hover:text-[#007acc]'
        }`}
      >
        {Icon ? (
          <Icon size={13} className="flex-shrink-0" />
        ) : (
          <Puzzle size={13} className="flex-shrink-0 text-[#007acc]" />
        )}
        <span className="truncate whitespace-nowrap">{item.title}</span>
      </div>
    );
  });

  if (embedded) {
    return <div className="py-0.5">{rendered}</div>;
  }

  return (
    <>
      <div
        className="fixed inset-0 z-[55]"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose?.();
        }}
      />
      <div
        style={{
          top: `${y}px`,
          left: `${x}px`,
          backgroundColor: 'var(--aura-card-bg, #252526)',
          borderColor: 'var(--aura-border, #454545)',
          color: 'var(--aura-text, #cccccc)',
        }}
        className="fixed z-[56] w-56 border rounded-lg shadow-2xl py-1 text-xs select-none animate-in fade-in duration-75"
        onClick={(e) => e.stopPropagation()}
      >
        {rendered}
      </div>
    </>
  );
};
