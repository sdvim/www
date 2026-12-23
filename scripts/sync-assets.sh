#!/bin/zsh
# usage: scripts/sync-assets.sh   (HARDWARE_RENDERS overrides the source checkout)
set -euo pipefail
here=${0:A:h}
www=${here:h}
hr=${HARDWARE_RENDERS:-$here/../../hardware-renders}
tmp=$(mktemp -d)
trap 'rm -rf $tmp' EXIT

for f in $hr/icons/*.svg; do
  sed -E '1s/^<svg xmlns="[^"]*" (viewBox="[^"]*") width="[^"]*" height="[^"]*"/<svg \1/' $f > $www/src/assets/icons/${f:t}
done

heroes=(
  courtyard-app $hr/courtyard-slab-pack/out/front_rip.png
  courtyard-slab $hr/psa-graded-card-slab/out/front.png
  national-2026 $hr/courtyard-activation-display/out/final/front.png
  light-stage $hr/google-relightables-light-stage/out/transition/hero.png
  nest-hub-aqi $hr/google-nest-hub/out/final/headon_aqi.png
  look-and-talk $hr/google-nest-hub-max/out/final/headon_look_and_talk.png
  gem $hr/essential-gem/out/final/headon_black.png
)
typeset -A dark=(
  light-stage $hr/google-relightables-light-stage/out/transition_dark/hero.png
  nest-hub-aqi $hr/google-nest-hub/out/final/headon_aqi_dark.png
  look-and-talk $hr/google-nest-hub-max/out/final/headon_look_and_talk_dark.png
  gem $hr/essential-gem/out/final/headon_dark.png
)
mkdir -p $www/public/renders
sizes=()
for slug src in $heroes; do
  vips extract_band $src $tmp/alpha.v 3
  box=($(vips find_trim $tmp/alpha.v --background 0 --threshold 0))
  for name image in $slug $src ${dark[$slug]:+$slug-dark} ${dark[$slug]}; do
    vips crop $image $tmp/$name.v $((box[1] - 8)) $((box[2] - 8)) $((box[3] + 16)) $((box[4] + 16))
    for size limit in 800 40000 1600 120000; do
      out=$www/public/renders/$name-$size.webp
      vips thumbnail $tmp/$name.v $tmp/$name-$size.v $size --height $size --size down
      for q in 88 85 82 80 75 70; do
        aq=$q
        [[ $name == *-dark ]] && (( q < 75 )) && aq=75
        vips webpsave $tmp/$name-$size.v $out --Q $q --alpha-q $aq --smart-subsample --effort 6 --strip
        (( $(wc -c < $out) <= limit )) && break
      done
      sizes+=($name $size $(vipsheader -f width $out) $(vipsheader -f height $out))
    done
  done
done

plate=(433 983 818 189)
vips black $tmp/black.v $((plate[3] - 24)) $((plate[4] - 24))
vips invert $tmp/black.v $tmp/white.v
vips embed $tmp/white.v $tmp/inset.v 12 12 $plate[3] $plate[4]
vips gaussblur $tmp/inset.v $tmp/feather.v 4
for name image in nest-hub-aqi-plate headon_blank nest-hub-aqi-plate-dark headon_blank_dark; do
  vips crop $hr/google-nest-hub/out/final/$image.png $tmp/plate.v $plate
  vips extract_band $tmp/plate.v $tmp/rgb.v 0 --n 3
  vips bandjoin "$tmp/rgb.v $tmp/feather.v" $tmp/feathered.v
  vips webpsave $tmp/feathered.v $www/public/renders/$name.webp --Q 80 --alpha-q 80 --smart-subsample --effort 6 --strip
done
place_screen() {
  vips extract_band $2 $tmp/alpha.v 3
  box=($(vips find_trim $tmp/alpha.v --background 0 --threshold 0))
  node -e '
    const fs = require("fs");
    const [file, name, sidecar, ...numbers] = process.argv.slice(1);
    const [left, top, width, height, lcdWidth, lcdHeight, ...plate] = numbers.map(Number);
    const out = JSON.parse(fs.readFileSync(file, "utf8"));
    const { quad } = JSON.parse(fs.readFileSync(sidecar, "utf8")).screen;
    const place = ([x, y]) => [+(x - left).toFixed(2), +(y - top).toFixed(2)];
    out[`${name}-screen`] = {
      frame: [width, height],
      quad: quad.map(place),
      lcd: [lcdWidth, lcdHeight],
      ...(plate.length && {
        plate: {
          light: `/renders/${name}-plate.webp`,
          dark: `/renders/${name}-plate-dark.webp`,
          box: [...place(plate), ...plate.slice(2)],
        },
      }),
    };
    fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  ' $www/src/data/renders.json $1 $3 $((box[1] - 8)) $((box[2] - 8)) $((box[3] + 16)) $((box[4] + 16)) ${@:4}
}
place_screen nest-hub-aqi $hr/google-nest-hub/{out/final/headon_aqi.png,renders/final/headon_aqi_cutout.json} 1536 900 $plate
place_screen gem $hr/essential-gem/{out/final/headon_black.png,renders/final/headon_black_cutout.json} 1080 280

for folder name aq in transition light-stage-backdrop 70 transition_dark light-stage-backdrop-dark 75; do
  vips crop $hr/google-relightables-light-stage/out/$folder/backdrop.png $tmp/backdrop.v 498 249 2557 1867
  for size in 800 1600; do
    vips thumbnail $tmp/backdrop.v $tmp/backdrop-$size.v $size --height $size --size down
    vips webpsave $tmp/backdrop-$size.v $www/public/renders/$name-$size.webp --Q 70 --alpha-q $aq --smart-subsample --effort 6 --strip
  done
done

mkdir -p $www/public/og
cells=()
for slug src in $heroes; do
  render=$www/public/renders/$slug-1600.webp
  vips thumbnail $render $tmp/og.v 1040 --height 510 --size down
  vips gravity $tmp/og.v $tmp/og-card.v centre 1200 630
  vips jpegsave $tmp/og-card.v $www/public/og/$slug.jpg --Q 85 --background 255 --strip
  [[ $slug == look-and-talk ]] && continue
  vips thumbnail $render $tmp/og.v 300 --height 230 --size down
  vips gravity $tmp/og.v $tmp/og-$slug.v centre 360 275
  cells+=($tmp/og-$slug.v)
done
vips arrayjoin "$cells" $tmp/og.v --across 3
vips gravity $tmp/og.v $tmp/og-card.v centre 1200 630
vips jpegsave $tmp/og-card.v $www/public/og/home.jpg --Q 85 --background 255 --strip

vips extract_band $hr/mockups/head/head.png $tmp/colour.v 0 --n 3
vips extract_band $hr/mockups/head/head.png $tmp/alpha.v 3
vips rank $tmp/alpha.v $tmp/inner.v 7 7 0
vips relational_const $tmp/inner.v $tmp/clean.v moreeq 250
vips bandjoin "$tmp/colour.v $tmp/clean.v" $tmp/a.v
vips premultiply $tmp/a.v $tmp/b.v
vips gaussblur $tmp/b.v $tmp/a.v 6
vips unpremultiply $tmp/a.v $tmp/b.v
vips extract_band $tmp/b.v $tmp/a.v 0 --n 3
vips cast $tmp/a.v $tmp/spread.v uchar
vips ifthenelse $tmp/clean.v $tmp/colour.v $tmp/spread.v $tmp/a.v
vips bandjoin "$tmp/a.v $tmp/alpha.v" $tmp/b.v
vips copy $tmp/b.v $tmp/a.v --interpretation srgb
vips thumbnail $tmp/a.v $tmp/head.v 112
vips webpsave $tmp/head.v $www/public/head.webp --Q 80 --smart-subsample --effort 6 --strip
cp $hr/icons/{thought,bulb}.webp $www/public/

node -e '
  const fs = require("fs");
  const [file, ...rows] = process.argv.slice(1);
  const out = JSON.parse(fs.readFileSync(file, "utf8"));
  for (let i = 0; i < rows.length; i += 8) {
    out[rows[i]] = [rows.slice(i, i + 4), rows.slice(i + 4, i + 8)].map(([slug, size, width, height]) => (
      { src: `/renders/${slug}-${size}.webp`, width: +width, height: +height }
    ));
  }
  out["light-stage-dark-backdrop"] = out["light-stage-dark"].map((image) => (
    { ...image, src: image.src.replace("-dark-", "-backdrop-dark-") }
  ));
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
' $www/src/data/renders.json $sizes

blender -b --python-exit-code 1 --python $hr/skills/product-render/scripts/render_manual_turns.py -- --encode-only
