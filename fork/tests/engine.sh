# Checks the backport engine (fork/lib.sh), the GitHub Actions plan (fork/ci.sh) and the publish
# guard (fork/t3-fork) on scratch repositories: an "upstream" with two releases, and a fork whose
# main is built on the older one.
#   bash fork/tests/engine.sh
# Works under a new /tmp/t3-fork-engine.* directory only, and needs no network.
set -euo pipefail
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
ENGINE=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
# Upstream's published releases: v0.1.2 is tagged but its release was never published.
export UPSTREAM_RELEASES="v0.1.0 v0.1.1"
WORK=$(mktemp -d /tmp/t3-fork-engine.XXXX)

failures=0
ok() {
  if eval "$1"; then echo "ok   $1"; else echo "FAIL $1"; failures=$((failures + 1)); fi
}

# --- the scratch repositories ---------------------------------------------------------------
UP=$WORK/upstream
git init -q "$UP"
u() { git -C "$UP" "$@"; }
CAT=apps/web/src/i18n/translations
mkdir -p "$UP/$CAT" "$UP/apps/server"
printf 'one\ntwo\nthree\n' >"$UP/code.ts"
echo '{"a": "A"}' >"$UP/$CAT/en.json"
printf '{\n  "name": "server",\n  "version": "0.0.9"\n}\n' >"$UP/apps/server/package.json"
u add -A && u commit -qm base && u tag v0.1.0
# The next release changes the line and the catalog the fork changes too.
sed -i 's/two/two upstream/' "$UP/code.ts"
echo '{"a": "A", "c": "upstream"}' >"$UP/$CAT/en.json"
u commit -qam "upstream change" && u tag v0.1.1
u commit -q --allow-empty -m "nightly" && u tag v0.1.2-nightly.20261218.1
u commit -q --allow-empty -m "release that failed" && u tag v0.1.2

# The fork's main: v0.1.0 plus a code change, a catalog change and the version commit.
ORIGIN=$WORK/origin.git
git clone -q --bare "$UP" "$ORIGIN"
git -C "$ORIGIN" tag -d v0.1.0 v0.1.1 v0.1.2-nightly.20261218.1 v0.1.2 >/dev/null
REPO=$WORK/repo
git clone -q "$ORIGIN" "$REPO"
r() { git -C "$REPO" "$@"; }
r checkout -q -B main "$(git -C "$UP" rev-parse v0.1.0)"
sed -i 's/two/two fork/' "$REPO/code.ts" && r commit -qam "feat: code (#1)"
CODE=$(r rev-parse HEAD)
echo '{"a": "A", "b": "fork"}' >"$REPO/$CAT/en.json" && r commit -qam "feat: catalog (#2)"
CATALOG=$(r rev-parse HEAD)
sed -i 's/0.0.9/0.1.0/' "$REPO/apps/server/package.json" &&
  r commit -qam "chore(fork): version 0.1.0, as the release it is built on"
r push -q -f origin main
r fetch -q origin
MAIN0=$(r rev-parse origin/main)

# --- the engine -----------------------------------------------------------------------------
STAGING_DIR=$WORK/staging
STAGING_BRANCH=stage
NEXT=$WORK/next
VP=true
ENGINE_DIR=$ENGINE
UPSTREAM_URL=$UP
notify() { :; }
# shellcheck source=../lib.sh
. "$ENGINE/lib.sh"
# No Node or package manager here: the steps that need them are stood in for.
staging_node() { NODE_BIN=/usr/bin; }
REGENERATED=""
regen_catalogs() { REGENERATED+="$1 "; staging_git checkout HEAD -- "$CATALOGS"; }
verified=true
verify_staging() { $verified; }

