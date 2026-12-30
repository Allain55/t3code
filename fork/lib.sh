# shellcheck shell=bash
# The fork's backport engine: puts the fork's commits (main's commits above the upstream release
# main is built on) onto a newer upstream release in a staging worktree, checks the result, and
# leaves it ready to become the new main. Sourced by fork/ci.sh (GitHub Actions, strict: a code
# conflict stops the run) and fork/t3-fork (a person's guided backport).
#
# The caller sets: REPO (the git checkout to read commits from), STAGING_DIR (the worktree to
# build in), STAGING_BRANCH, NEXT (the state directory), VP (the vite-plus binary), ENGINE_DIR
# (this directory), and defines notify.
#
# Errexit does not hold inside a function called from `if`, `||` or `&&`, so every step whose
# failure matters is checked explicitly; `set -e` is only a backstop.

MAIN_REF="origin/main"
UPSTREAM_SLUG="pingdotgg/t3code"
UPSTREAM_URL="${UPSTREAM_URL:-https://github.com/$UPSTREAM_SLUG.git}"
CONTRACT="$ENGINE_DIR/contract.tsv"
FILL="$ENGINE_DIR/i18n/fill.mjs"
CATALOGS="apps/web/src/i18n/translations"
TYPECHECKED_PACKAGES=(packages/contracts packages/shared packages/client-runtime apps/server apps/web)
# The manifests upstream's release build versions (its .github/scripts/set-release-version.cjs).
RELEASE_PACKAGE_FILES=(apps/server/package.json apps/desktop/package.json apps/web/package.json packages/contracts/package.json)
VERSION_SUBJECT="chore(fork): version"
# The staging tree's pinned Node, set by staging_reset or staging_node.
NODE_BIN=""

# --- state ----------------------------------------------------------------------------------
# $NEXT/state: KEY=VALUE lines. status is one of: assembling, conflict, verifying, unverified (a
# guided backport failed the final check), ready, failed, aborted, published. $NEXT/queue:
# commits still to pick, oldest first. $NEXT/skipped: commits a person left out ("sha subject"),
# $NEXT/skipped-files: their conflicting files. $NEXT/run.log: the latest run's output.

state_get() {
  [ -f "$NEXT/state" ] || return 0
  sed -n "s/^$1=//p" "$NEXT/state" | tail -1
}

state_set() {
  mkdir -p "$NEXT" || return 1
  { grep -v "^$1=" "$NEXT/state" 2>/dev/null || true; echo "$1=$2"; } >"$NEXT/state.tmp" &&
    mv "$NEXT/state.tmp" "$NEXT/state"
}

# Replaces a small state file whole: a full disk leaves the old file, not an empty one.
write_file() {
  printf '%s\n' "$2" >"$1.tmp" && mv "$1.tmp" "$1"
}

say() {
  echo "$*"
  echo "$(date '+%F %T') $*" >>"$NEXT/run.log"
}

# Runs a command with its output in the run log only.
logged() {
  "$@" >>"$NEXT/run.log" 2>&1
}

# --- versions -------------------------------------------------------------------------------

# True when version $1 is newer than $2.
newer_than() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -1)" = "$1" ]
}

