#!/usr/bin/env bash
# GitHub Actions' side of the fork's releases (.github/workflows/fork-release.yml).
#
#   fork/ci.sh plan       decide what this run does; writes mode, tag, version and main (the
#                         commit every later job works from) to GITHUB_OUTPUT
#   fork/ci.sh backport   put main's ($MAIN_SHA) fork commits onto the release $TAG and check
#                         them; writes head to GITHUB_OUTPUT and the new commits to $BUNDLE
#   fork/ci.sh verify     check the checked-out main as it is (a merged PR, a person's backport)
#   fork/ci.sh report     a Markdown summary of a failed backport, for the run's page
#   fork/ci.sh notes VER  the release notes of version VER (built from HEAD)
#   fork/ci.sh disable-workflows   disable every workflow but this one (upstream's, inherited)
#
# mode: backport (a scheduled or manual run, and upstream has published a newer stable release
# than main is built on), release (main changed since the fork's latest release on its base; a
# push to main always takes this, so a merged PR is released while a newer upstream release still
# waits for a hand with its conflict), or none.
set -euo pipefail

ENGINE_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO="${GITHUB_WORKSPACE:?}"
STAGING_DIR="${RUNNER_TEMP:?}/stage"
STAGING_BRANCH="fork-stage"
NEXT="$RUNNER_TEMP/fork-next"
VP=${VP:-$(command -v vp || echo vp)}

notify() {
  echo "::notice::$1"
}

# shellcheck source=lib.sh
. "$ENGINE_DIR/lib.sh"

mkdir -p "$NEXT"
touch "$NEXT/run.log"

output() {
  echo "$1=$2" >>"${GITHUB_OUTPUT:-/dev/stdout}"
}

# The highest N among the fork's releases vX.Y.Z-fork.N for base $1; 0 without one. Fails when
# the fork's tags cannot be read, rather than numbering a release that may exist already.
fork_release_number() {
  local tags
  tags=$(git -C "$REPO" ls-remote --tags --refs origin "refs/tags/$1-fork.*") || return 1
  sed -n "s|.*refs/tags/$1-fork\.\([0-9]*\)$|\1|p" <<<"$tags" | sort -n | tail -1 | grep . || echo 0
}

cmd_plan() {
  local newest main base number released tag=${FORCE_TAG:-}
  newest=$(fetch_stable_tags) || { echo "Upstream's releases cannot be read." >&2; return 1; }
  main=$(git -C "$REPO" rev-parse "$MAIN_REF")
  base=$(base_tag_of "$main")
  echo "main $main on $base; newest upstream release $newest; event ${EVENT:-}"
  output main "$main"
  if [ -z "$tag" ] && [ "${EVENT:-}" != push ] && newer_than "$newest" "$base"; then tag=$newest; fi
  if [ -n "$tag" ]; then
    number=$(fork_release_number "$tag")
    output mode backport
    output tag "$tag"
    output version "${tag#v}-fork.$((number + 1))"
    return
  fi
  number=$(fork_release_number "$base")
  released=""
  if [ "$number" -gt 0 ]; then
    released=$(git -C "$REPO" ls-remote --tags --refs origin "refs/tags/$base-fork.$number" | cut -f1)
  fi
  if [ "$released" = "$main" ]; then
    echo "$base-fork.$number is main already; nothing to do."
    output mode none
    return
  fi
  output mode release
  output tag "$base"
  output version "${base#v}-fork.$((number + 1))"
}

# The browser tests' Chromium, for the Playwright version tree $1 installs.
install_browsers() {
  [ -x "$1/apps/web/node_modules/.bin/playwright" ] || return 0
  (cd "$1/apps/web" && PATH="$NODE_BIN:$PATH" node_modules/.bin/playwright install --with-deps --only-shell chromium) >>"$NEXT/run.log" 2>&1
}

cmd_backport() {
  local tag=${TAG:?} head
  MAIN_REF=${MAIN_SHA:?}
  fetch_stable_tags >/dev/null || { say "Az upstream kiadásai nem olvashatók."; return 1; }
  staging_start "$tag" || return 1
  install_browsers "$STAGING_DIR" || { say "A Chromium telepítése nem sikerült."; return 1; }
  pick_queue strict || return 1
  staging_finish strict || return 1
  head=$(state_get head)
  make_bundle "$head" "${BUNDLE:?}" >>"$NEXT/run.log" 2>&1 || { say "A backport nem csomagolható."; return 1; }
  output head "$head"
}

