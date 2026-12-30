// oxlint-disable t3code/no-mock-soup-in-tests -- the sidebar's upstream tests (../components/Sidebar.browser.test.tsx) build it from these mocks
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import Sidebar from "../components/Sidebar";
import { SidebarProvider } from "../components/ui/sidebar";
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

vi.mock("../state/entities", { spy: true });
vi.mock("../hooks/useHandleNewThread", { spy: true });
vi.mock("../hooks/useThreadRouteTarget", { spy: true });
vi.mock("../components/sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));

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

describe("sidebar side chats", () => {
  it("shows a thread's working side chats and keeps the thread under Working", async () => {
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarWorkingShelfEnabled: true });
    const web = project("web");
    vi.mocked(useProjects).mockReturnValue([web]);
    const startedAt = "2026-01-01T00:00:00.000Z";
    // Ids no other test uses: the inbox tracker outlives a test, and a thread it saw working would
    // later leave Working on a timer in the middle of another test.
    const finished = { ...threadShell(web.id, 50), workingSideChats: { count: 1, startedAt } };
    const running = {
      ...threadShell(web.id, 51),
      runtime: {
        status: "running" as const,
        activeRunId: null,
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "Codex",
        lastError: null,
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      workingSideChats: { count: 2, startedAt },
    };
    const quiet = threadShell(web.id, 52);
    // Its failure already seen, so the row has no status of its own.
    const seenFailure = {
      ...threadShell(web.id, 53),
      latestRun: {
        runId: RunId.make("failed-run"),
        status: "failed" as const,
        requestedAt: "2026-01-01T00:00:00.000Z",
        startedAt: "2026-01-01T00:00:00.000Z",
        completedAt: "2026-01-01T00:01:00.000Z",
        assistantMessageId: null,
      },
      runtime: { ...running.runtime, status: "failed" as const, lastError: "Exit 1" },
      lastVisitedAt: "2026-01-01T00:02:00.000Z",
      workingSideChats: { count: 1, startedAt },
    };
    const offline = {
      ...finished,
      ...threadShell(web.id, 54),
      connectionPhase: "offline" as const,
    };
    vi.mocked(useQuietThreadShells).mockReturnValue([
      finished,
      running,
      quiet,
      seenFailure,
      offline,
    ]);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: null,
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn(),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    await expect.element(screen.getByText("Thread 52").first()).toBeInTheDocument();
    // The thread whose own run finished stays under Working with the one still running, and so
    // does the offline one; the failed one does not.
    const shelf = screen.getByRole("button", { name: /^Working\s*3$/ });
    if (shelf.element().getAttribute("aria-expanded") !== "true") await userEvent.click(shelf);
    const row = (thread: EnvironmentThreadShell) =>
      screen.container.querySelector<HTMLElement>(`[data-thread-item$="${thread.id}"]`)!;
    await vi.waitFor(() => expect(row(finished)).not.toBeNull());

    // A finished thread shows its side chat in its status's place, and names it for speech.
    expect(row(finished).textContent).toContain("Side chat");
    expect(row(finished).textContent).not.toContain("Working");
    expect(row(finished).querySelector("[data-sidebar-row]")?.getAttribute("aria-label")).toContain(
      "1 side chat working",
    );
    // A running thread keeps Working and shows its side chats beside it.
    expect(row(running).textContent).toContain("Working");
    expect(
      row(running).querySelector('[role="img"][aria-label="2 side chats working"]'),
    ).not.toBeNull();
    expect(row(quiet).textContent).not.toContain("Side chat");
    // With no status of its own, the row still shows its side chats.
    expect(
      row(seenFailure).querySelector('[role="img"][aria-label="1 side chat working"]'),
    ).not.toBeNull();
    // Offline, the cached side chat work is stale like the row's own.
    expect(row(offline).textContent).toContain("Offline");
    expect(row(offline).querySelector('[aria-label$="side chat working"]')).toBeNull();
  });

  it("shows a working side chat on the heading of a collapsed group, as its row would", async () => {
    using stack = new DisposableStack();
    const previous = window.localStorage.getItem("t3code:sidebar:collapsed-groups");
    stack.defer(() =>
      previous === null
        ? window.localStorage.removeItem("t3code:sidebar:collapsed-groups")
        : window.localStorage.setItem("t3code:sidebar:collapsed-groups", previous),
    );
    window.localStorage.setItem("t3code:sidebar:collapsed-groups", JSON.stringify(["side-group"]));
    const web = project("web");
    const group = { id: "side-group", name: "Side Group" };
    // Ids no other test uses, as above.
    const finished = {
      ...threadShell(web.id, 60),
      group,
      workingSideChats: { count: 1, startedAt: "2026-01-01T00:00:00.000Z" },
    };
    vi.mocked(useProjects).mockReturnValue([web]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      finished,
      { ...threadShell(web.id, 61), group },
    ]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([web.environmentId]));
    stack.defer(() => vi.mocked(useServerConfigEnvironmentIds).mockReset());
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: null,
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn(),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const heading = () =>
      screen.container.querySelector<HTMLButtonElement>(
        'button[data-sidebar-row="group:active:side-group"]',
      );
    await vi.waitFor(() => expect(heading()?.getAttribute("aria-expanded")).toBe("false"));
    expect(heading()!.textContent).toContain("Side chat");
  });
});