# Upstream's published stable releases (vX.Y.Z; no drafts, prereleases or nightlies), one per
# line. Upstream pushes a release's tag before its release job runs, and that job can fail, so a
# tag alone is not a release. UPSTREAM_RELEASES (space-separated) stands in for the API in tests.
upstream_release_tags() {
  if [ -n "${UPSTREAM_RELEASES:-}" ]; then
    tr ' ' '\n' <<<"$UPSTREAM_RELEASES"
  else
    # Every page: upstream's nightlies fill a page in about three weeks.
    gh api --paginate "repos/$UPSTREAM_SLUG/releases?per_page=100" \
      -q '.[] | select((.draft | not) and (.prerelease | not)) | .tag_name'
  fi | { grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' || true; }
}

# Fetches upstream's released stable tags into REPO (replacing a tag upstream moved) and prints the
# newest. Reads upstream only. Every command that looks for main's base needs these: a checkout of
# the fork has only the old tags the fork was made with.
fetch_stable_tags() {
  local tags refspecs=() tag
  tags=$(upstream_release_tags | sort -V) || return 1
  [ -n "$tags" ] || return 1
  for tag in $tags; do refspecs+=("+refs/tags/$tag:refs/tags/$tag"); done
  git -C "$REPO" fetch -q --no-tags "$UPSTREAM_URL" "${refspecs[@]}" || return 1
  tail -1 <<<"$tags"
}

# The upstream release $1 (a commit) is built on: the newest stable tag it contains.
base_tag_of() {
  git -C "$REPO" describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-*' "$1"
}

# The PR numbers at the end of a commit subject: "feat: x (#2, #6, backport onto v0.1.16)" -> "2 6".
# Empty without one; a PR mentioned earlier in the subject does not count.
pr_numbers() {
  git -C "$REPO" log -1 --format=%s "$1" |
    sed -nE 's/.*\((#[0-9]+(, #[0-9]+)*)(, backport onto [^)]+)?\)$/\1/p' | tr -d '#,'
}

# How a commit is named to a person: "#4", or its subject when it has no PR number.
commit_label() {
  local prs
  prs=$(pr_numbers "$1")
  if [ -n "$prs" ]; then echo "#${prs// / #}"; else git -C "$REPO" log -1 --format='"%s"' "$1"; fi
}

# Reads "sha subject" lines and drops the fork's version commits: each release gets its own
# (commit_release_version), so one is never ported to the next release.
drop_version_commits() {
  grep -vE "^[0-9a-f]+ chore\(fork\): version " || true
}

# The fork's commits in git range $1 (shas, oldest first), without merges and version commits.
range_commits() {
  git -C "$REPO" log --reverse --no-merges --format='%H %s' "$1" | drop_version_commits | cut -d' ' -f1
}

# Sets the package manifests in checkout $1 to the version of release tag $2 and commits that.
# Upstream's tags still carry the previous version: its release build sets the real one (with the
# same line edit as here), and its main gets it only after the release. So the fork shows the
# release it runs. No commit when the manifests already have it.
commit_release_version() {
  local dir=$1 version=${2#v} file files=()
  for file in "${RELEASE_PACKAGE_FILES[@]}"; do
    [ -f "$dir/$file" ] || continue
    sed -i -E "s/^(  \"version\": \")[^\"]*(\",?)\$/\1$version\2/" "$dir/$file" || return 1
    files+=("$file")
  done
  [ "${#files[@]}" -gt 0 ] || return 0
  git -C "$dir" add -- "${files[@]}" || return 1
  git -C "$dir" diff --cached --quiet && return 0
  git -C "$dir" commit -q --no-verify -m "$VERSION_SUBJECT $version, as the release it is built on" -- "${files[@]}"
}

# The subject line with the backport marker for $2: "(#4)" or "(#4, backport onto vX)" become
# "(#4, backport onto $2)".
backport_message() {
  git -C "$REPO" log -1 --format=%B "$1" |
    sed -E "1s/backport onto v[0-9]+\.[0-9]+\.[0-9]+\)\$/backport onto $2)/; 1s/ \((#[0-9]+(, #[0-9]+)*)\)\$/ (\1, backport onto $2)/"
}

# --- the staging worktree -------------------------------------------------------------------

staging_git() {
  git -C "$STAGING_DIR" -c rerere.enabled=true -c rerere.autoUpdate=true -c merge.conflictStyle=zdiff3 "$@"
}

staging_node() {
  local version
  version=$(sed -n 's/.*"node": *"\([0-9.]*\)".*/\1/p' "$STAGING_DIR/package.json")
  version=${version%%$'\n'*}
  NODE_BIN=$(dirname "$(cd "$STAGING_DIR" && "$VP" env exec --node "$version" -- node -e 'process.stdout.write(process.execPath)')")
  [ -x "$NODE_BIN/node" ]
}

# Runs a command in $STAGING_DIR/$1 with the repo's pinned Node first on PATH. A process it
# leaves running (a test browser) must not hold the caller's lock (fd 7).
in_staging() {
  local dir=$1
  shift
  (cd "$STAGING_DIR/$dir" && PATH="$NODE_BIN:$PATH" "$@" 7>&-)
}

# Puts the staging worktree on $1 (a tag or commit) and installs its dependencies.
staging_reset() {
  if [ ! -d "$STAGING_DIR" ]; then
    git -C "$REPO" worktree add -q --detach "$STAGING_DIR" "$1" || return 1
  fi
  # A run killed mid-git (a reboot) leaves the index locked. Nothing else runs here while the
  # caller's lock is held, and no git step here takes minutes, so a lock file 10 minutes old is
  # stale.
  local lock
  lock=$(cd "$STAGING_DIR" && realpath -m "$(git rev-parse --git-path index.lock)") || return 1
  if [ -n "$(find "$lock" -mmin +10 2>/dev/null)" ]; then rm -f "$lock"; fi
  staging_git cherry-pick --quit >/dev/null 2>&1 || true
  staging_git reset -q --hard || return 1
  staging_git clean -fdq || return 1
  staging_git checkout -q -B "$STAGING_BRANCH" "$1" || return 1
  staging_node || { say "A Node nem indul a(z) $STAGING_DIR mappában."; return 1; }
  say "Függőségek telepítése…"
  logged in_staging . "$VP" i || { say "A függőségek telepítése nem sikerült."; return 1; }
}

commit_touches_catalogs() {
  [ -n "$(git -C "$REPO" diff-tree --no-commit-id --name-only -r "$1" -- "$CATALOGS")" ]
}

# Rebuilds the catalogs for the picked change: the base text plus the keys `gt generate` adds,
# translated from commit $1's own catalogs (fill.mjs). Untranslated keys are logged and listed.
regen_catalogs() {
  staging_git checkout HEAD -- "$CATALOGS" || return 1
  logged in_staging apps/web "$VP" run i18n:generate || return 1
  local out
  out=$(in_staging . node "$FILL" HEAD "$1" 2>&1) || { echo "$out" >>"$NEXT/run.log"; return 1; }
  echo "$out" >>"$NEXT/run.log"
  if [[ $out == *untranslated* ]]; then
    git -C "$REPO" log -1 --format='%h %s' "$1" >>"$NEXT/untranslated"
  fi
  logged in_staging . "$VP" fmt "$STAGING_DIR/$CATALOGS"/*.json
}

# Applies commit $1 to the staging tree without committing. Catalog conflicts resolve themselves
# (the catalogs are rebuilt when the change is committed), and so do conflicts rerere resolved
# before; fails on any other conflict.
staging_pick() {
  if staging_git cherry-pick --no-commit "$1" >>"$NEXT/run.log" 2>&1; then
    return 0
  fi
  local unmerged code
  unmerged=$(git -C "$STAGING_DIR" diff --name-only --diff-filter=U)
  if [ -n "$(git -C "$STAGING_DIR" diff --name-only --diff-filter=U -- "$CATALOGS")" ]; then
    staging_git checkout HEAD -- "$CATALOGS" || return 1
  fi
  code=$(echo "$unmerged" | grep -v "^$CATALOGS/" || true)
  if [ -n "$code" ]; then return 1; fi
  # Nothing unmerged: either rerere resolved it all, or the pick failed before merging anything.
  [ -n "$unmerged" ] || ! git -C "$STAGING_DIR" diff --cached --quiet
}

# Commits the picked change of $1 with its author and a backport message for the target tag.
staging_commit() {
  local commit=$1 tag
  tag=$(state_get tag)
  if commit_touches_catalogs "$commit"; then
    say "  fordítások újragenerálása…"
    regen_catalogs "$commit" || { say "  a fordítások újragenerálása nem sikerült"; return 1; }
  fi
  staging_git add -A || return 1
  if git -C "$STAGING_DIR" diff --cached --quiet HEAD; then
    say "  már benne van a kiadásban"
  else
    backport_message "$commit" "$tag" >"$NEXT/message"
    # -C keeps the author; the amend only rewrites the message of the commit just made.
    staging_git commit -q --no-verify -C "$commit" || { say "  a commit nem sikerült"; return 1; }
    staging_git commit -q --no-verify --amend -F "$NEXT/message" || return 1
  fi
  staging_git cherry-pick --quit >/dev/null 2>&1 || true
  sed -i '1d' "$NEXT/queue"
}

# Leaves out commit $1, noting its conflicting files ($2, comma-separated).
staging_skip() {
  staging_git reset -q --hard || return 1
  staging_git cherry-pick --quit >/dev/null 2>&1 || true
  echo "$1 $(git -C "$REPO" log -1 --format=%s "$1")" >>"$NEXT/skipped" || return 1
  echo "$1 $2" >>"$NEXT/skipped-files" || return 1
  sed -i '1d' "$NEXT/queue"
}

conflicting_code_files() {
  git -C "$STAGING_DIR" diff --name-only --diff-filter=U | { grep -v "^$CATALOGS/" || true; }
}

# Picks the queued commits. A commit whose code conflicts stops the run: strict (GitHub Actions)
# reports it; guided shows it to a person to resolve (t3-fork backport continue).
pick_queue() {
  local mode=$1 commit total position
  total=$(state_get total)
  while commit=$(head -1 "$NEXT/queue" 2>/dev/null) && [ -n "$commit" ]; do
    position=$((total - $(wc -l <"$NEXT/queue") + 1))
    say "[$position/$total] $(git -C "$REPO" log -1 --format='%h %s' "$commit")"
    if staging_pick "$commit"; then
      if ! staging_commit "$commit"; then
        state_set current "$commit"
        state_set status conflict
        # Guided, a person fixes what failed (say, the catalogs) and continues from here.
        [ "$mode" = guided ] && echo "Javítsd, és futtasd: t3-fork backport continue (napló: $NEXT/run.log)"
        return 1
      fi
      continue
    fi
    state_set current "$commit"
    state_set conflict_files "$(conflicting_code_files | paste -sd, -)"
    state_set status conflict
    say "  ütközik: $(state_get conflict_files)"
    [ "$mode" = guided ] && show_conflict "$commit"
    return 1
  done
}

# PR numbers of the skipped commits, separated by spaces.
skipped_prs() {
  [ -s "$NEXT/skipped" ] || return 0
  local sha
  while read -r sha _; do pr_numbers "$sha"; done <"$NEXT/skipped" | tr '\n' ' '
}

# Replays the fork commits of range $1 onto commit $2 in memory and prints the code files each would
# conflict in. A conflicting commit goes on with the fork's side, so the later ones are tried too.
rehearse() {
  local commit commits tree current out files status
  current=$(git -C "$REPO" rev-parse "$2^{commit}") || return 1
  commits=$(range_commits "$1") || return 1
  for commit in $commits; do
    local merge=(git -C "$REPO" merge-tree --write-tree --name-only --no-messages)
    status=0
    out=$("${merge[@]}" --merge-base "$commit^" "$current" "$commit") || status=$?
    [ "$status" -le 1 ] || return 1
    tree=${out%%$'\n'*}
    if [ "$status" -eq 1 ]; then
      files=$(sed 1d <<<"$out" | sort -u | grep -v "^$CATALOGS/" | sed 's/^/    /' || true)
      if [ -n "$files" ]; then
        git -C "$REPO" log -1 --format='  %s' "$commit"
        echo "$files"
      fi
      out=$("${merge[@]}" -X theirs --merge-base "$commit^" "$current" "$commit") || true
      tree=${out%%$'\n'*}
    fi
    current=$(git -C "$REPO" commit-tree "$tree" -p "$current" -m rehearsal) || return 1
  done
}

# --- checks ---------------------------------------------------------------------------------

# How often text $3 is in tree $1's file $2. A directory ($2 ends in /) counts whole, without tests
# and the fork's own files.
contract_uses() {
  local options=()
  [[ $2 == */ ]] && options=(-r --exclude='*.test.*' --exclude-dir=fork --exclude-dir=node_modules)
  { grep -ohF "${options[@]}" -- "$3" "$1/$2" 2>/dev/null || true; } | wc -l
}

