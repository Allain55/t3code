import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ExternalLauncher from "../process/externalLauncher.ts";

/** Opens web links for clients on this machine in its default browser. */
export class OpenLink extends Context.Service<
  OpenLink,
  {
    /** Fails when nothing could open the link. */
    readonly openLink: (url: string) => Effect.Effect<void, ExternalLauncher.ExternalLauncherError>;
  }
>()("t3/fork/OpenLink") {}

const OPEN_LINK_WAIT = "3 seconds";

// A link a client on this machine asked for opens on the desktop session, as an editor does, unlike
// the startup page. It fails when there is no session or the opener fails, so the client opens the
// link itself. Errors name only the link's origin, as spawn errors would print the whole link,
// which can carry a token.
const openLink = Effect.fn("OpenLink.openLink")(function* (url: string) {
  const platform = yield* HostProcess.Platform;
  const env = yield* ExternalLauncher.readEditorEnv();
  const origin = new URL(url).origin;
  const failure = (command: string, reason: string) =>
    new ExternalLauncher.ExternalLauncherBrowserSpawnError({
      target: origin,
      command,
      args: [origin],
      cause: new Error(reason),
    });
  if (platform !== "linux" || ExternalLauncher.shouldUseWindowsHostFromWsl(platform, env)) {
    const launcher = yield* ExternalLauncher.ExternalLauncher;
    return yield* launcher
      .launchBrowser(url)
      .pipe(
        Effect.mapError((error) =>
          failure(
            error._tag === "ExternalLauncherBrowserSpawnError" ? error.command : "browser",
            error._tag,
          ),
        ),
      );
  }
  const launch = ExternalLauncher.buildBrowserLaunch(url, platform, env);
  const spawnFailure = (cause: unknown) =>
    failure(
      launch.command,
      PlatformError.isPlatformError(cause) ? cause.reason._tag : "Launch failed",
    );
  if (!ExternalLauncher.hasGraphicalLinuxSession(env)) {
    return yield* failure(launch.command, "No desktop session to open the link on.");
  }
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const { ELECTRON_RUN_AS_NODE: _runAsNode, ...hostEnv } = yield* HostProcess.Environment;
  const command = ChildProcess.make(launch.command, launch.args, {
    ...launch.options,
    env: { ...hostEnv, ...env },
    extendEnv: false,
  });
  // Unreferenced, so closing the scope leaves the opener's process group alone: the browser it
  // starts is in it. xdg-open hands the link over and exits; one that runs the browser itself holds.
  const exitCode = yield* spawner.spawn(command).pipe(
    Effect.tap((handle) => handle.unref),
    Effect.flatMap((handle) => handle.exitCode.pipe(Effect.timeoutOption(OPEN_LINK_WAIT))),
    Effect.scoped,
    Effect.mapError(spawnFailure),
    Effect.catchDefect((cause) => Effect.fail(spawnFailure(cause))),
  );
  if (Option.isSome(exitCode) && exitCode.value !== 0) {
    return yield* failure(launch.command, `Exited with status ${exitCode.value}.`);
  }
});

export const layer = Layer.effect(
  OpenLink,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const launcher = yield* ExternalLauncher.ExternalLauncher;
    return OpenLink.of({
      openLink: Effect.fnUntraced(
        function* (url) {
          // A span would carry the whole link, which can hold a token.
          return yield* openLink(url).pipe(Effect.withTracerEnabled(false));
        },
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(ExternalLauncher.ExternalLauncher, launcher),
      ),
    });
  }),
);