# The push job has no dependencies installed and no code run, only the deploy key: it gets the
# commits main lacks up to $1 as bundle $2, under the branch fork-backport (a bundle carries refs,
# not bare commits).
make_bundle() {
  git -C "$REPO" update-ref refs/heads/fork-backport "$1" || return 1
  git -C "$REPO" bundle create "$2" refs/heads/fork-backport "^$MAIN_SHA"
}

# Checks the checked-out main in place: the workspace is the tree, its base release the range of
# fork commits.
cmd_verify() {
  local base
  STAGING_DIR=$REPO
  fetch_stable_tags >/dev/null || { say "Az upstream kiadásai nem olvashatók."; return 1; }
  base=$(base_tag_of HEAD) || { say "Nem találom, melyik kiadásra épül a main."; return 1; }
  state_set tag "$base"
  staging_node || return 1
  install_browsers "$STAGING_DIR" || { say "A Chromium telepítése nem sikerült."; return 1; }
  verify_staging
}

cmd_report() {
  local status tag
  status=$(state_get status)
  tag=$(state_get tag)
  echo "## A fork backportja a(z) $tag kiadásra elakadt"
  echo
  if [ "$status" = conflict ]; then
    echo "Ütközik: \`$(git -C "$REPO" log -1 --format='%h %s' "$(state_get current)")\`"
    echo
    echo "Ütköző fájlok: \`$(state_get conflict_files)\`"
  else
    echo "Az ellenőrzés bukott el (állapot: \`${status:-?}\`). A napló vége:"
    echo
    echo '```'
    tail -40 "$NEXT/run.log"
    echo '```'
  fi
  echo
  echo "A main és a telepített appok a régi kiadáson maradnak. Feloldás a gépeden:"
  echo
  echo '```'
  echo "t3-fork backport start $tag"
  echo "t3-fork backport continue    # minden ütközés feloldása után"
  echo "t3-fork publish"
  echo '```'
}

cmd_notes() {
  local version=${1:?} base counts
  fetch_stable_tags >/dev/null
  base=$(base_tag_of HEAD)
  echo "A T3 Code $base upstream kiadása, rajta a fork commitjai:"
  echo
  git -C "$REPO" log --reverse --no-merges --format='%H %s' "$base..HEAD" | drop_version_commits | cut -d' ' -f2- | sed 's/^/- /'
  echo
  counts=$(contract_counts "$REPO")
  if [ -n "$counts" ]; then
    echo "A szerződésben (fork/contract.tsv) rögzítettől eltérő helyek. Ha az upstream új helyen is használja, ott a fork funkciója még hiányozhat:"
    echo
    sed 's/^  megnézendő: /- /' <<<"$counts"
    echo
  fi
  echo "Telepítés: Windowson a \`.exe\` (aláíratlan: SmartScreen → További információ → Futtatás mindenképp), Ubuntun \`sudo apt install ./<a .deb fájl>\`. Utána az app innen frissül magától."
}

# Upstream's workflows came with the fork and come with every new release; none of them is meant
# to run here.
cmd_disable_workflows() {
  gh workflow list --repo "${GITHUB_REPOSITORY:?}" --all --json id,path,state \
    -q '.[] | select(.state == "active" and .path != ".github/workflows/fork-release.yml") | .id' |
    while read -r id; do gh workflow disable "$id" --repo "$GITHUB_REPOSITORY"; done
}

main() {
  case "${1:-}" in
    plan) cmd_plan ;;
    disable-workflows) cmd_disable_workflows ;;
    backport) cmd_backport ;;
    verify) cmd_verify ;;
    report) cmd_report ;;
    notes) shift; cmd_notes "$@" ;;
    *)
      echo "usage: fork/ci.sh plan | backport | verify | report | notes VERSION | disable-workflows" >&2
      exit 2
      ;;
  esac
}

# The tests source this file for its functions.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