# The contract lines of tree $1 whose text is in more or fewer places than their count (the fifth
# column) says. Upstream may use a thing in a new place that this fork's change does not reach yet;
# that needs a look, not a stop. $2: PR numbers to leave out, separated by spaces.
contract_counts() {
  local contract="$1/fork/contract.tsv" skip=" ${2:-} " pr file needle what count uses
  [ -f "$contract" ] || contract=$CONTRACT
  while IFS=$'\t' read -r pr file needle what count; do
    [[ $pr == '#'[0-9]* && $count =~ ^[0-9]+$ && $skip != *" ${pr#\#} "* ]] || continue
    uses=$(contract_uses "$1" "$file" "$needle")
    if [ "$uses" -ne "$count" ]; then
      echo "  megnézendő: $pr $what: \"$needle\" $count helyett $uses helyen ($file)"
    fi
  done <"$contract"
}

# Checks the contract lines in tree $1, the tree's own fork/contract.tsv (a backport that moves an
# integration point moves its line too), or the engine's where the tree has none. $2: PR numbers
# to leave out; $3: when set, the only PR numbers to check (both separated by spaces). Prints the
# broken lines; fails when there are any.
contract_check() {
  local dir=$1 skip=" ${2:-} " only=" ${3:-} " pr file needle what broken=0
  local contract="$dir/fork/contract.tsv"
  [ -f "$contract" ] || contract=$CONTRACT
  while IFS=$'\t' read -r pr file needle what _; do
    case "$pr" in '#'[0-9]*) ;; *) continue ;; esac
    [[ $skip == *" ${pr#\#} "* ]] && continue
    [ "$only" != "  " ] && [[ $only != *" ${pr#\#} "* ]] && continue
    if [ "$(contract_uses "$dir" "$file" "$needle")" -eq 0 ]; then
      echo "  $pr $what: nincs meg ez a szöveg: \"$needle\" ($file)"
      broken=1
    fi
  done <"$contract"
  return "$broken"
}

