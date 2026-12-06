/*
 * MiniChat — channel popout windows (toolbar button + right-click menu).
 *
 * Routing fix: channel is resolved from Discord's ChannelStore at click time
 * instead of stale DOM state, and every channel gets its own window name so
 * Vesktop's createOrFocusPopup never focuses a window showing another channel.
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { ChannelStore, SelectedChannelStore } from "@webpack/common";

const POPOUT_CSS = `
[class*="guilds_"]{width:0!important;min-width:0!important;flex-basis:0!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important}
[class*="sidebarList_"],[class*="sidebarListRounded_"],[class*="panels_"]{display:none!important}
[class*="members_"],[class*="memberList_"],[class*="membersWrap_"]{display:none!important}
`;

const settings = definePluginSettings({
    toolbarButton: {
        type: OptionType.BOOLEAN,
        description: "Show popout button in the channel header toolbar",
        default: true
    },
    contextMenu: {
        type: OptionType.BOOLEAN,
        description: "Add \"Pop Out Channel\" to the channel right-click menu",
        default: true
    }
});

function resolveChannel(id?: string | null) {
    if (!id || id === "@me") return null;
    const channel = ChannelStore.getChannel(id);
    // 4 = GUILD_CATEGORY, 6 = GUILD_STORE: nothing to pop out
    if (!channel || channel.type === 4 || channel.type === 6) return null;
    return channel;
}

function openPopout(channelId: string) {
    const channel = resolveChannel(channelId);
    if (!channel) return;

    const url = `/channels/${channel.guild_id ?? "@me"}/${channel.id}`;
    const win = window.open(url, `DISCORD_popout_${channel.id}`, "popout,width=440,height=680");
    win?.focus();
}

let ctxChannelId: string | null = null;
let ctxAt = 0;
let observer: MutationObserver | null = null;
let toolbarObserver: MutationObserver | null = null;
let styleEl: HTMLStyleElement | null = null;

const isPopoutWindow = () => window.name.startsWith("DISCORD_");

function injectPopoutCss() {
    if (!isPopoutWindow() || document.getElementById("vc-minichat-css")) return;
    styleEl = document.createElement("style");
    styleEl.id = "vc-minichat-css";
    styleEl.textContent = POPOUT_CSS;
    document.head.appendChild(styleEl);
}

function onContextMenu(e: MouseEvent) {
    const el = (e.target as HTMLElement | null)?.closest?.('[data-list-item-id^="channels___"]') as HTMLElement | null;
    if (!el) {
        ctxChannelId = null;
        return;
    }
    // ids look like channels___<channelId> or channels___@me___<channelId>
    const id = el.getAttribute("data-list-item-id")!.split("___").pop();
    ctxChannelId = resolveChannel(id) ? id! : null;
    ctxAt = Date.now();
}

function isChannelMenu(menu: HTMLElement) {
    const text = menu.textContent ?? "";
    // locale-independent: message/user menus are the ones we must not touch
    if (/Copy Text|Add Reaction|Save Media|Copy Message Link|Reply/i.test(text)) return false;
    if (/Mark As Read|Mute Channel|Copy Link|Invite People|Edit Channel|Notification Settings/.test(text)) return true;
    // non-English UI: fall back to shape — a short menu of plain menu items
    const items = menu.querySelectorAll('[role="menuitem"]');
    return items.length > 0 && items.length <= 12 && text.length < 600;
}

function buildMenuItem(menu: HTMLElement, onClick: () => void) {
    const ref = menu.querySelector<HTMLElement>('[role="menuitem"]');
    const item = document.createElement("div");
    item.id = "vc-minichat-popout";
    item.setAttribute("role", "menuitem");
    item.setAttribute("tabindex", "0");
    item.textContent = "Pop Out Channel";

    if (ref) {
        const cs = getComputedStyle(ref);
        item.style.cssText = [
            "display:flex", "align-items:center", "cursor:pointer",
            `padding:${cs.padding}`, `font-size:${cs.fontSize}`,
            `color:${cs.color}`, `font-weight:${cs.fontWeight}`,
            "border-radius:4px", "margin:2px 8px"
        ].join(";");
    }

    item.addEventListener("mouseenter", () => (item.style.background = "var(--background-modifier-hover)"));
    item.addEventListener("mouseleave", () => (item.style.background = "transparent"));
    item.addEventListener("click", e => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    });

    return item;
}

function watchMenus() {
    observer = new MutationObserver(records => {
        if (!settings.store.contextMenu) return;
        if (!ctxChannelId || Date.now() - ctxAt > 5000) return;

        for (const rec of records) {
            for (const node of rec.addedNodes) {
                if (!(node instanceof HTMLElement)) continue;
                const menu = node.matches('[role="menu"]') ? node : node.querySelector<HTMLElement>('[role="menu"]');
                if (!menu || menu.querySelector("#vc-minichat-popout")) continue;
                if (!isChannelMenu(menu)) continue;

                const channelId = ctxChannelId;
                setTimeout(() => {
                    if (menu.isConnected && !menu.querySelector("#vc-minichat-popout"))
                        menu.appendChild(buildMenuItem(menu, () => openPopout(channelId)));
                }, 30);
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
}

function toolbarButton() {
    if (!settings.store.toolbarButton) return;
    const btn = document.createElement("div");
    btn.id = "vc-minichat-toolbar";
    btn.setAttribute("role", "button");
    btn.setAttribute("aria-label", "Pop Out Channel");
    btn.title = "Pop Out Channel";
    btn.style.cssText = "display:flex;align-items:center;justify-content:center;width:32px;height:32px;cursor:pointer;color:var(--interactive-normal)";
    btn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M19 7h-8v6h8V7zm2-2v10a2 2 0 01-2 2h-8a2 2 0 01-2-2V5a2 2 0 012-2h8a2 2 0 012 2zM9 7H5a2 2 0 00-2 2v8a2 2 0 002 2h4v2H5a4 4 0 01-4-4V9a4 4 0 014-4h4v2zm10 10h-3v2h3a2 2 0 002-2v-3h-2v3z"/></svg>`;
    btn.addEventListener("mouseenter", () => (btn.style.color = "var(--interactive-hover)"));
    btn.addEventListener("mouseleave", () => (btn.style.color = "var(--interactive-normal)"));
    btn.addEventListener("click", () => {
        const channel = resolveChannel(SelectedChannelStore.getChannelId());
        if (channel) openPopout(channel.id);
    });

    toolbarObserver = new MutationObserver(() => {
        const toolbar = document.querySelector<HTMLElement>('[class*="toolbar_"]');
        if (!toolbar || toolbar.querySelector("#vc-minichat-toolbar")) return;
        toolbar.appendChild(btn);
    });
    toolbarObserver.observe(document.body, { childList: true, subtree: true });
}

export default definePlugin({
    name: "MiniChat",
    description: "Pop out channels into their own windows, always pointing at the channel you picked",
    authors: [{ name: "Vesktop Popout Patches", id: 0n }],
    tags: ["Chat", "Utility"],
    settings,

    start() {
        injectPopoutCss();
        if (settings.store.contextMenu) {
            document.addEventListener("contextmenu", onContextMenu, true);
            watchMenus();
        }
        toolbarButton();
    },

    stop() {
        document.removeEventListener("contextmenu", onContextMenu, true);
        observer?.disconnect();
        toolbarObserver?.disconnect();
        observer = toolbarObserver = null;
        ctxChannelId = null;
        document.getElementById("vc-minichat-toolbar")?.remove();
        styleEl?.remove();
    }
});
