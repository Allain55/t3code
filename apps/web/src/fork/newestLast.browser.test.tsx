// oxlint-disable t3code/no-mock-soup-in-tests -- the sidebar's upstream tests (../components/Sidebar.browser.test.tsx) build it from these mocks
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import Sidebar from "../components/Sidebar";
import { SidebarProvider } from "../components/ui/sidebar";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { __setClientSettingsForTests, getClientSettings } from "../hooks/useSettings";
import { useThreadRouteTarget } from "../hooks/useThreadRouteTarget";
import {
  useProjects,
  useQuietThreadShells,
  useServerConfigEnvironmentIds,
} from "../state/entities";
import { makeThreadFixture } from "../test-fixtures";
import type { Project } from "../types";
import { forkFlags } from "./flags";

vi.mock("../state/entities", { spy: true });
vi.mock("../hooks/useHandleNewThread", { spy: true });
vi.mock("../hooks/useThreadRouteTarget", { spy: true });
vi.mock(import("../state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+1", command: "thread.jump.1" },
    { key: "mod+2", command: "thread.jump.2" },
    { key: "mod+shift+]", command: "thread.next" },
  ]);
  return { ...(await original()), primaryServerKeybindingsAtom: Atom.make(keybindings) };
});
vi.mock("../components/sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));

// test/forkFlagsOff.setup.ts turns it off for each file.
forkFlags.activeNewestLast = true;

function project(id: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId: EnvironmentId.make("local"),
    title: id,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}

function threadShell(projectId: ProjectId, index: number): EnvironmentThreadShell {
  return makeThreadFixture({
    environmentId: EnvironmentId.make("local"),
    id: ThreadId.make(`thread-${index}`),
    projectId,
    title: `Thread ${index}`,
  });
}

describe("sidebar numbered jumps", () => {
  it("numbers the unsent draft where it is drawn among the threads", async () => {
    const initial = useComposerDraftStore.getState();
    using stack = new DisposableStack();
    stack.defer(() => useComposerDraftStore.setState(initial, true));
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    const web = project("web");
    vi.mocked(useProjects).mockReturnValue([web]);
    const thread = threadShell(web.id, 0);
    vi.mocked(useQuietThreadShells).mockReturnValue([thread]);
    const threadRef = scopeThreadRef(thread.environmentId, thread.id);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: null,
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn(),
      routeDraftId: null,
      routeThreadRef: threadRef,
    });
    const draftId = DraftId.make("unsent-draft");
    initial.setProjectDraftThreadId(scopeProjectRef(web.environmentId, web.id), draftId, {
      threadId: ThreadId.make("unsent-draft-thread"),
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    initial.setPrompt(draftId, "Unsent prompt");

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const draftRow = screen.getByTestId("sidebar-draft-row");
    await expect.element(draftRow).toBeInTheDocument();
    await expect.element(screen.getByText("Thread 0").first()).toBeInTheDocument();
    // The draft waits below the Active threads, where its thread will land.
    await userEvent.keyboard("{Control>}");
    await expect.element(screen.getByText("Ctrl+1")).toBeVisible();
    await expect.element(draftRow.getByText("Ctrl+2")).toBeVisible();
    await expect.element(screen.getByText("Ctrl+2")).toBeVisible();
    await userEvent.keyboard("{/Control}");

    const onDraft = () => screen.router!.state.location.pathname === `/draft/${draftId}`;
    await userEvent.keyboard("{Control>}2{/Control}");
    await vi.waitFor(() => expect(onDraft()).toBe(true));
    await userEvent.keyboard("{Control>}1{/Control}");
    await vi.waitFor(() => expect(onDraft()).toBe(false));
    // Next thread from the open thread steps down to the draft.
    await userEvent.keyboard("{Control>}{Shift>}{BracketRight}{/Shift}{/Control}");
    await vi.waitFor(() => expect(onDraft()).toBe(true));
  });
});

describe("sidebar newest-last Active order", () => {
  // Thread groups list at their first member, above the ungrouped threads, which a mirrored list
  // would break.
  it("mirrors the stored order, and keeps it while Active lists a thread group", async () => {
    const proj = project("t3code");
    const thread = (id: string, group?: { id: string; name: string }) =>
      makeThreadFixture({
        environmentId: proj.environmentId,
        id: ThreadId.make(id),
        projectId: proj.id,
        title: id,
        ...(group ? { group } : {}),
      });
    vi.mocked(useProjects).mockReturnValue([proj]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([proj.environmentId]));
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId: proj.environmentId, projectId: proj.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });
    const drawnOrder = (container: HTMLElement) =>
      [...container.querySelectorAll<HTMLElement>("li[data-thread-item]")].map((row) =>
        row.dataset.threadItem!.split(":").at(-1),
      );
    const renderSidebar = () =>
      render(
        <SidebarProvider>
          <div className="flex w-64 min-w-0 flex-col overflow-hidden">
            <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
          </div>
        </SidebarProvider>,
      );

    // Equal threads are stored in id order, so newest last draws them in reverse.
    vi.mocked(useQuietThreadShells).mockReturnValue([thread("loose-a"), thread("loose-b")]);
    {
      await using screen = await renderSidebar();
      await vi.waitFor(() => expect(drawnOrder(screen.container)).toEqual(["loose-b", "loose-a"]));
    }

    vi.mocked(useQuietThreadShells).mockReturnValue([
      thread("loose-a"),
      thread("loose-b"),
      thread("grouped-c", { id: "group", name: "Group" }),
    ]);
    await using screen = await renderSidebar();
    await vi.waitFor(() =>
      expect(drawnOrder(screen.container)).toEqual(["grouped-c", "loose-a", "loose-b"]),
    );
  });
});