# The errors in typecheck log $1 of package $2 that the package answers for, with repo paths. A
# package's check also reads the files it imports from other packages, under its own options (an
# older lib, say): a file inside another checked package is that package's to answer for, any
# other file (its own, or one no checked package covers) is this one's. One process reads the
# whole log, so no error is lost to a closed pipe.
package_errors() {
  awk -v package="$2" -v checked="${TYPECHECKED_PACKAGES[*]}" '
    /error TS/ {
      path = $0
      sub(/\(.*/, "", path)
      rest = substr($0, length(path) + 1)
      n = split(package "/" path, parts, "/")
      depth = 0
      for (i = 1; i <= n; i++) {
        if (parts[i] == "..") { if (depth > 0) depth-- }
        else if (parts[i] != "." && parts[i] != "") stack[++depth] = parts[i]
      }
      file = stack[1]
      for (i = 2; i <= depth; i++) file = file "/" stack[i]
      count = split(checked, others, " ")
      own = 1
      for (k = 1; k <= count; k++) {
        if (others[k] != package && index(file, others[k] "/") == 1) own = 0
      }
      if (own) print file rest
    }' "$1"
}

# Typechecks the packages in parallel. An error in a shared package shows once, with its path
# from the repo root, however many packages report it.
typecheck_staging() {
  local package log pids=() failed=() i=0
  for package in "${TYPECHECKED_PACKAGES[@]}"; do
    in_staging "$package" ../../node_modules/.bin/effect-tsgo tsrs --noEmit >"$NEXT/typecheck-${package//\//-}.log" 2>&1 &
    pids+=($!)
  done
  # A package fails on the errors it answers for (package_errors), or on a failed run with no
  # error at all (a crash).
  for package in "${TYPECHECKED_PACKAGES[@]}"; do
    log="$NEXT/typecheck-${package//\//-}.log"
    if ! wait "${pids[$i]}" &&
      { ! grep -q "error TS" "$log" || [ -n "$(package_errors "$log" "$package")" ]; }; then
      failed+=("$package")
    fi
    i=$((i + 1))
  done
  [ "${#failed[@]}" -eq 0 ] && return 0
  say "  typecheck hiba: ${failed[*]} (naplók: $NEXT/typecheck-*.log)"
  for package in "${failed[@]}"; do
    package_errors "$NEXT/typecheck-${package//\//-}.log" "$package"
  done | awk '!seen[$0]++' | head -8 | cut -c1-240 | sed 's/^/    /' || true
  return 1
}

# Runs the given test files (paths from the repo root), grouped by package and, for the web app,
# by vitest project. A failing test gets one retry, for the few timing-sensitive browser tests.
run_tests() {
  local -A groups=()
  local file package project rest key failed=0
  for file in "$@"; do
    [ -f "$STAGING_DIR/$file" ] || continue
    case "$file" in
      apps/*/*) rest=${file#apps/}; package="apps/${rest%%/*}" ;;
      packages/*/*) rest=${file#packages/}; package="packages/${rest%%/*}" ;;
      *) continue ;;
    esac
    project=""
    if [ "$package" = apps/web ]; then
      case "$file" in *.browser.test.*) project=browser ;; *) project=unit ;; esac
    fi
    key="$package|$project"
    groups[$key]+=" ${file#"$package"/}"
  done
  for key in "${!groups[@]}"; do
    package=${key%%|*}
    project=${key#*|}
    local args=(test run --retry 1)
    [ -n "$project" ] && args+=(--project "$project")
    [ "$package" = packages/contracts ] && args+=(--config ../../vite.config.ts --dir .)
    # shellcheck disable=SC2086 # the file list is space-separated paths without spaces
    if ! in_staging "$package" "$VP" "${args[@]}" ${groups[$key]} >>"$NEXT/run.log" 2>&1; then
      say "  bukó tesztek: $package ${project:+($project)}"
      failed=1
    fi
  done
  return "$failed"
}

