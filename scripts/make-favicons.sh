#!/usr/bin/env bash
#
# Makes the favicons from the toaster mark:
#   public/favicon.ico              16, 32 and 48 px in one ICO
#   public/icons/favicon-16.png     16 x 16
#   public/icons/favicon-32.png     32 x 32
#
# Needs ImageMagick 7 (`magick`; `brew install imagemagick`). Its own SVG
# renderer is enough for this mark, so librsvg and Inkscape are not needed.
#
# Run it from anywhere after the mark changes, then commit the files it writes:
#   scripts/make-favicons.sh
#
# The app's other icons (icon-192, icon-512, the maskable one and the Apple
# touch icon) are not made here.

set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
source_svg="$root/docs/design/system/assets/Logos/lwtv-toaster.svg"

if ! command -v magick >/dev/null 2>&1; then
    echo "make-favicons: needs ImageMagick 7 (magick). Try: brew install imagemagick" >&2
    exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# One large square master: rendered big so the small sizes are scaled down,
# never up; trimmed to the mark so it fills the tiny tab icon; then centered
# on a transparent square, since the mark is taller than it is wide.
magick -background none -density 384 "$source_svg" \
    -trim +repage \
    -gravity center -extent '%[fx:max(w,h)]x%[fx:max(w,h)]' \
    -resize 512x512 \
    "$work/master.png"

# No timestamps or other metadata, so running it again with the same mark
# gives the same bytes and git sees no change.
strip=(-depth 8 -strip -define png:exclude-chunks=date,time)

for size in 16 32; do
    magick "$work/master.png" -resize "${size}x${size}" "${strip[@]}" \
        "$root/public/icons/favicon-${size}.png"
done

magick "$work/master.png" "${strip[@]}" -define icon:auto-resize=48,32,16 \
    "$root/public/favicon.ico"

echo "make-favicons: wrote public/favicon.ico, public/icons/favicon-16.png and public/icons/favicon-32.png"
