import popup from "../styles/popup.css?inline";
import press from "../styles/press.css?inline";
import { PopUp } from "./pop-up";
import { PressBrowser } from "./press-browser";

const style = document.createElement("style");
style.textContent = popup + press;
document.head.append(style);
customElements.define("pop-up", PopUp);
customElements.define("press-browser", PressBrowser);