ok '[ "$(fetch_stable_tags)" = v0.1.1 ]'
ok '[ "$(base_tag_of origin/main)" = v0.1.0 ]'
ok '! r rev-parse -q --verify refs/tags/v0.1.2-nightly.20261218.1 >/dev/null'
ok '! r rev-parse -q --verify refs/tags/v0.1.2 >/dev/null'
ok 'newer_than v0.1.10 v0.1.9 && ! newer_than v0.1.1 v0.1.1'
ok '[ "$(range_commits v0.1.0..origin/main | tr "\n" " ")" = "$CODE $CATALOG " ]'
ok '[ "$(pr_numbers "$CODE")" = 1 ]'
# A commit can carry a family of PRs that change the same upstream lines.
FAMILY=$(r commit-tree "$CODE^{tree}" -m "feat: menu (#3, #7, #11, backport onto v0.1.0)")
ok '[ "$(pr_numbers "$FAMILY")" = "3 7 11" ] && [ "$(commit_label "$FAMILY")" = "#3 #7 #11" ]'
ok '[ "$(backport_message "$FAMILY" v0.1.1 | head -1)" = "feat: menu (#3, #7, #11, backport onto v0.1.1)" ]'
FAMILY=$(r commit-tree "$CODE^{tree}" -m "feat: menu (#3, #7)")
ok '[ "$(backport_message "$FAMILY" v0.1.1 | head -1)" = "feat: menu (#3, #7, backport onto v0.1.1)" ]'

# GitHub Actions (strict): a code conflict stops the run and says where.
ok 'staging_start v0.1.1'
ok '[ "$(state_get base)" = v0.1.0 ] && [ "$(state_get total)" = 2 ]'
ok '! pick_queue strict >/dev/null'
ok '[ "$(state_get status)" = conflict ] && [ "$(state_get current)" = "$CODE" ]'
ok '[ "$(state_get conflict_files)" = code.ts ]'

# A person resolves it; the catalog-only conflict of the next commit resolves itself.
printf 'one\ntwo upstream fork\nthree\n' >"$STAGING_DIR/code.ts"
staging_git add code.ts
ok 'staging_commit "$CODE" >/dev/null'
ok 'pick_queue guided >/dev/null'
ok '[ "$REGENERATED" = "$CATALOG " ]'
ok 'grep -q upstream "$STAGING_DIR/$CAT/en.json"'
# The stand-in catalog rebuild keeps the release's catalog, so #2 adds nothing of its own.
ok '[ "$(git -C "$STAGING_DIR" log --format=%s v0.1.1..HEAD)" = "feat: code (#1, backport onto v0.1.1)" ]'

# A failed final check waits for the person's fix; then the version commit is on top.
verified=false
ok '! staging_finish guided >/dev/null'
ok '[ "$(state_get status)" = unverified ]'
verified=true
ok 'staging_finish guided >/dev/null && [ "$(state_get status)" = ready ]'
ok '[ "$(git -C "$STAGING_DIR" log -1 --format=%s)" = "chore(fork): version 0.1.1, as the release it is built on" ]'
ok 'grep -q "\"version\": \"0.1.1\"" "$STAGING_DIR/apps/server/package.json"'
ok '[ "$(state_get head)" = "$(git -C "$STAGING_DIR" rev-parse HEAD)" ]'
STAGED=$(state_get head)

# The same backport again: rerere remembers the resolution, so it is no conflict.
ok 'staging_start v0.1.1 && pick_queue strict >/dev/null'
ok '[ "$(sed -n 2p "$STAGING_DIR/code.ts")" = "two upstream fork" ]'

# --- the publish guard (fork/t3-fork) ---------------------------------------------------------
T3_FORK_REPO=$REPO T3_FORK_STAGING=$STAGING_DIR T3_FORK_STATE=$WORK/state
export T3_FORK_REPO T3_FORK_STAGING T3_FORK_STATE
# shellcheck source=../t3-fork
. "$ENGINE/t3-fork"
NEXT=$WORK/next
state_set status ready
ok '[ -z "$(publish_blocker)" ]'
echo "$CODE feat: code (#1)" >"$NEXT/skipped"
ok '[[ "$(publish_blocker)" == *"#1"* ]]'
rm "$NEXT/skipped"
state_set status unverified
ok '[[ "$(publish_blocker)" == "nincs kész backport"* ]]'
state_set status ready
r commit -q --allow-empty -m "feat: merged meanwhile (#3)" && r push -q origin main && r fetch -q origin
ok '[[ "$(publish_blocker)" == *"változott"* ]]'

