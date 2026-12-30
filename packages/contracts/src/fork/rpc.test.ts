import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { WS_METHODS } from "../rpc.ts";
import { FORK_WS_METHODS, OpenUrlInput } from "./rpc.ts";

describe("this fork's RPCs", () => {
  it("keeps every fork method in the protocol", () => {
    expect(WS_METHODS).toMatchObject(FORK_WS_METHODS);
  });

  it("opens only web links in the server's browser", () => {
    const decode = Schema.decodeUnknownExit(OpenUrlInput);
    for (const url of ["https://github.com/login/oauth/authorize?x=1", "http://127.0.0.1:3000/"]) {
      expect(Exit.isSuccess(decode({ url })), url).toBe(true);
    }
    for (const url of [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "vscode://file/x",
      "not a url",
      "",
    ]) {
      expect(Exit.isSuccess(decode({ url })), url).toBe(false);
    }
  });
});
