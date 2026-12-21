(function () {
  var EMAIL = "rick@relentlessdev.dev";

  var toggle = document.querySelector(".nav-toggle");
  var nav = document.querySelector("#site-nav");

  function setOpen(isOpen) {
    toggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    nav.classList.toggle("is-open", isOpen);
  }

  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      setOpen(toggle.getAttribute("aria-expanded") !== "true");
    });

    nav.addEventListener("click", function (event) {
      if (event.target.closest("a")) setOpen(false);
    });

    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (toggle.getAttribute("aria-expanded") !== "true") return;
      setOpen(false);
      toggle.focus();
    });
  }

  var copyButton = document.querySelector("#copy-email");
  var status = document.querySelector("#copy-status");
  var fallback = document.querySelector("#copy-fallback");
  var fallbackInput = document.querySelector("#email-fallback");

  if (!copyButton || !status || !fallback || !fallbackInput) return;

  function showFallback() {
    fallback.hidden = false;
    status.textContent = "Select the address below and copy it.";
    fallbackInput.value = EMAIL;
    fallbackInput.focus();
    fallbackInput.select();
  }

  copyButton.addEventListener("click", function () {
    var clipboard = navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== "function") {
      showFallback();
      return;
    }

    clipboard.writeText(EMAIL).then(function () {
      fallback.hidden = true;
      status.textContent = "Copied";
      copyButton.textContent = "Copied";
    }).catch(function () {
      showFallback();
    });
  });
})();
