import {
  CommandContribution,
  ContextSnapshot,
  MenuItemPlacement,
  PluginManifest,
} from '../types';
import { evaluateWhen } from './contextKeys';

export interface CommandExecutionContext {
  snapshot: ContextSnapshot;
}

export type CommandHandler = (ctx: CommandExecutionContext) => void | Promise<void>;

export interface ResolvedMenuItem extends MenuItemPlacement {
  commandId: string;
  title: string;
  icon?: string;
  sourcePlugin?: string;
}

/** Menu locations understood by the host. */
export const MENU_LOCATIONS = [
  'commandPalette',
  'explorer/context',
  'editor/context',
  'editor/title',
] as const;

export type MenuLocation = (typeof MENU_LOCATIONS)[number];

interface RegisteredCommand extends CommandContribution {
  sourcePlugin?: string;
}

/** Strip a leading "$(icon)" token from a display title. */
export function parseCommandTitle(title: string): string {
  return title.replace(/^\$\([a-z0-9-]+\)\s*/i, '').trim();
}

interface GroupKey {
  name: string;
  order: number;
}

/** "navigation@1" -> { name: "navigation", order: 1 }. Missing @ means order 0. */
function parseGroup(group: string | undefined): GroupKey {
  const raw = (group ?? '0').trim();
  const at = raw.indexOf('@');
  if (at === -1) return { name: raw || '0', order: 0 };
  const name = raw.slice(0, at);
  const order = parseInt(raw.slice(at + 1), 10);
  return { name: name || '0', order: Number.isFinite(order) ? order : 0 };
}

/** navigation groups come first, everything else is sorted alphabetically then by @order. */
function compareGroups(a: GroupKey, b: GroupKey): number {
  const aNav = a.name === 'navigation' ? 0 : 1;
  const bNav = b.name === 'navigation' ? 0 : 1;
  if (aNav !== bNav) return aNav - bNav;
  if (a.name !== b.name) return a.name.localeCompare(b.name);
  return a.order - b.order;
}

/**
 * Central registry for host built-in commands and plugin-contributed commands.
 * Plugins only declare contributions; the host resolves handlers at runtime
 * (an unhandled command surfaces as a "command not available" toast).
 */
export class CommandRegistry {
  private commands = new Map<string, RegisteredCommand>();
  private handlers = new Map<string, CommandHandler>();

  /** Register a command contribution (from a plugin or built into the host). */
  registerContribution(sourcePlugin: string | null, cmd: CommandContribution): void {
    if (!cmd?.command) return;
    this.commands.set(cmd.command, { ...cmd, sourcePlugin: sourcePlugin ?? undefined });
  }

  /** Register all commands contributed by one plugin manifest. */
  registerPluginCommands(plugin: PluginManifest): void {
    if (!plugin?.contributes?.commands?.length) return;
    for (const cmd of plugin.contributes.commands) {
      this.registerContribution(plugin.id, cmd);
    }
  }

  /** Remove every command contributed by a plugin (on uninstall/disable). */
  unregisterPluginCommands(pluginId: string): void {
    for (const [id, cmd] of this.commands) {
      if (cmd.sourcePlugin === pluginId) this.commands.delete(id);
    }
  }

  registerHandler(commandId: string, handler: CommandHandler): void {
    this.handlers.set(commandId, handler);
  }

  hasHandler(commandId: string): boolean {
    return this.handlers.has(commandId);
  }

  /** All commands offered in the Command Palette (enablement-filtered). */
  getPaletteCommands(snapshot: ContextSnapshot): RegisteredCommand[] {
    const list: RegisteredCommand[] = [];
    for (const cmd of this.commands.values()) {
      if (cmd.enablement && !evaluateWhen(cmd.enablement, snapshot)) continue;
      list.push(cmd);
    }
    return list;
  }

  /**
   * Resolve the menu items for one location: collect placements from every
   * registered command, filter by placement `when` + command `enablement`,
   * then sort by group (navigation first, then @order).
   */
  getMenuItems(location: MenuLocation, snapshot: ContextSnapshot): ResolvedMenuItem[] {
    const collected: Array<ResolvedMenuItem & { groupKey: GroupKey }> = [];
    for (const cmd of this.commands.values()) {
      const placements = cmd.menus?.[location];
      if (!placements?.length) continue;
      if (cmd.enablement && !evaluateWhen(cmd.enablement, snapshot)) continue;
      for (const placement of placements) {
        if (placement.when && !evaluateWhen(placement.when, snapshot)) continue;
        collected.push({
          ...placement,
          commandId: placement.command || cmd.command,
          title: parseCommandTitle(cmd.title),
          icon: cmd.icon,
          sourcePlugin: cmd.sourcePlugin,
          groupKey: parseGroup(placement.group),
        });
      }
    }
    collected.sort((a, b) => compareGroups(a.groupKey, b.groupKey));
    return collected.map(({ groupKey: _groupKey, ...rest }) => rest);
  }

  /** Find the contribution metadata for a command id (for palette display). */
  getCommand(commandId: string): RegisteredCommand | undefined {
    return this.commands.get(commandId);
  }

  /** Execute a command. Throws when no handler is registered for it. */
  async execute(commandId: string, ctx: CommandExecutionContext): Promise<void> {
    const handler = this.handlers.get(commandId);
    if (!handler) {
      throw new Error(`Command not available: ${commandId}`);
    }
    await handler(ctx);
  }
}
