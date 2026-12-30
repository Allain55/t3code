import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";

import { EnvironmentAuthorizationError } from "../auth.ts";
import { TrimmedNonEmptyString } from "../baseSchemas.ts";
import { ExternalLauncherError } from "../editor.ts";

// The RPCs this fork adds. rpc.ts spreads both constants into WS_METHODS and WsRpcGroup.

export const FORK_WS_METHODS = {
  shellOpenUrl: "shell.openUrl",
} as const;

const isWebUrl = (url: string) => {
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};

/** A web address the server opens in its own machine's default browser. */
export const OpenUrlInput = Schema.Struct({
  url: TrimmedNonEmptyString.check(
    Schema.isMaxLength(8_192),
    Schema.makeFilter((url: string) => isWebUrl(url) || "Only http and https links open."),
  ),
});
export type OpenUrlInput = typeof OpenUrlInput.Type;

const WsShellOpenUrlRpc = Rpc.make(FORK_WS_METHODS.shellOpenUrl, {
  payload: OpenUrlInput,
  error: Schema.Union([ExternalLauncherError, EnvironmentAuthorizationError]),
});

export const FORK_RPCS = [WsShellOpenUrlRpc] as const;
