import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { SpawnExecutableResolution } from "@t3tools/shared/shell";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";

import * as ExternalLauncher from "../process/externalLauncher.ts";
import * as OpenLink from "./OpenLink.ts";

// The opener stubs are POSIX shell scripts.
const windowsHost = HostProcess.Platform.defaultValue() === "win32";

interface MockSpawnResult {
  readonly spawnError?: PlatformError.PlatformError;
  readonly exitCode?: number;
  readonly stdout?: string | ReadonlyArray<string>;
}

function makeMockDetachedHandle(input: MockSpawnResult = {}) {
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(input.exitCode ?? 0)),
    exitStatus: Effect.succeed({
      _tag: "Exited",
      code: ChildProcessSpawner.ExitCode(input.exitCode ?? 0),
    }),
    isRunning: Effect.succeed(true),
    kill: () => Effect.void,
    unref: Effect.succeed(Effect.void),
    stdin: Sink.drain,
    stdout:
      input.stdout === undefined
        ? Stream.empty
        : Stream.fromIterable(
            (typeof input.stdout === "string" ? [input.stdout] : input.stdout).map((chunk) =>
              new TextEncoder().encode(chunk),
            ),
          ),
    stderr: Stream.empty,
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
  });
}

const layerTest = (input: {
  readonly platform: NodeJS.Platform;
  readonly env?: Record<string, string>;
  readonly onSpawn?: (command: ChildProcess.StandardCommand) => void;
  readonly spawnResult: (command: ChildProcess.StandardCommand) => MockSpawnResult | undefined;
}) => {
  const layerSpawner = Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make((command) =>
      Effect.gen(function* () {
        if (!ChildProcess.isStandardCommand(command)) {
          throw new Error("Expected a standard command");
        }
        input.onSpawn?.(command);
        const result = input.spawnResult(command);
        if (result?.spawnError) return yield* result.spawnError;
        return makeMockDetachedHandle(result);
      }),
    ),
  );
  return Layer.mergeAll(
    OpenLink.layer.pipe(
      Layer.provide(ExternalLauncher.layer),
      Layer.provide(Layer.mergeAll(NodeServices.layer, layerSpawner)),
      Layer.provide(Layer.succeed(ExternalLauncher.WindowsNativeProbes, null)),
    ),
    Layer.succeed(HostProcess.Platform, input.platform),
    Layer.succeed(SpawnExecutableResolution, (command) => command),
    ConfigProvider.layer(ConfigProvider.fromEnv({ env: input.env ?? {} })),
  );
};

it.effect.skipIf(windowsHost)(
  "a link a client on this machine asked for opens on the desktop session, and fails without one",
  () =>
    Effect.gen(function* () {
      const session = {
        stdout: JSON.stringify({ type: "as", data: ["DISPLAY=:0", "WAYLAND_DISPLAY=wayland-1"] }),
      };
      const open = (sessionManager: MockSpawnResult, opener: MockSpawnResult = { exitCode: 0 }) =>
        Effect.gen(function* () {
          const spawned: ChildProcess.StandardCommand[] = [];
          const result = yield* OpenLink.OpenLink.use((links) =>
            links.openLink("https://example.com/api/assets/secret-token/file.html"),
          ).pipe(
            Effect.result,
            Effect.provide(
              layerTest({
                platform: "linux",
                env: { PATH: "/usr/bin" },
                onSpawn: (command) => spawned.push(command),
                spawnResult: (command) =>
                  command.command === "busctl"
                    ? sessionManager
                    : command.command === "xdg-open"
                      ? opener
                      : undefined,
              }),
            ),
            Effect.provideService(HostProcess.Environment, { PATH: "/usr/bin" }),
          );
          return { result, opener: spawned.find((command) => command.command === "xdg-open") };
        });

      const opened = yield* open(session);
      assert.strictEqual(opened.result._tag, "Success");
      assert.deepEqual(opened.opener?.args, [
        "https://example.com/api/assets/secret-token/file.html",
      ]);
      assert.strictEqual(opened.opener?.options.env?.DISPLAY, ":0");

      // No desktop session: nothing to open it on, so the client opens the link itself.
      const headless = yield* open({ stdout: JSON.stringify({ type: "as", data: [] }) });
      assert.strictEqual(headless.opener, undefined);
      assert.strictEqual(headless.result._tag, "Failure");
      if (headless.result._tag === "Failure") {
        // The error names the origin only: the link can carry a token.
        assert.strictEqual(headless.result.failure._tag, "ExternalLauncherBrowserSpawnError");
        assert.notInclude(headless.result.failure.message, "secret-token");
      }

      const failed = yield* open(session, { exitCode: 3 });
      assert.strictEqual(failed.result._tag, "Failure");

      // A spawn error prints the command line; the error keeps only its reason.
      const missing = yield* open(session, {
        spawnError: PlatformError.systemError({
          _tag: "NotFound",
          module: "ChildProcess",
          method: "spawn",
        }),
      });
      assert.strictEqual(missing.result._tag, "Failure");
      if (missing.result._tag === "Failure") {
        assert.notInclude(String(missing.result.failure.cause), "secret-token");
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("names only the origin when another platform's browser fails to open a link", () =>
  Effect.gen(function* () {
    const error = yield* OpenLink.OpenLink.use((links) =>
      links.openLink("https://example.com/api/assets/secret-token/file.html"),
    ).pipe(
      Effect.provide(
        layerTest({
          platform: "darwin",
          spawnResult: () => ({
            spawnError: PlatformError.systemError({
              _tag: "NotFound",
              module: "ChildProcess",
              method: "spawn",
            }),
          }),
        }),
      ),
      Effect.provideService(HostProcess.Environment, {}),
      Effect.flip,
    );
    assert.equal(error._tag, "ExternalLauncherBrowserSpawnError");
    assert.notInclude(`${error.message} ${String(error.cause)}`, "secret-token");
  }),
);

// A real opener on the real spawner: the browser an opener starts is in its process group.
it.live.skipIf(windowsHost)("leaves the browser a link opener starts running", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const bin = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-open-link-" });
    const pidFile = path.join(bin, "browser.pid");
    const opener = path.join(bin, "xdg-open");
    yield* fileSystem.writeFileString(
      opener,
      `#!/bin/sh\nsleep 30 &\necho $! > '${pidFile}'\nexit 0\n`,
    );
    yield* fileSystem.chmod(opener, 0o755);
    const env = { PATH: `${bin}:/usr/bin:/bin`, DISPLAY: ":99" };
    yield* OpenLink.OpenLink.use((links) => links.openLink("https://example.com/")).pipe(
      Effect.provide(
        Layer.mergeAll(
          OpenLink.layer.pipe(
            Layer.provide(ExternalLauncher.layer),
            Layer.provide(NodeServices.layer),
          ),
          Layer.succeed(HostProcess.Platform, "linux"),
          ConfigProvider.layer(ConfigProvider.fromEnv({ env })),
        ),
      ),
      Effect.provideService(HostProcess.Environment, env),
    );
    const pid = Number((yield* fileSystem.readFileString(pidFile)).trim());
    // The spawner's cleanup waits for a process group it ends, so a kill would have landed by now.
    const alive = yield* Effect.sync(() => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    });
    if (alive) process.kill(pid, "SIGKILL");
    assert.strictEqual(alive, true);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