# The fork's test files: every test file the fork's commits add or change.
fork_test_files() {
  git -C "$STAGING_DIR" diff --name-only --diff-filter=AM "$(state_get tag)" HEAD -- '*.test.ts' '*.test.tsx'
}

# Typecheck, contract, the fork's tests, i18n check and the production build of the staging tree.
verify_staging() {
  local failed=0 tests changed
  say "Ellenőrzés: typecheck…"
  typecheck_staging || failed=1
  say "Ellenőrzés: fork-szerződés…"
  contract_check "$STAGING_DIR" "$(skipped_prs)" | tee -a "$NEXT/run.log" || failed=1
  contract_counts "$STAGING_DIR" "$(skipped_prs)" | tee -a "$NEXT/run.log"
  say "Ellenőrzés: a fork tesztjei…"
  mapfile -t tests < <(fork_test_files)
  run_tests "${tests[@]}" || failed=1
  say "Ellenőrzés: fordítások…"
  logged in_staging . "$VP" run i18n:check || { say "  az i18n ellenőrzés hibát jelzett"; failed=1; }
  say "Ellenőrzés: production build…"
  logged in_staging apps/web "$VP" build || { say "  a build nem sikerült"; failed=1; }
  mapfile -t changed < <(git -C "$STAGING_DIR" diff --name-only --diff-filter=AM "$(state_get tag)" HEAD -- '*.ts' '*.tsx')
  if [ "${#changed[@]}" -gt 0 ] && ! logged in_staging . node scripts/lint-staged.ts "${changed[@]}"; then
    say "  (figyelmeztetés: a lint hibát jelzett, napló: $NEXT/run.log)"
  fi
  return "$failed"
}

