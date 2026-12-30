import { forkFlags } from "../src/fork/flags";

// Upstream's tests expect upstream's behaviour. Fork tests turn their flags back on.
forkFlags.activeNewestLast = false;
