// Load the local game and its API clients only after entering the theatre.
if (new URLSearchParams(location.search).has("theater")) {
  document.body.removeAttribute("style");
  void import("./main");
} else {
  void import("./home/Home");
}