# --- the fork contract ------------------------------------------------------------------------
# A tree is checked against its own contract: a backport that moves an integration point moves
# its contract line with it.
mkdir -p "$WORK/tree/fork"
echo "moved here" >"$WORK/tree/moved.ts"
printf '#7\tmoved.ts\tmoved here\tthe moved line\n' >"$WORK/tree/fork/contract.tsv"
ok 'contract_check "$WORK/tree" "" >/dev/null'
printf '#7\tmoved.ts\tnot here\tthe lost line\n' >"$WORK/tree/fork/contract.tsv"
ok '! contract_check "$WORK/tree" "" >/dev/null'
# A line with a count speaks up when upstream uses the text in more or fewer places, and stops
# nothing: a whole directory counts too, without tests and the fork's own files.
mkdir -p "$WORK/tree/src/fork"
printf 'use(a)\nuse(b)\n' >"$WORK/tree/src/a.ts"
echo 'use(c)' | tee "$WORK/tree/src/a.test.ts" "$WORK/tree/src/fork/b.ts" >/dev/null
printf '#7\tsrc/\tuse(\tevery use\t2\n' >"$WORK/tree/fork/contract.tsv"
ok 'contract_check "$WORK/tree" "" && [ -z "$(contract_counts "$WORK/tree")" ]'
echo 'use(d)' >"$WORK/tree/src/new.ts"
ok 'contract_check "$WORK/tree" "" >/dev/null && [[ "$(contract_counts "$WORK/tree")" == *"every use"*"2 helyett 3"* ]]'
# A tree without one (a backport before the fork's tools are picked) is checked against the engine's.
mkdir -p "$WORK/bare"
ok '[[ "$(contract_check "$WORK/bare" "")" == *"#1 "* ]]'

# --- the rehearsal (t3-fork rehearse) -----------------------------------------------------------
# Upstream changed the line the fork's code commit changes, and the catalog, which regenerates.
CONFLICTS=$(rehearse "v0.1.0..$MAIN0" v0.1.1)
ok '[[ "$CONFLICTS" == *"feat: code (#1)"*"code.ts"* && "$CONFLICTS" != *"en.json"* && "$CONFLICTS" != *"version"* ]]'
ok 'CONFLICTS=$(rehearse "v0.1.0..$MAIN0" v0.1.0) && [ -z "$CONFLICTS" ]'
# A rehearsal that could not run is no clean one.
ok '! rehearse "no-such-tag..$MAIN0" v0.1.0 >/dev/null 2>&1'
ok '[ -z "$(git -C "$REPO" status --porcelain)" ]'

# --- typecheck logs ---------------------------------------------------------------------------
# A package's check reads other packages' files under its own options. A file a checked package
# owns is that package's to answer for; any other file counts for the package whose log has it.
printf '%s\n' \
  "src/own.ts(1,1): error TS1: own" \
  "../../packages/shared/src/shared.ts(2,2): error TS2: checked elsewhere" \
  "../../packages/provider-core/src/core.ts(3,3): error TS3: no one else checks it" \
  "Found 3 errors." >"$WORK/typecheck.log"
ok '[ "$(package_errors "$WORK/typecheck.log" apps/web | cut -d"(" -f1 | tr "\n" " ")" = "apps/web/src/own.ts packages/provider-core/src/core.ts " ]'
printf '%s\n' "../../packages/shared/src/shared.ts(2,2): error TS2: checked elsewhere" >"$WORK/typecheck.log"
ok '[ -z "$(package_errors "$WORK/typecheck.log" apps/web)" ]'
# Thousands of errors: every one is read, none lost to a closed pipe.
for i in $(seq 5000); do echo "../../packages/shared/src/s.ts($i,1): error TS2: x"; done >"$WORK/typecheck.log"
echo "src/last.ts(9,9): error TS1: own" >>"$WORK/typecheck.log"
ok '[ "$(package_errors "$WORK/typecheck.log" apps/web)" = "apps/web/src/last.ts(9,9): error TS1: own" ]'

# --- the watch (t3-fork watch) ----------------------------------------------------------------
H=3600 NOW=$(date +%s)
WATCH_DIR=$WORK/watch WATCH_TRIES=1
notify_desktop() { echo "$1" >>"$WORK/notified"; }