# --- a backport run -------------------------------------------------------------------------

# Sets up a backport of main's fork commits onto tag $1 in the staging worktree.
staging_start() {
  local tag=$1 main base commits
  mkdir -p "$NEXT"
  : >"$NEXT/run.log"
  rm -rf "$NEXT/skipped" "$NEXT/skipped-files" "$NEXT/untranslated" "$NEXT/queue" "$NEXT/state" \
    "$NEXT/message" "$NEXT/context" "$NEXT"/typecheck-*.log
  main=$(git -C "$REPO" rev-parse "$MAIN_REF") || { say "A main nem olvasható."; return 1; }
  base=$(base_tag_of "$main") || { say "Nem találom, melyik kiadásra épül a main."; return 1; }
  if newer_than "$base" "$tag"; then
    say "A main már a(z) $base kiadásra épül, ami újabb a(z) $tag kiadásnál."
    return 1
  fi
  commits=$(range_commits "$base..$main") || { say "A fork commitjai nem olvashatók."; return 1; }
  state_set tag "$tag"
  state_set base "$base"
  state_set main "$main"
  state_set started_at "$(date '+%F %T')"
  state_set status assembling
  staging_reset "$tag" || return 1
  if [ -n "$commits" ]; then echo "$commits" >"$NEXT/queue"; else : >"$NEXT/queue"; fi
  state_set total "$(grep -c . "$NEXT/queue" || true)"
}

