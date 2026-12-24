import { type Built, queueglass } from "./page.ts";

// The page is already printed, answer included. This replaces it with the same page, alive.
const built = document.querySelector("#built")!.textContent;
queueglass(JSON.parse(built) as Built, document.querySelector(".words")!).start();
