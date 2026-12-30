import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem, LocalApi } from "@t3tools/contracts/ipc";
import { getMessages, msg } from "gt-react";

import type { MessageResolver } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentPresentations } from "../state/presentation";
import {
  closeThreadCustomize,
  openThreadCustomize,
  previewThreadCustomizeFromNextMenu,
} from "../components/sidebar/threadCustomizeState";
import { showContextMenuFallback } from "../contextMenuFallback";
import { dismissHeldContextMenu, type PanelMenuItem } from "./contextMenuPanel";

const CUSTOMIZE = "customize";

/** The menu with Customize after Rename. Without a Rename it goes last. */
export function withCustomizeItem<T extends string>(
  items: readonly ContextMenuItem<T>[],
  resolve: MessageResolver,
  besideMenu: boolean,
): readonly ContextMenuItem<T | typeof CUSTOMIZE>[] {
  const customize: PanelMenuItem<typeof CUSTOMIZE> = {
    id: CUSTOMIZE,
    label: resolve(msg("Customize thread…")),
    ...(besideMenu ? { keepsMenuOpen: true } : {}),
  };
  const rename = items.findIndex((item) => item.id === "rename");
  const at = rename === -1 ? items.length : rename + 1;
  return [...items.slice(0, at), customize, ...items.slice(at)];
}

/**
 * A thread's context menu with this fork's Customize item, for `contextMenu.show` calls. Choosing
 * Customize opens its panel and resolves like a dismissed menu.
 */
export function customizableThreadMenu(input: {
  readonly api: Pick<LocalApi, "contextMenu">;
  readonly threadRef: ScopedThreadRef;
  readonly messages: MessageResolver;
  /** Whether there is room for the panel beside the menu, which then stays on screen. */
  readonly besideMenu: boolean;
  /** Whether the user may change the thread, without saying so when not. */
  readonly canOperate: () => boolean;
  /** The same, telling the user when not. */
  readonly checkOperate: () => boolean;
}): Pick<LocalApi["contextMenu"], "show"> {
  const { api, threadRef } = input;
  return {
    show: async (items, position, source, options) => {
      // Read when the menu opens: the sidebar renders from environment ids only (no config pushes).
      const config = appAtomRegistry
        .get(environmentPresentations.serverConfigsAtom)
        .get(threadRef.environmentId);
      if (config?.environment.capabilities.threadAppearance !== true) {
        return api.contextMenu.show(items, position, source, options);
      }
      const point = position ?? { x: 0, y: 0 };
      const withCustomize = withCustomizeItem(items, input.messages, input.besideMenu);
      // Where Customize opens on hover, the menu is the app's own, also in the desktop app: a
      // native menu cannot hold the panel beside an item. Only where the user may change the
      // thread, so a refused permission check never follows a panel that already opened.
      const opensOnHover = input.besideMenu && input.canOperate();
      const m = opensOnHover ? await getMessages() : null;
      if (m !== null) previewThreadCustomizeFromNextMenu(threadRef, point);
      const chosen =
        m === null
          ? await api.contextMenu.show(withCustomize, position, source, options)
          : await showContextMenuFallback(withCustomize, position, source, m, options?.minWidth);
      if (chosen !== CUSTOMIZE) return chosen as Exclude<typeof chosen, typeof CUSTOMIZE>;
      if (input.checkOperate()) {
        openThreadCustomize(threadRef, point);
      } else {
        // The menu stayed on screen for the panel, which will not open now.
        dismissHeldContextMenu();
        closeThreadCustomize();
      }
      return null;
    },
  };
}