# After the commits: the version commit and the checks. $1: guided when a person runs the
# backport; a failed check then waits for their fix (status unverified).
staging_finish() {
  local mode=${1:-strict} tag versioned=true
  tag=$(state_get tag)
  if ! commit_release_version "$STAGING_DIR" "$tag" >>"$NEXT/run.log" 2>&1; then
    say "A verziószám beállítása nem sikerült (napló: $NEXT/run.log)."
    versioned=false
  fi
  state_set head "$(git -C "$STAGING_DIR" rev-parse HEAD)"
  state_set status verifying
  if ! $versioned || ! verify_staging; then
    if [ "$mode" = guided ]; then
      state_set status unverified
      say "A végső ellenőrzés elbukott (fent, és: $NEXT/run.log). Javítsd a $STAGING_DIR mappában (új commit vagy a meglévők javítása), majd: t3-fork backport continue"
      return 1
    fi
    state_set status failed
    return 1
  fi
  state_set status ready
  state_set finished_at "$(date '+%F %T')"
}

# Shows a person what to resolve for commit $1, and from a terminal opens VS Code's 3-way merge
# editor on each conflicting file.
show_conflict() {
  local commit=$1 base tag file files
  base=$(state_get base)
  tag=$(state_get tag)
  mapfile -t files < <(conflicting_code_files)
  rm -rf "$NEXT/context"
  mkdir -p "$NEXT/context"
  echo
  echo "Ütközés: $(git -C "$REPO" log -1 --format='%h %s' "$commit")"
  echo "Mappa:   $STAGING_DIR"
  echo
  for file in "${files[@]}"; do
    local slug=${file//\//_}
    {
      echo "# $file"
      echo
      echo "## Amit a fork commit ebben a fájlban változtatott"
      echo
      git -C "$REPO" show --format= "$commit" -- "$file"
      echo
      echo "## Upstream commitok $base..$tag, amelyek ezt a fájlt érintik"
      echo
      git -C "$REPO" log --oneline "$base..$tag" -- "$file"
      echo
      echo "## Az upstream teljes változása $base..$tag ebben a fájlban"
      echo
      git -C "$REPO" diff "$base" "$tag" -- "$file"
    } >"$NEXT/context/$slug.md"
    echo "  $file"
    echo "      a fork változtatása és az upstreamé: $NEXT/context/$slug.md"
  done
  echo
  echo "Oldd fel a jelölőket: <<<<<<< az upstream mostani változata, ||||||| a közös ős,"
  echo "======= után a fork commitjáé, >>>>>>> a vége."
  echo "Majd: t3-fork backport continue   (kihagyás: t3-fork backport skip, leállítás: t3-fork backport abort)"
  if [ -t 1 ] && command -v code >/dev/null; then
    for file in "${files[@]}"; do
      local slug=${file//\//_} ours="$NEXT/context/${file//\//_}.upstream" theirs="$NEXT/context/${file//\//_}.fork" ancestor="$NEXT/context/${file//\//_}.base"
      if git -C "$STAGING_DIR" show "HEAD:$file" >"$ours" 2>/dev/null &&
        git -C "$REPO" show "$commit:$file" >"$theirs" 2>/dev/null &&
        git -C "$REPO" show "$commit^:$file" >"$ancestor" 2>/dev/null; then
        # The editor must not keep the caller's lock (fd 7) after this command ends.
        code --merge "$ours" "$theirs" "$ancestor" "$STAGING_DIR/$file" >/dev/null 2>&1 7>&- || true
      else
        code -r "$STAGING_DIR/$file" >/dev/null 2>&1 7>&- || true
      fi
    done
  fi
}

# Checks a resolved commit before it is committed: no markers left in any changed file,
# formatting, typecheck, the commit's contract lines and its own tests.
check_resolved() {
  local commit=$1 file prs marked=() unmerged changed tests
  if [ -n "$(git -C "$STAGING_DIR" diff --name-only --diff-filter=U -- "$CATALOGS")" ]; then
    staging_git checkout HEAD -- "$CATALOGS" || return 1
  fi
  mapfile -t unmerged < <(git -C "$STAGING_DIR" diff --name-only --diff-filter=U)
  mapfile -t changed < <(git -C "$STAGING_DIR" diff --name-only HEAD | { grep -v "^$CATALOGS/" || true; })
  for file in "${changed[@]}"; do
    if [ -f "$STAGING_DIR/$file" ] && grep -qE '^(<<<<<<<|\|\|\|\|\|\|\||>>>>>>>)( |$)' "$STAGING_DIR/$file"; then
      marked+=("$file")
    fi
  done
  if [ "${#marked[@]}" -gt 0 ]; then
    echo "Még ütközésjelölők vannak itt:"
    printf '  %s\n' "${marked[@]}"
    return 1
  fi
  if [ "${#unmerged[@]}" -gt 0 ]; then staging_git add -- "${unmerged[@]}" || return 1; fi
  mapfile -t changed < <(git -C "$STAGING_DIR" diff --name-only HEAD -- '*.ts' '*.tsx' '*.css' | { grep -v "^$CATALOGS/" || true; })
  if [ "${#changed[@]}" -gt 0 ]; then
    say "Formázás…"
    logged in_staging . "$VP" fmt "${changed[@]}" || true
  fi
  say "Typecheck…"
  typecheck_staging || return 1
  prs=$(pr_numbers "$commit")
  if [ -n "$prs" ]; then
    say "Fork-szerződés ($(commit_label "$commit"))…"
    contract_check "$STAGING_DIR" "" "$prs" || return 1
  fi
  mapfile -t tests < <(git -C "$REPO" diff-tree --no-commit-id --name-only -r "$commit" -- '*.test.ts' '*.test.tsx')
  if [ "${#tests[@]}" -gt 0 ]; then
    say "A commit tesztjei…"
    run_tests "${tests[@]}" || return 1
  fi
}