# What it reads from GitHub. The answers as gh gives them, after each call's -q filter.
GH_LAST_RUN="" GH_UPSTREAM="v0.1.17 2026-12-19T03:06:50Z"
gh() {
  case "$*" in
    "api repos/Allain55/t3code/actions/workflows/fork-release.yml -q .state") echo active ;;
    "api repos/Allain55/t3code/actions/workflows/fork-release.yml/runs?"*) echo "$GH_LAST_RUN" ;;
    "api repos/pingdotgg/t3code/releases/latest "*) echo "$GH_UPSTREAM" ;;
    "release view -R Allain55/t3code "*) echo v0.1.16-fork.3 ;;
    *) return 1 ;;
  esac
}
ok '[ "$(watch_facts)" = "active 0 v0.1.17 1797649610 v0.1.16-fork.3" ]'
GH_LAST_RUN=2026-12-20T03:31:00Z
ok '[ "$(watch_facts)" = "active 1797737460 v0.1.17 1797649610 v0.1.16-fork.3" ]'
# Anything else is no reading, not a line with a field out of place.
GH_UPSTREAM="v0.1.18-nightly.20261221.1 2026-12-21T03:00:00Z"
ok '! watch_facts >/dev/null'
GH_UPSTREAM=""
ok '! watch_facts >/dev/null'
unset -f gh

# watch_facts' line: the workflow's state, its last scheduled run (0: never), upstream's newest
# release and when it came out, the fork's latest release.
github() { eval "watch_facts() { echo '$*'; }"; }
# The notifications one watch run sends (a crash shows as CRASH); `fresh` forgets what was
# already sent today.
watched() {
  : >"$WORK/notified"
  (cmd_watch >/dev/null) || echo "CRASH $?"
  cat "$WORK/notified"
}
fresh() { rm -f "$WATCH_DIR/notified"; }
mkdir -p "$WATCH_DIR" && echo $((NOW - 100 * H)) >"$WATCH_DIR/since"

github active $((NOW - 2 * H)) v0.1.17 $((NOW - 50 * H)) v0.1.17-fork.1
ok '[ -z "$(watched)" ]'
github disabled_manually $((NOW - 2 * H)) v0.1.17 $((NOW - 50 * H)) v0.1.17-fork.1
ok '[[ "$(watched)" == *"ki van kapcsolva"* ]]'
# Once a day: the same problem again today is no news.
ok '[ -z "$(watched)" ]'
sed -i 's/^[0-9-]* /2000-01-01 /' "$WATCH_DIR/notified"
ok '[[ "$(watched)" == *"ki van kapcsolva"* ]]'
# A notification no server took (a login before the desktop is up) is tried again.
fresh
notify_desktop() { return 1; }
ok '[ "$(watched)" = "" ]'
notify_desktop() { echo "$1" >>"$WORK/notified"; }
ok '[[ "$(watched)" == *"ki van kapcsolva"* ]]'
# GitHub can hold a fork's schedule back while the workflow still says active.
github active 0 v0.1.17 $((NOW - 50 * H)) v0.1.17-fork.1
ok '[[ "$(watched)" == *"nem futott"* ]]'
github active $((NOW - 55 * H)) v0.1.17 $((NOW - 50 * H)) v0.1.17-fork.1
fresh
ok '[[ "$(watched)" == *"nem futott"* ]]'
# One run GitHub dropped is no news.
github active $((NOW - 31 * H)) v0.1.17 $((NOW - 50 * H)) v0.1.17-fork.1
fresh
ok '[ -z "$(watched)" ]'
# A watch set up just now gives the first daily run its chance.
rm "$WATCH_DIR/since" && fresh
github active 0 v0.1.17 $((NOW - 50 * H)) v0.1.17-fork.1
ok '[ -z "$(watched)" ] && [ -f "$WATCH_DIR/since" ]'
echo $((NOW - 100 * H)) >"$WATCH_DIR/since"
# Behind upstream once the daily run and its build have had their chance, not before.
github active $((NOW - 2 * H)) v0.1.17 $((NOW - 31 * H)) v0.1.16-fork.3
ok '[[ "$(watched)" == *"lemaradt"* ]]'
github active $((NOW - 2 * H)) v0.1.17 $((NOW - 5 * H)) v0.1.16-fork.3
fresh
ok '[ -z "$(watched)" ]'
# GitHub out of reach: a while is normal (offline, asleep), days are not.
watch_facts() { return 1; }
echo $((NOW - 10 * H)) >"$WATCH_DIR/reached"
ok '[ -z "$(watched)" ]'
echo $((NOW - 80 * H)) >"$WATCH_DIR/reached"
ok '[[ "$(watched)" == *"nem éri el"* ]]'

