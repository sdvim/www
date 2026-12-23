import popup from "../styles/popup.css?inline";
import press from "../styles/press.css?inline";
import { PopUp } from "./pop-up";
import { PressBrowser } from "./press-browser";

const { userAgent, vendor, maxTouchPoints } = navigator;
const isMac = /Mac|iPhone|iPad/.test(userAgent);
const isSafari =
  vendor === "Apple Computer, Inc." && !/(Cri|Fx|Edgi)OS/.test(userAgent);
const { dataset } = document.documentElement;
dataset.browser = isSafari ? "safari" : "chrome";
if (isMac) dataset.os = maxTouchPoints > 1 ? "ios" : "mac";
else dataset.os = "other";

const style = document.createElement("style");
style.textContent = popup + press;
document.head.append(style);
customElements.define("pop-up", PopUp);
customElements.define("press-browser", PressBrowser);
