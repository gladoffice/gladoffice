#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Before a deploy: puts back the files that windows of earlier releases still ask for
# (docs/RELEASE.md, Files of earlier releases). An open window, and a returning visitor whose
# service worker still answers with its own release, load their release's hashed files on use.
# Usage, where the deployed folders are, with GH_TOKEN and GH_REPO set:
#   bash tools/ci/keep-earlier-releases.sh <tag being deployed>
# From each of the ten newest other releases that went live (only those have a web manifest):
# dist/assets/, from the archive on the release or, without one, from the live site; from the
# newest alone, the content pages. Every file is checked against that release's attested
# manifest. Nothing is uploaded yet when this runs, so a file with other content, or an archive
# that lacks one, stops the deploy and the live site stays as it is.
set -euo pipefail
export current=$1
repo=${GITHUB_REPOSITORY:-$GH_REPO}
manifest=gladoffice-web-manifest.txt
archive=gladoffice-web-assets.tar.gz
kept=0
# a failed lookup stops the job (set -e on each assignment): read as "no earlier release", it
# would drop the live release's files
tags=$(gh release list --limit 60 --json tagName --jq '[.[].tagName | select(startswith("v") and . != env.current)] | .[]')
for tag in $tags; do
  [ "$kept" -lt 10 ] || break
  assets=$(gh release view "$tag" --json assets --jq '.assets[].name')
  grep -qx "$manifest" <<< "$assets" || continue
  kept=$((kept + 1))
  from=earlier/$tag
  mkdir -p "$from"
  gh release download "$tag" --pattern "$manifest" --dir "$from" --clobber
  gh attestation verify "$from/$manifest" --repo "$repo" \
    --signer-workflow "$repo/.github/workflows/release-web.yml" --source-ref "refs/tags/$tag"
  if [ "$kept" = 1 ]; then
    echo "the live build is $tag"
    node tools/release-manifest.mjs --carry-over "$from/$manifest" --folder dist-usercontent
  fi
  echo "files of $tag:"
  source=()
  if grep -qx "$archive" <<< "$assets"; then
    gh release download "$tag" --pattern "$archive" --dir "$from" --clobber
    tar -xzf "$from/$archive" -C "$from" dist/assets
    source=(--from "$from")
  fi
  node tools/release-manifest.mjs --carry-over "$from/$manifest" --folder dist --under assets/ \
    "${source[@]}" | tee "$from/kept.log"
  # not a stop: a file nobody has any more would hold up every later release
  gone=$(grep -c '^NOT ON THE SITE' "$from/kept.log" || true)
  [ "$gone" = 0 ] || echo "::warning::$gone files of $tag are gone: its open windows cannot load them"
done
[ "$kept" -gt 0 ] || echo "no earlier release with a web manifest: nothing to keep"
files=$(find dist -type f | wc -l)
if [ "$files" -gt 99000 ]; then
  echo "::error::dist has $files files with those of earlier releases, over the 99,000 of its Worker"
  exit 1
fi
# what the app's Worker now serves, for the check after the deploy
node tools/release-manifest.mjs --out gladoffice-kept-manifest.txt dist
