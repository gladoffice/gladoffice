#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
#
# Set up the cut-out tool (IMAGES.md, Cut-outs): a Python venv with rembg (CPU) and the
# weights of one model, then print the two lines to export.
#
#   tools/images/cutout-setup.sh [<dir>] [--model birefnet-general|birefnet-general-lite|isnet-general-use]
#
# <dir> defaults to $XDG_CACHE_HOME/gladoffice-cutout (else ~/.cache/gladoffice-cutout); the
# venv goes to <dir>/venv, the weights to <dir>/models (U2NET_HOME). PYTHON names the Python
# to build the venv from (3.11 or later; default python3). Running it again is cheap: what is
# there is kept. Exits non-zero when cut-outs cannot run here (no network, no venv module).

set -u

models="birefnet-general birefnet-general-lite isnet-general-use"
model=birefnet-general
dir=""
while [ $# -gt 0 ]; do
  case "$1" in
    --model)
      model="${2:-}"
      shift 2 || shift
      ;;
    --model=*)
      model="${1#--model=}"
      shift
      ;;
    -h | --help)
      sed -n '4,12p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      echo "unknown option $1" >&2
      exit 2
      ;;
    *)
      dir="$1"
      shift
      ;;
  esac
done
if [ -z "$model" ]; then
  echo "--model needs one of: $models" >&2
  exit 2
fi
case " $models " in
  *" $model "*) ;;
  *)
    echo "unknown cut-out model \"$model\"; use one of: $models" >&2
    exit 2
    ;;
esac
dir="${dir:-${XDG_CACHE_HOME:-$HOME/.cache}/gladoffice-cutout}"

fail() {
  echo "" >&2
  echo "FAILED: $1" >&2
  echo "Cut-outs cannot run here. Use the other fallbacks (IMAGES.md, Cut-outs): 1) generate" >&2
  echo "the object on a transparent ground if the image tool can, else 3) list the picture in" >&2
  echo "the delivery report for the owner to cut out." >&2
  exit 1
}

python="${PYTHON:-python3}"
"$python" -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null ||
  fail "needs Python 3.11 or later (found: $("$python" --version 2>&1)); set PYTHON to one"

mkdir -p "$dir/models" || fail "cannot create $dir"
dir="$(cd "$dir" && pwd)"
if [ ! -d "$dir/venv" ]; then
  "$python" -m venv "$dir/venv" || fail "cannot create a venv (python3 -m venv)"
fi
# the venv's interpreter: bin/ on Linux and macOS, Scripts/ on Windows
venv_python="$dir/venv/bin/python"
[ -x "$venv_python" ] || venv_python="$dir/venv/Scripts/python.exe"
[ -x "$venv_python" ] || fail "no Python in $dir/venv"

echo "installing rembg (CPU) and scipy into $dir/venv ..."
"$venv_python" -m pip install --disable-pip-version-check --quiet "rembg[cpu]==2.0.85" scipy ||
  fail "pip could not install rembg (offline?)"

echo "downloading the $model weights into $dir/models (once) ..."
U2NET_HOME="$dir/models" OMP_NUM_THREADS="${OMP_NUM_THREADS:-3}" "$venv_python" -I -c '
import sys
from PIL import Image
from rembg import new_session, remove
session = new_session(sys.argv[1])
remove(Image.new("RGB", (64, 64), (200, 60, 40)), session=session, only_mask=True)
' "$model" || fail "could not download or run the $model model (offline?)"

"$venv_python" -I -c 'import numpy, PIL; print("check: numpy", numpy.__version__, "and Pillow", PIL.__version__, "import")' ||
  fail "numpy and Pillow do not import"

echo ""
echo "ready. Export these two lines, then run tools/images/cutout.mjs --model $model:"
echo "export GLADOFFICE_CUTOUT_PYTHON=\"$venv_python\""
echo "export U2NET_HOME=\"$dir/models\""