# --- the GitHub Actions plan (fork/ci.sh) -----------------------------------------------------
plan() {
  : >"$WORK/output"
  GITHUB_WORKSPACE=$REPO RUNNER_TEMP=$WORK/runner GITHUB_OUTPUT=$WORK/output UPSTREAM_URL=$UP \
    EVENT=${1:-schedule} FORCE_TAG=${2:-} bash "$ENGINE/ci.sh" plan >/dev/null &&
    grep -v '^main=' "$WORK/output" | tr '\n' ' '
}
mkdir -p "$WORK/runner"
ok '[ "$(plan)" = "mode=backport tag=v0.1.1 version=0.1.1-fork.1 " ]'
# A push to main releases main as it is, even while a newer upstream release waits.
ok '[ "$(plan push)" = "mode=release tag=v0.1.0 version=0.1.0-fork.1 " ]'
ok '[ "$(plan push v0.1.1)" = "mode=backport tag=v0.1.1 version=0.1.1-fork.1 " ]'
ok 'grep -qx "main=$(r rev-parse origin/main)" "$WORK/output"'

# GitHub Actions' backport in a fresh checkout of the fork, which has none of upstream's tags:
# main's base must come from upstream's releases.
FRESH=$WORK/fresh
git clone -q "$ORIGIN" "$FRESH"
cat >"$WORK/vp" <<'EOF'
#!/bin/sh
# Stands in for vite-plus: `vp env exec --node V -- CMD` runs CMD; anything else succeeds.
if [ "$1" = env ]; then shift 5; exec "$@"; fi
exit 0
EOF
chmod +x "$WORK/vp"
mkdir -p "$WORK/runner2"
ci_backport() {
  GITHUB_WORKSPACE=$FRESH RUNNER_TEMP=$WORK/runner2 GITHUB_OUTPUT=$WORK/output2 UPSTREAM_URL=$UP \
    VP=$WORK/vp MAIN_SHA=$(git -C "$FRESH" rev-parse origin/main) TAG=v0.1.1 BUNDLE=$WORK/bundle \
    bash "$ENGINE/ci.sh" backport >/dev/null 2>&1
}
ok '! ci_backport'
ok 'grep -qx "base=v0.1.0" "$WORK/runner2/fork-next/state" && grep -qx "status=conflict" "$WORK/runner2/fork-next/state"'

# The finished backport reaches the push job as a bundle, which a plain checkout of main fetches.
(
  # As in the push job: the bundle holds what the main the backport started from lacks.
  GITHUB_WORKSPACE=$REPO RUNNER_TEMP=$WORK/runner3 MAIN_SHA=$MAIN0
  mkdir -p "$RUNNER_TEMP"
  # shellcheck source=../ci.sh
  . "$ENGINE/ci.sh"
  make_bundle "$STAGED" "$WORK/backport.bundle" >/dev/null 2>&1
)
PUSHER=$WORK/pusher
git clone -q "$ORIGIN" "$PUSHER"
git -C "$PUSHER" checkout -q --detach "$MAIN0"
ok 'git -C "$PUSHER" fetch -q "$WORK/backport.bundle" refs/heads/fork-backport && [ "$(git -C "$PUSHER" rev-parse FETCH_HEAD)" = "$STAGED" ]'
# main moves onto v0.1.1 and is released: nothing to do until main changes again.
r push -q -f origin "$STAGED:refs/heads/main" && r fetch -q origin
r push -q origin "$STAGED:refs/tags/v0.1.1-fork.1"
ok '[ "$(plan)" = "mode=none " ]'
r checkout -q -B main origin/main && r commit -q --allow-empty -m "feat: a new PR (#4)" && r push -q origin main && r fetch -q origin
ok '[ "$(plan)" = "mode=release tag=v0.1.1 version=0.1.1-fork.2 " ]'

echo "$failures failed"
[ "$failures" -eq 0 ]
