#!/bin/zsh
# usage: scripts/sync-assets.sh   (HARDWARE_RENDERS overrides the source checkout)
set -euo pipefail
here=${0:A:h}
www=${here:h}
hr=${HARDWARE_RENDERS:-$here/../../hardware-renders}
tmp=$(mktemp -d)
trap 'rm -rf $tmp' EXIT

diagrams=(
  courtyard-app courtyard-mobile-app/diagrams/iso-pack.svg
  courtyard-slab courtyard-mobile-app/diagrams/iso-slab.svg
  national-2026 courtyard-activation-display/diagrams/iso.svg
  light-stage google-relightables-light-stage/diagrams/iso-monitor.svg
  nest-hub-aqi google-nest-hub/diagrams/iso.svg
  gem essential-gem/diagrams/iso.svg
)
for slug src in $diagrams; do
  node $here/minify-svg.mjs $hr/$src $www/src/assets/diagrams/$slug.svg
done

for f in $hr/icons/*.svg; do
  sed -E '1s/^<svg xmlns="[^"]*" (viewBox="[^"]*") width="[^"]*" height="[^"]*"/<svg \1/' $f > $www/src/assets/icons/${f:t}
done

lit=$hr/google-relightables-light-stage/out/monitor_hero
screen=($(node -e '
  const q = JSON.parse(require("fs").readFileSync(process.argv[1])).screen;
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
  const x = Math.floor(Math.min(...xs)) - 2, y = Math.floor(Math.min(...ys)) - 2;
  console.log(x, y, Math.ceil(Math.max(...xs)) + 2 - x, Math.ceil(Math.max(...ys)) + 2 - y);
' $lit/layers.json))
vips crop $lit/front_monitor_stage.png $tmp/screen.v $screen
vips insert $lit/front_monitor_stage_cutout.png $tmp/screen.v $tmp/stage.v $screen[1] $screen[2]

heroes=(
  courtyard-app $hr/courtyard-slab-pack/out/front_rip.png
  courtyard-slab $hr/psa-graded-card-slab/out/front.png
  national-2026 $hr/courtyard-activation-display/out/final/front.png
  light-stage $tmp/stage.v
  nest-hub-aqi $hr/google-nest-hub/out/final/headon_aqi.png
  gem $hr/essential-gem/out/final/headon_black.png
)
mkdir -p $www/public/renders
sizes=()
for slug src in $heroes; do
  vips extract_band $src $tmp/alpha.v 3
  box=($(vips find_trim $tmp/alpha.v --background 0 --threshold 0))
  vips crop $src $tmp/$slug.v $((box[1] - 8)) $((box[2] - 8)) $((box[3] + 16)) $((box[4] + 16))
  for size limit in 800 40000 1600 120000; do
    out=$www/public/renders/$slug-$size.webp
    vips thumbnail $tmp/$slug.v $tmp/$slug-$size.v $size --height $size --size down
    for q in 88 85 82 80 75 70; do
      vips webpsave $tmp/$slug-$size.v $out --Q $q --alpha-q $q --smart-subsample --effort 6 --strip
      (( $(wc -c < $out) <= limit )) && break
    done
    sizes+=($slug $size $(vipsheader -f width $out) $(vipsheader -f height $out))
  done
done

cp $hr/essential-gem/renders/final/transition_crossfade_spritesheet.webp $www/public/renders/gem-transition.webp
sheet=$www/public/renders/gem-transition.webp

vips thumbnail $hr/mockups/head/head.png $tmp/head.v 112
vips webpsave $tmp/head.v $www/public/head.webp --Q 80 --smart-subsample --effort 6 --strip
cp $hr/icons/thought.webp $www/public/thought.webp

node -e '
  const [file, sheetW, sheetH, ...rows] = process.argv.slice(1);
  const out = {};
  for (let i = 0; i < rows.length; i += 4) {
    const [slug, size, width, height] = rows.slice(i, i + 4);
    (out[slug] ??= []).push({ src: `/renders/${slug}-${size}.webp`, width: +width, height: +height });
  }
  out["gem-transition"] = { src: "/renders/gem-transition.webp", width: +sheetW, height: +sheetH, cols: 4, rows: 4, frames: 16, transparent: false };
  require("fs").writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
' $www/src/data/renders.json $(vipsheader -f width $sheet) $(vipsheader -f height $sheet) $sizes
