import { autoplay } from "../scripts/autoplay";
import { isMetered } from "../scripts/link-intent";
import { allowsMotion } from "../scripts/motion";
import { getVideoUrl } from "../scripts/video-url";

class StageLights extends HTMLElement {
  connectedCallback() {
    const template = this.querySelector("template");
    if (!template || !allowsMotion() || isMetered()) return;
    template.replaceWith(template.content);
    const video = this.querySelector("video")!;
    const monitor = this.querySelector("img")!;
    video.src = getVideoUrl(video.dataset.lights!);
    video.addEventListener(
      "playing",
      () => monitor.decode().then(() => this.classList.add("ready")),
      { once: true },
    );
    autoplay(video);
  }
}

customElements.define("stage-lights", StageLights);
