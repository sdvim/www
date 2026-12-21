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

turns=(
  gem essential-gem
  nest-hub-aqi google-nest-hub
)
frames=48 fps=60 video=960
fades=($(node -e '
  const ease = (t) => ((t = Math.min(Math.max(t, 0), 1)), t * t * (3 - 2 * t));
  const fade = (t, start, length) => ease((t - start) / length);
  for (let i = 0; i < +process.argv[1]; i++) {
    const t = i / (process.argv[1] - 1);
    console.log(fade(t, 2 / 15, 6 / 15), 1 - fade(t, 5 / 15, 5 / 15), 1 - fade(t, 4 / 15, 9 / 15));
  }
' $frames))
turned=()
for slug dir in $turns; do
  src=$hr/$dir
  turn=$src/out/transition
  rm -f $www/public/renders/$slug-transition*.(webp|webm|mp4)(N)
  for theme recolour in '' '' -dark 's/#000000/#FFFFFF/g;s/#1E3A5F/#7DA3D8/g'; do
    for i in {0..$(( frames - 1 ))}; do
      n=${(l:2::0:)i}
      for layer in y k; do
        sed -e "$recolour" $src/out/transition_diagram/$layer$n.svg > $tmp/$layer.svg
      done
      vips linear $turn/f${n}_$video.png $tmp/r.v "1 1 1 $fades[i*3+1]" 0 --uchar
      vips linear "$tmp/y.svg[scale=$(( video / 480. ))]" $tmp/y.v "1 1 1 $fades[i*3+2]" 0 --uchar
      vips linear "$tmp/k.svg[scale=$(( video / 480. ))]" $tmp/k.v "1 1 1 $fades[i*3+3]" 0 --uchar
      vips composite "$tmp/r.v $tmp/y.v $tmp/k.v" "$tmp/cell$n.png[compression=1]" "2 2"
    done
    for way order in '' '' -rev reverse,; do
      out=$www/public/renders/$slug-transition$theme$way
      ffmpeg -v error -y -framerate $fps -i $tmp/cell%02d.png -vf "${order}scale=out_color_matrix=bt709:out_range=tv,format=yuva420p" \
        -colorspace bt709 -color_primaries bt709 -color_trc iec61966-2-1 -color_range tv \
        -c:v libvpx-vp9 -crf 38 -b:v 0 -auto-alt-ref 0 -deadline good -cpu-used 1 -row-mt 1 $out.webm
      ffmpeg -v error -y -framerate $fps -i $tmp/cell%02d.png -vf "${order}premultiply=inplace=1,format=bgra,setparams=colorspace=bt709:color_primaries=bt709:color_trc=iec61966-2-1" \
        -c:v hevc_videotoolbox -q:v 55 -alpha_quality 0.5 -g $frames -tag:v hvc1 -movflags +faststart $out.mp4
    done
  done

  vips extract_band $turn/f$(( frames - 1 ))_480.png $tmp/alpha.v 3
  last=$(vips find_trim $tmp/alpha.v --background 0 --threshold 127)
  vips extract_band $www/public/renders/$slug-1600.webp $tmp/alpha.v 3
  hero=$(vips find_trim $tmp/alpha.v --background 0 --threshold 127)
  turned+=($slug $src $(vipsheader -f width $turn/f00_480.png) $(vipsheader -f height $turn/f00_480.png) "$last" "$hero")
done

vips thumbnail $hr/mockups/head/head.png $tmp/head.v 112
vips webpsave $tmp/head.v $www/public/head.webp --Q 80 --smart-subsample --effort 6 --strip
cp $hr/icons/thought.webp $www/public/thought.webp

node -e '
  const fs = require("fs");
  const [file, frames, fps, video, count, ...args] = process.argv.slice(1);
  const turns = args.slice(0, count * 6), rows = args.slice(count * 6);
  const out = {};
  for (let i = 0; i < rows.length; i += 4) {
    const [slug, size, width, height] = rows.slice(i, i + 4);
    (out[slug] ??= []).push({ src: `/renders/${slug}-${size}.webp`, width: +width, height: +height });
  }
  for (let t = 0; t < turns.length; t += 6) {
    const [slug, dir, frameW, frameH, last, hero] = turns.slice(t, t + 6);
    const svg = (path) => fs.readFileSync(`${dir}/${path}`, "utf8");
    const ink = (path) => {
      const xy = [...svg(path).matchAll(/ d="([^"]*)"/g)].flatMap((m) => m[1].match(/-?[\d.]+/g).map(Number));
      const xs = xy.filter((_, i) => i % 2 == 0), ys = xy.filter((_, i) => i % 2);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    };
    const site = ink("diagrams/iso.svg"), frame = ink("out/transition_diagram/d00.svg");
    const k = (frame[2] / site[2] + frame[3] / site[3]) / 2;
    const [, viewW, viewH] = svg("diagrams/iso.svg").match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const first = [frame[0] - site[0] * k, frame[1] - site[1] * k, viewW * k, viewH * k].map((n) => +n.toFixed(2));
    const clip = (name) => ({ webm: `/renders/${slug}-transition${name}.webm`, mp4: `/renders/${slug}-transition${name}.mp4` });
    out[`${slug}-transition`] = {
      frame: [+frameW, +frameH],
      first,
      last: last.split(/\s+/).map(Number),
      hero: hero.split(/\s+/).map(Number),
      videos: {
        cell: [+video, (video / frameW) * frameH],
        frames: +frames,
        fps: +fps,
        light: { fwd: clip(""), rev: clip("-rev") },
        dark: { fwd: clip("-dark"), rev: clip("-dark-rev") },
      },
    };
  }
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
' $www/src/data/renders.json $frames $fps $video $(( $#turned / 6 )) $turned $sizes
